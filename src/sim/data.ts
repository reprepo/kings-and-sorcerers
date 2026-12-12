// Hinnat ja muut luvut, joita sekä säännöt että käyttöliittymä tarvitsevat. Selitykset: docs/VAIHE2.md.
import type { BuildingKind, UnitKind } from './types';

export interface Cost { gold: number; wood: number }
export interface BuildingInfo { size: number; cost: Cost; seconds: number; hp: number; food: number; light: number; trains: TrainableKind[] }
export type TrainableKind = Extract<UnitKind, 'worker' | 'scout' | 'swordsman' | 'archer'>;
export interface TrainInfo { cost: Cost; food: number; seconds: number }

export const BUILDINGS: Record<BuildingKind, BuildingInfo> = {
  main: { size: 3, cost: { gold: 400, wood: 200 }, seconds: 90, hp: 1500, food: 10, light: 11, trains: ['worker'] },
  barracks: { size: 3, cost: { gold: 150, wood: 100 }, seconds: 45, hp: 800, food: 0, light: 7, trains: ['swordsman', 'archer', 'scout'] },
  farm: { size: 2, cost: { gold: 60, wood: 60 }, seconds: 25, hp: 400, food: 8, light: 7, trains: [] },
};
export const TRAINING: Record<TrainableKind, TrainInfo> = {
  worker: { cost: { gold: 50, wood: 0 }, food: 1, seconds: 12 },
  scout: { cost: { gold: 60, wood: 0 }, food: 1, seconds: 14 },
  swordsman: { cost: { gold: 80, wood: 0 }, food: 2, seconds: 16 },
  archer: { cost: { gold: 60, wood: 30 }, food: 2, seconds: 16 },
};
export const START: Cost = { gold: 550, wood: 200 };
export const QUEUE_MAX = 5;
export const FOOD_MAX = 150;
