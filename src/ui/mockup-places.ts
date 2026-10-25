// Mockup data for the Taiwan Strait showcase. Every coordinate here is approximate, hand-placed for
// mockup, and stands in until the real places dataset lands. Populations are rough metro figures.

export type PlaceKind = 'city' | 'port' | 'power' | 'refinery' | 'airbase' | 'navalbase';

export interface Place {
  readonly name: string;
  readonly kind: PlaceKind;
  readonly lon: number;
  readonly lat: number;
  /** Metro people, cities only. */
  readonly pop?: number;
  /** One line on what the place is. */
  readonly note?: string;
}

// approximate, hand-placed for mockup
export const PLACES: readonly Place[] = [
  { name: 'Hangzhou', kind: 'city', lon: 120.16, lat: 30.27, pop: 12.2e6 },
  { name: 'Ningbo', kind: 'city', lon: 121.55, lat: 29.87, pop: 9.6e6 },
  { name: 'Jinhua', kind: 'city', lon: 119.65, lat: 29.08, pop: 7.1e6 },
  { name: 'Taizhou', kind: 'city', lon: 121.42, lat: 28.66, pop: 6.6e6 },
  { name: 'Wenzhou', kind: 'city', lon: 120.70, lat: 28.00, pop: 9.6e6 },
  { name: 'Lishui', kind: 'city', lon: 119.92, lat: 28.45, pop: 2.5e6 },
  { name: 'Ningde', kind: 'city', lon: 119.55, lat: 26.67, pop: 3.1e6 },
  { name: 'Nanping', kind: 'city', lon: 118.18, lat: 26.64, pop: 2.7e6 },
  { name: 'Fuzhou', kind: 'city', lon: 119.30, lat: 26.08, pop: 8.3e6 },
  { name: 'Sanming', kind: 'city', lon: 117.64, lat: 26.26, pop: 2.5e6 },
  { name: 'Putian', kind: 'city', lon: 119.01, lat: 25.45, pop: 3.2e6 },
  { name: 'Quanzhou', kind: 'city', lon: 118.68, lat: 24.87, pop: 8.8e6 },
  { name: 'Xiamen', kind: 'city', lon: 118.09, lat: 24.48, pop: 5.3e6 },
  { name: 'Zhangzhou', kind: 'city', lon: 117.65, lat: 24.51, pop: 5.1e6 },
  { name: 'Longyan', kind: 'city', lon: 117.02, lat: 25.08, pop: 2.7e6 },
  { name: 'Meizhou', kind: 'city', lon: 116.12, lat: 24.29, pop: 3.9e6 },
  { name: 'Shantou', kind: 'city', lon: 116.68, lat: 23.35, pop: 5.5e6 },
  { name: 'Jieyang', kind: 'city', lon: 116.37, lat: 23.55, pop: 5.6e6 },
  { name: 'Taipei', kind: 'city', lon: 121.56, lat: 25.04, pop: 7.0e6 },
  { name: 'Taoyuan', kind: 'city', lon: 121.30, lat: 24.99, pop: 2.3e6 },
  { name: 'Keelung', kind: 'city', lon: 121.74, lat: 25.13, pop: 0.36e6 },
  { name: 'Hsinchu', kind: 'city', lon: 120.97, lat: 24.80, pop: 1.0e6 },
  { name: 'Taichung', kind: 'city', lon: 120.68, lat: 24.15, pop: 2.8e6 },
  { name: 'Changhua', kind: 'city', lon: 120.54, lat: 24.08, pop: 1.2e6 },
  { name: 'Chiayi', kind: 'city', lon: 120.45, lat: 23.48, pop: 0.27e6 },
  { name: 'Tainan', kind: 'city', lon: 120.21, lat: 22.99, pop: 1.9e6 },
  { name: 'Kaohsiung', kind: 'city', lon: 120.31, lat: 22.63, pop: 2.7e6 },
  { name: 'Hualien', kind: 'city', lon: 121.60, lat: 23.98, pop: 0.32e6 },
  { name: 'Taitung', kind: 'city', lon: 121.15, lat: 22.76, pop: 0.21e6 },
  { name: 'Magong', kind: 'city', lon: 119.57, lat: 23.57, pop: 0.1e6 },
  { name: 'Kinmen', kind: 'city', lon: 118.32, lat: 24.44, pop: 0.14e6 },

  { name: 'Ningbo-Zhoushan Port', kind: 'port', lon: 121.88, lat: 29.93, note: 'The busiest cargo port on earth by tonnage.' },
  { name: 'Port of Xiamen', kind: 'port', lon: 118.04, lat: 24.42, note: 'Fujian\'s container hub, facing Kinmen across 10 km of water.' },
  { name: 'Fuzhou Port', kind: 'port', lon: 119.62, lat: 25.98, note: 'Container and bulk terminals at the mouth of the Min River.' },
  { name: 'Shantou Port', kind: 'port', lon: 116.74, lat: 23.33, note: 'Eastern Guangdong\'s main harbour.' },
  { name: 'Port of Kaohsiung', kind: 'port', lon: 120.28, lat: 22.59, note: 'Taiwan\'s largest port; most of its imported oil and gas lands here.' },
  { name: 'Port of Taichung', kind: 'port', lon: 120.51, lat: 24.29, note: 'Bulk coal and LNG for the power plants on the west coast.' },
  { name: 'Port of Keelung', kind: 'port', lon: 121.74, lat: 25.15, note: 'Taipei\'s historic harbour on the north coast.' },
  { name: 'Port of Taipei', kind: 'port', lon: 121.38, lat: 25.16, note: 'Newer container port at the Tamsui river mouth.' },

  { name: 'Ningde Nuclear', kind: 'power', lon: 120.28, lat: 27.04, note: 'Four reactors, about 4.4 GW.' },
  { name: 'Fuqing Nuclear', kind: 'power', lon: 119.45, lat: 25.45, note: 'Six reactors, about 6.7 GW.' },
  { name: 'Zhangzhou Nuclear', kind: 'power', lon: 117.55, lat: 23.80, note: 'New Hualong One reactors on the Gulei coast.' },
  { name: 'Sanmen Nuclear', kind: 'power', lon: 121.65, lat: 29.10, note: 'Two AP1000 reactors.' },
  { name: 'Taichung Power Plant', kind: 'power', lon: 120.48, lat: 24.21, note: 'Coal and gas, about 5.5 GW; one of the largest plants in the world.' },
  { name: 'Hsinta Power Plant', kind: 'power', lon: 120.20, lat: 22.85, note: 'Coal and gas for the south.' },
  { name: 'Datan Power Plant', kind: 'power', lon: 121.04, lat: 25.03, note: 'Taiwan\'s largest gas-fired plant.' },

  { name: 'Gulei Petrochemical', kind: 'refinery', lon: 117.62, lat: 23.74, note: 'Refining and petrochemicals on the Zhangzhou coast.' },
  { name: 'Quanzhou Refinery', kind: 'refinery', lon: 118.90, lat: 25.17, note: 'Sinopec refinery at Quangang.' },
  { name: 'Zhenhai Refinery', kind: 'refinery', lon: 121.70, lat: 29.97, note: 'One of China\'s largest refineries.' },
  { name: 'Mailiao Complex', kind: 'refinery', lon: 120.18, lat: 23.79, note: 'Formosa Plastics\' refinery and power complex.' },
  { name: 'Talin Refinery', kind: 'refinery', lon: 120.34, lat: 22.53, note: 'CPC\'s refinery on Kaohsiung harbour.' },

  { name: 'Longtian Air Base', kind: 'airbase', lon: 119.47, lat: 25.62, note: 'PLA air base on the Fuqing coast, the closest to Taipei.' },
  { name: 'Huian Air Base', kind: 'airbase', lon: 118.79, lat: 25.03 },
  { name: 'Zhangzhou Air Base', kind: 'airbase', lon: 117.72, lat: 24.56 },
  { name: 'Shuimen Air Base', kind: 'airbase', lon: 119.95, lat: 27.02, note: 'Drone and fighter base on the northern Fujian coast.' },
  { name: 'Ching Chuan Kang', kind: 'airbase', lon: 120.62, lat: 24.26, note: 'Taiwan\'s largest air base.' },
  { name: 'Chiayi Air Base', kind: 'airbase', lon: 120.39, lat: 23.46 },
  { name: 'Hualien Air Base', kind: 'airbase', lon: 121.62, lat: 24.02, note: 'Fighters sheltered in hardened mountain caverns.' },
  { name: 'Tainan Air Base', kind: 'airbase', lon: 120.21, lat: 22.95 },

  { name: 'Zuoying Naval Base', kind: 'navalbase', lon: 120.27, lat: 22.70, note: 'Headquarters of the ROC Navy fleet.' },
  { name: 'Suao Naval Base', kind: 'navalbase', lon: 121.86, lat: 24.59, note: 'East-coast base, sheltered from the strait.' },
  { name: 'Zhoushan Naval Base', kind: 'navalbase', lon: 122.10, lat: 30.00, note: 'East Sea Fleet anchorage.' },
  { name: 'Sansha Bay', kind: 'navalbase', lon: 119.80, lat: 26.62, note: 'Deep sheltered bay used by the East Sea Fleet.' },
];

// approximate, hand-placed for mockup: main high-speed rail corridors.
export const RAIL: readonly (readonly [number, number])[][] = [
  [[121.52, 25.05], [121.21, 25.01], [121.04, 24.81], [120.83, 24.61], [120.62, 24.11], [120.57, 23.87], [120.42, 23.74], [120.32, 23.46], [120.29, 22.92], [120.31, 22.69]],
  [[120.21, 30.29], [120.58, 30.00], [121.55, 29.87], [121.37, 28.66], [120.65, 28.00], [120.10, 27.30], [119.53, 26.66], [119.30, 26.08], [119.00, 25.45], [118.60, 24.92], [118.10, 24.60], [117.65, 24.51], [117.10, 23.95], [116.60, 23.60], [116.10, 23.35]],
  [[119.30, 26.08], [118.17, 26.64], [118.03, 27.75], [117.97, 28.45]],
  [[117.65, 24.51], [117.02, 25.08], [116.40, 25.60], [115.90, 25.85]],
  [[120.21, 30.29], [119.65, 29.08], [118.87, 28.97], [117.97, 28.45]],
];

/** A decorative shipping lane, tagged with the nation whose ports it serves so blockades thin it. */
export interface ShipLane {
  readonly serves: 'TWN' | 'CHN';
  readonly ships: number;
  readonly path: readonly (readonly [number, number])[];
}

// approximate, hand-placed for mockup
export const SHIP_LANES: readonly ShipLane[] = [
  { serves: 'CHN', ships: 9, path: [[123.0, 30.6], [122.3, 29.2], [121.2, 27.2], [120.4, 25.8], [119.8, 24.4], [119.0, 23.0], [117.5, 21.9], [115.4, 21.0]] },
  { serves: 'TWN', ships: 5, path: [[124.0, 26.8], [122.6, 24.8], [122.0, 22.6], [121.3, 20.8]] },
  { serves: 'CHN', ships: 4, path: [[118.04, 24.38], [118.7, 23.9], [119.8, 24.4]] },
  { serves: 'TWN', ships: 5, path: [[120.22, 22.52], [119.9, 21.6], [120.6, 20.5]] },
  { serves: 'CHN', ships: 4, path: [[121.95, 29.9], [123.0, 30.2], [124.5, 30.6]] },
  { serves: 'TWN', ships: 3, path: [[121.76, 25.22], [122.4, 25.6], [124.0, 26.8]] },
  { serves: 'TWN', ships: 3, path: [[120.46, 24.30], [119.9, 24.55], [119.8, 24.4]] },
  { serves: 'CHN', ships: 3, path: [[119.65, 25.95], [120.2, 25.75], [120.4, 25.8]] },
];
