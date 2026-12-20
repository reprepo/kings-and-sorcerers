// Oppiaineiden torni: mitä kehityksiä tekoäly haluaa ja missä järjestyksessä. Kehitys tehdään vasta, kun jokin sen avaamista
// joukoista olisi juuri nyt ostoslistalla, joten helppo taso ei osta kehityksiä, joita se ei käytä.
import type { ResearchKind, UnitKind } from '../sim/types';
import { bomberDue } from './air';
import { cartDue } from './carts';
import { fleetGoal } from './fleet';
import { griffinDue } from './griffins';
import { layerDue } from './minelayer';
import { mageDue } from './mages';
import { minute, ready, type Mind } from './mind';
import { navalOf } from './naval';
import { machineFor } from './training';

/** Seuraava kehitys, tai null, kun mitään ei juuri nyt tarvita. army = armeijan ruoka. */
export function researchWish(m: Mind, army: number): ResearchKind | null {
  const { skill, v } = m, brute = v.faction === 'brute', done = v.research ?? [], nav = navalOf(m);
  const fleet: readonly UnitKind[] = nav ? fleetGoal(m, nav).map(([k]) => k) : [];
  const air = ready(m, 'airComplex').length > 0;
  const wish: [ResearchKind, () => boolean][] = [
    // Jätti, kentauri ja griippi: helppo tarvitsee niistä vain jätin.
    ['beasts', () => army >= 12 && (brute || skill.footmen !== 'rare' || (air && griffinDue(m)))],
    ['explosives', () => cartDue(m) || (air && (bomberDue(m) || machineFor(m) === 'flyingWagon')) || layerDue(m, army) || fleet.includes('fireShip')],
    ['diving', () => fleet.includes('submarine')],
    ['heavyShips', () => fleet.includes('battleship')],
    ['forbiddenMagic', () => ready(m, 'manaFountain').length > 0 && mageDue(m, army)],
  ];
  return wish.find(([k, due]) => !done.includes(k) && due())?.[0] ?? null;
}

/** Rakennetaanko torni: jokin kehitys on tarpeen ja armeija on jo kasassa. */
export const towerWanted = (m: Mind, army: number): boolean =>
  minute(m) > 6 && army >= 14 && ready(m, 'blacksmith').length > 0 && researchWish(m, army) !== null;
