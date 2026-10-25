// Voices: what a few people in a district would say about their government and the war. Each line is
// the largest pull on that belief today (report.opinionLimit, the cause the why-chain starts from), put
// in a person's words with the number behind it. Nothing is invented: a district whose views are only
// drifting back to the polls says nothing, and the speaker is drawn from the district's own people.

import type { Sim } from '../engine/sim';
import { LIMIT, unpackLimit } from '../engine/reactions';
import { GOOD_DEFS } from '../engine/goods';
import { GOODS, KIND, SETTING, SETTINGS, cell, shareOf } from '../engine/world';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const count = (x: number) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)} million` : x >= 1e3 ? `${Math.round(x / 1e3)} thousand` : `${Math.round(x)}`);

/** One line on the government (b 0) or the war (b 1) from the cause behind today's biggest pull, or '' if nothing pulls. */
function said(sim: Sim, r: number, b: 0 | 1): string {
  const w = sim.world, g = w.geo, s = w.state, rep = sim.report(), h = g.homeOwner[r];
  const lim = unpackLimit(rep.opinionLimit[r * 2 + b]);
  const nation = g.owners[h]?.name ?? '';
  switch (lim.kind) {
    case LIMIT.hunger: return `We get ${pct(rep.foodMet[r])} of the food we need. ${b ? 'And they want us to cheer a war?' : 'Who is running this country?'}`;
    case LIMIT.price: {
      const k = lim.index % GOODS, rise = rep.price[lim.index] / g.goods.price0[k] - 1;
      return `${GOOD_DEFS[k].name} costs ${pct(rise)} more than last year. My wages have not moved.`;
    }
    case LIMIT.input: return `We get ${pct(rep.energyMet[r])} of the power and fuel we used to. The lights go out every evening.`;
    case LIMIT.idle: {
      const cap = s.amount[cell(r, KIND.capacity)], out = cap > 0 ? rep.output[r] / cap : 1;
      return `The works here run at ${pct(out)}. Half my shifts are gone.`;
    }
    case LIMIT.tax: return `They take ${pct(s.setting[h * SETTINGS + SETTING.taxRate])} of everything we make now.`;
    case LIMIT.relief: return 'The relief money keeps us going. At least they did that.';
    case LIMIT.crackdown: return 'The police broke up the march on our street. We stay home now, but we remember.';
    case LIMIT.debt: return 'They print money to pay their debts, and our savings melt.';
    case LIMIT.rally: return b ? `${nation} is at war. We stand together.` : `Whatever I thought of them before, we stand behind the government now.`;
    case LIMIT.casualties: return `${count(s.casualties[h])} of us killed or wounded so far. For what?`;
    case LIMIT.lost: return `Our own people live under enemy guns. ${b ? 'We have to get them back.' : 'The government let it happen.'}`;
    case LIMIT.won: return 'We are winning. We hold their land now.';
    case LIMIT.struck: return `They bombed ${g.regions[r].name}. It only makes us angrier.`;
    case LIMIT.occupied: return `${g.regions[g.capital[h]]?.name ?? 'The capital'} has fallen. How can they still call themselves a government?`;
    case LIMIT.opinion: return `Only ${pct(shareOf(s, r, KIND.war))} here still back this war, and the government owns it.`;
    default: return '';
  }
}

/** Who speaks: a person of the district's own people, picked the same way each month so a voice does not flicker. */
function speaker(sim: Sim, r: number, b: 0 | 1): string {
  const w = sim.world, g = w.geo, s = w.state;
  const young = s.amount[cell(r, KIND.young)], working = s.amount[cell(r, KIND.working)], old = s.amount[cell(r, KIND.old)];
  const all = young + working + old;
  const pick = ((Math.imul(r * 2654435761 + b * 40503 + Math.floor(s.day / 30) * 97, 1) >>> 0) % 1000) / 1000;
  const place = g.regions[r].name;
  if (pick < old / Math.max(all, 1)) return `a pensioner in ${place}`;
  const jobs = g.sites.filter((x) => x.region === r).map((x) => x.kind);
  const job = jobs.includes('port') ? 'a dock worker' : jobs.includes('refinery') ? 'a refinery worker' : jobs.includes('power') ? 'a power station worker'
    : g.regions[r].areaKm2 > 0 && all / g.regions[r].areaKm2 < 300 ? 'a farmer' : 'an office worker';
  return pick < (old + young * 0.4) / Math.max(all, 1) ? `a student in ${place}` : `${job} in ${place}`;
}

/** Up to two voices for a district of a nation the game models in depth, as panel markup; '' when its people's views are quiet. */
export function voicesHtml(sim: Sim, r: number): string {
  const g = sim.world.geo, h = g.homeOwner[r];
  if (h < 0 || g.owners[h].depth !== 'deep' || g.regions[r].kind !== 'land') return '';
  const lines = ([0, 1] as const).map((b) => ({ b, text: said(sim, r, b) })).filter((v, i, all) => v.text && all.findIndex((x) => x.text === v.text) === i);
  if (!lines.length) return '';
  return `<div class="section">Voices</div>${lines.map((v) => `<div class="voice"><q>${v.text}</q><span>${speaker(sim, r, v.b)}</span></div>`).join('')}`;
}
