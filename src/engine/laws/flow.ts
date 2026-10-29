import { importCut } from '../statecraft';
import { type Params } from '../rules';
import { GOOD, GOODS, KIND, cell, goodKind, peopleIn, seatHolder, type Geography, type State } from '../world';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import type { ArmySupply } from './supply';
import type { GoodsDay } from './shared';
import { regionShare, siteSize, slotOf, worstIn } from '../sites';
import { ENERGY } from '../goods';

/**
 * Goods move and are priced. Inside each connected supply network of a nation, each good flows
 * toward the regions with the fewest days of it. Each nation trades with the world market along its
 * open sea lanes: it buys what it does not make and what it needs to refill its stocks, and sells
 * what it makes beyond its use, at the world price; its other exports pay for its goods as they did
 * at the snapshot, as far as they still reach market. The rest of the world keeps the world market
 * supplied as far as the spare capacity of what it makes allows. A good's price in a network rises
 * as its days of stock fall below what the nation normally keeps, and with the world price as far
 * as it imports.
 */
export function flowLaws(g: Geography, s: State, P: Params, sup: ArmySupply, day: GoodsDay, report: DayReport, rx: Reactions) {
  const R = g.regions.length, O = g.owners.length, G = GOODS, gd = g.goods;
  const net = report.network;
  supplyNetworks(g, s, report, net);
  const need = day.need;
  for (let r = 0; r < R; r++) {
    need[r * G + GOOD.food] += sup.foodAt[r];
    need[r * G + GOOD.fuel] += sup.fuelAt[r];
  }

  // Each network's stock and need of each good; a region outside every network is its own.
  const totStock = day.netStock, totNeed = day.netNeed;
  const stockN = new Float64Array(O * G), needN = new Float64Array(O * G);
  for (let r = 0; r < R; r++) {
    const o = s.holder[r];
    if (o < 0 || g.regions[r].kind !== 'land') continue;
    const c = net[r] >= 0 ? net[r] : r;
    for (let k = 0; k < G; k++) {
      const x = s.amount[cell(r, goodKind(k))];
      totStock[c * G + k] += x;
      totNeed[c * G + k] += need[r * G + k];
      stockN[o * G + k] += x;
      needN[o * G + k] += need[r * G + k];
    }
  }
  const W = gd.world, wseat = W >= 0 ? seatHolder(g, W) : -1;
  for (let k = 0; k < G; k++) {
    const stock = wseat >= 0 ? s.amount[cell(wseat, goodKind(k))] : gd.worldStock[k];
    report.worldPrice[k] = gd.price0[k] * scarcity(P, gd.worldStock[k], stock);
  }
  // Priced once per network, at its root, then copied to every region in it.
  for (let pass = 0; pass < 2; pass++) {
    for (let r = 0; r < R; r++) {
      const o = s.holder[r];
      if (o < 0 || g.regions[r].kind !== 'land') continue;
      const c = net[r] >= 0 ? net[r] : r;
      if (pass === 1) {
        if (c !== r) for (let k = 0; k < G; k++) report.price[r * G + k] = report.price[c * G + k];
        continue;
      }
      if (c !== r) continue;
      const nation = gd.stockDays[o * G] > 0 ? o : g.homeOwner[r];
      for (let k = 0; k < G; k++) {
        const i = nation * G + k, dependence = gd.use0[i] > 0 ? Math.min(1, Math.max(0, gd.net0[i] / gd.use0[i])) : 0;
        const local = totNeed[c * G + k] > 0 ? scarcity(P, gd.stockDays[i] * totNeed[c * G + k], totStock[c * G + k]) : 1;
        report.price[r * G + k] = gd.price0[k] * local * (1 + dependence * (report.worldPrice[k] / gd.price0[k] - 1));
      }
    }
  }

  // Trade: each nation's want of each good, spread over its open lanes by where the good lands.
  // A lane carries no more than headroom times its normal share, less as it is contested, and gas
  // lands only as far as the LNG terminals at its end stand.
  const planned: number[] = [];
  const exportDraw = day.exportDraw;
  if (W >= 0) {
    const want = new Float64Array(O * G), openSum = new Float64Array(O * G);
    for (let o = 0; o < O; o++) {
      if (!g.books[o]) continue;
      for (let k = 0; k < G; k++) {
        const i = o * G + k;
        // It keeps at least the stocks its 2024 use called for, so a slump in use does not send its reserves abroad.
        want[i] = needN[i] - day.made[i] + (gd.stockDays[i] * Math.max(needN[i], gd.use0[i]) - stockN[i]) / P.restockDays;
      }
    }
    // A lane serves the nation holding its home port; gas lands as far as the port's terminals stand.
    // An LNG terminal built at a port adds what it can land a year to the gas the lanes into it carry.
    // A quarantine turns back the energy cargo bound for the nation it inspects, and lets the rest through.
    const passes = (l: number, k: number, want: number) => (ENERGY[k] && want > 0 ? 1 - report.laneInspected[l] : 1);
    const lanes = g.lanes, serves = new Int32Array(lanes.length).fill(-1), terminals = new Float64Array(lanes.length);
    const shares = gd.laneShare.slice(), landings = new Int32Array(g.regions.length);
    for (const lane of lanes) if (lane.purpose === 'import' && lane.via.length > 0) landings[lane.to]++;
    for (let l = 0; l < lanes.length; l++) {
      const lane = lanes[l], o = s.holder[lane.to];
      if (lane.purpose !== 'import' || o < 0 || !g.books[o] || g.homeOwner[lane.to] !== o) continue;
      serves[l] = o;
      terminals[l] = regionShare(g, s, lane.to, 'terminal');
      const built = slotOf(g, lane.to, 'terminal');
      if (built >= 0 && lane.via.length > 0 && gd.lane0[o * G + GOOD.gas] > 0) shares[l * G + GOOD.gas] += siteSize(g, s, g.sites[built]) / 365 / gd.lane0[o * G + GOOD.gas] / landings[lane.to];
      for (let k = 0; k < G; k++) {
        const share = shares[l * G + k];
        if (share > 0) openSum[o * G + k] += share * report.laneOpen[l] * (k === GOOD.gas ? terminals[l] : 1) * passes(l, k, want[o * G + k]);
      }
    }
    for (let l = 0; l < lanes.length; l++) {
      const o = serves[l];
      if (o < 0) continue;
      const lane = lanes[l], open = report.laneOpen[l];
      for (let k = 0; k < G; k++) {
        const i = o * G + k, share = shares[l * G + k];
        if (share <= 0 || openSum[i] <= 0 || want[i] === 0) continue;
        const passed = passes(l, k, want[i]), landing = k === GOOD.gas ? terminals[l] : 1, through = open * landing * passed;
        const dir = want[i] > 0 ? 1 : -1;
        const banned = dir > 0 ? importCut(g, s, o, k) : 0;
        const rate = through * Math.min((Math.abs(want[i]) * share) / openSum[i], gd.lane0[i] * share * P.laneHeadroom * through) * (dir < 0 ? 1 - report.marketsLost[o] : 1 - banned);
        if (!(rate > 0)) continue;
        const limit = banned > 0.001 ? packLimit(LIMIT.ban, i) : passed < 0.999 && passed <= Math.min(open, landing) ? packLimit(LIMIT.quarantine, l)
          : landing < Math.min(open, 0.999) ? packLimit(LIMIT.site, worstIn(g, s, lane.to, 'terminal'))
            : open < 0.999 ? packLimit(LIMIT.lane, l) : packLimit(LIMIT.stock, o);
        planned.push(l, k, dir, rate, limit);
        if (dir < 0) exportDraw[lane.to * G + k] += rate;
      }
    }
  }

  // One reaction per network and good, so that if rationing scales a draining region's share it
  // scales every region's matching inflow with it, and the network only ever moves what it has.
  // A region's share of the stock counts what it uses, what forces draw on it and what it ships abroad.
  const members: number[] = [];
  for (let r = 0; r < R; r++) if (net[r] >= 0) members.push(r);
  members.sort((a, b) => net[a] - net[b]);
  // The network totals of stock are those above; its scale adds what its ports ship abroad.
  const totScale = totNeed;
  for (let r = 0; r < R; r++) {
    if (net[r] < 0) continue;
    for (let k = 0; k < G; k++) totScale[net[r] * G + k] += exportDraw[r * G + k];
  }
  for (let k = 0; k < G; k++) {
    const kind = goodKind(k);
    let open = -1;
    for (const r of members) {
      const c = net[r];
      if (totScale[c * G + k] <= 0) continue;
      const delta = P.marketShare * ((totStock[c * G + k] / totScale[c * G + k]) * (need[r * G + k] + exportDraw[r * G + k]) - s.amount[cell(r, kind)]);
      // Below rounding of the network's stock a move is noise, and a lone region would only move its own rounding.
      if (Math.abs(delta) <= 1e-12 * totStock[c * G + k]) continue;
      if (open !== c) {
        rx.begin(LAW.market, R + s.holder[r], 1, packLimit(LIMIT.network, c));
        open = c;
      }
      rx.term(cell(r, kind), delta);
    }
  }
  if (W < 0) return;

  // The trade itself: goods between the port and the world market, money the other way at the world price.
  for (let j = 0; j < planned.length; j += 5) {
    const l = planned[j], k = planned[j + 1], dir = planned[j + 2], rate = planned[j + 3], limit = planned[j + 4];
    const to = g.lanes[l].to, o = s.holder[to], kind = goodKind(k), price = report.worldPrice[k];
    const i = rx.begin(dir > 0 ? LAW.import : LAW.export, to, rate, limit);
    rx.term(cell(to, kind), dir);
    rx.term(cell(wseat, kind), -dir);
    rx.term(cell(seatHolder(g, o), KIND.money), -dir * price);
    rx.term(cell(wseat, KIND.money), dir * price);
    day.trade.push(i, o * G + k, dir);
  }
  // The rest of the world supplies the box what it has come to expect the box to buy, and refills
  // the world market toward normal as far as its spare capacity allows.
  for (let k = 0; k < G; k++) {
    const room = gd.worldSpare[k];
    const refill = Math.max(-room, Math.min(room, (gd.worldStock[k] - s.amount[cell(wseat, goodKind(k))]) / P.worldRestockDays));
    const rate = s.worldTrade[k] + refill;
    if (Math.abs(rate) < 1e-9) continue;
    rx.begin(LAW.world, wseat, Math.abs(rate), Math.abs(refill) >= room * 0.999 && room > 0 ? packLimit(LIMIT.world, k) : packLimit(LIMIT.stock, W));
    rx.term(cell(wseat, goodKind(k)), rate > 0 ? 1 : -1);
  }
  // Other exports pay for the goods a nation imports as they did at the snapshot, as far as they
  // still reach market; a nation that earned a surplus on goods spends it abroad the same way.
  for (let o = 0; o < O; o++) {
    const bill = gd.bill0[o];
    if (!g.books[o] || bill === 0) continue;
    rx.begin(LAW.otherTrade, seatHolder(g, o), Math.abs(bill) * day.trend[o] * report.exportAccess[o], packLimit(LIMIT.exports, o));
    rx.term(cell(seatHolder(g, o), KIND.money), bill > 0 ? 1 : -1);
    rx.term(cell(wseat, KIND.money), bill > 0 ? -1 : 1);
  }
}

/** How far scarcity lifts a price: normal over now, to the elasticity, between the floor and the cap. */
export function scarcity(P: Params, normal: number, now: number): number {
  if (normal <= 0) return 1;
  const ratio = now > 0 ? normal / now : P.priceCap;
  return Math.max(P.priceFloor, Math.min(P.priceCap, ratio ** P.priceElasticity));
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
