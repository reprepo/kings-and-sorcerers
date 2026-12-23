// Merelle lähtemisen puhdas käyttöliittymälogiikka: rannan etsiminen laivan kyytiin nousua ja maihinnousua varten. Ei DOMia.
// Säännöt seuraavat simulaatiota (sim/transport.ts): laivaan noustaan ja siitä lasketaan maihin SHIP_REACH-etäisyydeltä.
import { tr } from '../i18n';
import { canRow, isShip, WADING } from '../sim/data';
import { shallow, strikeSpot } from '../sim/path';
import { SHIP_REACH, SHORE_INSET } from '../sim/transport';
import { mapSizeOf, T, type OwnView, type UnitKind, type Vec } from '../sim/types';
import { canWade, SPOT_SLACK, STATS, strikeRange, strikesFromShore } from '../sim/units';
import { canHit, canAttack, canHitBuildings, targetLayer } from './logic';
import { helpOnArchipelago } from './names';

/** Ruudun maasto pelaajan tietojen mukaan (T.UNKNOWN = ei tiedetä). */
export type KnownAt = (x: number, y: number) => number;

const isSeaCode = (t: number): boolean => t === T.WATER || t === T.ICE;
/** Maaruutu, jolle maajoukko voi astua laivasta (ruoho, silta, metsän laita ei käy). */
const isShore = (t: number): boolean => t === T.GRASS || t === T.BRIDGE;

/** Onko pisteen lähellä (reach ruutua) tunnettua ruutua, joka täyttää ehdon. */
function near(known: KnownAt, p: Vec, reach: number, test: (t: number) => boolean): boolean {
  const r = Math.ceil(reach);
  for (let y = Math.floor(p.y) - r; y <= Math.floor(p.y) + r; y++) for (let x = Math.floor(p.x) - r; x <= Math.floor(p.x) + r; x++) {
    if (Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) > reach + 0.5) continue;
    if (test(known(x, y))) return true;
  }
  return false;
}

/** Onko laiva tarpeeksi lähellä rantaa, että siihen voi nousta. Kuten simulaatio (transport.ts shoreSpot): rantaruudun kohta,
 *  jolla joukko voi seistä, on laivan ulottuvilla. Pieni vara, jottei rajalla luvata liikoja. */
export function shipAtShore(known: KnownAt, ship: Vec): boolean {
  const r = Math.ceil(SHIP_REACH) + 1, reach = SHIP_REACH - 0.1;
  const clamp = (v: number, lo: number): number => Math.max(lo + SHORE_INSET, Math.min(lo + 1 - SHORE_INSET, v));
  for (let y = Math.floor(ship.y) - r; y <= Math.floor(ship.y) + r; y++) for (let x = Math.floor(ship.x) - r; x <= Math.floor(ship.x) + r; x++) {
    if (isShore(known(x, y)) && Math.hypot(clamp(ship.x, x) - ship.x, clamp(ship.y, y) - ship.y) <= reach) return true;
  }
  return false;
}

/** Purkukohdan arvio laivalle: 'ok', 'noShore' (keskellä merta) tai 'inland' (laiva pysähtyy lähimpään veteen, joka on kaukana). */
export type UnloadSpot = 'ok' | 'noShore' | 'inland';
export function unloadSpot(known: KnownAt, p: Vec): UnloadSpot {
  const here = known(Math.floor(p.x), Math.floor(p.y));
  if (isSeaCode(here)) return near(known, p, SHIP_REACH, isShore) ? 'ok' : 'noShore';
  if (here === T.UNKNOWN) return 'ok'; // ei tiedetä: annetaan yrittää
  return near(known, p, SHIP_REACH, isSeaCode) ? 'ok' : 'inland';
}

/** Kursorin varoitus laivan purkukohdalle. null = kohta käy. */
export function unloadWarning(spot: UnloadSpot): string | null {
  if (spot === 'noShore') return tr('No shore nearby: the ship cannot unload here', 'Rantaa ei ole lähellä: laiva ei voi purkaa tähän');
  if (spot === 'inland') return tr('Too far from the sea: the ship unloads at the nearest shore', 'Liian kaukana merestä: laiva purkaa lähimmälle rannalle');
  return null;
}

/** Kursorin varoitus kyytiin nousulle: laiva on liian kaukana rannasta. null = voi nousta. */
export function boardWarning(known: KnownAt, carrier: Vec & { kind: Parameters<typeof isShip>[0] }): string | null {
  if (!isShip(carrier.kind) || shipAtShore(known, carrier)) return null;
  return tr('The ship is too far from shore: bring it to the beach first', 'Laiva on liian kaukana rannasta: tuo se ensin rantaan');
}

/** Kaikki valitut ovat laivoja: käskyn merkki ja muodostelma kuuluvat veteen. */
export const allShips = (units: readonly { kind: Parameters<typeof isShip>[0] }[]): boolean => units.length > 0 && units.every((u) => isShip(u.kind));

/** Lähin tunnettu meriruutu pisteen ympäriltä (enintään reach ruutua), käskyn merkkiä varten. null = ei löydy. */
export function nearestSea(known: KnownAt, p: Vec, reach = 6): Vec | null {
  const cx = Math.floor(p.x), cy = Math.floor(p.y);
  if (isSeaCode(known(cx, cy))) return p;
  let best: Vec | null = null, d = Infinity;
  for (let y = cy - reach; y <= cy + reach; y++) for (let x = cx - reach; x <= cx + reach; x++) {
    if (!isSeaCode(known(x, y))) continue;
    const q = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y);
    if (q < d && q <= reach) { d = q; best = { x: x + 0.5, y: y + 0.5 }; }
  }
  return best;
}

// ---- Kahlaaminen ----

/** Kahlaamisen haitat: kursorin varoitus ja paneelin tilarivin vihje. */
export const wadingCost = (): string => tr(
  `In shallow water: ${Math.round((1 - WADING.speed) * 100)}% slower, takes ${Math.round((WADING.hurt - 1) * 100)}% more damage`,
  `Rantavedessä ${Math.round((1 - WADING.speed) * 100)} % hitaampi ja kärsii ${Math.round((WADING.hurt - 1) * 100)} % enemmän vahinkoa`);

/** Kuinka moni valituista kahlaa juuri nyt. Vain yhteydessä olevista tiedetään. */
export const wadingCount = (known: KnownAt, units: readonly OwnView[]): number => units.filter((u) => u.live && !u.aboard && !u.rowing && !u.burrowed
  && canWade(u.kind) && known(Math.floor(u.x), Math.floor(u.y)) === T.WATER).length;

/** Seisovatko kaikki valitut pinnalla olevat M.O.L.E:t vedessä tai jäällä, jossa ei voi kaivautua (sim/special.ts, moleStep). Kaukaisista ei tiedetä. */
export function cannotDig(known: KnownAt, units: readonly OwnView[]): boolean {
  const up = units.filter((u) => u.kind === 'mole' && !u.burrowed);
  return up.length > 0 && up.every((u) => u.live && !u.aboard && isSeaCode(known(Math.floor(u.x), Math.floor(u.y))));
}

/** Viekö käsky kohtaan p jonkun valituista rantaveteen (sama sääntö kuin sim/orders.ts). Saariston soutajat menevät veneellä. */
export function ordersIntoWater(terrain: Uint8Array, units: readonly { kind: UnitKind; burrowed?: boolean }[], p: Vec, attack: boolean, boats: boolean): boolean {
  const n = mapSizeOf(terrain), x = Math.floor(p.x), y = Math.floor(p.y);
  if (x < 0 || y < 0 || x >= n || y >= n || !shallow(terrain, y * n + x, n)) return false;
  return units.some((u) => !u.burrowed && (attack ? strikesFromShore : canWade)(u.kind) && !(boats && canRow(u.kind)));
}

// ---- Miksi laiva ei ammu ----

/** Kohde hiiren alla: vihollisjoukko (rowing = soutaa veneessä) tai rakennus. */
export interface HitTarget { unit?: UnitKind; rowing?: boolean; landed?: boolean; building?: boolean; offshore?: boolean } // offshore = ulapalla, johon ei yletä rannasta

/** Onko merellä oleva kohde niin kaukana rannasta, ettei kukaan lyövistä joukoista yllä siihen kahlaamallakaan. */
export function beyondWading(terrain: Uint8Array, kinds: readonly UnitKind[], target: { unit?: UnitKind; rowing?: boolean; at: Vec }): boolean {
  if (!target.unit || targetLayer(target.unit, target.rowing) !== 'sea') return false;
  const kind = target.unit;
  return !kinds.some((k) => strikesFromShore(k) && strikeSpot(terrain, target.at, target.at, strikeRange(STATS[k].weapon!, { kind }) - SPOT_SLACK) !== null);
}

/**
 * Kursorin selitys, kun yksikään valituista aseistetuista ei osu kohteeseen. null = joku osuu, tai valituissa ei ole aseistettuja.
 * Säännöt ovat samat kuin simulaatiossa: laivoihin eivät osu hävittäjät (lähitaistelijat osuvat rannassa olevaan), maalle ampuvat kaikki
 * aseistetut laivat (kuljetuslaiva vain sinne), ja lentäviin osuvat vain jousimiehet, velhot, hävittäjät ja ilmatorjuntalaiva.
 */
export function cannotHitReason(kinds: readonly UnitKind[], target: HitTarget): string | null {
  const armed = kinds.filter(canAttack);
  if (!armed.length) return null;
  const ships = armed.every(isShip), fighters = armed.every((k) => k === 'fighter');
  if (target.building) {
    if (armed.some(canHitBuildings)) return null;
    if (fighters) return tr('Fighters hit only flying units', 'Hävittäjät osuvat vain lentäviin');
    return tr('These units cannot hit buildings', 'Nämä joukot eivät osu rakennuksiin');
  }
  if (target.offshore && armed.every(strikesFromShore)) return tr('Too far from the shore: melee units wade only one tile into the water', 'Liian kaukana rannasta: lähitaistelijat kahlaavat vain yhden ruudun');
  if (!target.unit || armed.some((k) => canHit(k, target.unit!, target.rowing, target.landed))) return null;
  const layer = targetLayer(target.unit, target.rowing, target.landed);
  if (layer === 'air') {
    return ships
      ? tr('Of ships, only the anti-air ship hits flying units', 'Laivoista vain ilmatorjuntalaiva osuu lentäviin')
      : helpOnArchipelago()
        ? tr('Only archers, sorcerers, fighters and anti-air ships can hit flying units', 'Vain jousimiehet, velhot, hävittäjät ja ilmatorjuntalaivat osuvat lentäviin')
        : tr('Only archers, sorcerers and fighters can hit flying units', 'Vain jousimiehet, velhot ja hävittäjät osuvat lentäviin');
  }
  if (layer === 'sea') {
    return fighters
      ? tr('Fighters hit only flying units', 'Hävittäjät osuvat vain lentäviin')
      : ships ? tr('Transport ships fire only at land', 'Kuljetuslaiva ampuu vain maalle')
      : tr('These units cannot hit ships', 'Nämä joukot eivät osu laivoihin');
  }
  if (fighters) return tr('Fighters hit only flying units', 'Hävittäjät osuvat vain lentäviin');
  return tr('These units cannot hit this target', 'Nämä joukot eivät osu tähän kohteeseen');
}
