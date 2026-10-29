import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { TALLY, forcesAt } from '../src/engine/formations';
import { distanceKm } from '../src/engine/laws/shared';
import { COMMIT } from '../src/engine/world';
import { sayWord } from '../src/engine/chronicle';
import { panelHtml } from '../src/ui/panel';
import { SCENARIOS } from '../tools/scenario';
import { raw, sites } from '../tools/data';
import type { Word } from '../src/engine/report';

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const ADVICE = /\b(should|consider|recommend|must|try)\b/i;

function china() {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const r = (name: string) => g.regions.find((x) => x.name === name)!.id;
  sim.player = o('CHN');
  return { sim, g, s, O, o, r };
}

describe('what nations say', () => {
  it('a warning toast and the panel name the gathering as the warner saw it, and suggest nothing', () => {
    const { sim, g, s, O, o, r } = china();
    const chn = o('CHN');
    sim.advance(1);
    const to = r('Quanzhou');
    const from = g.regions.filter((x) => s.holder[x.id] === chn && x.kind === 'land' && x.id !== to && forcesAt(sim.tally, O, x.id, chn, TALLY.troops) > 5000)
      .sort((a, b) => distanceKm(g, a.id, to) - distanceKm(g, b.id, to)).slice(0, 12);
    for (const x of from) sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: sim.pick(chn, x.id, 'army'), to } });
    for (const port of ['Qingdao', 'Ningbo', 'Zhanjiang']) sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: sim.pick(chn, r(port), 'fleet'), to } });
    const words: Word[] = [];
    for (let d = 0; d < 30; d++) words.push(...sim.advance(1)[0].words);
    const warning = words.find((x) => x.kind === 'footing' && x.owner === o('TWN') && x.toward === chn && x.footing === 2);
    expect(warning, 'Taiwan warns China').toBeDefined();
    const toast = sayWord(sim.world, sim.tally, warning!, chn);
    expect(toast).toMatch(/^Taiwan warns you: it has seen [\d.,]+[km]? troops( and [\d.,]+[km]? sailors on warships)? gather at \S+, across from its \S+, up from the [\d.,]+[km]? it usually sees there\.$/);
    const panel = text(panelHtml(sim, r('Taipei'), -1));
    expect(panel).toMatch(/Footing Taiwan has been (watchful|ready) toward you since \d+ \w+ 2025: it has seen .+ gather at /);
    expect(panel).not.toMatch(ADVICE);
    expect(toast).not.toMatch(ADVICE);
  }, 120_000);

  it('a nation entering a war against the player says why, and its panel says why it fights', () => {
    const { sim, g, s, O, o } = china();
    SCENARIOS['invade-taiwan'].setup(sim);
    const usa = o('USA'), chn = o('CHN');
    const words: Word[] = [];
    for (let d = 0; d < 20 && s.commit[usa * O + chn] !== COMMIT.full; d++) words.push(...sim.advance(1)[0].words);
    const entry = words.find((x) => x.kind === 'enter' && x.owner === usa);
    expect(entry, 'the United States enters with its reasons').toMatchObject({ kind: 'enter', toward: chn, level: COMMIT.full, joined: true });
    expect(sayWord(sim.world, sim.tally, entry!, chn)).toMatch(/^The United States enters the war against you: .*Taiwan.*\.$/);
    expect(sayWord(sim.world, sim.tally, entry!, o('TWN'))).toMatch(/^The United States enters the war beside you against China: .+\.$/);
    const home = g.regions.find((x) => x.kind === 'home' && s.holder[x.id] === usa)!;
    expect(text(panelHtml(sim, home.id, -1))).toMatch(/Footing The United States is at war with you, in full: .+\./);
  }, 120_000);

  it('a claimant that stands down says why, only to a player who could see it gather', () => {
    // Seed 11's press is deterred under QUARANTINE_ODDS (tools/crises.ts); seed 10's becomes a quarantine.
    const sim = createSim(raw, sites, { seed: 11 });
    const g = sim.world.geo, o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
    const chn = o('CHN'), twn = o('TWN');
    sim.player = twn;
    const quiet: Word = { kind: 'step', rung: 'press', to: 'floor', owner: chn, why: 'deterred', toward: twn, at: g.capital[twn], from: g.regions.find((x) => x.name === 'Quanzhou')!.id, days: 50, backers: [] };
    expect(sayWord(sim.world, sim.tally, quiet, twn), 'unseen, no toast').toBeNull();
    let down: Word | undefined;
    for (let d = 0; d < 210 && !down; d++) down = sim.advance(1)[0].words.find((x) => x.kind === 'step' && x.owner === chn);
    expect(down, 'China stands down in the seeded crisis').toMatchObject({ kind: 'step', rung: 'press', to: 'floor', toward: twn, why: 'deterred' });
    const toast = sayWord(sim.world, sim.tally, down!, twn);
    expect(toast).toMatch(/^China stands down its forces at \S+: the United States would fight (in full|with air strikes from its bases), so the sea and air near your land would not be its own\.$/);
    expect(toast).not.toMatch(ADVICE);
  }, 180_000);
});
