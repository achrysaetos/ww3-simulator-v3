// What each nation's heavy equipment is: the main types in service in each kind, so a count of armour
// reads as the tanks a soldier would name. The engine fights with the kinds (kit.ts); the types are
// their faces, best first.

import { EQUIP, type EquipKind } from './world';

export interface Arsenal {
  readonly types: Readonly<Record<EquipKind, readonly string[]>>;
  readonly source: string;
}

const LISTS = 'sourced: the Wikipedia "list of equipment" page for each army, which cites IISS The Military Balance 2024';

export const ARSENAL: Readonly<Record<string, Arsenal>> = {
  CHN: { types: { [EQUIP.armour]: ['Type 99A', 'Type 96B', 'Type 15'], [EQUIP.artillery]: ['PCH-191', 'PLZ-05', 'PHL-03'], [EQUIP.airDefence]: ['HQ-9', 'HQ-16', 'HQ-17'] }, source: LISTS },
  TWN: { types: { [EQUIP.armour]: ['M1A2T Abrams', 'CM-11 Brave Tiger', 'M60A3'], [EQUIP.artillery]: ['M142 HIMARS', 'Thunderbolt-2000', 'M109A5'], [EQUIP.airDefence]: ['Patriot PAC-3', 'Sky Bow III', 'Antelope'] }, source: LISTS },
  JPN: { types: { [EQUIP.armour]: ['Type 10', 'Type 90', 'Type 16'], [EQUIP.artillery]: ['Type 19', 'Type 99', 'M270'], [EQUIP.airDefence]: ['Patriot PAC-3', 'Type 03 Chu-SAM', 'Type 11'] }, source: LISTS },
  KOR: { types: { [EQUIP.armour]: ['K2 Black Panther', 'K1A2', 'K1'], [EQUIP.artillery]: ['K9 Thunder', 'K239 Chunmoo', 'K55'], [EQUIP.airDefence]: ['Cheongung', 'Patriot PAC-3', 'K30 Biho'] }, source: LISTS },
  PRK: { types: { [EQUIP.armour]: ['Chonma-20', 'Pokpung-ho', 'Chonma-ho'], [EQUIP.artillery]: ['KN-25', 'M-1991', 'Koksan'], [EQUIP.airDefence]: ['Pon\'gae-5', 'S-200', 'S-125'] }, source: LISTS },
  USA: { types: { [EQUIP.armour]: ['M1A2 SEPv3 Abrams', 'M1A1 Abrams'], [EQUIP.artillery]: ['M142 HIMARS', 'M109A7 Paladin', 'M777'], [EQUIP.airDefence]: ['Patriot PAC-3', 'THAAD', 'Avenger'] }, source: LISTS },
  RUS: { types: { [EQUIP.armour]: ['T-90M', 'T-80BVM', 'T-72B3'], [EQUIP.artillery]: ['2S19 Msta-S', 'BM-30 Smerch', 'BM-21 Grad'], [EQUIP.airDefence]: ['S-400', 'Buk-M2', 'Pantsir-S1'] }, source: LISTS },
};

/** The main types in service of one kind, best first, or none where the nation's list is not kept. */
export const typesOf = (iso: string, e: EquipKind): readonly string[] => ARSENAL[iso]?.types[e] ?? [];
