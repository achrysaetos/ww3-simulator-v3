// The weather at sea through the year: what share of a calm day's beach landings and sea lift a sea
// zone allows on a given date. Each sea belongs to one climate, a month-by-month table interpolated
// between month centres, so the season turns gradually rather than on the first of the month.
// Every table is labelled with its reasoning, like the rules in rules.ts.

import type { Geography, Label } from './world';

export type Weather = 'calm' | 'monsoon' | 'typhoon' | 'plum';

/** A month: the share of a calm day's landings and lift that get through, and the weather that sets it. */
type Month = readonly [share: number, weather: Weather];

interface Climate {
  readonly label: Label;
  readonly note: string;
  readonly months: readonly Month[];
}

const CLIMATES = {
  strait: {
    label: 'guess',
    note: 'recalled, not fetched: Ian Easton, The Chinese Invasion Threat (2017), gives two crossing windows, roughly April and October; the northeast monsoon blows from October to March, funnelled by the strait into strong winds and seas often above 2 m; typhoons come from July to September; the plum rains of May and June bring fog and low cloud. CSIS\'s 2023 wargame report likewise treats the strait\'s weather as limiting when an invasion can sail. Shares are guesses at the days a landing fleet could work',
    months: [[0.3, 'monsoon'], [0.35, 'monsoon'], [0.55, 'monsoon'], [0.95, 'calm'], [0.8, 'plum'], [0.7, 'plum'], [0.6, 'typhoon'], [0.5, 'typhoon'], [0.55, 'typhoon'], [0.9, 'calm'], [0.45, 'monsoon'], [0.3, 'monsoon']],
  },
  north: {
    label: 'guess',
    note: 'recalled, not fetched: the winter northwest monsoon raises heavy seas in the Yellow Sea and the Sea of Japan from December to February; the changma rains and Yellow Sea fogs come in late June and July; typhoons reach Korea and Japan mostly in August and September; Inchon (15 September 1950) and Wonsan (October 1950) were landed in the autumn calm',
    months: [[0.45, 'monsoon'], [0.5, 'monsoon'], [0.7, 'monsoon'], [0.9, 'calm'], [0.95, 'calm'], [0.8, 'plum'], [0.7, 'plum'], [0.7, 'typhoon'], [0.8, 'typhoon'], [0.95, 'calm'], [0.7, 'monsoon'], [0.5, 'monsoon']],
  },
  south: {
    label: 'guess',
    note: 'recalled, not fetched: the South China Sea has a moderate northeast monsoon from November to February and the southwest monsoon with typhoons from June to October; April and May are the calmest months',
    months: [[0.7, 'monsoon'], [0.75, 'monsoon'], [0.85, 'calm'], [1, 'calm'], [0.95, 'calm'], [0.8, 'typhoon'], [0.7, 'typhoon'], [0.65, 'typhoon'], [0.65, 'typhoon'], [0.7, 'typhoon'], [0.7, 'monsoon'], [0.7, 'monsoon']],
  },
} as const satisfies Record<string, Climate>;

type ClimateName = keyof typeof CLIMATES;

/** Named seas, first match wins; anything else is the open ocean, its climate by latitude. */
const SEAS: readonly { name: string; climate: ClimateName; lat: readonly [number, number]; lon: readonly [number, number] }[] = [
  { name: 'the Taiwan Strait', climate: 'strait', lat: [22, 26.6], lon: [116.5, 121] },
  { name: 'the waters around Taiwan', climate: 'strait', lat: [21.4, 27], lon: [116.5, 124] },
  { name: 'the Yellow Sea', climate: 'north', lat: [33.6, 41.5], lon: [117, 126.6] },
  { name: 'the Korea Strait', climate: 'north', lat: [33, 36], lon: [126.6, 130.6] },
  { name: 'the Sea of Japan', climate: 'north', lat: [34, 47], lon: [127.5, 141] },
  { name: 'the East China Sea', climate: 'north', lat: [27, 33.6], lon: [117, 131] },
  { name: 'the South China Sea', climate: 'south', lat: [0, 21.4], lon: [99, 121] },
];

/** What sets the sea state, as a phrase that can follow "in the Taiwan Strait,". */
export const WEATHER_TEXT: Readonly<Record<Weather, string>> = {
  calm: 'the swell of the calm season',
  monsoon: 'heavy seas from the winter monsoon',
  typhoon: 'typhoon season',
  plum: 'the early-summer rains and fog',
};

/** A few quiet words for the date bar: a crossing window, or what closes it. */
export function seasonWord(st: SeaState): string {
  if (st.share >= 0.85) return 'crossing window';
  return st.weather === 'monsoon' ? 'heavy seas' : st.weather === 'typhoon' ? 'typhoon season' : st.weather === 'plum' ? 'summer rains' : 'rough seas';
}

export interface SeaState {
  /** Share of a calm day's beach landings and sea lift that get through. */
  readonly share: number;
  readonly weather: Weather;
  readonly sea: string;
  readonly climate: Climate;
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Months since 1 January of the current year at the middle of game day `day` (day 0 is 1 January 2025). */
export function monthOf(day: number): number {
  let d = day, y = 2025;
  while (d >= (leap(y) ? 366 : 365)) d -= leap(y++) ? 366 : 365;
  for (let m = 0; m < 12; m++) {
    const len = MONTH_DAYS[m] + (m === 1 && leap(y) ? 1 : 0);
    if (d < len) return m + (d + 0.5) / len;
    d -= len;
  }
  return 11.99;
}

/** The weather at sea at a point on a game day. */
export function seaState(lat: number, lon: number, day: number): SeaState {
  const named = SEAS.find((x) => lat >= x.lat[0] && lat < x.lat[1] && lon >= x.lon[0] && lon < x.lon[1]);
  const climate: Climate = CLIMATES[named?.climate ?? (lat < 21.4 ? 'south' : lat < 27 ? 'strait' : 'north')];
  const t = monthOf(day) - 0.5, i = Math.floor(t), w = t - i;
  const a = climate.months[(i + 12) % 12], b = climate.months[(i + 13) % 12];
  return { share: a[0] + (b[0] - a[0]) * w, weather: w < 0.5 ? a[1] : b[1], sea: named?.name ?? 'the open ocean', climate };
}

export const seaStateIn = (g: Geography, r: number, day: number) => seaState(g.regions[r].lat, g.regions[r].lon, day);
