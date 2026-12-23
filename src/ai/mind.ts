// Tekoälyn muisti ja käsitys tilanteesta. Kaikki tulee GameView'stä: samasta, mitä ihminen näkee ruudulta.
import { BUILDINGS, isMain, isShip, satisfiesBuilding, type Cost } from '../sim/data';
import { MAP_SIZE, T, mapSizeOf, spawnAnchors, type BuildingKind, type PlayerId, type BuildingMark, type BuildingView, type CommandSpec, type Game, type GameView, type OwnView, type UnitKind, type Vec } from '../sim/types';
import { MINUTE, SECOND, centreOf, explore, gap, least, openNear, pointOf, reaches, tileAt, type Field } from './geo';
import { islesOf, ringHomes, type Isles } from './isles';
import type { Skill } from './levels';
import { byWing } from './post';
import { Dice } from './rng';
import { flies, hitsGround, isRaider, isSoldier, isTower, valueOf } from './stats';

/** Vihollinen, jonka tekoäly muistaa nähneensä. seen = näkyy juuri nyt. sketch = tieto on scoutin piirroksesta. */
export interface Foe { id: number; kind: UnitKind; x: number; y: number; tick: number; health: number; seen: boolean; sketch: boolean; mark: { x: number; y: number; tick: number } | null } // mark = sama vihollinen kartan merkintänä
/** Vihollisen rakennus. ready = valmis, sikäli kuin tiedetään. */
export interface FoeBuilding extends BuildingMark { hp: number; ready: boolean; sketch: boolean; charted: number } // sketch = tieto on kartalta, ei omin silmin. charted = minkä ikäisenä se on kartalla, -1 = ei ole ollut
/** Paikka, jossa kartta on ollut väärässä tai ristiriidassa. checked = siellä on käyty uudestaan. */
export interface Doubt { at: Vec; tick: number; checked: boolean }

export interface Mind {
  readonly game: Game; readonly skill: Skill; readonly dice: Dice; readonly mapSize: number;
  v: GameView; tick: number;
  readonly start: Vec;          // missä kuningas aloitti
  home: Vec;                    // päärakennuksen keskikohta tai aloituspaikka
  main: BuildingView | null;    // valmis päärakennus, jota pidetään kotina
  mine: Vec | null;             // kotikaivoksen keskikohta
  readonly foeHomes: Vec[];     // mahdolliset vihollisen aloituspaikat, joita ei vielä ole todettu tyhjiksi
  readonly guesses: readonly Vec[]; // kaikki arvaukset arvotussa järjestyksessä: näistä foeHomes täytetään uudestaan, kun tukikohta on unohtunut
  forgotAt: number;             // milloin vihollisen tukikohta pyyhkiytyi kartalta, -1 = ei koskaan tai se on sen jälkeen löytynyt
  wiped: { x: number; y: number; tick: number }[]; // mistä ja milloin tukikohta katosi kartalta. Tyhjä, kun vihollinen on sen jälkeen löytynyt
  lost: { x: number; y: number; tick: number }[];  // samat katoamiset, mutta ne jäävät muistiin, vaikka toinen vihollinen nähdään: niihin matkalla oleva hyökkäys perutaan (war.ts)
  homesFrom: number;            // vain tätä uudempi havainto karsii arvauksen: kun kaikki oli jo nähty tyhjiksi, ne tutkitaan uudestaan
  blindSince: number;           // mistä askeleesta asti vihollisen paikasta ei ole tiedetty mitään (knowsFoe), -1 = tiedetään
  foeGone: boolean;             // unohtamisen jälkeen kaikki arvaukset on tutkittu turhaan: vihollinen on muualla
  foeHomesChecked: Vec[];       // ehdokkaat, joista on nähty suurin osa eikä mitään löytynyt: ne ovat viimeisenä vuorossa
  front: Vec;                   // suunta, josta vihollisen odotetaan tulevan
  king: OwnView | null;
  workers: OwnView[]; soldiers: OwnView[]; minis: OwnView[];
  // Maasto, jonka tekoäly uskoo todeksi. eyes = nähty itse eikä vain piirroksesta
  land: Uint8Array; landAt: Int32Array; eyes: Uint8Array; landVersion: number; chartVersion: number;
  wasFrozen: boolean;            // oliko joki jäässä edellisellä päivityksellä (talvi / sulamisvaroitus)
  readonly bridges: Set<number>; // kaikki sillat, joista on joskus kuultu
  fields: Map<string, { version: number; tick: number; field: Field }>;
  foes: Map<number, Foe>; foeBuildings: Map<number, FoeBuilding>;
  clearedFoes: Map<number, number>; clearedBuildings: Map<number, number>; // tyhjäksi todettu piirrosmerkintä ei palaa kummittelemaan
  doubts: Doubt[];
  foeSeenAt: number;            // milloin vihollisen tukikohdasta on viimeksi saatu tietoa, -1 = ei koskaan
  readonly homeSpots: readonly Vec[]; // muiden pelaajien mahdolliset aloituspaikat (Mantereella spawnAnchors, Saaristossa ringHomes), järjestys ei muutu
  homeOwners: Map<number, PlayerId>; // aloituspaikan (homeSpots-indeksi) omistaja: paikka, jolla on sen vanhin nähty päärakennus, on sen kotipesä
  homeIds: Map<number, number>;  // aloituspaikka → päärakennus, jonka perusteella omistaja kirjattiin (pienin id = vanhin)
  ruins: Map<PlayerId, Vec>;    // kunkin vihollisen tuhotuksi todettu kotipesä tai sen jälkeen muualla tuhottu päärakennus (fledFrom)
  ruinsAt: Map<PlayerId, number>; // milloin rauniot todettiin: sitä ennen viimeksi nähty päärakennus ei siirrä niitä
  combed: Vec[];                // rauniot ja aloituspaikat, joista armeija on jo etsinyt paennutta kuningasta turhaan (foeBase)
  reserve: Cost;                // tähän säästetään: joukkoihin käytetään vain se, mikä jää yli
  outpost: Vec | null;          // minne huijaaminen toivoo väijytystornia
  alarm: number;                // askel, jolloin kotona viimeksi nähtiin uhka
  asked: Map<number, { first: number; last: number }>; // milloin kaukaisen joukon vointia on kysytty viime näkemän jälkeen
  beaten: boolean;              // vihollisen tukikohta on hävitetty: jäljellä on enää kuninkaan etsintä
  // Erikoistehtävissä olevat omat joukot (ilmaisku, maihinlasku, myöhemmin laivasto). Sota ja puolustus eivät käske niitä,
  // eivätkä ne ole m.soldiers-listassa. Tehtävän omistaja (air.ts) lisää ja poistaa ne.
  held: Set<number>;
  aboard: Set<number>;          // omat joukot kuljetuksen kyydissä juuri nyt: order() ei käske niitä
  // Nähdyt vihollisen lentävät (myös piirroksista, joten väärennös voi pelotella) ja milloin Air complex on viimeksi nähty.
  foeFliers: Map<number, { kind: UnitKind; x: number; y: number; tick: number }>;
  foeAirComplexAt: number;      // -1 = ei koskaan
  wings: { tick: number; used: number; sent: number[]; total: number }; // viestikyyhkyt: tällä ajatuksella käytetyt ja lähdöt (post.ts)
  // Saaristo (naval.ts). Mantereella isles on null, walk on sama taulukko kuin land, pledge on nolla ja shore null.
  isles: Isles | null;          // saaret omasta kartasta (isles.ts)
  walk: Uint8Array;             // maasto kävelijän reittihakuun: Saaristossa kaukainen tuntematon on vettä
  pledge: Cost;                 // laivaston matkoihin sidotut varat (uuden saaren päärakennus): talous säästää ne
  shore: Vec | null;            // oma ranta, jolle vihollisen maihinnousua odotetaan
  idleIsles: number[];          // saaret, joilla vapaalle työläiselle ei viimeksi löytynyt kultaa eikä puuta (economy.ts)
}

export function createMind(game: Game, skill: Skill, dice: Dice): Mind {
  const v = game.view(), king = v.own.find((u) => u.kind === 'commander'), start = king ? { x: king.x, y: king.y } : { ...v.base };
  const mapSize = v.mapSize ?? (v.liveTerrain.length >= 4 ? mapSizeOf(v.liveTerrain) : MAP_SIZE), N2 = mapSize * mapSize;
  // Saaristossa aloitussaaret ovat kehällä tasavälein; muualla aloituspaikat ovat kiinteät.
  const islands = v.mapKind === 'archipelago', players = v.players?.length ?? (v.ally ? 4 : 2);
  const homeSpots: Vec[] = (islands ? ringHomes(start, mapSize, players) : spawnAnchors(mapSize)).filter((p) => gap(p, start) > 16);
  const foeHomes = [...homeSpots];
  for (let i = foeHomes.length - 1; i > 0; i--) {
    const j = Math.floor(dice.next() * (i + 1));
    [foeHomes[i], foeHomes[j]] = [foeHomes[j], foeHomes[i]];
  }
  if (foeHomes.length === 0) foeHomes.push({ x: mapSize - start.x, y: mapSize - start.y });
  const m: Mind = {
    game, skill, dice, mapSize, v, tick: v.tick, start, home: start, main: null, mine: null,
    foeHomes, guesses: [...foeHomes], forgotAt: -1, wiped: [], lost: [], homesFrom: -1, blindSince: v.tick, foeGone: false, foeHomesChecked: [], front: start, king: null, workers: [], soldiers: [], minis: [],
    land: new Uint8Array(N2).fill(T.UNKNOWN), landAt: new Int32Array(N2).fill(-1), eyes: new Uint8Array(N2), landVersion: 0, chartVersion: -1, wasFrozen: false,
    bridges: new Set(), fields: new Map(), foes: new Map(), foeBuildings: new Map(), clearedFoes: new Map(), clearedBuildings: new Map(), doubts: [], foeSeenAt: -1, homeSpots, homeOwners: new Map(), homeIds: new Map(), ruins: new Map(), ruinsAt: new Map(), combed: [], reserve: { gold: 0, wood: 0 }, outpost: null, alarm: -1e9, asked: new Map(), beaten: false,
    held: new Set(), aboard: new Set(), foeFliers: new Map(), foeAirComplexAt: -1, wings: { tick: -1, used: 0, sent: [], total: 0 },
    isles: null, walk: new Uint8Array(0), pledge: { gold: 0, wood: 0 }, shore: null, idleIsles: [],
  };
  m.walk = m.land;
  if (islands) m.isles = islesOf(m.land, mapSize, -1, m.tick, null);
  look(m);
  return m;
}

/** Lukee uuden näkymän ja päivittää muistin. */
export function look(m: Mind): void {
  const v = (m.v = m.game.view());
  m.tick = v.tick;
  m.king = null; m.workers = []; m.soldiers = []; m.minis = [];
  m.aboard.clear();
  for (const u of v.own) {
    if (u.thrall || isGone(m, u)) continue; // hallittuja vihollisia ohjaa huijaaminen
    if (u.aboard) m.aboard.add(u.id);
    if (u.kind === 'commander') m.king = u;
    else if (u.kind === 'worker') { if (!m.isles || !m.held.has(u.id)) m.workers.push(u); } // merimatkalla olevia talous ei käske
    else if (u.kind === 'minicommander') { if (!m.isles || !m.held.has(u.id)) m.minis.push(u); } // Saaristossa merimatkalla oleva ei johda
    else if (isSoldier(u.kind) && !m.held.has(u.id) && !u.aboard) m.soldiers.push(u);
  }
  const mains = v.buildings.filter((b) => isMain(b.kind) && b.progress === 1);
  m.main = mains.find((b) => b.id === m.main?.id) ?? least(mains, (b) => gap(centreOf(b), m.king ?? m.home)) ?? null;
  if (m.main) m.home = centreOf(m.main);
  seeLand(m);
  // Saaret lasketaan uudestaan, kun maasto on muuttunut, mutta enintään parin sekunnin välein (koko kartta käydään läpi).
  if (m.isles && m.isles.landVersion !== m.landVersion && (m.tick - m.isles.tick >= 2 * SECOND || m.isles.landVersion < 0)) m.isles = islesOf(m.land, m.mapSize, m.landVersion, m.tick, m.isles);
  m.walk = m.isles ? m.isles.walk : m.land;
  seeFoes(m);
  const target = foeBase(m), d = gap(m.home, target) || 1;
  m.front = { x: (target.x - m.home.x) / d, y: (target.y - m.home.y) / d };
}

const ASK_AGAIN = 90 * SECOND, GIVE_UP = 150 * SECOND;
const mapScale = (m: Mind): number => Math.max(1, m.mapSize / MAP_SIZE);

/** Joukkoa on etsitty eikä löydetty, tai siitä ei ole kuultu pitkään aikaan: sen uskotaan kaatuneen. */
export function isGone(m: Mind, u: OwnView): boolean {
  const asked = u.live ? undefined : m.asked.get(u.id);
  return asked !== undefined && asked.first > u.seenAt && ((u.missing && !u.awaiting) || m.tick - asked.first > GIVE_UP * mapScale(m));
}
export function noteAsked(m: Mind, us: readonly OwnView[]): void {
  for (const u of us) { const old = m.asked.get(u.id); m.asked.set(u.id, { first: old && old.first > u.seenAt ? old.first : m.tick, last: m.tick }); }
}
/** Onko tekoälyllä vähintään yksi vapaa viestinviejä kaukokäskyä varten. */
export const hasFreeMessenger = (m: Mind): boolean =>
  m.v.own.some((u) => u.kind === 'messenger' && !u.thrall && !u.busy && !u.missing);

/** Kauan kuulumattomista kysytään viestinviejällä. Samalla kaatuneiden ruoka vapautuu. Väijyvä ruutikärry on tarkoituksella yksin:
 *  siitä kysytään harvoin. Lennossa olevasta kyyhkystä ei kysytä, eikä luurangoista, joilla ei ole omia käskyjä. */
const STRANDED = 3 * MINUTE;
export function askSilent(m: Mind, patience: number): void {
  if (!hasFreeMessenger(m)) return;
  const s = mapScale(m);
  const tightFood = m.v.resources.foodCap - m.v.resources.foodUsed < 12;
  const loner = (u: OwnView): boolean => u.kind === 'scout' || u.kind === 'spy' || u.kind === 'worker' || u.kind === 'griffinRider';
  // Kaivava tai hakkaava työläinen käy kuorman kanssa kotona ja näkyy taas. Näin kauan kuulumaton on jäänyt jouten (esim. täysi kaivos).
  const lost = (u: OwnView): boolean => u.kind === 'worker' && m.tick - u.seenAt > STRANDED * s;
  const silent = m.v.own.filter((u) => !u.live && !u.awaiting && !u.thrall && !u.raised && u.kind !== 'messenger' && u.kind !== 'pigeon' && !isGone(m, u)
    && (tightFood || lost(u) || !(loner(u) || u.trap))
    && m.tick - u.seenAt > (u.trap ? 300 : loner(u) ? 130 : patience / SECOND) * SECOND * s && m.tick - (m.asked.get(u.id)?.last ?? -1e9) > ASK_AGAIN * s);
  if (silent.length === 0) return;
  noteAsked(m, silent);
  m.game.command({ unitIds: silent.map((u) => u.id), kind: 'none', points: [], returnHome: true });
}

// ---- Maasto ----

const isWaterOrIce = (t: number): boolean => t === T.WATER || t === T.ICE;
const CROSSING = (t: number): boolean => t === T.WATER || t === T.ICE || t === T.BRIDGE || t === T.MOUNTAIN;
const waterIceShift = (a: number, b: number): boolean => isWaterOrIce(a) && isWaterOrIce(b);

export const sightMul = (m: Mind): number => m.v.climate?.sightMul ?? 1;
export const lightMul = (m: Mind): number => m.v.climate?.lightMul ?? 1;
export const thawWarning = (m: Mind): boolean => m.v.climate?.thawWarning === true;

function seeLand(m: Mind): void {
  const { v, land, landAt, eyes } = m, { chart, liveTerrain } = v;
  let news = false;

  // Globaali tieto joen jäätymisestä ja sulamisesta: päivitetään m.land ilman väärennösepäilyä.
  const nowFrozen = v.climate ? (v.climate.season === 'winter' || v.climate.thawWarning) : false;
  if (nowFrozen !== m.wasFrozen) {
    m.wasFrozen = nowFrozen;
    let shifted = false;
    if (nowFrozen) {
      for (let i = 0; i < land.length; i++) {
        if (land[i] === T.WATER && (chart.terrain[i] === T.ICE || liveTerrain[i] === T.ICE)) {
          land[i] = T.ICE;
          shifted = true;
        }
      }
    } else {
      for (let i = 0; i < land.length; i++) {
        if (land[i] === T.ICE) {
          land[i] = T.WATER;
          shifted = true;
        }
      }
    }
    if (shifted) { news = true; m.fields.clear(); }
  }

  if (m.chartVersion !== v.chartVersion) {
    m.chartVersion = v.chartVersion;
    for (let i = 0; i < m.land.length; i++) {
      if (chart.seenAt[i] <= landAt[i] || chart.terrain[i] === T.UNKNOWN) continue;
      const was = land[i], now = nowFrozen || chart.terrain[i] !== T.ICE ? chart.terrain[i] : T.WATER; // säävelhon jääsilta sulaa pian: se on vettä
      landAt[i] = chart.seenAt[i];
      if (was === now) continue;
      // Vesi, jää, silta ja vuori eivät muutu: omat silmät voittavat piirroksen, ja kahden piirroksen ristiriita on epäilyttävä.
      // Joen jäätyminen ja sulaminen (WATER <-> ICE) ovat kuitenkin luonnollisia eikä väärennöksiä.
      if (!waterIceShift(was, now) && was !== T.UNKNOWN && (CROSSING(was) || CROSSING(now)) && now !== T.BUILDING && was !== T.BUILDING) {
        doubt(m, i);
        if (eyes[i]) continue;
      }
      land[i] = now; news = true;
      if (now === T.BRIDGE) m.bridges.add(i);
    }
  }
  const N = m.mapSize;
  for (const l of v.lights) {
    const r = l.r - 0.5;
    for (let y = Math.max(0, Math.ceil(l.y - r - 0.5)); y <= Math.min(N - 1, l.y + r - 0.5); y++) {
      for (let x = Math.max(0, Math.ceil(l.x - r - 0.5)); x <= Math.min(N - 1, l.x + r - 0.5); x++) {
        const i = y * N + x;
        if (landAt[i] === m.tick && eyes[i]) continue;
        const dx = x + 0.5 - l.x, dy = y + 0.5 - l.y;
        if (dx * dx + dy * dy > r * r || liveTerrain[i] === T.UNKNOWN) continue;
        landAt[i] = m.tick; eyes[i] = 1;
        const was = land[i], now = nowFrozen || liveTerrain[i] !== T.ICE ? liveTerrain[i] : T.WATER;
        if (was === now) continue;
        if (!waterIceShift(was, now) && was !== T.UNKNOWN && CROSSING(was) && CROSSING(now)) doubt(m, i);
        land[i] = now; news = true;
        if (now === T.BRIDGE) m.bridges.add(i); else m.bridges.delete(i);
      }
    }
  }
  if (news) m.landVersion++;
}

function doubt(m: Mind, tile: number): void {
  const at = { x: (tile % m.mapSize) + 0.5, y: Math.floor(tile / m.mapSize) + 0.5 }, near = m.doubts.find((d) => gap(d.at, at) < 8);
  if (near) { if (m.tick - near.tick > 30 * SECOND) { near.tick = m.tick; near.checked = false; } return; }
  m.doubts.push({ at, tick: m.tick, checked: false });
  if (m.doubts.length > 12) m.doubts.shift();
}

/** Onko paikka juuri nyt valossa. */
export function lit(m: Mind, p: Vec, slack = 0): boolean {
  if (slack < 0) return m.v.lights.some((l) => gap(l, p) <= l.r - slack);
  const g = lightGrid(m.v.lights), cell = g.cells[cellOf(p.y, g.side) * g.side + cellOf(p.x, g.side)];
  return cell !== undefined && cell.some((l) => gap(l, p) <= l.r - slack);
}

// Valot soluihin: lit() käy läpi vain pisteen solun valot eikä kaikkia (vihollisia ja rakennuksia on satoja, valoja myös).
// Valo on jokaisessa solussa, johon sen säde (ja ruudun vara) ulottuu, joten tulos on sama kuin kaikkien valojen läpikäynnillä.
// Näkymän valot eivät muutu sen jälkeen, kun näkymä on tehty, joten ruudukko tehdään kerran näkymää kohti.
type Light = GameView['lights'][number];
interface LightGrid { side: number; cells: (Light[] | undefined)[] }
const LIGHT_CELL = 8, lightGrids = new WeakMap<readonly Light[], LightGrid>();
const cellOf = (v: number, side: number): number => Math.max(0, Math.min(side - 1, Math.floor(v / LIGHT_CELL)));
function lightGrid(lights: readonly Light[]): LightGrid {
  let g = lightGrids.get(lights);
  if (g) return g;
  let far = 0;
  for (const l of lights) far = Math.max(far, l.x + l.r + 1, l.y + l.r + 1);
  const side = Math.max(1, Math.ceil(far / LIGHT_CELL) + 1), cells: (Light[] | undefined)[] = new Array(side * side);
  for (const l of lights) {
    const r = l.r + 1; // ruudun vara: pyöristys ei voi pudottaa rajalla olevaa pistettä väärään soluun
    const x0 = cellOf(l.x - r, side), x1 = cellOf(l.x + r, side), y0 = cellOf(l.y - r, side), y1 = cellOf(l.y + r, side);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) (cells[y * side + x] ??= []).push(l);
  }
  lightGrids.set(lights, (g = { side, cells }));
  return g;
}

/** Etäisyydet paikasta. Lasketaan uudestaan, kun maasto on muuttunut, mutta enintään muutaman sekunnin välein. */
export function fieldFrom(m: Mind, name: string, at: Vec, extra: Uint8Array | null = null): Field {
  const old = m.fields.get(name), cooldown = Math.round(5 * mapScale(m)) * SECOND, version = m.isles ? m.isles.version : m.landVersion;
  if (old && old.field.start === tileAt(at, m.mapSize) && (old.version === version || m.tick - old.tick < cooldown)) return old.field;
  const field = explore(m.walk, at, extra);
  m.fields.set(name, { version, tick: m.tick, field });
  return field;
}

// ---- Viholliset ----

function seeFoes(m: Mind): void {
  const { v, foes, foeBuildings } = m;
  for (const f of foes.values()) f.seen = false;
  for (const e of v.enemies) {
    foes.set(e.id, { id: e.id, kind: e.kind, x: e.x, y: e.y, tick: m.tick, health: e.hp / e.maxHp, seen: true, sketch: false, mark: foes.get(e.id)?.mark ?? null });
  }
  for (const k of v.chart.marks.values()) {
    if (k.tick <= (m.clearedFoes.get(k.id) ?? -1)) continue;
    const f = foes.get(k.id);
    if (!f || k.tick > f.tick) foes.set(k.id, { id: k.id, kind: k.kind, x: k.x, y: k.y, tick: k.tick, health: 1, seen: false, sketch: true, mark: { x: k.x, y: k.y, tick: k.tick } });
    else if (f.mark?.tick !== k.tick) f.mark = { x: k.x, y: k.y, tick: k.tick };
  }
  for (const f of foes.values()) {
    if (f.seen) continue;
    // Paikka on sen jälkeen nähty tyhjänä, joko itse tai scoutin silmin, tai merkintä on poissa kartalta, josta se tiedettiin. Omin silmin
    // nähty unohtuu samalla, ellei merkintä kadonnut siksi, että sen vanhassa paikassa käytiin: joukko on silloin vain liikkunut.
    const wiped = !v.chart.marks.has(f.id) && (f.sketch || (f.mark !== null && v.chart.seenAt[tileAt(f.mark, m.mapSize)] <= f.mark.tick + SECOND));
    if (lit(m, f, 1) || wiped || (v.chart.seenAt[tileAt(f, m.mapSize)] > f.tick + SECOND && !v.chart.marks.has(f.id)) || m.tick - f.tick > 12 * MINUTE) {
      if (wiped) m.foeFliers.delete(f.id);
      foes.delete(f.id);
      m.clearedFoes.set(f.id, Math.max(m.clearedFoes.get(f.id) ?? -1, f.tick));
    }
  }

  for (const b of v.chart.buildings.values()) {
    if (b.tick <= (m.clearedBuildings.get(b.id) ?? -1)) continue;
    noteHome(m, b);
    const old = foeBuildings.get(b.id);
    if (!old || b.tick > old.tick) foeBuildings.set(b.id, { ...b, hp: old?.hp ?? BUILDINGS[b.kind].hp, ready: true, sketch: true, charted: b.tick });
    else if (old.charted !== b.tick) old.charted = b.tick;
  }
  const now = new Set<number>();
  for (const b of v.enemyBuildings) {
    now.add(b.id);
    noteHome(m, b);
    foeBuildings.set(b.id, { id: b.id, kind: b.kind, x: b.x, y: b.y, size: b.size, tick: m.tick, hp: b.hp, ready: b.progress === 1, owner: b.owner, sketch: false, charted: foeBuildings.get(b.id)?.charted ?? -1 });
  }
  const mine = m.game.remembered?.();
  const blanks: Vec[] = []; // rakennukset, joiden ympäristössä ei kartan mukaan ole vihollista
  const forgot: Vec[] = []; // kartalta kadonneet päärakennukset
  const partial: Vec[] = []; // kadonneet muut rakennukset, joiden ympäristö on kartan mukaan tyhjä
  for (const b of foeBuildings.values()) {
    if (now.has(b.id)) continue;
    const c = centreOf(b), known = v.chart.buildings.has(b.id);
    // Kartalta puuttuva rakennus unohtuu, myös omin silmin nähty: joko merkintä on pyyhitty tai paikassa on käyty eikä siinä ole mitään.
    // Sitä ei ole itse nähty tuhottuna, joten se ei kerro raunioista eikä vihollisen paosta mitään.
    if (!known && !lit(m, c, 0.5)) {
      const at = v.chart.seenAt[tileAt(c, m.mapSize)];
      // Omin silmin nähty voi olla pyyhitty jo ennen kuin se ehti kartalle. Silloin vain oma muisti kertoo sen.
      const blank = (b.charted >= 0 && at <= b.charted + SECOND) || (!b.sketch && mine !== undefined && !mine.has(b.id));
      if (!blank && at <= b.tick + SECOND) continue; // kartta ei kerro paikasta mitään uutta
      foeBuildings.delete(b.id);
      forgetHome(m, b.id);
      // Kun kartalla ei ole lähellä muitakaan rakennuksia, koko paikka on kartan mukaan tyhjä, eikä yksi rakennus vain ole tuhoutunut.
      if (blank || !chartedNear(m, c)) blanks.push(c);
      if (isMain(b.kind)) forgot.push(c); else if (!chartedNear(m, c)) partial.push(c);
      continue;
    }
    if (lit(m, c, 0.5)) {
      foeBuildings.delete(b.id);
      m.clearedBuildings.set(b.id, Math.max(m.clearedBuildings.get(b.id) ?? -1, b.tick));
      // Elossa olevan vihollisen kotipesä on tuhottu. Kaatuneen rauniot eivät kerro mitään, eikä laajennuksen päärakennus
      // (myös kaatuneen entiselle aloituspaikalle rakennettu): koti on silloin muualla. Kun kotipesä on jo tuhottu, sen jälkeen
      // muualla tuhottu päärakennus (uusi tukikohta) on tuoreempi tieto, ja rauniot siirtyvät sinne. Muut rakennukset eivät siirrä
      // niitä: tukikohdan laidoilla ja kaukana yksinään olevat eivät kerro, minne kuningas pakeni. RUINS_MOVE on sama kuin
      // piirityksen raja (war.ts siege), jota kauempaa armeija lähtisi marssimaan raunioille. Tuoreempi tarkoittaa, että rakennus
      // nähtiin pystyssä vielä raunioiden toteamisen jälkeen: ennen kotia tuhottu laajennus, jonka katoaminen huomataan vasta
      // myöhemmin, veisi etsinnän poispäin siitä, minne kuningas pakeni.
      if (b.owner !== undefined && v.players?.some((p) => p.id === b.owner && p.alive)) {
        const home = homeAt(m, b), ruin = m.ruins.get(b.owner), fresh = !ruin || b.tick > (m.ruinsAt.get(b.owner) ?? -1);
        if (fresh && ((home >= 0 && m.homeOwners.get(home) === b.owner) || (ruin && isMain(b.kind) && gap(ruin, c) > RUINS_MOVE))) {
          m.ruins.set(b.owner, c);
          m.ruinsAt.set(b.owner, m.tick);
          m.combed = [];
        }
      }
    }
  }
  // Silloin myös vieressä itse nähty unohtuu, vaikka tiedustelija olisi piirtänyt tukikohdasta vain osan ja se osa on pyyhitty.
  if (blanks.length > 0) {
    const by = (p: Vec): boolean => blanks.some((c) => gap(c, p) < WIPED_NEAR);
    for (const b of foeBuildings.values()) if (!now.has(b.id) && !v.chart.buildings.has(b.id) && by(centreOf(b))) { foeBuildings.delete(b.id); forgetHome(m, b.id); if (isMain(b.kind)) forgot.push(centreOf(b)); }
    for (const f of foes.values()) if (!f.seen && !v.chart.marks.has(f.id) && by(f)) { foes.delete(f.id); m.foeFliers.delete(f.id); }
  }
  // Lentävät muistetaan pidempään kuin muut: niihin varaudutaan torneilla ja hävittäjillä.
  for (const f of foes.values()) {
    if (!isRaider(f.kind)) continue;
    const old = m.foeFliers.get(f.id);
    if (!old || f.tick > old.tick) m.foeFliers.set(f.id, { kind: f.kind, x: f.x, y: f.y, tick: f.tick });
  }
  for (const [id, f] of m.foeFliers) if (m.tick - f.tick > 8 * MINUTE) m.foeFliers.delete(id);
  for (const b of foeBuildings.values()) if (b.kind === 'airComplex') m.foeAirComplexAt = Math.max(m.foeAirComplexAt, b.tick);
  // Tukikohdasta on voitu nähdä vain osa ilman päärakennusta. Kun sekin on pyyhitty eikä muuta tiedetä, tukikohta on unohtunut.
  if (foeBuildings.size === 0) forgot.push(...partial);
  guessHomes(m, forgot);
  // Milloin vihollisen kotia on katsottu viimeksi.
  const base = foeBase(m);
  let at = v.chart.seenAt[tileAt(base, m.mapSize)];
  if (lit(m, base)) at = m.tick;
  for (const b of foeBuildings.values()) if (gap(centreOf(b), base) < 12) at = Math.max(at, b.tick);
  m.foeSeenAt = at > 0 && (at > m.homesFrom || foeBuildings.size > 0) ? at : -1;
  if (knowsFoe(m)) m.blindSince = -1; else if (m.blindSince < 0) m.blindSince = m.tick;
}

const WIPED_NEAR = 16;
/** Onko kartalla vihollisen rakennuksia paikan lähellä. */
function chartedNear(m: Mind, c: Vec): boolean {
  for (const b of m.v.chart.buildings.values()) if (gap(centreOf(b), c) < WIPED_NEAR) return true;
  return false;
}
/** Pyyhitty päärakennus ei enää kerro, kenen kotipesä aloituspaikalla on. */
function forgetHome(m: Mind, id: number): void {
  for (const [i, main] of m.homeIds) if (main === id) { m.homeIds.delete(i); m.homeOwners.delete(i); }
}

/** Kuinka suuri osa arvauksen ympäristöstä on nähty arvausten tutkimisen alettua. */
const shareOf = (m: Mind, p: Vec): number => Math.max(seenShare(m.v.chart.seenAt, p, m.mapSize, m.homesFrom), seenShare(m.landAt, p, m.mapSize, m.homesFrom));
function foeBy(m: Mind, p: Vec): boolean {
  for (const b of m.foeBuildings.values()) if (gap(centreOf(b), p) <= 16) return true;
  for (const f of m.foes.values()) if (gap(f, p) <= 16) return true;
  return false;
}
/**
 * Aloituspaikka-arvaukset: tutkitut ja tyhjiksi todetut karsitaan, mutta vähintään yksi jätetään aina. Kun tieto tukikohdasta katoaa
 * kartalta (forgot), viimeinen arvaus osoittaisi yhä oikeaan paikkaan, vaikka mitään tietoa ei ole. Silloin jäljelle jäävät vain
 * paikat, joita ei ole nähty tyhjinä ja joista tukikohta ei juuri kadonnut. Jos kaikki on jo nähty, mikä tahansa niistä on yhtä
 * mahdollinen, ja ne tutkitaan uudestaan.
 */
function guessHomes(m: Mind, forgot: readonly Vec[]): void {
  if (m.forgotAt >= 0) {
    let found = false;
    for (const b of m.foeBuildings.values()) if (isMain(b.kind) && b.tick > m.forgotAt) { found = true; break; }
    if (found) { m.forgotAt = m.homesFrom = -1; m.wiped = []; m.foeGone = false; keepHomes(m, m.foeHomes.filter((p) => m.guesses.includes(p)), m.guesses); }
  }
  if (forgot.length > 0) {
    m.forgotAt = m.tick; m.foeGone = false;
    for (const c of forgot) m.wiped.push({ x: c.x, y: c.y, tick: m.tick });
    m.lost = [...m.lost.filter((c) => m.tick - c.tick < 10 * MINUTE), ...forgot.map((c) => ({ x: c.x, y: c.y, tick: m.tick }))];
    keepHomes(m, m.guesses.filter((p) => !m.v.allyBuildings.some((b) => gap(centreOf(b), p) < 18) && (foeBy(m, p) || (shareOf(m, p) < 0.9 && forgot.every((c) => gap(c, p) > 16)))));
    if (m.foeHomes.length === 0) searchAgain(m);
  }
  m.foeHomesChecked = [];
  for (let i = m.foeHomes.length - 1; i >= 0; i--) {
    const p = m.foeHomes[i], share = shareOf(m, p);
    if (share < 0.9) { if (share >= 0.6) m.foeHomesChecked.push(p); continue; } // osa voi jäädä vuorten taakse iäksi
    if (foeBy(m, p)) continue;
    if (m.foeHomes.length > 1) m.foeHomes.splice(i, 1);
    else if (m.forgotAt >= 0 && !m.foeGone) { if (m.homesFrom < 0) searchAgain(m); else m.foeGone = true; break; }
    else break;
  }
}
/** Jäljelle jäävät arvaukset. Jos niitä ei ole, tilalle tulevat varalla olevat (spare): foeBase tarvitsee aina ainakin yhden paikan. */
const keepHomes = (m: Mind, homes: readonly Vec[], spare: readonly Vec[] = []): void => { m.foeHomes.splice(0, m.foeHomes.length, ...(homes.length > 0 ? homes : spare)); };
/**
 * Kaikki arvaukset palaavat. Ensin se, jossa on käyty kauimmin sitten: juuri tyhjänä nähty on epätodennäköisin. Paikka, josta tukikohta
 * katosi, lasketaan nähdyksi silloin. Kun myös maasto on pyyhitty, kartta kertoo siitä vain vanhan ajan, ja se olisi muuten ensimmäisenä.
 */
function searchAgain(m: Mind): void {
  const seen = (p: Vec): number => Math.max(...m.wiped.map((c) => (gap(c, p) <= 16 ? c.tick : -1)), m.v.chart.seenAt[tileAt(p, m.mapSize)], m.landAt[tileAt(p, m.mapSize)]);
  const all = [...m.guesses, ...(m.guesses.length < 2 ? isleGuesses(m) : [])].filter((p) => !m.v.allyBuildings.some((b) => gap(centreOf(b), p) < 18));
  m.homesFrom = m.tick;
  keepHomes(m, all.map((p, i) => ({ p, i, at: seen(p) })).sort((a, b) => a.at - b.at || a.i - b.i).map((o) => o.p), m.guesses);
}
/** Kahden pelaajan Saaristossa aloituspaikkoja on vain yksi. Kun vihollinen ei kartan mukaan ole siellä, se voi olla millä tahansa isolla saarella. */
function isleGuesses(m: Mind): Vec[] {
  if (!m.isles) return [];
  const { id, tiles, count } = m.isles, N = m.mapSize, sum = Array.from({ length: count + 1 }, () => ({ x: 0, y: 0 }));
  for (let i = 0; i < id.length; i++) if (id[i] !== 0) { sum[id[i]!]!.x += i % N; sum[id[i]!]!.y += Math.floor(i / N); }
  const out: Vec[] = [];
  for (let k = 1; k <= count; k++) {
    const p = { x: sum[k]!.x / tiles[k]! + 0.5, y: sum[k]!.y / tiles[k]! + 0.5 };
    if (tiles[k]! >= HOME_ISLE && gap(p, m.home) > 16 && id[tileAt(m.home, N)] !== k && m.guesses.every((g) => gap(g, p) > 16)) out.push(p);
  }
  return out;
}
const HOME_ISLE = 150; // näin monelle ruudulle mahtuu tukikohta

const RUINS_MOVE = 28;
/** Aloituspaikka (homeSpots-indeksi), jonka kohdalla vihollisen päärakennus on, tai -1. Päärakennus voi olla noin 8 ruudun päässä. */
function homeAt(m: Mind, b: { kind: BuildingKind; x: number; y: number; size: number; owner?: PlayerId }): number {
  if (!isMain(b.kind) || b.owner === undefined) return -1;
  const c = centreOf(b);
  return m.homeSpots.findIndex((a) => gap(a, c) <= 12);
}
/**
 * Kullakin omistajalla on yksi kotipesä: aloituspaikka, jolla on sen vanhin nähty päärakennus. Rakennusten id:t kasvavat
 * rakennusjärjestyksessä, ja pelaajan ensimmäinen päärakennus on sen koti. Toiselle aloituspaikalle (käyttämättömälle tai
 * kaatuneen entiselle) tai toisen kotipesään myöhemmin rakennettu päärakennus on laajennus, vaikka se nähtäisiin ensin:
 * muuten laajennus lukittuisi kodiksi, eikä oikean kodin tuho kertoisi mitään (h4-f4).
 */
function noteHome(m: Mind, b: { id: number; kind: BuildingKind; x: number; y: number; size: number; owner?: PlayerId }): void {
  const i = homeAt(m, b);
  if (i < 0) return;
  const owner = b.owner!, here = m.homeOwners.get(i);
  if (here !== undefined && m.homeIds.get(i)! <= b.id) return; // paikalla on jo vanhempi (tai sama) päärakennus
  let old = -1;
  for (const [j, o] of m.homeOwners) if (o === owner && j !== i) old = j;
  if (old >= 0) {
    if (m.homeIds.get(old)! <= b.id) return; // omistajan koti on muualla: tämä on laajennus
    // Aiemmin kodiksi luultu oli laajennus. Sen tuhosta kirjatut rauniot olivat vääriä: oikea koti on nähty pystyssä.
    m.homeOwners.delete(old); m.homeIds.delete(old);
    m.ruins.delete(owner); m.ruinsAt.delete(owner); m.combed = [];
  }
  m.homeOwners.set(i, owner); m.homeIds.set(i, b.id);
}

/** Kuinka suuri osa aloituspaikkaehdokkaan ympäristöstä on nähty askeleen since jälkeen (0, jos keskusta on näkemättä): keskusta ja lähes koko ±SEEN_REACH-alue. Oikea päärakennus voi olla
 *  ehdokkaasta noin 8 ruudun päässä (aloituspaikan hajonta ja kaivoksen luo siirretty päärakennus), joten pelkkä lähiympäristö ei riitä. */
const SEEN_REACH = 9;
function seenShare(seenAt: Int32Array, p: Vec, size: number, since: number): number {
  const cx = Math.floor(p.x), cy = Math.floor(p.y);
  const at = (dx: number, dy: number): number => {
    const x = Math.max(0, Math.min(size - 1, cx + dx)), y = Math.max(0, Math.min(size - 1, cy + dy));
    return seenAt[y * size + x];
  };
  if (at(0, 0) <= since) return 0;
  let seen = 0, all = 0;
  for (let dy = -SEEN_REACH; dy <= SEEN_REACH; dy += 3) for (let dx = -SEEN_REACH; dx <= SEEN_REACH; dx += 3) { all++; if (at(dx, dy) > since) seen++; }
  return seen / all;
}

/** Tiedossa oleva vihollisen tukikohta: lähin tunnettu päärakennus tai muu rakennus. null = yhtään rakennusta ei tunneta. */
export function foeSite(m: Mind): Vec | null {
  const mains: Vec[] = [];
  for (const b of m.foeBuildings.values()) if (isMain(b.kind)) mains.push(centreOf(b));
  if (mains.length > 0) return least(mains, (p) => gap(p, m.home))!;
  return least([...m.foeBuildings.values()].map(centreOf), (p) => gap(p, m.home)) ?? null;
}
/** Tiedetäänkö vihollisen paikasta jotain: rakennus, kuningas tai viimeisen vihollisen rauniot. Aloituspaikka-arvaus ei ole tietoa. */
export const knowsFoe = (m: Mind): boolean => m.foeBuildings.size > 0 || foeKing(m) !== null || fledFrom(m) !== null;
/**
 * Missä päin vihollinen on tai mistä sitä etsitään: tiedossa oleva tukikohta (foeSite), muuten lähin tutkimaton arvaus. Paikka on aina
 * olemassa, joten se kelpaa suunnaksi, varovaisuuteen ja etsintään. Se ei kerro, tiedetäänkö tukikohtaa: hyökkäys, ansat ja huijaukset
 * kysyvät sen erikseen (foeSite, knowsFoe).
 */
export function foeBase(m: Mind): Vec {
  const site = foeSite(m);
  if (site) return site;
  const fled = fledFrom(m);
  if (fled) return (m.combed.some((p) => gap(p, fled) < 1) && nextGuess(m, fled)) || fled;
  // Pyyhityn tukikohdan jälkeen arvaukset käydään läpi omassa järjestyksessään (searchAgain).
  if (m.homesFrom >= 0) return m.foeHomes.find((p) => !m.foeHomesChecked.includes(p)) ?? m.foeHomes[0];
  return least(m.foeHomes, (p) => gap(p, m.home) + (m.foeHomesChecked.includes(p) ? 1000 : 0)) ?? m.foeHomes[0];
}
/**
 * FFA: viimeisen vihollisen kotipesä (päärakennus aloituspaikalla) ja kaikki muut tunnetut rakennukset on hävitetty. Sen kuningas on paennut raunioilta
 * jonnekin lähelle, joten etsintä alkaa sieltä eikä aloituspaikka-arvauksista (ne voivat olla vuorten keskellä, jolloin niitä ei
 * koskaan karsita). Kun vihollisia on vielä kaksi, seuraava hyökkäys menee aloituspaikka-arvauksiin kuten ennenkin.
 */
export function fledFrom(m: Mind): Vec | null {
  const players = m.v.players;
  if (!m.v.ffa || !players || m.foeBuildings.size > 0) return null;
  const alive = players.filter((p) => p.alive);
  if (alive.length !== 2) return null; // itse ja viimeinen vihollinen
  for (const p of alive) { const at = m.ruins.get(p.id); if (at) return at; }
  return null;
}
/**
 * Raunioilta ei löytynyt kuningasta. Tuhottu kotipesä on voinut olla vain laajennus tyhjän aloituspaikan vieressä, ja oikea koti on silloin jossain
 * tutkimattomassa aloituspaikassa. Ne käydään läpi raunioita lähin ensin, koska laajennukset tehdään kodin lähelle. Vuorten sulkemaan
 * paikkaan ei pääse, joten sitä ei yritetä. Saaristossa vastapäisen saaren arvauksen valitsee laivasto, joten siellä tätä ei käytetä.
 */
function nextGuess(m: Mind, fled: Vec): Vec | undefined {
  if (m.isles) return undefined;
  const field = fieldFrom(m, 'home', m.home), open = (p: Vec): boolean => { const near = pointOf(openNear(m.walk, p), m.mapSize); return gap(near, p) < 12 && reaches(field, near); };
  return least(m.foeHomes.filter((p) => gap(p, fled) > 16 && !m.combed.some((c) => gap(c, p) < 1) && open(p)), (p) => gap(p, fled));
}
/** Armeija on etsinyt tukikohta-arvauksen ympäristön tyhjin toimin. Palauttaa, onko seuraava paikka tiedossa: silloin armeija jatkaa sinne koossa. */
export function combThrough(m: Mind): boolean {
  if (!fledFrom(m)) return false;
  m.combed.push(foeBase(m));
  return !m.combed.some((p) => gap(p, foeBase(m)) < 1);
}
/** Kaikki tunnetut vihollisen rakennukset on hävitetty tai todettu kadonneiksi: vihollinen on siirtynyt jonnekin, mitä ei tiedetä. */
export const foeLost = (m: Mind): boolean => m.foeBuildings.size === 0 && (m.clearedBuildings.size > 0 || m.foeGone);
/** Tukikohta on pyyhkiytynyt kartalta, eikä uutta tietoa vihollisesta vielä ole: ensin tiedustellaan. */
export const foeForgotten = (m: Mind): boolean => m.forgotAt >= 0 && !m.foeGone && m.foeBuildings.size === 0 && !foeKing(m);
export const foeKing = (m: Mind): Foe | null => least([...m.foes.values()].filter((f) => f.kind === 'commander'), (f) => gap(f, m.home) - f.tick * 1e-3) ?? null;

export const upgradesOf = (v: GameView): number => v.upgrades.weapons + v.upgrades.armor;
export const powerOf = (m: Mind, us: readonly OwnView[]): number => {
  const up = upgradesOf(m.v);
  let s = 0;
  for (const u of us) s += valueOf(u.kind, m.v.faction, up) * (0.35 + 0.65 * (u.hp / u.maxHp));
  return s;
};
export const foePower = (m: Mind, fs: Iterable<Foe>): number => {
  let s = 0;
  for (const f of fs) s += valueOf(f.kind, m.v.enemyFaction) * (0.35 + 0.65 * f.health);
  return s;
};
/** Maajoukkoja uhkaavat viholliset paikan lähellä, enintään age askelta vanhan tiedon mukaan. Hävittäjä ei ole uhka maassa. */
export function foesNear(m: Mind, at: Vec, r: number, age: number): Foe[] {
  const out: Foe[] = [];
  for (const f of m.foes.values()) if (hitsGround(f.kind) && m.tick - f.tick <= age && gap(f, at) <= r) out.push(f);
  return out;
}
export function towersNear(m: Mind, at: Vec, r: number): FoeBuilding[] {
  const out: FoeBuilding[] = [];
  for (const b of m.foeBuildings.values()) if (b.ready && isTower(b.kind) && gap(centreOf(b), at) <= r) out.push(b);
  return out;
}

// ---- Käskyt ----

/** Rantaveteen osuva maali siirretään viereiseen maaruutuun: sinne käsketyt maajoukot jäisivät veteen hitaina ja haavoittuvina.
 *  Kauemmas veteen osuvan maalin peli siirtää itse maalle. Laivat ja lentävät saavat maalinsa sellaisenaan. */
function ashore(m: Mind, ids: readonly number[], points: Vec[]): Vec[] {
  const p = points[points.length - 1]!, N = m.mapSize, t = tileAt(p, N);
  if (m.land[t] !== T.WATER) return points;
  const x = t % N, dry = [x > 0 ? t - 1 : -1, x < N - 1 ? t + 1 : -1, t - N, t + N].find((n) => m.land[n] === T.GRASS);
  if (dry === undefined || !m.v.own.some((u) => ids.includes(u.id) && !isShip(u.kind) && !flies(u.kind))) return points;
  return [...points.slice(0, -1), { x: (dry % N) + 0.5, y: Math.floor(dry / N) + 0.5 }];
}
/** Liike- tai hyökkäyskäsky. Kyydissä olevia ei käsketä: käsky jäisi odottamaan purkua ja veisi ne väärään paikkaan.
 *  Kaukaisille se lähtee kyyhkyllä, kun taso sitä käyttää (urgent = kiireinen käsky). Palauttaa, lähtikö se kyyhkyllä. */
export function order(m: Mind, us: readonly { id: number }[], kind: 'move' | 'attack', points: Vec[], more: Partial<CommandSpec> = {}, urgent = false): boolean {
  const ids = us.map((u) => u.id).filter((id) => !m.aboard.has(id));
  if (ids.length === 0 || points.length === 0) return false;
  const spec: CommandSpec = { unitIds: ids, kind, points: more.targetId ? points : ashore(m, ids, points), ...more }, winged = byWing(m, spec, urgent);
  m.game.command(spec);
  return winged;
}

/** Voiko joukolle antaa uuden tehtävän: joutilas aina, jumiin jäänyt ('blocked' säilyy uuteen käskyyn asti) kerran 20 sekunnissa. */
export const jobless = (m: Mind, u: OwnView): boolean => u.state === 'idle' || (u.state === 'blocked' && m.tick % (20 * SECOND) < Math.max(SECOND, m.skill.pace)); // helppo ajattelee harvemmin kuin sekunnin välein
export const ownCount = (m: Mind, kind: BuildingKind): number => m.v.buildings.filter((b) => satisfiesBuilding(b.kind, kind)).length;
export const ready = (m: Mind, kind: BuildingKind): BuildingView[] => m.v.buildings.filter((b) => satisfiesBuilding(b.kind, kind) && b.progress === 1);
export const unitCount = (m: Mind, kind: UnitKind): number =>
  m.v.own.filter((u) => u.kind === kind && !isGone(m, u) && !u.thrall).length + m.v.buildings.reduce((s, b) => s + b.queue.filter((q) => q.kind === kind).length, 0);
export const minute = (m: Mind): number => m.tick / MINUTE;
