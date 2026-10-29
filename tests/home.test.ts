import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { raw, sites } from '../tools/data';
import { FORCE } from '../src/engine/world';
import { homeOf } from '../src/engine/formations';
import { people } from '../src/engine/laws/shared';
import { setForce } from '../tools/setup';

function world() {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state, R = g.regions.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const r = (name: string) => g.regions.find((x) => x.name === name)!.id;
  const mourned = (watcher: string, home: string) => s.mourned[o(watcher) * R + r(home)];
  return { sim, g, s, R, o, r, mourned };
}

describe('losses go home', () => {
  it('a beaten landing on Kinmen is mourned in Quanzhou, its defenders in Jinhu, each as its battle counted them', () => {
    const { sim, g, s, R, o, r, mourned } = world();
    const chn = o('CHN'), twn = o('TWN');
    sim.player = chn;
    setForce(sim, r('Jinhu'), twn, FORCE.troops, 30000);
    const landing = sim.pick(chn, r('Quanzhou'), 'landing');
    expect(landing.every((f) => homeOf(g, s.forms, f.slot) === r('Quanzhou')), 'the brigades that sail from Quanzhou are from Quanzhou').toBe(true);
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: landing, to: r('Jinhu') } }).ok).toBe(true);
    let chinaHit = 0;
    const battle = () => s.battles.find((b) => b.region === r('Jinhu'));
    for (let d = 0; d < 40 && !(battle() && battle()!.ended >= 0); d++) {
      sim.advance(1);
      chinaHit += sim.report().casualties[chn];
    }
    const b = battle()!;
    expect(b.ended, 'the landing was fought out').toBeGreaterThanOrEqual(0);
    const side = (x: number) => b.sides.indexOf(x);
    expect(b.lost[side(chn)], 'the landing lost thousands').toBeGreaterThan(1000);

    const homesOfChina = [...Array(R).keys()].filter((h) => g.homeOwner[h] === chn && s.mourned[chn * R + h] > 0).map((h) => g.regions[h].name);
    expect(homesOfChina, 'every Chinese loss is mourned in Quanzhou').toEqual(['Quanzhou']);
    expect(mourned('CHN', 'Quanzhou'), 'Quanzhou mourns every Chinese casualty of the war, the battle\'s and the strikes\' on the beach').toBeCloseTo(chinaHit, 6);
    expect(mourned('CHN', 'Quanzhou')).toBeGreaterThanOrEqual(b.lost[side(chn)]);

    const kdc = [...Array(s.forms.alive.length).keys()].filter((i) => s.forms.alive[i] && s.forms.owner[i] === twn && homeOf(g, s.forms, i) === r('Jinhu'));
    const kdcLost = kdc.reduce((a, i) => a + s.forms.lost[i], 0);
    expect(kdcLost, 'the defenders\' own count is the battle\'s').toBeCloseTo(b.lost[side(twn)], 6);
    expect(mourned('TWN', 'Jinhu'), 'Jinhu mourns what the battle cost its defenders').toBeCloseTo(b.lost[side(twn)], 6);
    expect(mourned('CHN', 'Jinhu'), 'China knows the losses of the enemy it fought').toBeCloseTo(b.lost[side(twn)], 6);
    expect(mourned('TWN', 'Quanzhou'), 'and Taiwan knows China\'s').toBeCloseTo(mourned('CHN', 'Quanzhou'), 6);

    expect(mourned('VNM', 'Quanzhou') + mourned('VNM', 'Jinhu'), 'a nation in neither camp knows nothing of them').toBe(0);
    expect(mourned('JPN', 'Quanzhou') + mourned('JPN', 'Jinhu'), 'nor does Japan, at peace with both').toBe(0);
  }, 120_000);

  it('people flee a fought district along its links, and none are lost on the way', () => {
    const { sim, g, s, o, r } = world();
    const chn = o('CHN'), twn = o('TWN'), at = r('Zhangzhou');
    sim.player = twn;
    expect(sim.order({ owner: twn, origin: 'will', act: { verb: 'fly', forms: sim.pick(twn, r('Taichung'), 'air'), to: r('Quanzhou') } }).ok).toBe(true);
    sim.advance(1);
    setForce(sim, at, twn, FORCE.troops, 20000);
    sim.advance(1);
    expect(sim.report().battles.some((b) => b.region === at), 'Taiwan\'s troops fight in Zhangzhou').toBe(true);
    const before = g.regions.map((x) => people(s, x.id));
    sim.advance(1);
    const out = sim.report().fled.filter((x) => x.from === at);
    expect(out.length, 'Zhangzhou\'s people walk to one neighbour').toBe(1);
    const { to, people: n } = out[0];
    const linked = g.links.some((l) => (l.a === at && l.b === to) || (l.b === at && l.a === to));
    expect(linked && g.regions[to].kind === 'land' && s.holder[to] === chn, 'along a link to land China holds').toBe(true);
    expect(n).toBeGreaterThan(0.005 * before[at]);
    const moved = (x: number) => people(s, x) - before[x];
    const walked = sim.report().fled.reduce((a, x) => a + (x.to === to ? x.people : x.from === to ? -x.people : 0), 0);
    expect(moved(to), 'the neighbour gains those who walked to it, less those who walked on').toBeCloseTo(walked, -2);
    expect(Math.abs(moved(at) + n), 'Zhangzhou loses those who left').toBeLessThan(0.01 * n);
  }, 120_000);
});
