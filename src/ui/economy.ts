// Rakentamisen, kouluttamisen ja resurssien puhdas logiikka. Ei DOMia.
import { grouped, localizedRecord, tr } from '../i18n';
import { BUILDINGS, buildingAllowed, DECOY_MAX, TOWER_UPGRADES, isTowerUpgrade, MAIN_UPGRADES, QUEUE_MAX, REPAIR, TRAINING, UNIT_LIMITS, UPGRADES, fullBuildingValue, isBuildingUpgrade, isMachine, isMainUpgrade, isResearch, isUpgrade, missingResearch, RESEARCH, researchAllowed, machineRepairValue, satisfiesBuilding, trainInfo, type Cost } from '../sim/data';
import { idx, inMap, MAP_SIZE, mapSizeOf, passable, T } from '../sim/types';
import type { AllyView, BuildingKind, BuildingView, EnemyBuildingView, Faction, GameView, MapKind, MineView, OwnView, PlaceResult, ProductKind, Resources, TrainResult, UnitKind, Vec } from '../sim/types';
import { checkYard, dockSides } from '../render/dock';
import { requiresResearchText, requiresText } from './names';

export const isBuilder = (k: UnitKind): boolean => k === 'worker' || k === 'commander';
/** Kuka saa aloittaa rakennuksen: kuningas vain päärakennuksen, työläinen kaikki. */
export const canStart = (k: UnitKind, b: BuildingKind): boolean => k === 'worker' || (k === 'commander' && b === 'main');

export const BUILD_GROUPS: readonly { readonly name: string; kinds: readonly BuildingKind[] }[] = [
  { get name() { return tr('Basic', 'Perus'); }, kinds: ['main', 'farm', 'barracks', 'lumberMill'] },
  { get name() { return tr('Tech', 'Kehitys'); }, kinds: ['blacksmith', 'stable', 'workshop', 'airComplex', 'shipyard', 'manaFountain', 'knowledgeTower', 'futuristicTech'] },
  { get name() { return tr('Defense', 'Puolustus'); }, kinds: ['scoutTower', 'archerTower', 'wall', 'gate'] },
];
const BUILD_ORDER: readonly BuildingKind[] = BUILD_GROUPS.flatMap((g) => g.kinds);
/** Rakennukset, jotka valitut voivat aloittaa tällä karttatyypillä (telakka vain Saaristossa). Tyhjä, jos mukana on muitakin kuin omia rakentajia. */
export function buildOptions(units: readonly OwnView[], mapKind: MapKind = 'classic'): BuildingKind[] {
  if (!units.length || !units.every((u) => isBuilder(u.kind) && !u.thrall)) return [];
  return BUILD_ORDER.filter((b) => buildingAllowed(b, mapKind) && units.some((u) => canStart(u.kind, b)));
}

// ---- Varat ----
export type Lack = 'gold' | 'wood' | 'food';
export interface Shortage { lacks: Lack[]; missing: Partial<Record<Lack, number>>; text: string }
const LACK_NAMES: Record<Lack, string> = localizedRecord(
  { gold: 'gold', wood: 'wood', food: 'food' },
  { gold: 'kultaa', wood: 'puuta', food: 'ruokaa' },
);

/** Mitä hinnasta puuttuu. Null, kun varat riittävät. */
export function shortage(r: Resources, need: { gold: number; wood: number; food?: number }): Shortage | null {
  if (r.free) return null;
  const missing: Shortage['missing'] = {}, food = need.food ?? 0;
  if (r.gold < need.gold) missing.gold = Math.ceil(need.gold - r.gold);
  if (r.wood < need.wood) missing.wood = Math.ceil(need.wood - r.wood);
  if (food > 0 && r.foodUsed + food > r.foodCap) missing.food = r.foodUsed + food - r.foodCap;
  const lacks = Object.keys(missing) as Lack[];
  const joiner = tr(' and ', ' ja ');
  const prefix = tr('Need ', 'Puuttuu ');
  return lacks.length ? { lacks, missing, text: `${prefix}${lacks.map((k) => `${grouped(missing[k]!)} ${LACK_NAMES[k]}`).join(joiner)}` } : null;
}
/** Kaikki vaaditut rakennukset, joita ei ole valmiina. */
export const missingBuildings = (have: readonly Pick<BuildingView, 'kind' | 'progress'>[], requires: readonly BuildingKind[] = []): BuildingKind[] =>
  requires.filter((need) => !have.some((x) => satisfiesBuilding(x.kind, need) && x.progress >= 1));
const reason = (text: string): Shortage => ({ lacks: [], missing: {}, text });
/** Miksi rakennusta ei voi aloittaa: puuttuva edellytys ensin, sitten varat. */
export const buildProblem = (r: Resources, b: BuildingKind, missing: BuildingKind | readonly BuildingKind[] | null): Shortage | null =>
  (missing?.length ? reason(requiresText(...(typeof missing === 'string' ? [missing] : missing))) : shortage(r, BUILDINGS[b].cost));

// ---- Koulutus, kehitys ja päivitys ----
/** Mitä rakennuksessa voi tehdä tällä factionilla. map = ottelun karttatyyppi: merikehitykset näkyvät vain Saaristossa (puuttuu = kaikki). */
export const productsOf = (b: BuildingKind, faction: Faction, map?: MapKind): ProductKind[] =>
  BUILDINGS[b].makes.filter((k) => (isResearch(k) ? researchAllowed(k, faction, map) : !(k in TRAINING) || [undefined, faction].includes(TRAINING[k as keyof typeof TRAINING].faction)));
/** Tuotannon napit: kuten productsOf, mutta valmis kehitys poistuu valikosta. */
export const offeredProducts = (b: BuildingKind, v: Pick<GameView, 'faction'> & Partial<Pick<GameView, 'mapKind' | 'research'>>): ProductKind[] =>
  productsOf(b, v.faction, v.mapKind ?? 'classic').filter((k) => !(isResearch(k) && v.research?.includes(k)));

export interface ProductInfo { cost: Cost; food: number; seconds: number; requires?: readonly BuildingKind[]; level?: number }
type Town = Pick<GameView, 'resources' | 'buildings' | 'upgrades' | 'research' | 'faction'>;
/** Hinta ja aika. Kehityksellä seuraavan tason tiedot jonossa olevien jälkeen, tai null, kun kaikki tasot on tehty. */
export function productInfo(v: Pick<Town, 'buildings' | 'upgrades' | 'faction'>, kind: ProductKind): ProductInfo | null {
  if (isTowerUpgrade(kind)) return { ...TOWER_UPGRADES[kind], food: 0 };
  if (isMainUpgrade(kind)) return { ...MAIN_UPGRADES[kind], food: 0 };
  if (isResearch(kind)) return { ...RESEARCH[kind], food: 0 };
  if (!isUpgrade(kind)) return trainInfo(kind, v.faction);
  const queued = v.buildings.reduce((n, b) => n + b.queue.filter((q) => q.kind === kind).length, 0);
  const level = v.upgrades[kind] + queued + 1, info = UPGRADES[kind][level - 1];
  return info ? { ...info, food: 0, level } : null;
}

/** Jonon kärjessä varoja odottavan kohdan tiedot. Kehityksestä se taso, jota odotetaan, ei sitä seuraava. */
export const waitingInfo = (v: Pick<Town, 'upgrades' | 'faction'>, kind: ProductKind): ProductInfo | null => productInfo({ ...v, buildings: [] }, kind);

const TRAIN_FAIL: Record<Exclude<TrainResult, 'ok'>, string> = localizedRecord(
  {
    gold: 'Not enough gold', wood: 'Not enough wood', food: 'Not enough food',
    queueFull: 'Queue is full', notPossible: 'Cannot be made here', requires: 'Requires another building', limit: 'Limit reached',
  },
  {
    gold: 'Kulta ei riitä', wood: 'Puu ei riitä', food: 'Ruoka ei riitä',
    queueFull: 'Jono on täynnä', notPossible: 'Tätä ei voi tehdä täällä', requires: 'Vaatii toisen rakennuksen', limit: 'Enempää ei voi tehdä',
  },
);
const LIMITS: Partial<Record<ProductKind, string>> = localizedRecord(
  {
    minicommander: 'One per main building', cannonTower: 'Upgrade already in progress', rocketTower: 'Upgrade already in progress', fortress: 'Upgrade already in progress', castle: 'Upgrade already in progress',
    decoy: `At most ${DECOY_MAX} decoys allowed`, flagship: 'One per player',
    pigeon: `At most ${UNIT_LIMITS.pigeon} pigeons`,
  },
  {
    minicommander: 'Yksi jokaista päärakennusta kohti', cannonTower: 'Päivitys on jo käynnissä', rocketTower: 'Päivitys on jo käynnissä', fortress: 'Päivitys on jo käynnissä', castle: 'Päivitys on jo käynnissä',
    decoy: `Valejoukkoja voi olla enintään ${DECOY_MAX}`, flagship: 'Yksi pelaajaa kohti',
    pigeon: `Kyyhkyjä voi olla enintään ${UNIT_LIMITS.pigeon}`,
  },
);

/** Miksi tuotetta ei saa juuri nyt, tai null, jos saa. Peli tietää vastauksen, ja tämä kertoo syyn sanoin. */
export function productProblem(v: Town, b: BuildingView, kind: ProductKind, result: TrainResult): Shortage | null {
  if (b.progress < 1 && !(kind in TRAINING)) return reason(tr('Building under construction', 'Rakennus on kesken')); // joukkoja saa jonoon jo työmaalle
  const info = productInfo(v, kind);
  if (!info) return reason(v.upgrades[kind as 'weapons'] >= UPGRADES[kind as 'weapons'].length ? tr('All levels complete', 'Kaikki tasot valmiina') : tr('Final level in progress', 'Viimeinen taso on tekeillä'));
  if (isResearch(kind) && v.research?.includes(kind)) return reason(tr('Researched', 'Kehitetty'));
  const upgrading = b.queue.some((q) => isBuildingUpgrade(q.kind));
  if (result === 'limit') {
    if (upgrading) return reason(isBuildingUpgrade(kind) ? tr('Upgrade already in progress', 'Päivitys on jo käynnissä') : tr('Upgrade in progress', 'Päivitys on käynnissä'));
    if (isBuildingUpgrade(kind) && b.queue.length > 0) return reason(tr('Wait for the queue to clear', 'Odota, että jono tyhjenee'));
    return reason(LIMITS[kind] ?? (isUpgrade(kind) ? tr('Previous level in progress', 'Edellinen taso on tekeillä') : isResearch(kind) ? tr('Research in progress', 'Kehitys on tekeillä') : TRAIN_FAIL.limit));
  }
  const missing = missingBuildings(v.buildings, info.requires);
  if (missing.length > 0) return reason(requiresText(...missing));
  const unknown = missingResearch(v.research, kind);
  if (unknown) return reason(requiresResearchText(unknown));
  if (result === 'requires') return reason(info.requires?.[0] ? requiresText(info.requires[0]) : TRAIN_FAIL.requires);
  if (result === 'queueFull' || b.queue.length >= QUEUE_MAX) return reason(TRAIN_FAIL.queueFull);
  return shortage(v.resources, { ...info.cost, food: info.food }) ?? (result === 'ok' ? null : reason(TRAIN_FAIL[result]));
}

// ---- Jono- ja kiintiötuotanto (BAR-tyyli) ----
/** Montako kertaa Shift kertoo yksikkönapin klikkauksen. */
export const SHIFT_STEP = 5;
/** Onko rakennus kiintiötilassa. */
export const isQuotaMode = (b: Pick<BuildingView, 'prodMode'>): boolean => b.prodMode === 'quota';
/** Kiintiö koskee vain joukkoja; kehitykset ja päivitykset menevät aina jonoon. */
export const usesQuota = (b: Pick<BuildingView, 'prodMode'>, kind: ProductKind): boolean => isQuotaMode(b) && kind in TRAINING;
/** Pelaajan itse jonottamat (kiintiön lisäämät eivät kuulu tähän: niitä ohjataan tavoitteella). */
export const queuedOf = (b: Pick<BuildingView, 'queue'>, kind: ProductKind): number => b.queue.filter((q) => q.kind === kind && !q.quota).length;

/** Mitä tuotenapin klikkaus tekee: vasen = +1, oikea = -1, Shift kertoo viidellä.
 *  Jonotilassa lisää tai peruu jonosta, kiintiötilassa (joukoilla) muuttaa tavoitetta 0..QUEUE_MAX. */
export type ProductClick =
  | { type: 'train'; count: number }
  | { type: 'cancel'; count: number }
  | { type: 'quota'; kind: UnitKind; target: number };
export function productClick(b: Pick<BuildingView, 'prodMode' | 'quota' | 'queue'>, kind: ProductKind, right: boolean, shift: boolean): ProductClick | null {
  const step = shift ? SHIFT_STEP : 1;
  if (usesQuota(b, kind)) {
    const now = b.quota?.[kind as UnitKind] ?? 0;
    const target = Math.max(0, Math.min(QUEUE_MAX, now + (right ? -step : step)));
    return target === now ? null : { type: 'quota', kind: kind as UnitKind, target };
  }
  if (!right) return { type: 'train', count: step };
  const queued = queuedOf(b, kind);
  return queued > 0 ? { type: 'cancel', count: Math.min(step, queued) } : null;
}

/** Kiintiömerkki: active = merkki näytetään kirkkaana (tavoite on voimassa tai kiintiötila on päällä). */
export interface QuotaBadge { text: string; active: boolean; full: boolean }
/** Tuotekuvakkeen laskurit. queue = itse jonotettujen määrä (oikea yläkulma, vain jonotilassa joukoilla),
 *  quota = joukkojen "nyt/tavoite" (vasen yläkulma): kiintiötilassa aina (ilman tavoitetta pelkkä määrä),
 *  jonotilassa vain, jos lajille on asetettu tavoite. Tavoite on voimassa kummassakin tilassa. */
export function productCounter(b: Pick<BuildingView, 'prodMode' | 'quota' | 'queue'>, kind: ProductKind, have: number): { queue: string; quota: QuotaBadge | null } {
  const quotaMode = usesQuota(b, kind);
  const n = quotaMode ? 0 : queuedOf(b, kind);
  const queue = n > 0 ? String(n) : '';
  if (!(kind in TRAINING)) return { queue, quota: null };
  const target = b.quota?.[kind as UnitKind] ?? 0;
  if (target > 0) return { queue, quota: { text: `${have}/${target}`, active: true, full: have >= target } };
  return { queue, quota: quotaMode ? { text: String(have), active: true, full: false } : null };
}

// ---- Sijoittaminen ----
/** Rakennuksen vasen yläruutu, kun hiiri osoittaa sen keskikohtaa. */
export function placementTile(kind: BuildingKind, mouse: Vec, mapSize = MAP_SIZE): Vec {
  const size = BUILDINGS[kind].size;
  const c = (v: number): number => Math.min(mapSize - size, Math.max(0, Math.round(v - size / 2)));
  return { x: c(mouse.x), y: c(mouse.y) };
}
export const footprintCenter = (b: { x: number; y: number; size: number }): Vec => ({ x: b.x + b.size / 2, y: b.y + b.size / 2 });
export const PLACE_FAIL: Record<Exclude<PlaceResult, 'ok'>, string> = localizedRecord(
  {
    blocked: 'Cannot build here. Needs clear grass.',
    unknown: 'This area is not on your map.',
  },
  {
    blocked: 'Tähän ei voi rakentaa. Tarvitaan tyhjää ruohoa.',
    unknown: 'Tätä paikkaa ei ole kartallasi.',
  },
);

/** Telakan oma syy, miksi paikka ei käy (sääntö: sim/yard.ts). null = ei telakan syytä, yleinen syy riittää. */
export function shipyardFail(v: Known, at: Vec): string | null {
  const n = v.mapSize ?? (mapSizeOf(v.chart.terrain) || MAP_SIZE);
  const c = checkYard((i) => knownTile(v, i % n, Math.floor(i / n)), n, at.x, at.y, BUILDINGS.shipyard.size);
  if (c.result === 'ok') return null;
  if (c.result === 'unknown') return c.why === 'noSea' ? tr('Part of this shore is not on your map. Scout it first.', 'Osa rannasta puuttuu kartaltasi. Tiedustele se ensin.') : null;
  switch (c.why) {
    case 'ground': return tr('A shipyard needs clear grass or open sea under it.', 'Telakan alla pitää olla tyhjää ruohoa tai avointa merta.');
    case 'noLand': return tr('At least one tile of the shipyard (for example a corner) must be on land.', 'Vähintään yhden telakan ruudun (esimerkiksi kulman) pitää olla maalla.');
    case 'noShore': return tr('Workers build from land: put the shipyard next to open shore.', 'Työläiset rakentavat maalta: telakan vieressä pitää olla vapaata rantaa.');
    default: return tr('A shipyard needs one whole side (3 tiles) against the sea.', 'Telakan yhden sivun pitää olla koko leveydeltään (3 ruutua) merta vasten.');
  }
}
/** Mille puolelle telakan laivat lähtevät. null = sivua ei tiedetä. */
export function dockHint(v: Known, at: Vec): string | null {
  const n = v.mapSize ?? (mapSizeOf(v.chart.terrain) || MAP_SIZE);
  const side = dockSides((i) => knownTile(v, i % n, Math.floor(i / n)), n, at.x, at.y, BUILDINGS.shipyard.size).dock;
  if (!side) return null;
  return tr(
    `Ships launch to the ${{ n: 'north', e: 'east', s: 'south', w: 'west' }[side]}`,
    `Laivat lähtevät ${{ n: 'pohjoiseen', e: 'itään', s: 'etelään', w: 'länteen' }[side]}`,
  );
}

/** Rakennus, jonka ruuduilla piste on. */
export const buildingAt = <B extends { x: number; y: number; size: number }>(bs: readonly B[], p: Vec): B | null =>
  bs.find((b) => p.x >= b.x && p.y >= b.y && p.x < b.x + b.size && p.y < b.y + b.size) ?? null;

/** Kultakaivos, jonka ruuduilla piste on (2×2 tai iso 3×3). */
export const mineAt = (mines: readonly MineView[], p: Vec): MineView | null =>
  mines.find((m) => { const s = m.size ?? 2; return p.x >= m.x && p.y >= m.y && p.x < m.x + s && p.y < m.y + s; }) ?? null;

/** Vihollisen rakennus, joka näkyy nyt tai on piirretty kartalle. */
export function enemyBuildingAt(v: { enemyBuildings: readonly EnemyBuildingView[]; chart: Pick<GameView['chart'], 'buildings'> }, p: Vec): { id: number; kind: BuildingKind; at: Vec } | null {
  const b = buildingAt(v.enemyBuildings, p) ?? buildingAt([...v.chart.buildings.values()], p);
  return b && { id: b.id, kind: b.kind, at: footprintCenter(b) };
}

/** Lähin keskeneräinen rakennus. */
export function nearestSite(bs: readonly BuildingView[], from: Vec): BuildingView | null {
  const d = (b: BuildingView): number => { const c = footprintCenter(b); return Math.hypot(c.x - from.x, c.y - from.y); };
  return bs.filter((b) => b.progress < 1).sort((a, b) => d(a) - d(b))[0] ?? null;
}

// ---- Korjaaminen ----
export const isDamaged = (b: Pick<BuildingView, 'hp' | 'maxHp' | 'progress'>): boolean => b.progress >= 1 && b.hp < b.maxHp;
export const isDamagedMachine = (u: Pick<OwnView | AllyView, 'kind' | 'hp' | 'maxHp' | 'burrowed'> & { thrall?: unknown }): boolean =>
  isMachine(u.kind) && !u.thrall && !u.burrowed && u.hp > 0 && u.hp < u.maxHp;
/** Arvio korjauksen hinnasta: osuus rakentamisen hinnasta vaurion mukaan. Päivitettyjen rakennusten hinta sisältää päivitykset. */
export function repairCost(b: Pick<BuildingView, 'kind' | 'hp' | 'maxHp'>): Cost {
  const full = fullBuildingValue(b.kind).cost;
  const part = REPAIR.cost * Math.max(0, 1 - b.hp / b.maxHp);
  return { gold: Math.ceil(full.gold * part), wood: Math.ceil(full.wood * part) };
}
/** Arvio koneen korjauksen hinnasta: osuus koneen täyden korjauksen hinnasta vaurion mukaan. */
export function machineRepairCost(u: { kind: UnitKind; hp: number; maxHp: number }, faction: Faction): Cost {
  const full = machineRepairValue(u.kind, faction).cost;
  const part = u.maxHp > 0 ? Math.max(0, 1 - u.hp / u.maxHp) : 0;
  return { gold: Math.ceil(full.gold * part), wood: Math.ceil(full.wood * part) };
}

// ---- Resurssit kartalla ----
type Known = Pick<GameView, 'chart' | 'lights' | 'liveTerrain'> & { mapSize?: number; mines?: readonly MineView[] };
/** Maasto sellaisena kuin pelaaja sen näkee: valossa oikea, muualla oma kartta. */
export function knownTile(v: Known, x: number, y: number): number {
  const n = v.mapSize ?? (mapSizeOf(v.chart.terrain) || MAP_SIZE);
  if (!inMap(x, y, n)) return T.UNKNOWN;
  const i = idx(x, y, n), live = v.liveTerrain[i]!;
  if (live !== T.UNKNOWN && v.lights.some((l) => Math.hypot(l.x - x - 0.5, l.y - y - 0.5) <= l.r)) return live;
  return v.chart.terrain[i]!;
}
export type Resource = 'gold' | 'wood';
const CODE: Record<Resource, number> = { gold: T.MINE, wood: T.FOREST };

export function resourceAt(v: Known, p: Vec): Resource | null {
  const t = knownTile(v, Math.floor(p.x), Math.floor(p.y));
  return t === T.MINE ? 'gold' : t === T.FOREST ? 'wood' : null;
}

/** Kävelymatkaltaan lähin tunnettu vapaa kaivos tai metsäruutu. Null, jos kartalla ei ole sellaista, johon pääsee. */
export function nearestResource(v: Known, from: Vec, what: Resource): Vec | null {
  const size = v.mapSize ?? (mapSizeOf(v.chart.terrain) || MAP_SIZE);
  const sx = Math.floor(from.x), sy = Math.floor(from.y);
  if (!inMap(sx, sy, size)) return null;
  const seen = new Uint8Array(size * size), queue = [idx(sx, sy, size)];
  seen[queue[0]!] = 1;
  for (let n = 0; n < queue.length; n++) {
    const x = queue[n]! % size, y = Math.floor(queue[n]! / size);
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
      const nx = x + dx, ny = y + dy;
      if (!inMap(nx, ny, size) || seen[idx(nx, ny, size)]) continue;
      seen[idx(nx, ny, size)] = 1;
      const t = knownTile(v, nx, ny);
      if (t === CODE[what]) {
        if (what === 'gold' && v.mines) {
          const m = mineAt(v.mines, { x: nx + 0.5, y: ny + 0.5 });
          if (m && (m.gold <= 0 || m.workers >= m.maxWorkers)) continue;
        }
        return { x: nx + 0.5, y: ny + 0.5 };
      }
      if (passable(t) || t === T.GATE) queue.push(idx(nx, ny, size));
    }
  }
  return null;
}

/** Kultakaivos on 2×2 (tai iso 3×3) ruutua. Palauttaa sen keskikohdan, jos piste on kaivoksessa. */
export function resourceCenter(v: Known, p: Vec): Vec {
  const x = Math.floor(p.x), y = Math.floor(p.y);
  if (knownTile(v, x, y) !== T.MINE) return { x: x + 0.5, y: y + 0.5 };
  if (v.mines) {
    const m = mineAt(v.mines, p);
    if (m) { const s = m.size ?? 2; return { x: m.x + s / 2, y: m.y + s / 2 }; }
  }
  let x0 = x, x1 = x, y0 = y, y1 = y;
  while (x - x0 < 2 && knownTile(v, x0 - 1, y) === T.MINE) x0--;
  while (x1 - x < 2 && knownTile(v, x1 + 1, y) === T.MINE) x1++;
  while (y - y0 < 2 && knownTile(v, x, y0 - 1) === T.MINE) y0--;
  while (y1 - y < 2 && knownTile(v, x, y1 + 1) === T.MINE) y1++;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (w >= 3 || h >= 3) {
    const sx = w >= 3 ? x0 : x0 > x - 1 ? x0 : x0;
    const sy = h >= 3 ? y0 : y0;
    return { x: sx + 1.5, y: sy + 1.5 };
  }
  const left = knownTile(v, x - 1, y) === T.MINE, up = knownTile(v, x, y - 1) === T.MINE;
  return { x: left ? x : x + 1, y: up ? y : y + 1 };
}
