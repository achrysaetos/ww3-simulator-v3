// The real commands each nation's forces at home answer to: China's five theatre commands, Japan's
// regional armies, Korea's operations commands, Taiwan's corps and island defence commands, and the
// United States' forces stationed in Japan and Korea. Zoomed out, a nation's forces are drawn one
// mark per command instead of one per formation.

import type { Geography } from '../engine/world';
import { project } from './shapes';

interface CommandDef {
  name: string;
  /** Headquarters, lon and lat: where the command's mark sits. */
  hq: readonly [number, number];
  /** Provinces of the nation's own ground it holds; the rest of its ground goes to the nearest headquarters. */
  provinces?: readonly string[];
  /** For forces stationed abroad: the nations whose ground it holds. */
  lands?: readonly string[];
}

const COMMANDS: Readonly<Record<string, readonly CommandDef[]>> = {
  CHN: [
    { name: 'Eastern Theatre', hq: [118.78, 32.06], provinces: ['Jiangsu Province', 'Zhejiang Province', 'Shanghai Municipality', 'Fujian Province', 'Anhui Province', 'Jiangxi Province', 'Shengsixian', 'Daishanxian', 'Yuhuanxian', 'Dongshanxian'] },
    { name: 'Southern Theatre', hq: [113.26, 23.13], provinces: ['Guangzhou Province', 'Guangxi Zhuang Autonomous Region', 'Hainan Province', 'Hunan Province', 'Yunnan Province', 'Guizhou Province', 'Hong Kong Special Administrative Region', 'Macau Special Administrative Region', 'Wandingshi'] },
    { name: 'Western Theatre', hq: [104.07, 30.67], provinces: ['Sichuan Province', 'Chongqing Municipality', 'Tibet Autonomous Region', 'Xinjiang Uyghur Autonomous Region', 'Qinghai Province', 'Gansu Province', 'Ningxia Ningxia Hui Autonomous Region'] },
    { name: 'Northern Theatre', hq: [123.43, 41.8], provinces: ['Heilongjiang Province', 'Jilin Province', 'Liaoning Province', 'Inner Mongolia Autonomous Region', 'Shandong Province', 'Changhaixian'] },
    { name: 'Central Theatre', hq: [116.4, 39.9], provinces: ['Beijing Municipality', 'Tianjin Municipality', 'Hebei Province', 'Shanxi Province', 'Henan Province', 'Hubei Province', 'Shaanxi Province', 'Qinhuangdaoshi'] },
  ],
  JPN: [
    { name: 'Northern Army', hq: [141.35, 43.06], provinces: ['Hokkaido'] },
    { name: 'Northeastern Army', hq: [140.87, 38.27], provinces: ['Aomori', 'Iwate', 'Miyagi', 'Akita', 'Yamagata', 'Fukushima'] },
    { name: 'Eastern Army', hq: [139.59, 35.8], provinces: ['Ibaraki', 'Tochigi', 'Gunma', 'Saitama', 'Chiba', 'Tokyo', 'Kanagawa', 'Niigata', 'Nagano', 'Yamanashi', 'Shizuoka'] },
    { name: 'Middle Army', hq: [135.4, 34.78] },
    { name: 'Western Army', hq: [130.74, 32.8], provinces: ['Fukuoka Prefecture', 'Saga Prefecture', 'Nagasaki Prefecture', 'Kumamoto', 'Oita', 'Miyazaki Prefecture', 'Kagoshima Prefecture', 'Okinawa Prefecture'] },
  ],
  KOR: [
    { name: 'Ground Operations Command', hq: [127.18, 37.24], provinces: ['Seoul', 'Incheon', 'Yeonsu-gu', 'Gyeonggi', 'Gangwon'] },
    { name: 'Second Operations Command', hq: [128.6, 35.87], provinces: ['North Chungcheong', 'South Chungcheong', 'Daejeon', 'North Gyeongsang', 'South Gyeongsang', 'Daegu', 'Ulsan', 'Busan', 'Yeongdo-gu', 'North Jeolla', 'South Jeolla', 'Gwangju', 'Sinan-gun', 'Jeju'] },
  ],
  PRK: [{ name: "Korean People's Army", hq: [125.75, 39.03] }],
  TWN: [
    { name: '6th Army Corps', hq: [121.3, 24.99], provinces: ['Taipei', 'New Taipei', 'Keelung', 'Taoyuan', 'Hsinchu', 'Hsinchu County', 'Miaoli County', 'Yilan County'] },
    { name: '10th Army Corps', hq: [120.68, 24.15], provinces: ['Taichung', 'Changhua County', 'Nantou County', 'Yunlin County', 'Chiayi', 'Chiayi County'] },
    { name: '8th Army Corps', hq: [120.31, 22.63], provinces: ['Tainan', 'Kaohsiung', 'Pingtung County'] },
    { name: 'Hualien-Taitung Command', hq: [121.6, 23.98], provinces: ['Hualien County', 'Taitung County'] },
    { name: 'Kinmen Defense Command', hq: [118.32, 24.44], provinces: ['Kinmen', 'Wuqiu'] },
    { name: 'Matsu Defense Command', hq: [119.95, 26.16], provinces: ['Matsu Islands'] },
    { name: 'Penghu Defense Command', hq: [119.57, 23.57], provinces: ['Penghu'] },
  ],
  USA: [
    { name: 'US Forces Japan', hq: [139.35, 35.75], lands: ['JPN'] },
    { name: 'US Forces Korea', hq: [127.03, 36.96], lands: ['KOR'] },
  ],
  RUS: [{ name: 'Eastern Military District', hq: [135.07, 48.48] }],
};

export interface Commands {
  readonly owner: readonly number[];
  readonly name: readonly string[];
  /** Each headquarters in world units. */
  readonly hq: readonly (readonly [number, number])[];
  /**
   * Per owner x region: the command its forces there answer to, or -1 at sea and on ground that is
   * neither its own nor a land one of its commands holds, where they are drawn as formations.
   */
  readonly of: Int16Array;
  /** Per region: 1 for land behind the lines, touching neither the sea nor another nation's ground. */
  readonly inland: Uint8Array;
}

/** Every owner's commands, and which one each region's forces answer to. A nation with none listed gets one, under its own name. */
export function commandsFor(g: Geography): Commands {
  const R = g.regions.length, O = g.owners.length;
  const owner: number[] = [], name: string[] = [], hq: (readonly [number, number])[] = [], defs: CommandDef[] = [];
  for (const o of g.owners) {
    const first = g.regions.find((r) => g.homeOwner[r.id] === o.id);
    const list = COMMANDS[o.iso] ?? [{ name: o.name, hq: [first?.lon ?? 0, first?.lat ?? 0] as const }];
    for (const d of list) {
      owner.push(o.id);
      name.push(d.name);
      hq.push(project(...d.hq));
      defs.push(d);
    }
  }
  const of = new Int16Array(O * R).fill(-1);
  for (let o = 0; o < O; o++) {
    const mine = owner.flatMap((oc, c) => (oc === o ? [c] : []));
    for (const r of g.regions) {
      const home = g.homeOwner[r.id];
      if (r.kind !== 'land' || home < 0) continue;
      const iso = g.owners[home].iso;
      const here = home === o ? mine.filter((c) => !defs[c].lands) : mine.filter((c) => defs[c].lands?.includes(iso));
      if (!here.length) continue;
      const named = here.find((c) => defs[c].provinces?.includes(r.province));
      of[o * R + r.id] = named ?? here.reduce((a, b) => (dist(defs[a].hq, r) <= dist(defs[b].hq, r) ? a : b));
    }
  }
  const inland = new Uint8Array(R);
  for (const r of g.regions) {
    if (r.kind !== 'land') continue;
    let behind = true;
    for (let k = g.adjStart[r.id]; k < g.adjStart[r.id + 1]; k++) {
      const l = g.links[g.adjLink[k]], v = l.a === r.id ? l.b : l.a;
      if (g.regions[v].kind !== 'land' || g.homeOwner[v] !== g.homeOwner[r.id]) behind = false;
    }
    inland[r.id] = behind ? 1 : 0;
  }
  return { owner, name, hq, of, inland };
}

const dist = ([lon, lat]: readonly [number, number], r: { lon: number; lat: number }) => Math.hypot(lon - r.lon, lat - r.lat);
