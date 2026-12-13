// Hinnat ja muut luvut, joita sekä säännöt että käyttöliittymä tarvitsevat. Selitykset: docs/VAIHE2.md ja docs/VAIHE2B.md.
import type { BuildingKind, Faction, ProductKind, SpellKind, TrainableKind, UnitKind, UpgradeKind } from './types';

export interface Cost { gold: number; wood: number }
export interface BuildingInfo {
  size: number; cost: Cost; seconds: number; hp: number; food: number; light: number;
  makes: ProductKind[];      // mitä rakennuksessa voi kouluttaa, kehittää tai päivittää
  requires?: BuildingKind;   // tämä rakennus pitää olla valmiina
}
export interface TrainInfo { cost: Cost; food: number; seconds: number; requires?: BuildingKind; faction?: Faction }

export const BUILDINGS: Record<BuildingKind, BuildingInfo> = {
  main: { size: 3, cost: { gold: 400, wood: 200 }, seconds: 90, hp: 1500, food: 10, light: 11, makes: ['worker', 'minicommander'] },
  barracks: { size: 3, cost: { gold: 150, wood: 100 }, seconds: 45, hp: 800, food: 0, light: 7, makes: ['swordsman', 'spearman', 'archer', 'cavalry', 'scout', 'giant', 'spy'] },
  farm: { size: 2, cost: { gold: 60, wood: 60 }, seconds: 25, hp: 400, food: 8, light: 7, makes: [] },
  lumberMill: { size: 2, cost: { gold: 80, wood: 80 }, seconds: 30, hp: 500, food: 0, light: 7, makes: [] },
  blacksmith: { size: 2, cost: { gold: 150, wood: 100 }, seconds: 40, hp: 600, food: 0, light: 7, makes: ['weapons', 'armor'], requires: 'barracks' },
  workshop: { size: 3, cost: { gold: 250, wood: 200 }, seconds: 60, hp: 900, food: 0, light: 7, makes: ['catapult', 'flyingWagon', 'mole', 'decoy'], requires: 'blacksmith' },
  manaFountain: { size: 2, cost: { gold: 120, wood: 120 }, seconds: 35, hp: 500, food: 0, light: 7, makes: ['sorcerer'], requires: 'blacksmith' },
  futuristicTech: { size: 3, cost: { gold: 40_000, wood: 10_000 }, seconds: 90, hp: 1200, food: 0, light: 9, makes: [], requires: 'workshop' },
  scoutTower: { size: 1, cost: { gold: 40, wood: 60 }, seconds: 20, hp: 300, food: 0, light: 14, makes: [] },
  archerTower: { size: 2, cost: { gold: 100, wood: 120 }, seconds: 35, hp: 600, food: 0, light: 9, makes: ['cannonTower'], requires: 'barracks' },
  cannonTower: { size: 2, cost: { gold: 0, wood: 0 }, seconds: 0, hp: 750, food: 0, light: 9, makes: [] }, // vain archer towerin päivityksenä
  wall: { size: 1, cost: { gold: 5, wood: 10 }, seconds: 6, hp: 500, food: 0, light: 0, makes: [] },
  gate: { size: 1, cost: { gold: 20, wood: 30 }, seconds: 10, hp: 450, food: 0, light: 0, makes: [] },
};

export const TRAINING: Record<TrainableKind, TrainInfo> = {
  worker: { cost: { gold: 50, wood: 0 }, food: 1, seconds: 12 },
  scout: { cost: { gold: 60, wood: 0 }, food: 1, seconds: 14 },
  swordsman: { cost: { gold: 95, wood: 0 }, food: 2, seconds: 16 },
  spearman: { cost: { gold: 50, wood: 20 }, food: 1, seconds: 13 },
  archer: { cost: { gold: 60, wood: 30 }, food: 2, seconds: 16 },
  cavalry: { cost: { gold: 115, wood: 20 }, food: 3, seconds: 22, requires: 'blacksmith' },
  catapult: { cost: { gold: 160, wood: 140 }, food: 4, seconds: 32 },
  minicommander: { cost: { gold: 250, wood: 50 }, food: 4, seconds: 40, requires: 'barracks' },
  sorcerer: { cost: { gold: 180, wood: 60 }, food: 2, seconds: 30 },
  decoy: { cost: { gold: 10, wood: 20 }, food: 0, seconds: 6 },
  giant: { cost: { gold: 380, wood: 100 }, food: 6, seconds: 35, requires: 'blacksmith', faction: 'brute' },
  flyingWagon: { cost: { gold: 700, wood: 500 }, food: 8, seconds: 75, requires: 'lumberMill', faction: 'brute' },
  spy: { cost: { gold: 100, wood: 0 }, food: 1, seconds: 20, requires: 'blacksmith', faction: 'noble' },
  mole: { cost: { gold: 260, wood: 160 }, food: 5, seconds: 45, requires: 'lumberMill', faction: 'noble' },
};

/** Blacksmithin kehitystasot: hinta ja aika tasolle 1, 2 ja 3. */
export const UPGRADES: Record<UpgradeKind, { cost: Cost; seconds: number }[]> = {
  weapons: [{ cost: { gold: 120, wood: 60 }, seconds: 40 }, { cost: { gold: 220, wood: 120 }, seconds: 55 }, { cost: { gold: 350, wood: 200 }, seconds: 70 }],
  armor: [{ cost: { gold: 120, wood: 60 }, seconds: 40 }, { cost: { gold: 220, wood: 120 }, seconds: 55 }, { cost: { gold: 350, wood: 200 }, seconds: 70 }],
};
export const CANNON_UPGRADE: { cost: Cost; seconds: number; requires: BuildingKind } = { cost: { gold: 150, wood: 80 }, seconds: 30, requires: 'blacksmith' };

/** Kertoimet taistelujoukoille. Työläiset, scoutit ja kuningas ovat samat kaikilla. */
export const FACTIONS: Record<Faction, { hp: number; damage: number; cost: number; time: number }> = {
  brute: { hp: 1.13, damage: 1.08, cost: 1.24, time: 1.08 },
  noble: { hp: 0.99, damage: 1.0, cost: 0.71, time: 0.69 },
};
const SHARED: ReadonlySet<UnitKind> = new Set<UnitKind>(['worker', 'scout', 'messenger', 'commander', 'sorcerer', 'decoy']);
export const hasFactionStats = (k: UnitKind): boolean => !SHARED.has(k);

const round5 = (n: number): number => Math.round(n / 5) * 5;
export function trainInfo(kind: TrainableKind, faction: Faction): TrainInfo {
  const t = TRAINING[kind], f = FACTIONS[faction];
  if (!hasFactionStats(kind) || t.faction) return t; // omat erikoisyksiköt on hinnoiteltu valmiiksi
  return { ...t, cost: { gold: round5(t.cost.gold * f.cost), wood: round5(t.cost.wood * f.cost) }, seconds: t.seconds * f.time };
}

export const START: Cost = { gold: 550, wood: 200 };
export const QUEUE_MAX = 5;
export const FOOD_MAX = 150;
export const DECOY_MAX = 12;
export const MANA = { max: 100, start: 50, perSecond: 0.5, fountain: 2.5, fountainRadius: 6 };
/** Loitsujen hinnat, kantama ruutuina ja kesto sekunteina. cheap = scoutti tai lähetti. */
export const SPELLS: Record<SpellKind, { mana: number; cheapMana: number; range: number; seconds: number; cheapSeconds: number }> = {
  mindControl: { mana: 75, cheapMana: 25, range: 6, seconds: 25, cheapSeconds: 60 },
  veil: { mana: 15, cheapMana: 15, range: 6, seconds: 40, cheapSeconds: 40 },
  cloak: { mana: 50, cheapMana: 50, range: 6, seconds: 20, cheapSeconds: 20 },
  fireball: { mana: 40, cheapMana: 40, range: 7, seconds: 0, cheapSeconds: 0 },
};
/** Tulipallon vahinko, räjähdyksen säde ruutuina ja lentonopeus ruutuina sekunnissa. */
export const FIREBALL = { dmgMin: 55, dmgMax: 75, splash: 2, speed: 20 };
export const FORGE = { radius: 6, sketchMana: 20, letterMana: 15 };
export const REPAIR = { cost: 0.3, time: 0.4 }; // osuus rakentamisen hinnasta ja ajasta, kun vaurio on täysi
export const MINI_RADIUS = 8; // minikomentajan käskyalue ruutuina
