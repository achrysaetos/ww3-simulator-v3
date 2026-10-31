// The page: the clock, the input (select, order, the flag), the margin, and window.proto for scripted checks.

import { draw, drawnAt, toScreen, toWorld, unitAt, SIDE_INK, type Look, type View } from './draw';
import { cellOf, project, unproject, type Pt } from './geo';
import { DT, G, START, YIELD_AT, alive, command, fmt, initState, menOf, setDemand, step, taiwanParts, verbAt, LNG_DAYS, type Demand, type State } from './sim';

const canvas = document.getElementById('map') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const $ = (id: string) => document.getElementById(id)!;

const s: State = initState();
const view: View = { k: 1, tx: 0, ty: 0, w: 0, h: 0 };
const look: Look = { selected: new Set(), box: null, hover: -1, alpha: 1, laneHint: false };
let speed = 1, acc = 0, lastContact = -1, lastBig: unknown = null;
const cost = { draw: 0, step: 0, frames: 0 };

function resize() {
  const dpr = devicePixelRatio || 1, r = canvas.getBoundingClientRect();
  const centre = view.w ? toWorld(view, view.w / 2, view.h / 2) : project(120.4, 24.2);
  view.w = r.width; view.h = r.height;
  canvas.width = r.width * dpr; canvas.height = r.height * dpr;
  if (view.k === 1) view.k = view.w / 640;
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
setSpeed(1);

/** At most this many sub-steps per frame, so a slow machine slows the clock rather than freezing. */
const MAX_STEPS = 48;

let last = performance.now();
function frame(now: number) {
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t0 = performance.now();
  if (speed > 0 && !s.over) {
    acc += real * speed;
    let n = 0;
    while (acc >= DT && n < MAX_STEPS) { step(s); acc -= DT; n++; }
    if (n === MAX_STEPS) acc = 0;
  }
  const t1 = performance.now();
  if (s.contact !== lastContact) { lastContact = s.contact; if (speed > 1) setSpeed(1); }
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

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  const [x, y] = pos(e);
  canvas.setPointerCapture(e.pointerId);
  if (e.button === 1 || (e.button === 0 && e.altKey)) { drag = { kind: 'pan', x0: x, y0: y, x, y, tx: view.tx, ty: view.ty, unit: -1 }; return; }
  if (e.button === 2) { order(x, y, e.shiftKey); return; }
  if (e.button !== 0) return;
  const own = unitAt(s, view, x, y, look.alpha, true);
  drag = { kind: own >= 0 ? 'order' : 'box', x0: x, y0: y, x, y, tx: 0, ty: 0, unit: own };
});
canvas.addEventListener('pointermove', (e) => {
  const [x, y] = pos(e);
  look.hover = unitAt(s, view, x, y, look.alpha, true);
  if (look.hover < 0) look.hover = unitAt(s, view, x, y, look.alpha, false);
  if (!drag) return;
  drag.x = x; drag.y = y;
  if (drag.kind === 'pan') { view.tx = drag.tx + x - drag.x0; view.ty = drag.ty + y - drag.y0; }
  if (drag.kind === 'box') look.box = [drag.x0, drag.y0, x, y];
  if (drag.kind === 'order' && Math.hypot(x - drag.x0, y - drag.y0) > 6) {
    if (!look.selected.has(drag.unit)) { look.selected = new Set([drag.unit]); }
    look.laneHint = [...look.selected].some((id) => s.units[id].arm === 'fleet');
  }
});
canvas.addEventListener('pointerup', (e) => {
  const d = drag;
  drag = null;
  look.box = null;
  if (!d) return;
  const [x, y] = pos(e), moved = Math.hypot(x - d.x0, y - d.y0) > 6;
  if (d.kind === 'order' && moved) { order(x, y, e.shiftKey); look.laneHint = false; return; }
  if (d.kind === 'box' && moved) {
    const [x0, x1] = [Math.min(d.x0, x), Math.max(d.x0, x)], [y0, y1] = [Math.min(d.y0, y), Math.max(d.y0, y)];
    const inBox = s.units.filter((u) => u.side === 'CHN' && alive(u)).filter((u) => {
      const [sx, sy] = toScreen(view, drawnAt(u, look.alpha));
      return sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1;
    });
    const ground = inBox.filter((u) => u.arm !== 'air');
    look.selected = new Set((ground.length ? ground : inBox).map((u) => u.id).concat(e.shiftKey ? [...look.selected] : []));
    return;
  }
  if (d.kind === 'order') {
    if (e.shiftKey) look.selected.has(d.unit) ? look.selected.delete(d.unit) : look.selected.add(d.unit);
    else look.selected = new Set([d.unit]);
  } else if (d.kind === 'box' && !e.shiftKey) look.selected = new Set();
  look.laneHint = [...look.selected].some((id) => s.units[id].arm === 'fleet');
  margin();
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const [x, y] = pos(e), before = toWorld(view, x, y);
  view.k = Math.min(6, Math.max(0.35, view.k * Math.exp(-e.deltaY * 0.0015)));
  view.tx = x - before.x * view.k; view.ty = y - before.y * view.k;
}, { passive: false });

function order(x: number, y: number, queue: boolean) {
  if (!look.selected.size || s.over) return;
  const target = unitAt(s, view, x, y, look.alpha, false);
  const p = toWorld(view, x, y);
  const t = target >= 0 ? (s.units[target].visible ? s.units[target] : s.units[target].seen!) : p;
  command(s, [...look.selected], { x: t.x, y: t.y }, target, queue);
  margin();
}

addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  const pan = 80;
  if (e.code === 'Space') { e.preventDefault(); setSpeed(speed ? 0 : 1); }
  else if (e.key === '1') setSpeed(1);
  else if (e.key === '2') setSpeed(4);
  else if (e.key === '3') setSpeed(12);
  else if (e.key === 'Escape') { look.selected.clear(); closeRing(); }
  else if (e.key === 'ArrowLeft') view.tx += pan;
  else if (e.key === 'ArrowRight') view.tx -= pan;
  else if (e.key === 'ArrowUp') view.ty += pan;
  else if (e.key === 'ArrowDown') view.ty -= pan;
});

// ---- The flag and the demand ----------------------------------------------------------------------

const flag = $('flag'), ring = $('ring');
flag.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  flag.setPointerCapture(e.pointerId);
  const up = (ev: PointerEvent) => {
    flag.removeEventListener('pointerup', up);
    const r = canvas.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) return;
    const p = toWorld(view, x, y);
    if (G.owner[cellOf(p)] === 2) openRing(ev.clientX, ev.clientY);
  };
  flag.addEventListener('pointerup', up);
});

function openRing(x: number, y: number) {
  ring.innerHTML = '<small>China demands of Taiwan</small><button data-d="talks">Accept unification talks</button><button class="danger" data-d="surrender">Surrender</button>';
  ring.style.left = `${Math.min(x, innerWidth - 240)}px`; ring.style.top = `${y}px`;
  ring.classList.add('open');
  for (const b of ring.querySelectorAll<HTMLButtonElement>('button')) b.onclick = () => { setDemand(s, b.dataset.d as Demand); closeRing(); margin(); };
}
function closeRing() { ring.classList.remove('open'); }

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

function margin() {
  $('date').textContent = when(s.t, true);
  const h = s.headline;
  if (h !== lastBig) { lastBig = h; $('headline').innerHTML = h ? `<small>${when(h.t)}</small>${h.text}` : '<small>1 January 2025</small>Peace in the strait'; }
  const end = $('end');
  if (s.over && !end.classList.contains('open')) {
    end.innerHTML = `${s.over.text}<small>${when(s.t, true)}. ${fmt(s.nat.CHN.casualties)} Chinese and ${fmt(s.nat.TWN.casualties + s.nat.USA.casualties)} Taiwanese and American lost.</small>`;
    end.classList.add('open');
    setSpeed(0);
  }
  $('aim-text').innerHTML = s.demand
    ? `China demands Taiwan <b>${s.demand === 'talks' ? 'accept unification talks' : 'surrender'}</b>. Taiwan, as Beijing reads it:`
    : 'No demand yet. Drag the flag onto Taiwan to make one.';
  const tw = s.nat.TWN, cn = s.nat.CHN, parts = taiwanParts(s).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  const yieldAt = s.demand ? YIELD_AT[s.demand] : 0;
  $('twn').innerHTML = `<h3>Taiwan's will <span>about ${Math.round(tw.will / 5) * 5}${s.demand ? `, yields at ${yieldAt}` : ''}</span></h3>${gauge(tw.will, yieldAt, SIDE_INK.TWN)}`
    + `<ul class="parts">${parts.slice(0, 5).map((p) => `<li><span>${p.what}</span><span>${p.v > 0 ? '+' : ''}${Math.round(p.v)}</span></li>`).join('')}</ul>`;
  $('chn').innerHTML = `<h3>China's will <span>${Math.round(cn.will)}, stands down at 0</span></h3>${gauge(cn.will, 0, SIDE_INK.CHN)}`;
  const afloat = s.units.filter((u) => u.side === 'CHN' && alive(u)).reduce((a, u) => a + u.lift, 0);
  const back = s.liftBack.reduce((a, b) => a + b.men, 0);
  $('stocks').innerHTML = [
    ['Sealift free', `${fmt(s.liftPool)} of ${fmt(s.liftTotal)} troops`],
    ...(afloat ? [['Afloat', fmt(afloat)]] : []), ...(back ? [['Ships returning for', fmt(back)]] : []),
    ['China lost', fmt(s.nat.CHN.casualties)],
    ['Taiwan lost', fmt(s.nat.TWN.casualties)],
    ...(s.nat.USA.casualties > 0 ? [['US lost', fmt(s.nat.USA.casualties)]] : []),
    ["Taiwan's LNG", `${s.lng.toFixed(1)} of ${LNG_DAYS} days`],
  ].map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('');
  const sel = $('sel'), ids = [...look.selected].filter((id) => alive(s.units[id]));
  sel.hidden = !ids.length;
  if (ids.length === 1) {
    const u = s.units[ids[0]], o = u.orders[0];
    const doing = u.waitingLift ? 'waiting at the quay for sealift' : u.phase === 'embark' ? 'loading at the quay' : u.phase === 'afloat' ? 'crossing the strait' : u.phase === 'landing' ? 'coming ashore' : o ? `${o.verb === 'move' ? 'moving' : o.verb === 'land' ? 'heading to land' : o.verb === 'attack' ? 'attacking' : o.verb === 'blockade' ? 'heading to blockade' : o.verb === 'cover' ? 'flying to cover' : 'heading to patrol'}` : u.posture === 'blockade' ? 'blockading' : u.posture === 'patrol' ? 'patrolling' : u.arm === 'air' ? 'covering' : 'holding';
    sel.innerHTML = `<h4>${u.name}</h4><p>${fmt(menOf(u))} people${u.folded.length ? ` with ${u.folded.length} more ${u.folded.length === 1 ? 'unit' : 'units'} folded in` : ''}. ${doing[0].toUpperCase() + doing.slice(1)}${u.engaged ? ', in battle' : ''}. Supply ${Math.round(u.supply * 100)}%.</p>`;
  } else if (ids.length) {
    sel.innerHTML = `<h4>${ids.length} formations</h4><p>${fmt(ids.reduce((a, id) => a + menOf(s.units[id]), 0))} people. Right-click to send them together.</p>`;
  }
  $('chron').innerHTML = s.chronicle.slice(-7).reverse().map((l) => `<li class="${l.big ? 'big' : ''}"><time>${when(l.t)}</time>${l.text}</li>`).join('');
}

// ---- Hooks for scripted checks --------------------------------------------------------------------

declare global { interface Window { proto: unknown } }
window.proto = {
  s,
  view,
  cost: () => ({ frames: cost.frames, stepMs: cost.step / Math.max(1, cost.frames), drawMs: cost.draw / Math.max(1, cost.frames) }),
  resetCost: () => { cost.draw = 0; cost.step = 0; cost.frames = 0; },
  screen: (lon: number, lat: number) => toScreen(view, project(lon, lat)).map((v, i) => v + (i === 0 ? canvas.getBoundingClientRect().left : canvas.getBoundingClientRect().top)),
  unitScreen: (id: number) => { const u = s.units[id], r = canvas.getBoundingClientRect(), [x, y] = toScreen(view, drawnAt(u, look.alpha)); return [x + r.left, y + r.top]; },
  find: (part: string) => s.units.findIndex((u) => u.name.includes(part)),
  lonlat: (id: number) => unproject(s.units[id]),
  selected: () => [...look.selected],
  speed: (v: number) => setSpeed(v),
  run: (hours: number) => { for (let i = 0; i < hours / DT && !s.over; i++) step(s); margin(); },
  verbAt: (id: number, lon: number, lat: number) => verbAt(s, s.units[id], project(lon, lat), -1),
  centre: (lon: number, lat: number, k?: number) => { if (k) view.k = k; const p: Pt = project(lon, lat); view.tx = view.w / 2 - p.x * view.k; view.ty = view.h / 2 - p.y * view.k; },
  demand: (d: Demand) => setDemand(s, d),
  order: (ids: number[], lon: number, lat: number, queue = false) => command(s, ids, project(lon, lat), -1, queue),
};

margin();
requestAnimationFrame(frame);
