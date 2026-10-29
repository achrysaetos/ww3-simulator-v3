import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { FORCE, SETTING, STANCE } from '../src/engine/world';
import { battlesHtml, handHtml, handOf, seasonOf } from '../src/ui/panel';
import { raw, sites } from '../tools/data';
import { setForce } from '../tools/setup';

function china() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const iso = (c: string) => g.owners.findIndex((o) => o.iso === c);
  const r = (name: string) => g.regions.find((x) => x.name === name)!.id;
  sim.player = iso('CHN');
  return { sim, g, s, O, chn: iso('CHN'), twn: iso('TWN'), r };
}

/** The treasury's change over the last day as the hand writes it, in dollars; 0 for steady. */
function treasuryChange(html: string): number {
  const row = /Treasury<\/span><span class="d">([^<]*)</.exec(html)![1];
  const m = /([+−])\$([\d.]+)(k|m|bn)? a day/.exec(row);
  return m ? Number(m[2]) * { k: 1e3, m: 1e6, bn: 1e9 }[m[3] as 'k' | 'm' | 'bn'] * (m[1] === '−' ? -1 : 1) : 0;
}

describe('the margin', () => {
  it('the clock strip names the next calm crossing window, and while it is open, when it closes', () => {
    expect(seasonOf(0, 'CHN').window).toBe('calm from 8 Apr');
    expect(seasonOf(100, 'CHN').window).toMatch(/^calm until \d+ (Apr|May)$/);
  });

  it('the hand gives the treasury\'s change over the last day, and a step of the military budget lowers it', () => {
    const { sim, chn } = china();
    expect(handHtml(sim, null)).not.toMatch(/a day|steady/);
    let before = handOf(sim);
    sim.advance(1);
    const base = treasuryChange(handHtml(sim, before));
    const budget = sim.world.state.setting[chn * 4 + SETTING.militaryBudget];
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'change', setting: SETTING.militaryBudget, value: budget * 3 } }).ok).toBe(true);
    before = handOf(sim);
    sim.advance(1);
    const raised = treasuryChange(handHtml(sim, before));
    expect(raised).toBeLessThan(base - 1e8);
    sim.advance(1);
    expect(handHtml(sim, before)).not.toMatch(/a day|steady/);
  }, 60_000);

  it('three battles make one card, for the largest or the one picked, and a line for each of the others', () => {
    const { sim, s, O, chn, twn, r } = china();
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
    setForce(sim, r('Jinhu'), chn, FORCE.troops, 60_000);
    setForce(sim, r('Nangan'), chn, FORCE.troops, 20_000);
    setForce(sim, r('Magong'), chn, FORCE.troops, 30_000);
    sim.advance(1);
    const html = battlesHtml(sim, -1);
    expect(html.match(/class="battle"/g)).toHaveLength(1);
    expect(html.match(/class="bline"/g)).toHaveLength(2);
    expect(/class="battle"[^]*?data-zoom="(\d+)"/.exec(html)![1]).toBe(String(r('Jinhu')));
    const magong = s.battles.find((b) => b.region === r('Magong') && b.ended < 0)!;
    const picked = battlesHtml(sim, magong.id);
    expect(/class="battle"[^]*?data-zoom="(\d+)"/.exec(picked)![1]).toBe(String(r('Magong')));
    expect(picked).toMatch(/data-pick="\d+"><b>Jinhu<\/b>/);
  }, 60_000);
});
