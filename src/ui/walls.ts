// Muurin vetäminen hiirellä. Puhdas logiikka, ei DOMia.
import { BUILDINGS } from '../sim/data';
import type { BuildingKind, PlaceResult, Resources, Vec } from '../sim/types';

/** Rakennukset, joita tehdään monta peräkkäin samaan linjaan. */
export const isWallPart = (k: BuildingKind | null | undefined): boolean => k === 'wall' || k === 'gate';

/** Ruudut kahden ruudun välillä. Peräkkäisillä on aina yhteinen sivu, joten vinostikaan ei pääse läpi. */
export function wallLine(a: Vec, b: Vec): Vec[] {
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y), sx = Math.sign(b.x - a.x), sy = Math.sign(b.y - a.y);
  const out: Vec[] = [{ x: a.x, y: a.y }];
  let nx = 0, ny = 0;
  while (nx < dx || ny < dy) {
    if ((0.5 + nx) / dx < (0.5 + ny) / dy) nx++; else ny++;
    out.push({ x: a.x + sx * nx, y: a.y + sy * ny });
  }
  return out;
}

/** Montako kappaletta varat riittävät. */
export function affordable(r: Resources, kind: BuildingKind): number {
  const c = BUILDINGS[kind].cost;
  return Math.min(c.gold ? Math.floor(r.gold / c.gold) : Infinity, c.wood ? Math.floor(r.wood / c.wood) : Infinity);
}

export interface LinePlan {
  tiles: { at: Vec; result: PlaceResult }[]; // kaikki vedetyt ruudut näytettäviksi
  build: Vec[];                              // ruudut, jotka rakennetaan
  free: number;                              // vapaat ruudut, myös ne, joihin varat eivät riitä
}
/** Metsä, vesi ja vanha muuri estävät kulun jo, joten ne ohitetaan. Varojen loputtua loput jäävät pois. */
export function planLine(tiles: readonly Vec[], place: (at: Vec) => PlaceResult, budget: number): LinePlan {
  const plan: LinePlan = { tiles: [], build: [], free: 0 };
  for (const at of tiles) {
    let result = place(at);
    if (result === 'ok') {
      plan.free++;
      if (plan.build.length < budget) plan.build.push(at);
      else result = 'blocked';
    }
    plan.tiles.push({ at, result });
  }
  return plan;
}

/** Rakentaminen alkaa rakentajaa lähemmästä päästä. */
export function fromNearest(tiles: readonly Vec[], from: Vec): Vec[] {
  const d = (p: Vec | undefined): number => (p ? Math.hypot(p.x + 0.5 - from.x, p.y + 0.5 - from.y) : 0);
  return d(tiles[tiles.length - 1]) < d(tiles[0]) ? [...tiles].reverse() : [...tiles];
}

/**
 * Portti suunnitellun muurin ruudussa tehdään ennen muuria, muuten paikka olisi jo varattu.
 * Palauttaa muurista vielä puuttuvat ruudut ilman porttia, tai null, jos portti ei ole muurin kohdalla.
 */
export function gateInWall(wall: readonly Vec[], gate: Vec, place: (at: Vec) => PlaceResult): Vec[] | null {
  const other = wall.filter((t) => t.x !== gate.x || t.y !== gate.y);
  return other.length === wall.length ? null : other.filter((t) => place(t) === 'ok');
}
