import { type Params } from '../rules';
import { KIND, cell, type Geography, type Kind, type State, peopleIn } from '../world';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { people } from './shared';
import type { ArmySupply } from './supply';
import { nationShares } from '../sites';

// A region's share of the network's stocks counts the forces drawing on it, so supplies flow to the front.
function foodScale(g: Geography, s: State, sup: ArmySupply, r: number, o: number) {
  return Math.max(1, people(s, r) + sup.foodAt[r]) * g.foodTargetDays[o];
}
function energyScale(g: Geography, s: State, sup: ArmySupply, r: number, o: number) {
  return Math.max(1e-6, s.amount[cell(r, KIND.capacity)] * g.energyPerDollar[o] + people(s, r) * g.energyPerPerson[o] + sup.fuelAt[r]) * g.energyTargetDays[o];
}

export function flowLaws(g: Geography, s: State, P: Params, sup: ArmySupply, report: DayReport, rx: Reactions) {
  const O = g.owners.length;
  // Within each connected supply network of a nation, food and energy flow toward the regions with
  // the fewest days of supply. A region cut off from the rest lives on what it holds.
  const net = report.network;
  supplyNetworks(g, s, report, net);
  const R = g.regions.length;
  const totStock = new Float64Array(R * 2), totScale = new Float64Array(R * 2);
  for (let r = 0; r < R; r++) {
    const c = net[r];
    if (c < 0) continue;
    const o = s.holder[r];
    totStock[c * 2] += s.amount[cell(r, KIND.food)];
    totScale[c * 2] += foodScale(g, s, sup, r, o);
    totStock[c * 2 + 1] += s.amount[cell(r, KIND.energy)];
    totScale[c * 2 + 1] += energyScale(g, s, sup, r, o);
  }
  // One reaction per network and good, so that if rationing scales a draining region's share it
  // scales every region's matching inflow with it, and the network only ever moves what it has.
  const members: number[] = [];
  for (let r = 0; r < R; r++) if (net[r] >= 0) members.push(r);
  members.sort((a, b) => net[a] - net[b]);
  for (const [k, j] of [[KIND.food, 0], [KIND.energy, 1]] as const) {
    let open = -1;
    for (const r of members) {
      const c = net[r], o = s.holder[r];
      const scale = j === 0 ? foodScale(g, s, sup, r, o) : energyScale(g, s, sup, r, o);
      const delta = P.marketShare * ((totStock[c * 2 + j] / totScale[c * 2 + j]) * scale - s.amount[cell(r, k)]);
      if (Math.abs(delta) < 1e-9) continue;
      if (open !== c) {
        rx.begin(LAW.market, R + o, 1, packLimit(LIMIT.network, c));
        open = c;
      }
      rx.term(cell(r, k), delta);
    }
  }
  // Imports: each nation buys what it does not make, plus enough to rebuild its stocks, and the
  // cargo lands at its ports along whichever sea lanes are open.
  const stockFood = new Float64Array(O), stockEnergy = new Float64Array(O), needFood = new Float64Array(O), needEnergy = new Float64Array(O), laneOpenSum = new Float64Array(O), laneCount = new Float64Array(O);
  for (let r = 0; r < g.regions.length; r++) {
    const o = s.holder[r];
    if (o < 0 || g.regions[r].kind !== 'land') continue;
    stockFood[o] += s.amount[cell(r, KIND.food)];
    stockEnergy[o] += s.amount[cell(r, KIND.energy)];
    // Today's needs, so imports grow with the economy instead of staying at the snapshot's.
    needFood[o] += people(s, r) + sup.foodAt[r];
    needEnergy[o] += s.amount[cell(r, KIND.capacity)] * g.energyPerDollar[o] + people(s, r) * g.energyPerPerson[o] + sup.fuelAt[r];
  }
  for (const lane of g.lanes) {
    if (lane.purpose !== 'import') continue;
    const o = s.holder[lane.to];
    if (o < 0) continue;
    laneOpenSum[o] += report.laneOpen[lane.id];
    laneCount[o]++;
  }
  // Imported crude reaches the economy only as far as the nation's refineries can refine it.
  const refined = new Float64Array(O), refineryWorst = new Int32Array(O);
  nationShares(g, s, 'refinery', refined, refineryWorst);
  for (const lane of g.lanes) {
    if (lane.purpose !== 'import') continue;
    const o = s.holder[lane.to];
    if (o < 0 || g.owners[o].depth !== 'deep' || laneCount[o] === 0) continue;
    const open = report.laneOpen[lane.id];
    const wanted = (k: Kind) => {
      const need = k === KIND.food ? needFood[o] : needEnergy[o];
      const home = k === KIND.food ? g.homeFood[o] : g.homeEnergy[o];
      const stock = k === KIND.food ? stockFood[o] : stockEnergy[o];
      const target = need * (k === KIND.food ? g.foodTargetDays[o] : g.energyTargetDays[o]);
      return Math.max(0, need - home + (target - stock) / P.restockDays);
    };
    const normal = (k: Kind) => Math.max(0, (k === KIND.food ? needFood[o] - g.homeFood[o] : needEnergy[o] - g.homeEnergy[o])) / laneCount[o];
    for (const k of [KIND.food, KIND.energy] as const) {
      const perLane = laneOpenSum[o] > 0 ? wanted(k) / laneOpenSum[o] : 0;
      // Shippers and their insurers shun a contested lane, so what it can carry shrinks with how open it is.
      const refining = k === KIND.energy ? 1 - P.oilShare * (1 - refined[o]) : 1;
      const rate = open * Math.min(perLane, normal(k) * P.laneHeadroom * open) * refining;
      if (rate <= 0) continue;
      const limit = refining < Math.min(open, 0.999) && refineryWorst[o] >= 0 ? packLimit(LIMIT.site, refineryWorst[o])
        : open < 0.999 ? packLimit(LIMIT.lane, lane.id) : packLimit(LIMIT.stock, o);
      rx.begin(LAW.import, lane.to, rate, limit);
      rx.term(cell(lane.to, k), 1);
      report.imports[o * 2 + (k === KIND.food ? 0 : 1)] += rate;
    }
  }
}

/**
 * Label each land region with its supply network: the regions of the same nation it can reach over
 * its own land and over coastal lanes that are mostly open. The label is the network's lowest region id.
 */
function supplyNetworks(g: Geography, s: State, report: DayReport, net: Int32Array) {
  const R = g.regions.length;
  const parent = new Int32Array(R);
  for (let r = 0; r < R; r++) parent[r] = r;
  const find = (x: number): number => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  const join = (a: number, b: number) => {
    const ra = find(a), rb = find(b);
    if (ra < rb) parent[rb] = ra; else if (rb < ra) parent[ra] = rb;
  };
  const supplied = (r: number) => g.regions[r].kind === 'land' && s.holder[r] >= 0 && peopleIn(s, r) > 0;
  for (const l of g.links) {
    if (l.kind === 'land' && supplied(l.a) && supplied(l.b) && s.holder[l.a] === s.holder[l.b]) join(l.a, l.b);
  }
  for (const lane of g.lanes) {
    if (lane.purpose === 'coastal' && report.laneOpen[lane.id] >= 0.5 && supplied(lane.from) && supplied(lane.to) &&
      s.holder[lane.from] === s.holder[lane.to]) join(lane.from, lane.to);
  }
  for (let r = 0; r < R; r++) net[r] = supplied(r) ? find(r) : -1;
}
