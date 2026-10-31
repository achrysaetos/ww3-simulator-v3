// The page: the clock with its wake-me pauses, the input (select, order with a preview, the ring for war and other
// momentous acts, the flag), the margin, and window.proto for scripted checks and plans.

import { draw, drawnAt, siteAt, toScreen, toWorld, unitAt, SIDE_INK, type Look, type View } from './draw';
import { cellOf, dist, project, unproject, type Pt } from './geo';
import {
  DT, G, LNG_DAYS, TUNE, MISSILES0, SALVO, START, YIELD_AT, alive, command, fireOnEscort, fmt, initState, letPass, liftOf, menOf,
  opensWar, setDemand, step, verbAt, type Demand, type Foe, type State, type Unit, type Verb, type Wake,
} from './sim';
import { commitReserve, currentBattle, inBattle, odds, pullBack } from './battle';
import { acceptOffer, declineOffer, parts } from './will';

const canvas = document.getElementById('map') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const $ = (id: string) => document.getElementById(id)!;

for (const kv of (new URLSearchParams(location.search).get('tune') ?? '').split(',').filter(Boolean)) {
  const [k, v] = kv.split(':');
  if (k in TUNE) TUNE[k as keyof typeof TUNE] = Number(v);
}
const s: State = initState();
const view: View = { k: 1, tx: 0, ty: 0, w: 0, h: 0 };
const look: Look = { selected: new Set(), box: null, hover: -1, hoverSite: -1, alpha: 1, laneHint: false, siteHint: false, preview: null };
let speed = 0, acc = 0, lastBig: unknown = null, card: { kind: 'unit' | 'site'; id: number } | null = null;
const wakeOn: Record<Wake, boolean> = { contact: true, battle: true, will: true, decision: true };
const cost = { draw: 0, step: 0, frames: 0 };

/** The opening frame: the Fujian coast, the strait and all of Taiwan. */
const FRAME = { lon: 120.2, lat: 24.4, km: 560 };

function resize() {
  const dpr = devicePixelRatio || 1, r = canvas.getBoundingClientRect();
  const centre = view.w ? toWorld(view, view.w / 2, view.h / 2) : project(FRAME.lon, FRAME.lat);
  if (!view.w) view.k = Math.min(r.width, r.height * 1.1) / FRAME.km;
  view.w = r.width; view.h = r.height;
  canvas.width = r.width * dpr; canvas.height = r.height * dpr;
  view.tx = view.w / 2 - centre.x * view.k; view.ty = view.h / 2 - centre.y * view.k;
}
addEventListener('resize', resize);
resize();

// ---- The clock ------------------------------------------------------------------------------------

function setSpeed(v: number) {
  speed = v;
  for (const b of document.querySelectorAll<HTMLButtonElement>('#clock button')) b.classList.toggle('on', Number(b.dataset.speed) === v);
}
for (const b of document.querySelectorAll<HTMLButtonElement>('#clock button')) b.onclick = () => setSpeed(Number(b.dataset.speed));
setSpeed(0);

/** At most this many sub-steps per frame, so a slow machine slows the clock rather than freezing. */
const MAX_STEPS = 48;
let woke: { text: string; t: number } | null = null;

let last = performance.now();
function frame(now: number) {
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t0 = performance.now();
  if (speed > 0 && !s.over) {
    acc += real * speed;
    let n = 0;
    while (acc >= DT && n < MAX_STEPS && !s.wake) { step(s); acc -= DT; n++; }
    if (n === MAX_STEPS) acc = 0;
  }
  const t1 = performance.now();
  if (s.wake) {
    if (wakeOn[s.wake.why]) { setSpeed(0); acc = 0; woke = { text: s.wake.text, t: s.t }; }
    s.wake = null;
  }
  if (s.pending && !ring.classList.contains('open')) escortRing();
  look.alpha = speed > 0 ? Math.min(1, acc / DT) : 1;
  draw(ctx, s, view, look);
  const t2 = performance.now();
  cost.step += t1 - t0; cost.draw += t2 - t1; cost.frames++;
  if (cost.frames % 6 === 0) margin();
  requestAnimationFrame(frame);
}

// ---- Input ----------------------------------------------------------------------------------------

type Drag = { kind: 'box' | 'pan' | 'order'; x0: number; y0: number; x: number; y: number; tx: number; ty: number; unit: number } | null;
let drag: Drag = null;

const pos = (e: MouseEvent): [number, number] => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const selection = () => [...look.selected].filter((id) => alive(s.units[id]));

function hints() {
  const sel = selection().map((id) => s.units[id]);
  look.laneHint = sel.some((u) => u.arm === 'fleet');
  look.siteHint = sel.some((u) => u.arm === 'missile' || u.arm === 'air');
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  const [x, y] = pos(e);
  canvas.setPointerCapture(e.pointerId);
  closeRing();
  if (e.button === 1 || (e.button === 0 && e.altKey)) { drag = { kind: 'pan', x0: x, y0: y, x, y, tx: view.tx, ty: view.ty, unit: -1 }; return; }
  if (e.button === 2) { order(x, y, e.shiftKey, e.clientX, e.clientY); return; }
  if (e.button !== 0) return;
  const own = unitAt(s, view, x, y, look.alpha, true);
  drag = { kind: own >= 0 ? 'order' : 'box', x0: x, y0: y, x, y, tx: 0, ty: 0, unit: own };
});
canvas.addEventListener('pointermove', (e) => {
  const [x, y] = pos(e);
  look.hover = unitAt(s, view, x, y, look.alpha, true);
  if (look.hover < 0) look.hover = unitAt(s, view, x, y, look.alpha, false);
  look.hoverSite = look.hover < 0 ? siteAt(s, view, x, y, look) : -1;
  look.preview = null;
  if (drag) {
    drag.x = x; drag.y = y;
    if (drag.kind === 'pan') { view.tx = drag.tx + x - drag.x0; view.ty = drag.ty + y - drag.y0; }
    if (drag.kind === 'box') look.box = [drag.x0, drag.y0, x, y];
    if (drag.kind === 'order' && Math.hypot(x - drag.x0, y - drag.y0) > 6) {
      if (!look.selected.has(drag.unit)) look.selected = new Set([drag.unit]);
      hints();
      look.preview = preview(x, y);
    }
  } else if (look.selected.size && (look.hover < 0 || s.units[look.hover].side !== 'CHN')) look.preview = preview(x, y);
});
canvas.addEventListener('pointerleave', () => { look.preview = null; });
canvas.addEventListener('pointerup', (e) => {
  const d = drag;
  drag = null;
  look.box = null;
  if (!d) return;
  const [x, y] = pos(e), moved = Math.hypot(x - d.x0, y - d.y0) > 6;
  if (d.kind === 'order' && moved) { order(x, y, e.shiftKey, e.clientX, e.clientY); return; }
  if (d.kind === 'box' && moved) {
    const [x0, x1] = [Math.min(d.x0, x), Math.max(d.x0, x)], [y0, y1] = [Math.min(d.y0, y), Math.max(d.y0, y)];
    const inBox = s.units.filter((u) => u.side === 'CHN' && alive(u) && u.carrying < 0).filter((u) => {
      const [sx, sy] = toScreen(view, drawnAt(u, look.alpha));
      return sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1;
    });
    const ground = inBox.filter((u) => u.arm === 'army' || u.arm === 'fleet');
    look.selected = new Set((ground.length ? ground : inBox).map((u) => u.id).concat(e.shiftKey ? [...look.selected] : []));
    card = null;
  } else if (d.kind === 'order') {
    if (e.shiftKey) look.selected.has(d.unit) ? look.selected.delete(d.unit) : look.selected.add(d.unit);
    else look.selected = new Set([d.unit]);
    card = null;
  } else if (d.kind === 'box') {
    const foe = unitAt(s, view, x, y, look.alpha, false), site = foe < 0 ? siteAt(s, view, x, y, look) : -1;
    card = foe >= 0 ? { kind: 'unit', id: foe } : site >= 0 ? { kind: 'site', id: site } : null;
    if (!e.shiftKey && !card) look.selected = new Set();
  }
  hints();
  margin();
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const [x, y] = pos(e), before = toWorld(view, x, y);
  view.k = Math.min(6, Math.max(0.35, view.k * Math.exp(-e.deltaY * 0.0015)));
  view.tx = x - before.x * view.k; view.ty = y - before.y * view.k;
}, { passive: false });

/** What a drop at screen x, y aims at: an enemy token or site, and the world point. */
function aimAt(x: number, y: number): { p: Pt; unit: number; site: number } {
  const unit = unitAt(s, view, x, y, look.alpha, false);
  const site = unit < 0 ? siteAt(s, view, x, y, look) : -1;
  const u = unit >= 0 ? s.units[unit] : null;
  const p = u ? (u.visible ? u : u.seen!) : site >= 0 ? s.sites[site] : toWorld(view, x, y);
  return { p: { x: p.x, y: p.y }, unit, site };
}

const VERB_TEXT: Record<Verb, string> = {
  move: 'March', attack: 'Attack', land: 'Land', blockade: 'Blockade: turn back tankers', patrol: 'Patrol', cover: 'Cover from the air',
  strike: 'Air strike', salvo: 'Missile salvo', rebase: 'Move up to this field',
};
const FOE_NAME: Record<Foe, string> = { TWN: 'Taiwan', USA: 'the United States', JPN: 'Japan' };
const hrs = (h: number) => (h < 1 ? 'under an hour' : h < 48 ? `about ${Math.round(h)} h` : `about ${Math.round(h / 24)} days`);

/** The preview for dropping the selection at screen x, y: verb, time, cost, the odds as Beijing sees them, and any war it opens. */
function preview(x: number, y: number) {
  const ids = selection();
  if (!ids.length) return null;
  const { p, unit, site } = aimAt(x, y);
  const lead = s.units[ids[0]], verb = verbAt(s, lead, p, unit, site);
  if (!verb) return { x, y, lines: ['No order here'], war: null };
  const lines = [VERB_TEXT[verb] + (site >= 0 ? ` on ${s.sites[site].name}` : unit >= 0 ? ` on ${s.units[unit].name.replace(/ \(.*\)$/, '')}` : '')];
  const d = dist(lead, p);
  if (verb === 'salvo') {
    const ready = lead.reload <= 0;
    lines.push(`${Math.min(SALVO, s.missiles)} of ${fmt(s.missiles)} missiles left${ready ? ', fires now' : `, fires in ${Math.ceil(lead.reload)} h`}`);
  } else if (verb === 'rebase') lines.push(`there in ${hrs(d / 700)}; no sorties until its crews catch up`);
  else if (verb === 'cover' || verb === 'strike') {
    const pct = Math.round(100 * lead.sorties / Math.max(1, 2 * lead.aircraft0 * lead.frac));
    lines.push(`arrives in ${hrs(d / 700)}, ${pct}% sorties left${verb === 'strike' ? ', spends half' : d > lead.range * 0.6 ? ', far from its field' : ''}`);
  } else if (verb === 'land') {
    const men = ids.reduce((a, id) => a + (s.units[id].arm === 'army' ? menOf(s.units[id]) : 0), 0);
    const free = s.units.filter((u) => u.arm === 'lift' && u.side === 'CHN' && alive(u) && u.carrying < 0).reduce((a, u) => a + liftOf(u), 0);
    lines.push(`ashore in ${hrs(d * 1.3 / 15 + 10)}, needs ships for ${fmt(men)} (${fmt(free)} free)`);
  } else if (verb === 'blockade') lines.push('short of war; the US may escort');
  else lines.push(`there in ${hrs(d * 1.3 / (lead.arm === 'army' ? 10 : 28))}`);
  if (verb === 'land' || verb === 'attack' || verb === 'move') {
    const o = odds(s, 'CHN', ids, p);
    if (o && !o.enemy && verb === 'land') lines.push('no defenders seen within 40 km');
    if (o && o.enemy) lines.push(`odds about ${o.ratio >= 1 ? `${o.ratio.toFixed(1)} to 1` : `1 to ${(1 / o.ratio).toFixed(1)}`} as Beijing sees it${o.why[0] ? `; ${o.why[0].text}` : ''}`);
  }
  const war = opensWar(s, verb, p, unit, site);
  return { x, y, lines, war: war.length ? `Opens war with ${war.map((f) => FOE_NAME[f]).join(' and ')}${verb === 'land' ? ' when it lands' : ''}` : null };
}

function order(x: number, y: number, queue: boolean, cx: number, cy: number) {
  const ids = selection();
  if (!ids.length || s.over) return;
  const { p, unit, site } = aimAt(x, y);
  const verb = verbAt(s, s.units[ids[0]], p, unit, site);
  look.preview = null;
  if (!verb) return;
  const war = opensWar(s, verb, p, unit, site);
  if (war.length) {
    openRing(cx, cy, `${VERB_TEXT[verb]}: this opens war with ${war.map((f) => FOE_NAME[f]).join(' and ')}`, [
      { text: `${VERB_TEXT[verb]}, and go to war`, danger: true, act: () => command(s, ids, p, unit, site, queue) },
      { text: 'Hold back', act: () => {} },
    ]);
    return;
  }
  command(s, ids, p, unit, site, queue);
  margin();
}

addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  const pan = 80;
  if (e.code === 'Space') { e.preventDefault(); setSpeed(speed ? 0 : 1); }
  else if (e.key === '1') setSpeed(1);
  else if (e.key === '2') setSpeed(4);
  else if (e.key === '3') setSpeed(12);
  else if (e.key === 'Escape') { look.selected.clear(); card = null; closeRing(); hints(); }
  else if (e.key === 'ArrowLeft') view.tx += pan;
  else if (e.key === 'ArrowRight') view.tx -= pan;
  else if (e.key === 'ArrowUp') view.ty += pan;
  else if (e.key === 'ArrowDown') view.ty -= pan;
});

// ---- The ring: war, the escort, the demand -------------------------------------------------------

const flag = $('flag'), ring = $('ring');
type Choice = { text: string; danger?: boolean; act: () => void };

function openRing(x: number, y: number, title: string, choices: Choice[]) {
  ring.innerHTML = `<small>${title}</small>` + choices.map((c, i) => `<button data-i="${i}"${c.danger ? ' class="danger"' : ''}>${c.text}</button>`).join('');
  ring.style.left = `${Math.min(x, innerWidth - 300)}px`; ring.style.top = `${Math.min(y, innerHeight - 140)}px`;
  ring.classList.add('open');
  for (const b of ring.querySelectorAll<HTMLButtonElement>('button')) b.onclick = () => { closeRing(); choices[Number(b.dataset.i)].act(); margin(); };
}
function closeRing() { ring.classList.remove('open'); }

function escortRing() {
  const p = s.pending!, t = s.units[p.tanker], r = canvas.getBoundingClientRect(), [x, y] = toScreen(view, t);
  openRing(r.left + Math.max(20, Math.min(view.w - 300, x)), r.top + Math.max(20, Math.min(view.h - 140, y)), `A tanker under US escort enters the ${p.lane}`, [
    { text: 'Let it pass', act: () => letPass(s) },
    { text: 'Fire on the American ship: war with the United States', danger: true, act: () => fireOnEscort(s) },
  ]);
}

flag.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  flag.setPointerCapture(e.pointerId);
  const up = (ev: PointerEvent) => {
    flag.removeEventListener('pointerup', up);
    const r = canvas.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) return;
    if (G.owner[cellOf(toWorld(view, x, y))] !== 2) return;
    openRing(ev.clientX, ev.clientY, 'China demands of Taiwan', [
      { text: 'Accept unification talks', act: () => setDemand(s, 'talks') },
      { text: 'Surrender', danger: true, act: () => setDemand(s, 'surrender') },
    ]);
  };
  flag.addEventListener('pointerup', up);
});

// ---- The margin -----------------------------------------------------------------------------------

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function when(t: number, full = false): string {
  const d = new Date(START + t * 3600e3), hh = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes() - (d.getUTCMinutes() % 15)).padStart(2, '0')}`;
  return full ? `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}` : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${hh}`;
}

function gauge(will: number, at: number, ink: string): string {
  const w = Math.max(0, Math.min(100, will));
  return `<div class="gauge"><i style="width:${w}%;background:${ink}"></i><b style="left:${at}%" title="breaks here"></b></div>`;
}

const partList = (side: 'TWN' | 'CHN', n: number) => `<ul class="parts">${parts(s, side).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, n)
  .map((p) => `<li><span>${p.what}</span><span>${p.v > 0 ? '+' : ''}${side === 'TWN' ? Math.round(p.v) : p.v.toFixed(1)}</span></li>`).join('')}</ul>`;

function outside(): string {
  const us = s.wills.USA, jp = s.wills.JPN;
  const usDoes = s.usWithdrawn ? 'has pulled back' : s.war.USA ? 'fights' : s.usEscort ? 'escorts tankers; fights at 70, or at 50 once troops are ashore' : 'watches; escorts at 40 if blockaded';
  const jpDoes = s.war.JPN ? 'fights' : s.japanBasing ? 'lets the US fly from Kadena; joins at 65' : 'keeps Kadena closed to combat; opens it at 45';
  const top = (side: 'USA' | 'JPN') => { const p = parts(s, side).sort((a, b) => Math.abs(b.v) - Math.abs(a.v))[0]; return p ? ` (${p.what} ${p.v > 0 ? '+' : ''}${Math.round(p.v)})` : ''; };
  return `<p class="ally"><b>United States ${Math.round(us)}</b> ${usDoes}${top('USA')}</p><p class="ally"><b>Japan ${Math.round(jp)}</b> ${jpDoes}${top('JPN')}</p>`;
}

function battleCard(): string {
  const bt = currentBattle(s);
  if (!bt) return '';
  const own = inBattle(s, bt, 'CHN'), foe = inBattle(s, bt, 'DEF');
  const o = odds(s, 'CHN', own.map((u) => u.id), bt);
  const going = !o || !o.enemy ? 'no defenders seen' : o.ratio >= 1.3 ? 'going well' : o.ratio >= 0.8 ? 'in the balance' : 'going badly';
  return `<h4>Battle ${bt.name}</h4><p>${Math.round(s.t - bt.t0)} h. ${fmt(own.reduce((a, u) => a + menOf(u), 0))} of ours against about ${fmt(foe.filter((u) => u.visible).reduce((a, u) => a + menOf(u), 0))} seen; ${going}${o?.why[0] ? `: ${o.why[0].text}` : ''}.</p>`
    + '<div class="calls"><button id="commit">Commit reserve</button><button id="pull">Pull back</button></div>';
}

function decisionCard(): string {
  if (!s.offer) return '';
  return `<h4>${s.offer.from === 'TWN' ? 'Taipei' : 'Washington'} offers</h4><p>${s.offer.text}.</p><div class="calls"><button id="accept">Accept</button><button id="decline">Refuse</button></div>`;
}

function unitCard(u: Unit): string {
  const o = u.orders[0];
  if (u.side !== 'CHN') {
    const at = u.visible ? 'seen now' : u.seen ? `last seen ${Math.max(0, Math.round(s.t - u.seen.t))} h ago` : 'not seen';
    return `<h4>${u.name}</h4><p>${u.side === 'TWN' ? 'Taiwan' : u.side === 'USA' ? 'United States' : 'Japan'}. ${at}. About ${fmt(menOf(u))} people.</p>`;
  }
  const doing = u.waitingLift ? 'waiting at the quay for ships' : u.phase === 'embark' ? 'loading at the quay' : u.phase === 'afloat' ? 'crossing the strait' : u.phase === 'landing' ? 'coming ashore'
    : u.posture === 'withdraw' ? 'pulling back' : o ? `${VERB_TEXT[o.verb].toLowerCase()}` : u.posture === 'blockade' ? 'blockading' : u.arm === 'air' ? 'covering' : 'holding';
  const extra = u.arm === 'air' ? ` ${Math.round(100 * u.sorties / Math.max(1, 2 * u.aircraft0 * u.frac))}% sorties left; ${Math.round(u.aircraft0 * u.frac)} aircraft.`
    : u.arm === 'missile' ? ` ${u.reload > 0 ? `Reloading, ${Math.ceil(u.reload)} h.` : 'Ready to fire.'} Reach ${u.range} km.`
    : u.arm === 'lift' ? ` Carries ${fmt(liftOf(u))} troops.` : ` Supply ${Math.round(u.supply * 100)}%.`;
  return `<h4>${u.name}</h4><p>${fmt(menOf(u))} people. ${doing[0].toUpperCase() + doing.slice(1)}${u.engaged ? ', in battle' : ''}.${extra}</p>`;
}

function siteCard(id: number): string {
  const k = s.sites[id];
  const what = k.kind === 'airfield' ? 'Airfield' : k.kind === 'sam' ? `SAM battery, ${k.launchers} launchers` : k.kinds.join(', ');
  const based = s.units.filter((u) => u.field === k.id && alive(u)).map((u) => u.name.replace(/ \(.*\)$/, ''));
  return `<h4>${k.name}</h4><p>${what[0].toUpperCase() + what.slice(1)}. ${Math.round(k.health * 100)}% working${k.holder !== k.owner ? ', held by China' : ''}${k.weight ? `; Taiwan's will ${k.weight} if lost` : ''}.${based.length ? ` Home of ${based.join(', ')}.` : ''}</p>`;
}

function margin() {
  $('date').textContent = when(s.t, true);
  const h = woke ?? (s.headline ? { text: s.headline.text, t: s.headline.t } : null);
  const key = h ? `${h.text}${h.t}` : '';
  if (key !== lastBig) { lastBig = key; $('headline').innerHTML = h ? `<small>${when(h.t)}${woke ? ', paused for you' : ''}</small>${h.text}` : '<small>1 January 2025, paused</small>Peace in the strait'; }
  if (woke && speed > 0) woke = null;
  const end = $('end');
  if (s.over && !end.classList.contains('open')) {
    end.innerHTML = `${s.over.text}<small>${when(s.t, true)}. ${fmt(s.casualties.CHN)} Chinese and ${fmt(s.casualties.TWN + s.casualties.USA + s.casualties.JPN)} Taiwanese, American and Japanese lost.</small>`;
    end.classList.add('open');
    setSpeed(0);
  }
  $('aim-text').innerHTML = s.demand
    ? `China demands Taiwan <b>${s.demand === 'talks' ? 'accept unification talks' : 'surrender'}</b>. Taiwan, as Beijing reads it:`
    : 'No demand yet. Drag the flag onto Taiwan to make one.';
  const yieldAt = s.demand ? YIELD_AT[s.demand] : 0;
  $('twn').innerHTML = `<h3>Taiwan's will <span>about ${Math.round(s.wills.TWN / 5) * 5}${s.demand ? `, yields at ${yieldAt}` : ''}</span></h3>${gauge(s.wills.TWN, yieldAt, SIDE_INK.TWN)}${partList('TWN', 4)}`;
  $('chn').innerHTML = `<h3>China's will <span>${Math.round(s.wills.CHN)}, stands down at 0</span></h3>${gauge(s.wills.CHN, 0, SIDE_INK.CHN)}${partList('CHN', 3)}${outside()}`;
  const lifts = s.units.filter((u) => u.side === 'CHN' && u.arm === 'lift' && alive(u));
  const free = lifts.filter((u) => u.carrying < 0).reduce((a, u) => a + liftOf(u), 0), all = lifts.reduce((a, u) => a + liftOf(u), 0);
  $('stocks').innerHTML = [
    ['Missiles', `${fmt(s.missiles)} of ${fmt(MISSILES0)}`],
    ['Ships free', `${fmt(free)} of ${fmt(all)} troops`],
    ...(s.liftLost > 100 ? [['Lift sunk', fmt(s.liftLost)]] : []),
    ['China lost', fmt(s.casualties.CHN)],
    ['Taiwan lost', fmt(s.casualties.TWN)],
    ...(s.casualties.USA > 0 ? [['US lost', fmt(s.casualties.USA)]] : []),
    ["Taiwan's gas", `${s.lng.toFixed(1)} of ${LNG_DAYS} days`],
  ].map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('');
  const bc = battleCard() || decisionCard();
  const bsec = $('battle');
  bsec.hidden = !bc;
  if (bc && bsec.dataset.key !== bc) {
    bsec.dataset.key = bc; bsec.innerHTML = bc;
    const bt = currentBattle(s);
    $('commit')?.addEventListener('click', () => { if (bt) commitReserve(s, bt, 'CHN'); margin(); });
    $('pull')?.addEventListener('click', () => { if (bt) pullBack(s, bt, 'CHN'); margin(); });
    $('accept')?.addEventListener('click', () => { acceptOffer(s); margin(); });
    $('decline')?.addEventListener('click', () => { declineOffer(s); margin(); });
  }
  const sel = $('sel'), ids = selection();
  sel.hidden = !ids.length && !card;
  if (card) sel.innerHTML = card.kind === 'unit' ? unitCard(s.units[card.id]) : siteCard(card.id);
  else if (ids.length === 1) sel.innerHTML = unitCard(s.units[ids[0]]);
  else if (ids.length) sel.innerHTML = `<h4>${ids.length} formations</h4><p>${fmt(ids.reduce((a, id) => a + menOf(s.units[id]), 0))} people. Drag one, or right-click, to send them together.</p>`;
  $('chron').innerHTML = s.chronicle.slice(-7).reverse().map((l) => `<li class="${l.big ? 'big' : ''}"><time>${when(l.t)}</time>${l.text}</li>`).join('');
}

for (const el of document.querySelectorAll<HTMLElement>('#wake [data-w]')) {
  el.onclick = () => { const w = el.dataset.w as Wake; wakeOn[w] = !wakeOn[w]; el.classList.toggle('on', wakeOn[w]); };
  el.classList.toggle('on', wakeOn[el.dataset.w as Wake]);
}

// ---- Hooks for scripted checks and plans ------------------------------------------------------------

declare global { interface Window { proto: unknown } }
const find = (part: string) => s.units.findIndex((u) => u.name.includes(part));
const siteId = (part: string) => s.sites.findIndex((k) => k.name.includes(part));
window.proto = {
  s,
  view,
  cost: () => ({ frames: cost.frames, stepMs: cost.step / Math.max(1, cost.frames), drawMs: cost.draw / Math.max(1, cost.frames) }),
  resetCost: () => { cost.draw = 0; cost.step = 0; cost.frames = 0; },
  screen: (lon: number, lat: number) => toScreen(view, project(lon, lat)).map((v, i) => v + (i === 0 ? canvas.getBoundingClientRect().left : canvas.getBoundingClientRect().top)),
  unitScreen: (id: number) => { const u = s.units[id], r = canvas.getBoundingClientRect(), [x, y] = toScreen(view, drawnAt(u, look.alpha)); return [x + r.left, y + r.top]; },
  siteScreen: (id: number) => { const r = canvas.getBoundingClientRect(), [x, y] = toScreen(view, s.sites[id]); return [x + r.left, y + r.top]; },
  find, site: siteId,
  lonlat: (id: number) => unproject(s.units[id]),
  lonlatOfPt: (p: Pt) => unproject(p),
  oddsAt: (ids: number[], ll: [number, number]) => odds(s, 'CHN', ids, project(...ll)),
  cellInfo: (ll: [number, number]) => { const c = cellOf(project(...ll)); return { land: G.land[c], owner: G.owner[c], mass: G.mass[c] }; },
  selected: () => [...look.selected],
  speed: (v: number) => setSpeed(v),
  getSpeed: () => speed,
  run: (hours: number) => { const end = s.t + hours; while (s.t < end - 1e-9 && !s.over) { step(s); s.wake = null; } margin(); },
  verbAt: (id: number, lon: number, lat: number) => verbAt(s, s.units[id], project(lon, lat), -1, -1),
  centre: (lon: number, lat: number, k?: number) => { if (k) view.k = k; const p: Pt = project(lon, lat); view.tx = view.w / 2 - p.x * view.k; view.ty = view.h / 2 - p.y * view.k; },
  demand: (d: Demand) => setDemand(s, d),
  order: (ids: number[], lon: number, lat: number, queue = false) => command(s, ids, project(lon, lat), -1, -1, queue),
  orderUnit: (ids: number[], target: number) => command(s, ids, s.units[target], target, -1),
  orderSite: (ids: number[], site: number) => command(s, ids, s.sites[site], -1, site),
  odds: (ids: number[], lon: number, lat: number) => odds(s, 'CHN', ids, project(lon, lat)),
  commit: () => { const bt = currentBattle(s); return bt ? commitReserve(s, bt, 'CHN') : 0; },
  pullBack: () => { const bt = currentBattle(s); return bt ? pullBack(s, bt, 'CHN') : 0; },
  battle: () => currentBattle(s),
  letPass: () => letPass(s), fireOnEscort: () => fireOnEscort(s), accept: () => acceptOffer(s), decline: () => declineOffer(s),
  preview: (x: number, y: number) => preview(x, y),
  select: (ids: number[]) => { look.selected = new Set(ids); hints(); margin(); },
};

margin();
requestAnimationFrame(frame);
