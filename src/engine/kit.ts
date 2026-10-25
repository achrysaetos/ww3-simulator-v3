// Heavy equipment: what one system of each kind is worth in a fight, what it costs to make and to
// run, and how the ground changes it. Strength is counted in soldier-equivalents, the unit a soldier
// on open ground is worth, so a formation's strength is its troops plus its kit at these weights.
// Every value is labelled with its reasoning, like the rules in rules.ts.

import { EQUIP, EQUIP_KINDS, type EquipKind, type Label } from './world';

export interface KitFact {
  readonly value: number;
  readonly label: Label;
  readonly note: string;
}

export interface KitKind {
  /** Soldier-equivalents of fighting strength per system, attacking on open ground. */
  readonly firepower: KitFact;
  /** Multiplier while defending its own side's ground (troops use defenderBonus instead). */
  readonly defend: KitFact;
  /** Multiplier in high mountains (rugged 1); it scales linearly from 1 on a plain. */
  readonly mountains: KitFact;
  /** Power of the urban factor applied to it: 0 none, -1 a dense city cuts it as much as it helps defending infantry. */
  readonly urban: KitFact;
  /** 0 to 1: share of its formation's loss rate it escapes, behind armour or far from the line. */
  readonly protection: KitFact;
  /** Air force members' worth of defence against air strikes over its region (and half next door). */
  readonly airCover: KitFact;
  /** Barrels of fuel one system burns per day in combat. */
  readonly fuel: KitFact;
  /** US$ to make one system. */
  readonly cost: KitFact;
  /** Troops it takes to man one system; kit beyond what the troops can man does not fight. */
  readonly crew: KitFact;
  /** Systems per thousand troops an army aims for; factories make whichever kind is furthest short. */
  readonly perThousand: KitFact;
}

const k = (value: number, label: Label, note: string): KitFact => ({ value, label, note });

export const KIT: Readonly<Record<EquipKind, KitKind>> = {
  [EQUIP.armour]: {
    firepower: k(40, 'guess', 'a tank company of 14 tanks and some 60 crew counts like an infantry battalion of about 600 on open ground; the 90 or so tanks of an armoured brigade double the weight of its 4,000 troops'),
    defend: k(1, 'guess', 'armour is the arm of attack: it counterattacks well but gains little from digging in, while infantry defending its own ground fights at defenderBonus'),
    mountains: k(0.3, 'guess', 'tanks are tied to the few roads in mountains; in Korea 1950-53 and Afghanistan they served as gun posts, not shock'),
    urban: k(-1, 'guess', 'streets cut armour as much as they help infantry: Grozny 1995 cost Russia most of the tanks it sent in'),
    protection: k(0.6, 'guess', 'crews behind armour survive much of what kills infantry, so tanks are lost at well under the rate men are'),
    airCover: k(0, 'guess', 'tanks carry no means of stopping aircraft'),
    fuel: k(6.3, 'guess', 'about 1,000 litres (6.3 bbl) of fuel a day in combat, on top of what its crew counts for in fuelPerSoldier; an M1 Abrams burns over 4 litres a km and idles at some 40 litres an hour'),
    cost: k(7e6, 'guess', 'a modern main battle tank costs US$5-10M (a T-90 about 4.5M, an M1A2 SEPv3 or Leopard 2A7 over 10M)'),
    crew: k(4, 'guess', 'four crew in most Western tanks, three with an autoloader'),
    perThousand: k(5, 'guess', 'across a whole army, near what the US Army holds: some 2,500 tanks in service for about 450k active soldiers'),
  },
  [EQUIP.artillery]: {
    firepower: k(60, 'guess', 'artillery caused most of the casualties of both World Wars and of Ukraine since 2022; a battery of six guns with about 30 crew weighs like a battalion of 400'),
    defend: k(2, 'guess', 'a defender\'s guns fire on approaches surveyed in advance from dug-in positions; the 2023 Ukrainian counteroffensive stalled against artillery and mines'),
    mountains: k(0.8, 'guess', 'fewer firing positions and harder resupply, but plunging fire still finds its targets; artillery dominated Italy 1943-45'),
    urban: k(0, 'guess', 'guns rubble a city without gaining or losing much from it'),
    protection: k(0.4, 'guess', 'guns fire from behind the line, but counter-battery fire and drones find them'),
    airCover: k(0, 'guess', 'guns do not shoot down aircraft'),
    fuel: k(2.5, 'guess', 'about 400 litres (2.5 bbl) a day for a self-propelled howitzer moving between firing positions'),
    cost: k(4e6, 'guess', 'a self-propelled howitzer costs a few US$ million (a Caesar about 5M, an M109A7 a little more), towed guns much less'),
    crew: k(5, 'guess', 'four to six crew for a self-propelled howitzer'),
    perThousand: k(3, 'guess', 'an armoured brigade of about 4,000 fields 18 to 24 guns, and corps and army artillery adds to that'),
  },
  [EQUIP.airDefence]: {
    firepower: k(2, 'guess', 'crew-served weapons worth a few soldiers when turned on ground targets; their work is against aircraft'),
    defend: k(1, 'guess', 'no different defending or attacking against ground forces'),
    mountains: k(1, 'guess', 'radar shadow in valleys is offset by high sites; taken as neutral'),
    urban: k(0, 'guess', 'neutral in cities'),
    protection: k(0.5, 'guess', 'kept back from the line, but radars that switch on are found and struck'),
    airCover: k(500, 'guess', 'air forces have some 150 to 250 members per combat aircraft; one surface-to-air fire unit denies about what two or three fighters on patrol would'),
    fuel: k(3.8, 'guess', 'radars and generators run all day: about 600 litres (3.8 bbl) a day per fire unit'),
    cost: k(3e7, 'guess', 'one launcher vehicle or fire unit, as surface-to-air systems are counted: a Pantsir-S1 about US$15M, a NASAMS fire unit tens of millions, a Patriot battery near 1bn for some six launchers'),
    crew: k(4, 'guess', 'three to six crew for a launcher vehicle'),
    perThousand: k(0.5, 'guess', 'about one air defence system for every two to three thousand troops, as in the US Army'),
  },
};

export const EQUIP_LIST: readonly EquipKind[] = Array.from({ length: EQUIP_KINDS }, (_, e) => e as EquipKind);
