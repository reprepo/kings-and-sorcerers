// Merimiinojen rivi: mihin miinat tulevat ja montako niistä voi laskea. Puhdas logiikka, ei DOMia.
import { getLang } from '../i18n';
import { SEA_MINE } from '../sim/data';
import { MAP_SIZE, T, type Vec } from '../sim/types';
import { clampToMap } from './logic';
import type { KnownAt } from './sea';

/** Rivi alkaa vedon alusta ja jatkuu hiireen asti tasavälein. Ilman vetoa yksi miina. */
export function mineRow(from: Vec, to: Vec, mapSize = MAP_SIZE): Vec[] {
  const a = clampToMap(from, mapSize), b = clampToMap(to, mapSize), len = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.floor(len / SEA_MINE.gap + 1e-6), out: Vec[] = [a];
  for (let i = 1; i <= n; i++) { const t = (i * SEA_MINE.gap) / len; out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
  return out;
}

export interface MineSpot { at: Vec; ok: boolean; paid: boolean } // ok = miina tulee tähän, paid = kulta riittää siihen nyt
export interface MinePlan { spots: MineSpot[]; lay: Vec[]; left: number; affordable: number; wet: boolean } // left = montako saa vielä laskea, wet = rivillä on vettä

/** laid = omat miinat, planned = jo käsketyt ja jonoon kerätyt paikat. Tuntematon ruutu kelpaa: laiva katsoo paikan päällä. */
export function planMines(row: readonly Vec[], known: KnownAt, laid: readonly Vec[], planned: readonly Vec[], gold: number): MinePlan {
  const left = Math.max(0, SEA_MINE.max - laid.length - planned.length);
  const affordable = Math.max(0, Math.floor(gold / SEA_MINE.gold) - planned.length);
  const taken = [...laid, ...planned], lay: Vec[] = [];
  let wet = false;
  const spots = row.map((at): MineSpot => {
    const t = known(Math.floor(at.x), Math.floor(at.y)), sea = t === T.WATER || t === T.UNKNOWN;
    wet ||= sea;
    const ok = sea && lay.length < left && !taken.some((o) => Math.hypot(o.x - at.x, o.y - at.y) < SEA_MINE.gap / 2);
    if (ok) lay.push(at);
    return { at, ok, paid: lay.length <= affordable };
  });
  return { spots, lay, left, affordable, wet };
}

/** Rivi siltä päältä, joka on lähempänä laivaa. */
export const fromNearEnd = (row: readonly Vec[], ship: Vec): Vec[] => {
  const d = (p: Vec): number => Math.hypot(p.x - ship.x, p.y - ship.y);
  return row.length > 1 && d(row[row.length - 1]!) < d(row[0]!) ? [...row].reverse() : [...row];
};

/** Hiiren vieressä näkyvät rivit: hinta, montako vielä saa laskea ja miksi ei. */
export function mineLines(p: MinePlan): { text: string; bad?: true }[] {
  const fi = getLang() === 'fi', n = p.lay.length;
  if (p.left === 0) return [{ text: fi ? `Kaikki ${SEA_MINE.max} miinaa on jo laskettu tai käsketty` : `All ${SEA_MINE.max} mines are already laid or ordered`, bad: true }];
  if (!p.wet) return [{ text: fi ? 'Miinan voi laskea vain veteen' : 'Mines can only be laid in water', bad: true }];
  if (n === 0) return [{ text: fi ? 'Tässä on jo miina' : 'There is already a mine here', bad: true }];
  const out: { text: string; bad?: true }[] = [{
    text: fi
      ? `${n} ${n === 1 ? 'miina' : 'miinaa'}: ${n * SEA_MINE.gold} kultaa. Jäljellä ${p.left - n} / ${SEA_MINE.max}`
      : `${n} ${n === 1 ? 'mine' : 'mines'}: ${n * SEA_MINE.gold} gold. ${p.left - n} / ${SEA_MINE.max} left`,
  }];
  if (p.affordable < n) out.push({ text: fi ? `Kulta riittää nyt ${p.affordable} miinaan` : `Gold is enough for ${p.affordable} now`, bad: true });
  return out;
}
