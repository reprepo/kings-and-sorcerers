// Säävelhon loitsut (UUDET_JOUKOT.md, luku 5): jääsilta, sumu, muta, vastatuuli ja salama.
//
// Aluetta muuttava loitsu on maailman olio (SpellArea), joka vaikuttaa kaikkiin, myös loitsijan omiin. Vaikutukset kysytään
// täältä sieltä, missä sää muutenkin vaikuttaa (climate.ts: näkö ja nopeus, weapons.ts: tulipallo, naval.ts: jäänmurto).
//
// Jääsilta muuttaa vain vesiruutuja. Loitsittu ruutu on aina muuten vettä: jos se jäätyisi muutenkin (talven alku), se muuttuu
// tavalliseksi jääksi (naturalFreeze) eikä sula loitsun mukana. Siksi sulaminen palauttaa aina täsmälleen sen, mitä ilman loitsua olisi.
//
// Saarelta toiselle ei pääse (bridgeFault): loitsija seisoo maalla eikä jäällä, uusi silta ei saa koskea loitsittuun jäähän, ja
// Saaristossa silta ei saa olla toisen saaren jääreunuksen alueella (regions.shore, ICE_RIM ruutua) eikä koskea siihen, oli talvi
// tai ei. Kahden saaren väliin jää siis aina avovettä, myös silloin, kun kummankin reunus on jäässä tai kummaltakin loitsitaan.
import { forgetIce, inWhirlpool, drownAt } from './climate';
import { WEATHER, SPELLS, isShip } from './data';
import { changeTerrain } from './movement';
import { T, TPS, idx, inMap, type SpellAreaView, type SpellKind, type Vec } from './types';
import { LIGHTNING_WEAPON, layerOf } from './units';
import { strikeUnit } from './weapons';
import { dist, spared, tileOf, vec, type Unit, type World } from './world';

export type AreaSpell = 'iceBridge' | 'fog' | 'mud' | 'headwind';
export const isAreaSpell = (s: SpellKind): s is AreaSpell => s === 'iceBridge' || s === 'fog' || s === 'mud' || s === 'headwind';

/** Loitsun alue. tiles = jääsillan yhä jäässä olevat ruudut, laid = kaikki sen jäädyttämät. Muilla alueilla ne ovat tyhjiä. */
export interface SpellArea {
  id: number; kind: AreaSpell;
  x: number; y: number; r: number;
  tiles: number[]; laid: number[];
  born: number; until: number;
}

const inArea = (a: SpellArea, at: Vec): boolean => dist(a, at) <= a.r;
function within(w: World, kind: AreaSpell, at: Vec): boolean {
  const list = w.spellAreas;
  for (let i = 0; i < list.length; i++) if (list[i].kind === kind && inArea(list[i], at)) return true;
  return false;
}

/** Onko paikka loitsitun sumun sisällä: siellä ruuti on märkää. Syksyn tavallinen sumu ei kastele. */
export const soaked = (w: World, at: Vec): boolean => w.spellAreas.length > 0 && within(w, 'fog', at);
export const spellMud = (w: World, at: Vec): boolean => w.spellAreas.length > 0 && within(w, 'mud', at);
/** Vastatuulen nopeuskerroin laivoille ja lentäville. */
export const spellWind = (w: World, at: Vec): number => (w.spellAreas.length > 0 && within(w, 'headwind', at) ? WEATHER.headwindSpeed : 1);
/** Näköetäisyys sight, kun katsotaan paikkaan to: sumun sisään näkee vain läheltä. */
export const throughFog = (w: World, sight: number, to: Vec): number => (soaked(w, to) ? Math.min(sight, WEATHER.seeIn) : sight);

// ---- Jääsilta ----

/** Jääruudut, jotka ovat jäässä vain loitsun takia. */
export function spellIceTiles(w: World): Set<number> {
  const out = new Set<number>();
  for (const a of w.spellAreas) for (const t of a.tiles) out.add(t);
  return out;
}

/** Voiko kartalla olla jäätä, jonka laiva rikkoo: talven jää tai jääsilta. */
export const anyIce = (w: World): boolean => w.climate.iceActive || w.spellAreas.some((a) => a.tiles.length > 0);

/** Laiva rikkoi jään: ruudut eivät ole enää loitsun jäätä. */
export function iceBroken(w: World, tiles: readonly number[]): void {
  for (const a of w.spellAreas) if (a.tiles.length > 0) a.tiles = a.tiles.filter((t) => !tiles.includes(t));
}

/** Talven alku: loitsitut ruudut, jotka jäätyvät nyt muutenkin, ovat tästä lähtien tavallista jäätä. left = yhä loitsun jäätä. */
export function naturalFreeze(w: World, freezes: (tile: number) => boolean): { turned: boolean; left: Set<number> } {
  let turned = false;
  for (const a of w.spellAreas) {
    const left = a.tiles.filter((t) => !freezes(t));
    if (left.length < a.tiles.length) turned = true;
    a.tiles = left;
  }
  return { turned, left: spellIceTiles(w) };
}

/**
 * Jääsillan ruudut: pituusakseli kulkee loitsijasta (from) kohteeseen (at), ja silta on kohteen ympärillä. Enintään 5 × 2 ruutua.
 * Vinossakin ruudut ovat kiinni toisissaan sivuistaan, joten siltaa pitkin voi kävellä. Vain vesi jäätyy, pyörre ei.
 * Käyttöliittymä laskee samalla funktiolla esikatselun siitä kartasta, jonka pelaaja tuntee.
 */
export function bridgeTiles(terrain: Uint8Array, N: number, from: Vec, at: Vec, whirlpools: World['whirlpools'] = []): number[] {
  return bridgeShape(N, from, at).filter((t) => terrain[t] === T.WATER && !inWhirlpool({ whirlpools }, t % N, Math.floor(t / N)));
}
/** Sillan koko ala maastosta riippumatta. */
export function bridgeShape(N: number, from: Vec, at: Vec): number[] {
  const d = dist(from, at), ax = d > 1e-6 ? (at.x - from.x) / d : 1, ay = d > 1e-6 ? (at.y - from.y) / d : 0;
  const half = WEATHER.bridgeLength / 2, side = WEATHER.bridgeWidth / 2, max = WEATHER.bridgeLength * WEATHER.bridgeWidth;
  const found: { t: number; off: number }[] = [];
  const x0 = Math.floor(at.x), y0 = Math.floor(at.y), reach = Math.ceil(half + side);
  for (let y = y0 - reach; y <= y0 + reach; y++) {
    for (let x = x0 - reach; x <= x0 + reach; x++) {
      if (!inMap(x, y, N)) continue;
      const dx = x + 0.5 - at.x, dy = y + 0.5 - at.y, along = dx * ax + dy * ay, across = dy * ax - dx * ay;
      if (along >= -half && along < half && across >= -side && across < side) found.push({ t: idx(x, y, N), off: Math.abs(along) });
    }
  }
  if (found.length > max) { found.sort((p, q) => p.off - q.off || p.t - q.t); found.length = max; } // liiat pois päistä
  return found.map((f) => f.t).sort((a, b) => a - b);
}

/** Miksi jääsiltaa ei voi tehdä: ei jäätyvää vettä, loitsija ei seiso maalla, silta koskisi loitsittuun jäähän tai toisen saaren rantaan. */
function bridgeFault(w: World, u: Unit, tiles: readonly number[]): boolean {
  if (tiles.length === 0) return true;
  const N = w.mapSize, here = tileOf(u, N), ground = w.ground[0][here];
  if (ground === T.ICE || ground === T.WATER) return true;
  const spell = spellIceTiles(w), island = w.mapKind === 'archipelago' ? w.regions.island[here] : 0, { shore } = w.regions;
  for (const t of tiles) {
    const tx = t % N, ty = (t - tx) / N;
    for (let y = ty - 1; y <= ty + 1; y++) {
      for (let x = tx - 1; x <= tx + 1; x++) {
        if (!inMap(x, y, N)) continue;
        const i = idx(x, y, N);
        if (spell.has(i) || (w.mapKind === 'archipelago' && shore[i] !== 0 && shore[i] !== island)) return true;
      }
    }
  }
  return false;
}

// ---- Loitsiminen (castStep, magic.ts) ----

const tilesFor = (w: World, u: Unit, at: Vec): number[] => bridgeTiles(w.ground[0], w.mapSize, u, at, w.whirlpools);

/** Onnistuuko loitsu tässä. Tarkistetaan ennen manan kulumista. */
export const weatherWorks = (w: World, u: Unit, spell: AreaSpell, at: Vec): boolean => spell !== 'iceBridge' || !bridgeFault(w, u, tilesFor(w, u, at));

/** Loitsu alkaa vaikuttaa heti. Loitsijasta tai sen puolesta ei jää alueeseen merkkiä. */
export function castWeather(w: World, u: Unit, spell: AreaSpell, at: Vec): void {
  const tiles = spell === 'iceBridge' ? tilesFor(w, u, at) : [];
  w.spellAreas.push({
    id: w.rng.int(1, 2 ** 30), // satunnainen, jottei numerosta voi päätellä muiden loitsuja
    kind: spell, ...vec(at), r: spell === 'iceBridge' ? WEATHER.bridgeLength / 2 : WEATHER.radius[spell],
    tiles, laid: tiles.slice(), born: w.tick, until: w.tick + SPELLS[spell].seconds * TPS,
  });
  if (tiles.length === 0) return;
  for (const o of w.units) {
    if (isShip(o.kind) && layerOf(o) === 'sea' && !o.dead && o.kind !== 'submarine' && tiles.includes(tileOf(o, w.mapSize))) o.iceStuck = w.tick + WEATHER.stuckSeconds * TPS;
  }
  changeTerrain(w, tiles, T.ICE, null);
}

/** Osuuko salama kohteeseen: vihollinen missä tahansa kerroksessa, paitsi kyydissä, sukelluksissa tai maan alla. */
export const lightningHits = (team: Unit['team'], t: Unit): boolean =>
  t.team !== team && !t.dead && t.aboard === 0 && !t.dived && !t.burrowed && !spared(team, t);

/** Salama iskee heti. Osuma näkyy kohteesta, eikä se kerro, mistä se loitsittiin. */
export function castLightning(w: World, u: Unit, t: Unit): void {
  u.foughtAt = w.tick;
  w.hits.push({ kind: 'lightning', from: vec(t), to: vec(t), splash: 0 });
  strikeUnit(w, t, LIGHTNING_WEAPON, w.rng.int(LIGHTNING_WEAPON.dmgMin, LIGHTNING_WEAPON.dmgMax), u.id);
}

// ---- Askel ----

/** Vanhentuneet alueet pois. Kutsutaan heti säiden jälkeen (stepClimate), jotta sulamisen tapahtumat näkyvät tällä askeleella. */
export function stepWeather(w: World): void {
  if (w.spellAreas.length === 0) return;
  const over = w.spellAreas.filter((a) => w.tick >= a.until);
  if (over.length === 0) return;
  w.spellAreas = w.spellAreas.filter((a) => w.tick < a.until);
  for (const a of over) {
    if (a.kind === 'iceBridge') melt(w, a);
    else if (a.kind === 'fog') clearUp(w, a);
  }
}

function melt(w: World, a: SpellArea): void {
  const ground = w.ground[0], melted = a.tiles.filter((t) => ground[t] === T.ICE);
  if (melted.length > 0) {
    changeTerrain(w, melted, T.WATER, null);
    drownAt(w, new Set(melted), true);
  }
  // Sillan nähnyt tietää, milloin se sulaa: kenenkään reitti ei jää kulkemaan sen yli. Ruutu voi olla jo talven jäätä.
  forgetIce(w, a.laid.filter((t) => ground[t] !== T.ICE), new Set(melted));
}

/** Sumun hälvettyä paikallaan olevatkin näkevät taas koko ympäristönsä. */
function clearUp(w: World, a: SpellArea): void {
  for (const u of w.units) if (inArea(a, u)) u.navTile = -1;
  for (const p of w.players) {
    if (!p.belief) continue;
    for (const g of p.belief.ghosts.values()) if (inArea(a, g)) g.litX = g.litY = -99;
    for (const b of w.buildings) if (inArea(a, { x: b.x + b.size / 2, y: b.y + b.size / 2 })) p.belief.litBuildings.delete(b.id);
  }
}

// ---- Näkymä ----

/** Alue sellaisena kuin sen näkee. Loitsijaa, puolta tai jäljellä olevaa aikaa ei kerrota, paitsi että jää halkeilee lopuksi. */
export function areaView(w: World, a: SpellArea): SpellAreaView {
  return {
    id: a.id, kind: a.kind, x: a.x, y: a.y, r: a.r, tiles: a.tiles.slice(),
    cracking: a.kind === 'iceBridge' && a.until - w.tick <= WEATHER.crackSeconds * TPS,
  };
}
/** Alueet, joista edes osa on valossa. Jääsillasta kerrotaan vain valossa olevat ruudut. */
export function seenAreas(w: World, lights: readonly { x: number; y: number; r: number }[]): SpellAreaView[] {
  const out: SpellAreaView[] = [], N = w.mapSize;
  for (const a of w.spellAreas) {
    if (a.kind !== 'iceBridge') { if (lights.some((l) => dist(l, a) <= l.r + a.r - 1)) out.push(areaView(w, a)); continue; }
    const tiles = a.tiles.filter((t) => lights.some((l) => dist(l, { x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 }) <= l.r));
    if (tiles.length > 0) out.push({ ...areaView(w, a), tiles });
  }
  return out;
}
