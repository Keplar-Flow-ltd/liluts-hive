/**
 * HIVE — Board Catalog (liluts universe, 40 spaces, classic layout)
 * Spec: Design Document §3.1–3.2, Table 2. Typed fixture; the production
 * `spaces` table is seeded from this same data.
 *
 * liluts reskin: original identity, trademark-safe. Every price, rent
 * ladder, house cost, id and card effect is identical to the classic
 * fixture — only names, groups and flavor text change. Group colors are
 * drawn from the liluts Honeycomb Dark v2 design tokens:
 *   maroon  #A21942 (SDG 8)   · cyan   #2CC7F4 (Cyan 5)
 *   red     #E5243B (SDG 1)   · orange #FD6925 (SDG 9)
 *   amber   #F59E0B (the liluts seed)
 *   steel   #9DB9EB (Blue 2)  · emerald #33C481 (Green 5)
 *   keplar  #194AFF (Keplar Flow logo blue)
 */

export type Group =
  | 'maroon' | 'cyan' | 'red' | 'orange'
  | 'amber' | 'steel' | 'emerald' | 'keplar';

export type SpaceType =
  | 'go' | 'street' | 'railroad' | 'utility'
  | 'chance' | 'chest' | 'tax' | 'jail' | 'freeParking' | 'goToJail';

export interface StreetData {
  id: number;
  type: 'street';
  name: string;
  group: Group;
  price: number;
  /** rent ladder: [base, 1 house, 2 houses, 3 houses, 4 houses, hotel] */
  rents: [number, number, number, number, number, number];
  houseCost: number;
}

export interface RailroadData {
  id: number;
  type: 'railroad';
  name: string;
  price: number;
  /** $25 / $50 / $100 / $200 by count owned */
}

export interface UtilityData {
  id: number;
  type: 'utility';
  name: string;
  price: number;
  /** 4x dice (one owned) / 10x dice (both owned) */
}

export interface SimpleSpaceData {
  id: number;
  type: 'go' | 'chance' | 'chest' | 'tax' | 'jail' | 'freeParking' | 'goToJail';
  name: string;
  /** tax amount for tax spaces */
  amount?: number;
}

export type SpaceData = StreetData | RailroadData | UtilityData | SimpleSpaceData;

export const BOARD: SpaceData[] = [
  { id: 0,  type: 'go',          name: 'LAUNCH' },
  { id: 1,  type: 'street',      name: 'Waxwing Row',          group: 'maroon',  price: 60,  rents: [2, 10, 30, 90, 250, 450],    houseCost: 50 },
  { id: 2,  type: 'chest',       name: 'Hive Chest' },
  { id: 3,  type: 'street',      name: 'Hollow Comb',          group: 'maroon',  price: 60,  rents: [4, 20, 60, 180, 500, 700],   houseCost: 50 },
  { id: 4,  type: 'tax',         name: 'Nectar Tax',           amount: 200 },
  { id: 5,  type: 'railroad',    name: 'Hex Line',             price: 200 },
  { id: 6,  type: 'street',      name: 'Pollen Path',          group: 'cyan',    price: 100, rents: [6, 30, 90, 270, 400, 550],    houseCost: 50 },
  { id: 7,  type: 'chance',      name: 'Wander' },
  { id: 8,  type: 'street',      name: 'Nectar Lane',          group: 'cyan',    price: 100, rents: [6, 30, 90, 270, 400, 550],    houseCost: 50 },
  { id: 9,  type: 'street',      name: 'Hexagon Alley',        group: 'cyan',    price: 120, rents: [8, 40, 100, 300, 450, 600],  houseCost: 50 },
  { id: 10, type: 'jail',        name: 'Jail / Just Visiting' },
  { id: 11, type: 'street',      name: 'Foxglove Court',       group: 'red',     price: 140, rents: [10, 50, 150, 450, 625, 750], houseCost: 100 },
  { id: 12, type: 'utility',     name: 'Hive Power Co.',       price: 150 },
  { id: 13, type: 'street',      name: 'Meadowlark Drive',     group: 'red',     price: 140, rents: [10, 50, 150, 450, 625, 750], houseCost: 100 },
  { id: 14, type: 'street',      name: 'Clover Junction',      group: 'red',     price: 160, rents: [12, 60, 180, 500, 700, 900], houseCost: 100 },
  { id: 15, type: 'railroad',    name: 'Honey Line',           price: 200 },
  { id: 16, type: 'street',      name: 'Beacon Rise',          group: 'orange',  price: 180, rents: [14, 70, 200, 550, 750, 950], houseCost: 100 },
  { id: 17, type: 'chest',       name: 'Hive Chest' },
  { id: 18, type: 'street',      name: 'Signal Street',        group: 'orange',  price: 180, rents: [14, 70, 200, 550, 750, 950], houseCost: 100 },
  { id: 19, type: 'street',      name: 'Lantern Avenue',       group: 'orange',  price: 200, rents: [16, 80, 220, 600, 800, 1000], houseCost: 100 },
  { id: 20, type: 'freeParking', name: 'Free Perch' },
  { id: 21, type: 'street',      name: 'Goldenrod Way',        group: 'amber',   price: 220, rents: [18, 90, 250, 700, 875, 1050], houseCost: 150 },
  { id: 22, type: 'chance',      name: 'Wander' },
  { id: 23, type: 'street',      name: 'Honeyglow Terrace',    group: 'amber',   price: 220, rents: [18, 90, 250, 700, 875, 1050], houseCost: 150 },
  { id: 24, type: 'street',      name: 'Sunstone Boulevard',   group: 'amber',   price: 240, rents: [20, 100, 300, 750, 925, 1100], houseCost: 150 },
  { id: 25, type: 'railroad',    name: 'Comb Line',            price: 200 },
  { id: 26, type: 'street',      name: 'Circuit Walk',         group: 'steel',   price: 260, rents: [22, 110, 330, 800, 975, 1150], houseCost: 150 },
  { id: 27, type: 'street',      name: 'Photon Place',         group: 'steel',   price: 260, rents: [22, 110, 330, 800, 975, 1150], houseCost: 150 },
  { id: 28, type: 'utility',     name: 'Flow Waterworks',      price: 150 },
  { id: 29, type: 'street',      name: 'Prism Quay',           group: 'steel',   price: 280, rents: [24, 120, 360, 850, 1025, 1200], houseCost: 150 },
  { id: 30, type: 'goToJail',    name: 'Go To Jail' },
  { id: 31, type: 'street',      name: 'Keplar Gardens',       group: 'emerald', price: 300, rents: [26, 130, 390, 900, 1100, 1275], houseCost: 200 },
  { id: 32, type: 'street',      name: 'Emerald Commons',      group: 'emerald', price: 300, rents: [26, 130, 390, 900, 1100, 1275], houseCost: 200 },
  { id: 33, type: 'chest',       name: 'Hive Chest' },
  { id: 34, type: 'street',      name: 'Flow Parkway',         group: 'emerald', price: 320, rents: [28, 150, 450, 1000, 1200, 1400], houseCost: 200 },
  { id: 35, type: 'railroad',    name: 'Swarm Line',           price: 200 },
  { id: 36, type: 'chance',      name: 'Wander' },
  { id: 37, type: 'street',      name: 'Keplar Boulevard',     group: 'keplar',  price: 350, rents: [35, 175, 500, 1100, 1300, 1500], houseCost: 200 },
  { id: 38, type: 'tax',         name: 'Royal Jelly Tax',      amount: 100 },
  { id: 39, type: 'street',      name: 'The Grand Hexagon',    group: 'keplar',  price: 400, rents: [50, 200, 600, 1400, 1700, 2000], houseCost: 200 },
];

export const GROUPS: Record<Group, number[]> = (() => {
  const map = {} as Record<Group, number[]>;
  for (const s of BOARD) {
    if (s.type === 'street') {
      (map[s.group] ??= []).push(s.id);
    }
  }
  return map;
})();

export const RAILROAD_IDS = BOARD.filter((s) => s.type === 'railroad').map((s) => s.id);
export const UTILITY_IDS = BOARD.filter((s) => s.type === 'utility').map((s) => s.id);

/** Railroads owned by a player -> rent (25/50/100/200 ladder). */
export function railroadRent(countOwned: number): number {
  return [25, 50, 100, 200][Math.max(0, countOwned - 1)] ?? 0;
}

/** Utilities owned -> multiplier (4x / 10x dice roll). */
export function utilityMultiplier(countOwned: number): number {
  return countOwned >= 2 ? 10 : 4;
}

// ---------------------------------------------------------------------------
// Card decks — 16-card decks (spec §3.2), shuffled server-side.
// Wander = the drone that strays off the flight path (chance).
// Hive Chest = the shared honey pot (community chest).
// Effects are identical to the classic fixture; only the flavor text moves.
// ---------------------------------------------------------------------------

export type CardEffect =
  | { kind: 'advanceTo'; spaceId: number; collectGo?: boolean }
  | { kind: 'nearestUtility' }
  | { kind: 'nearestRailroad' }          // pay double rent if owned
  | { kind: 'goBack'; spaces: number }
  | { kind: 'goToJail' }
  | { kind: 'money'; amount: number }    // + collect / - pay
  | { kind: 'collectFromEach'; amount: number }
  | { kind: 'payEach'; amount: number }
  | { kind: 'repairs'; perHouse: number; perHotel: number }
  | { kind: 'goojf' };

export interface Card {
  id: string;
  deck: 'chance' | 'chest';
  text: string;
  effect: CardEffect;
}

export const CHANCE_CARDS: Card[] = [
  { id: 'ch01', deck: 'chance', text: 'Catch the thermal back to LAUNCH. (Collect $200)',      effect: { kind: 'advanceTo', spaceId: 0, collectGo: true } },
  { id: 'ch02', deck: 'chance', text: 'Follow the pheromone trail to Sunstone Boulevard.',     effect: { kind: 'advanceTo', spaceId: 24, collectGo: true } },
  { id: 'ch03', deck: 'chance', text: 'A tailwind sweeps you to Foxglove Court.',              effect: { kind: 'advanceTo', spaceId: 11, collectGo: true } },
  { id: 'ch04', deck: 'chance', text: 'Blown off course. Fly to the nearest Utility.',         effect: { kind: 'nearestUtility' } },
  { id: 'ch05', deck: 'chance', text: 'Track the waggle dance to the nearest Line.',           effect: { kind: 'nearestRailroad' } },
  { id: 'ch06', deck: 'chance', text: 'Track the waggle dance to the nearest Line.',           effect: { kind: 'nearestRailroad' } },
  { id: 'ch07', deck: 'chance', text: 'The Queen grants you a dividend of $50.',               effect: { kind: 'money', amount: 50 } },
  { id: 'ch08', deck: 'chance', text: 'Get Out of Jail Free. Keep this card until needed.',    effect: { kind: 'goojf' } },
  { id: 'ch09', deck: 'chance', text: 'Headwind. Fly back 3 spaces.',                          effect: { kind: 'goBack', spaces: 3 } },
  { id: 'ch10', deck: 'chance', text: 'Caught loitering at the honey stores. Go directly to Jail.', effect: { kind: 'goToJail' } },
  { id: 'ch11', deck: 'chance', text: 'Comb maintenance is due: $25 per house, $100 per hotel.', effect: { kind: 'repairs', perHouse: 25, perHotel: 100 } },
  { id: 'ch12', deck: 'chance', text: 'Caught speeding down the flight path. Pay $15.',         effect: { kind: 'money', amount: -15 } },
  { id: 'ch13', deck: 'chance', text: 'Catch the Hex Line all the way to the terminus.',       effect: { kind: 'advanceTo', spaceId: 5, collectGo: true } },
  { id: 'ch14', deck: 'chance', text: 'Take a slow lap around The Grand Hexagon.',             effect: { kind: 'advanceTo', spaceId: 39 } },
  { id: 'ch15', deck: 'chance', text: 'You are elected Keeper of the Comb. Pay each player $50.', effect: { kind: 'payEach', amount: 50 } },
  { id: 'ch16', deck: 'chance', text: 'Your wax futures mature. Collect $150.',                effect: { kind: 'money', amount: 150 } },
];

export const CHEST_CARDS: Card[] = [
  { id: 'cc01', deck: 'chest', text: 'Catch the thermal back to LAUNCH. (Collect $200)',            effect: { kind: 'advanceTo', spaceId: 0, collectGo: true } },
  { id: 'cc02', deck: 'chest', text: 'Bank error in your favor. Collect $200.',                     effect: { kind: 'money', amount: 200 } },
  { id: 'cc03', deck: 'chest', text: "Hive medic's fee. Pay $50.",                                   effect: { kind: 'money', amount: -50 } },
  { id: 'cc04', deck: 'chest', text: 'From the sale of surplus pollen you get $50.',                effect: { kind: 'money', amount: 50 } },
  { id: 'cc05', deck: 'chest', text: 'Get Out of Jail Free. Keep this card until needed.',          effect: { kind: 'goojf' } },
  { id: 'cc06', deck: 'chest', text: 'Caught loitering at the honey stores. Go directly to Jail.',  effect: { kind: 'goToJail' } },
  { id: 'cc07', deck: 'chest', text: 'Your honey fund matures. Collect $100.',                      effect: { kind: 'money', amount: 100 } },
  { id: 'cc08', deck: 'chest', text: 'Nectar tax refund. Collect $20.',                             effect: { kind: 'money', amount: 20 } },
  { id: 'cc09', deck: 'chest', text: 'It is your hatching day. Collect $10 from every player.',     effect: { kind: 'collectFromEach', amount: 10 } },
  { id: 'cc10', deck: 'chest', text: 'Your royal jelly insurance matures. Collect $100.',           effect: { kind: 'money', amount: 100 } },
  { id: 'cc11', deck: 'chest', text: 'Pay honey-care fees of $100.',                                 effect: { kind: 'money', amount: -100 } },
  { id: 'cc12', deck: 'chest', text: 'Pay larva-school fees of $50.',                                effect: { kind: 'money', amount: -50 } },
  { id: 'cc13', deck: 'chest', text: 'Receive $25 pollination consultancy fee.',                    effect: { kind: 'money', amount: 25 } },
  { id: 'cc14', deck: 'chest', text: 'You are assessed for comb repairs: $40 per house, $115 per hotel.', effect: { kind: 'repairs', perHouse: 40, perHotel: 115 } },
  { id: 'cc15', deck: 'chest', text: 'Second prize in the waggle dance contest. Collect $10.',      effect: { kind: 'money', amount: 10 } },
  { id: 'cc16', deck: 'chest', text: 'You inherit $100 from a distant drone.',                      effect: { kind: 'money', amount: 100 } },
];

export const BANK_HOUSES = 32;
export const BANK_HOTELS = 12;
export const STARTING_CASH = 1500;
export const JAIL_FINE = 50;
export const GO_SALARY = 200;
export const SALARY_DOUBLE = 400;
export const MORTGAGE_INTEREST_BPS = 1000; // 10%
