// Käskyjono: Shift pohjassa annetut käskyt kerätään ja lähetetään yhdessä. Puhdas logiikka, ei DOMia.
import { getLang, tr } from '../i18n';
import { BUILDINGS, canBoard, canRow, isPointSpell, isShip } from '../sim/data';
import { sameShore } from '../sim/ferry';
import { flies } from '../sim/units';
import { MAP_SIZE, overlaps, type BuildingKind, type CommandSpec, type OwnView, type PlaceResult, type PlannedBuildView, type QueueStep, type Resources, type RouteView, type Vec } from '../sim/types';
import { footprintCenter, type Resource } from './economy';
import { clampToMap, isArmed, isCommandable, recipients, type StepIntent } from './logic';
import { buildingInline, KIND_NAMES, SPELL_NAMES } from './names';

export interface Step {
  intent: StepIntent;
  othersMove?: boolean;   // ne valitut, joille käsky ei sovi, kulkevat samaan paikkaan
}

/** Rakennuksen ruudut. Muurilinjassa niitä on monta. */
export const buildTiles = (i: StepIntent & { type: 'build' }): Vec[] => i.tiles ?? [i.at];
/** Paikka, jossa vaihe tapahtuu. Rakennuksella se on keskikohta, muurilinjalla ensimmäisen palan. */
export const stepPlace = (i: StepIntent): Vec => (i.type === 'build' ? footprintCenter({ ...i.at, size: BUILDINGS[i.building].size }) : i.at);

function toQueueStep(i: StepIntent, mapSize = MAP_SIZE): QueueStep {
  const line = 'line' in i && i.line && i.line.length >= 2 ? i.line.map((p) => clampToMap(p, mapSize)) : undefined;
  const areaRadius = 'areaRadius' in i && i.areaRadius && i.areaRadius > 0 ? i.areaRadius : undefined;
  switch (i.type) {
    case 'move': return { kind: 'move', points: [clampToMap(i.at, mapSize)], ...(line ? { line } : {}) };
    case 'fight': return { kind: 'move', points: [clampToMap(i.at, mapSize)], fight: true, ...(areaRadius ? { areaRadius } : line ? { line } : {}) };
    case 'patrol': return { kind: 'move', points: [clampToMap(i.at, mapSize)], patrol: true };
    case 'attack': return { kind: 'attack', points: [clampToMap(i.at, mapSize)], ...(i.targetId === undefined ? {} : { targetId: i.targetId }), ...(i.own ? { own: true } : {}), ...(i.ground ? { ground: true } : {}), ...(areaRadius ? { areaRadius } : line ? { line } : {}) };
    case 'gather': return { kind: 'gather', points: [clampToMap(i.at, mapSize)], ...(areaRadius ? { areaRadius, resource: i.what } : {}) };
    case 'deliver': return { kind: 'deliver', points: [clampToMap(i.at, mapSize)], ...(i.buildingId ? { buildingId: i.buildingId } : {}), ...(i.what ? { resource: i.what } : {}) };
    case 'build': return { kind: 'build', points: buildTiles(i), building: i.building };
    case 'assist': case 'repair':
      return areaRadius
        ? { kind: i.type, points: [clampToMap(i.at, mapSize)], areaRadius }
        : i.type === 'repair' && i.targetId !== undefined
          ? { kind: 'repair', points: [], targetId: i.targetId }
          : { kind: i.type, points: [], buildingId: i.buildingId };
    case 'dismantle': return { kind: 'dismantle', points: [], buildingId: i.buildingId };
    case 'cast': return isPointSpell(i.spell)
      ? { kind: 'cast', points: [clampToMap(i.at, mapSize)], spell: i.spell }
      : { kind: 'cast', points: [], spell: i.spell, targetId: i.targetId };
    case 'follow': return { kind: 'follow', points: [], targetId: i.targetId };
    case 'board': return { kind: 'board', points: [], targetId: i.targetId };
    case 'unload': return { kind: 'unload', points: [clampToMap(i.at, mapSize)] };
    case 'mine': return { kind: 'mine', points: i.tiles.map((p) => ({ ...p })) };
  }
}

const SAME_CLICK = 8; // ruutua: näin lähellä toisiaan alkavat saman klikkauksen käskyt vievät samaan paikkaan (muodostelman ja rakennuksen koko)
/** Saman klikkauksen muut joukot, joiden käsky vie samaan paikkaan: ne kuuluvat samaan lauttaan (CommandSpec.party). Rakennuksen
 *  korjauksella ja rakentamisen jatkamisella ei ole pistettä, joten niiden paikka on rakennuksen keskikohta. */
export function clickMates(s: CommandSpec, given: readonly CommandSpec[], buildings: readonly { id: number; x: number; y: number; size: number }[]): number[] {
  const goes = (o: CommandSpec): boolean => o.kind !== 'none' && o.kind !== 'stop' && !o.append;
  const place = (o: CommandSpec): Vec | undefined => { const b = o.points[0] || !o.buildingId ? undefined : buildings.find((h) => h.id === o.buildingId); return b ? footprintCenter(b) : o.points[0]; };
  const at = place(s);
  if (!goes(s) || !at) return [];
  return [...new Set(given.filter((o) => { const p = o !== s && goes(o) ? place(o) : undefined; return !!p && Math.hypot(p.x - at.x, p.y - at.y) <= SAME_CLICK; }).flatMap((o) => o.unitIds))];
}

/** Lähetysjärjestys: saman klikkauksen käsky, jossa on kuljetus, lähtee viimeisenä. Jos kuljetus saisi ensin oman liikekäskynsä, se ei
 *  enää kelpaisi lautaksi muille ja lähtisi tyhjänä (belief.ts, commandUnits). */
export function carriersLast(specs: readonly CommandSpec[], carriers: ReadonlySet<number>): CommandSpec[] {
  const late = (s: CommandSpec): boolean => !!s.party?.length && s.unitIds.some((id) => carriers.has(id));
  return [...specs.filter((s) => !late(s)), ...specs.filter(late)];
}

/** Keitä vaihe koskee. Loitsun tekee aina yksi sorcerer, seuranta ja kyytiin nousu jättävät kohteen itsensä pois. Muut kuin räjähtävät ampujat jättävät G-käskyn väliin. */
const doers = (units: readonly OwnView[], i: StepIntent): OwnView[] =>
  (i.type === 'cast' ? units.filter((u) => u.id === i.casterId)
    : i.type === 'follow' ? units.filter((u) => isCommandable(u) && u.id !== i.targetId)
    : i.type === 'board' ? recipients(units, 'board').filter((u) => u.id !== i.targetId)
    : i.type === 'deliver' ? recipients(units, 'deliver').filter((u) => !i.what || u.carrying === i.what)
    : i.type === 'attack' && i.own ? recipients(units, 'attack').filter((u) => u.id !== i.targetId) // kohde ei hyökkää itseensä
    : i.type === 'attack' && i.ground ? recipients(units, 'ground') // maahan ampuminen koskee vain räjähtäviä ampujia
    : recipients(units, i.type, i.type === 'build' ? i.building : undefined));

/**
 * Käskyt, jotka vievät vaiheet valituille. Joukot, joille sopivat samat vaiheet, saavat yhteisen käskyn,
 * joten samanlaisille joukoille syntyy aina vain yksi. where: false = korvaa jonon, true = jonon perään, 'first' = jonon edelle.
 */
export function buildSpecs(units: readonly OwnView[], steps: readonly Step[], where: boolean | 'first', mapSize = MAP_SIZE): CommandSpec[] {
  const fits = steps.map((s) => new Set(doers(units, s.intent).map((u) => u.id)));
  const groups = new Map<string, { units: OwnView[]; intents: StepIntent[] }>();
  for (const u of units) {
    if (!isCommandable(u)) continue;
    const roles = steps.map((s, n) => (fits[n]!.has(u.id) ? 'x' : s.othersMove ? 'm' : '-'));
    const key = roles.join('');
    let g = groups.get(key);
    if (!g) {
      const intents = steps.flatMap((s, n) => (roles[n] === '-' ? [] : [roles[n] === 'x' ? s.intent : { type: 'move' as const, at: stepPlace(s.intent) }]));
      groups.set(key, (g = { units: [], intents }));
    }
    g.units.push(u);
  }
  return [...groups.values()].filter((g) => g.intents.length).map((g) => {
    const armed = g.units.some((u) => isArmed(u.kind));
    const [first, ...then] = g.intents.map((intent): QueueStep => {
      const q = toQueueStep(intent, mapSize);
      if (!armed) delete q.fight;
      return q;
    });
    return { unitIds: g.units.map((u) => u.id), ...first!, ...(then.length ? { then } : {}), ...(where === 'first' ? { first: true } : where ? { append: true } : {}) };
  });
}

/**
 * Jonon vaiheet saarittain. Lautta kutsutaan käskyn ensimmäiseen kohteeseen (belief.ts, queueFerries), joten jokainen uusi saari
 * aloittaa oman käskynsä. Tyhjät laivat ja lentävät kulkevat itse: niiden jono pysyy yhtenä käskynä. map = pelaajan tuntema maasto.
 */
export function shoreLegs(units: readonly OwnView[], steps: readonly Step[], map: Uint8Array): Step[][] {
  if (!units.some((u) => u.cargo?.length || !(isShip(u.kind) || flies(u.kind)))) return [[...steps]];
  const legs: Step[][] = [];
  steps.forEach((s, n) => {
    const at = stepPlace(s.intent), land = sameShore(map, at, at); // vesi ja tuntematon eivät ole minkään saaren rantaa
    if (n > 0 && (!land || sameShore(map, stepPlace(steps[n - 1]!.intent), at))) legs.at(-1)!.push(s);
    else legs.push([s]);
  });
  return legs;
}

/** Käskyt, joiden kohteeseen lautta vie (belief.ts, FERRY_KINDS). Partiointi, kyytiin nousu, loitsut ja laivojen omat käskyt eivät kutsu sitä,
 *  eikä jonoon lisätty kuorman vienti. */
const FERRIED: ReadonlySet<StepIntent['type']> = new Set(['move', 'fight', 'attack', 'gather', 'build', 'assist', 'repair', 'dismantle', 'follow']);
/**
 * Viekö käsky maajoukot saarelta toiselle, jolloin se kutsuu lautan. Silloin maata pitkin laskettu reitti ei kerro, pääseekö perille:
 * vapaan laivan tai rannan puute selviää, kun käsky lähtee. stops = jonon aiemmat kohteet, map = pelaajan tuntema maasto.
 */
export function takesFerry(units: readonly OwnView[], stops: readonly Vec[], last: StepIntent, map: Uint8Array): boolean {
  const to = stepPlace(last), riders = units.filter((u) => !u.thrall && canBoard(u.kind) && !flies(u.kind) && !canRow(u.kind));
  if (!FERRIED.has(last.type) || !riders.length || !sameShore(map, to, to)) return false; // vesi ja tuntematon eivät ole minkään saaren rantaa
  if (last.type === 'follow' && (isShip(last.targetKind) || flies(last.targetKind))) return false; // laivan ja lentävän luo lautta ei vie
  return [...riders, ...stops].some((p) => !sameShore(map, p, to));
}

/**
 * Portti kesken olevaan muuriin: ensin aloitetut palat valmiiksi, sitten aiemmin käsketyt portit ja tämä, lopuksi muurin
 * puuttuvat ruudut. Muuten työn alla ollut pala jäisi kesken tai aiemman portin paikalle tulisi muuria.
 */
export function gateFirstSteps(gate: Step, sites: readonly { id: number; x: number; y: number; size: number }[], gates: readonly Vec[], rest: readonly Vec[]): Step[] {
  const step = (intent: StepIntent): Step => ({ intent });
  return [
    ...sites.map((b) => step({ type: 'assist', buildingId: b.id, at: footprintCenter(b) })),
    ...gates.map((at) => step({ type: 'build', building: 'gate', at })),
    gate,
    ...(rest.length ? [step({ type: 'build', building: 'wall', at: rest[0]!, tiles: [...rest] })] : []),
  ];
}

/** Haku (ilman aluetta) ja seuranta eivät lopu itse, joten niiden jälkeen ei voi tulla muuta. */
export const isEndless = (steps: readonly Step[]): boolean =>
  steps.some((s) => (s.intent.type === 'gather' && !s.intent.areaRadius) || s.intent.type === 'follow');

/** Varat, joista on vähennetty kerättyjen rakennusten hinnat. */
export function unreserved(r: Resources, steps: readonly Step[]): Resources {
  const left = { ...r };
  for (const { intent } of steps) {
    if (intent.type !== 'build') continue;
    const { cost } = BUILDINGS[intent.building], n = buildTiles(intent).length;
    left.gold = Math.max(0, left.gold - n * cost.gold);
    left.wood = Math.max(0, left.wood - n * cost.wood);
  }
  return left;
}

const planOverlaps = (p: { kind: BuildingKind; x: number; y: number }, kind: BuildingKind, at: Vec): boolean =>
  overlaps({ x: at.x, y: at.y, size: BUILDINGS[kind].size }, { x: p.x, y: p.y, size: BUILDINGS[p.kind].size });

/** Onko piste rakennuksen alalla. */
const covers = (kind: BuildingKind, at: Vec, p: Vec): boolean =>
  p.x >= at.x && p.y >= at.y && p.x < at.x + BUILDINGS[kind].size && p.y < at.y + BUILDINGS[kind].size;

/**
 * Osuuko uusi rakennus jonoon jo kerätyn tai valituille itselleen jo käsketyn päälle. Muiden työläisten jono ei varaa paikkaa:
 * kuka tahansa saa rakentaa siihen heti.
 */
export function overlapsQueued(
  steps: readonly Step[],
  kind: BuildingKind,
  at: Vec,
  result: PlaceResult,
  planned?: readonly PlannedBuildView[],
  builders?: ReadonlySet<number>,
): PlaceResult {
  const hitStep = steps.some(({ intent: i }) => i.type === 'build' && buildTiles(i).some((t) => planOverlaps({ kind: i.building, x: t.x, y: t.y }, kind, at)));
  const hitPlanned = planned?.some((p) => p.by.some((id) => builders?.has(id)) && planOverlaps(p, kind, at)) ?? false;
  return hitStep || hitPlanned ? 'blocked' : result;
}

/** Jonon rakennukset, jotka eivät jää uuden rakennuksen alle. Alle jäävät raukeavat, joten ne eivät myöskään varaa kultaa. */
export const plannedBeside = (planned: readonly PlannedBuildView[] | undefined, kind: BuildingKind, tiles: readonly Vec[]): PlannedBuildView[] =>
  (planned ?? []).filter((p) => !tiles.some((t) => planOverlaps(p, kind, t)));

/** Valittujen omassa jonossa oleva rakennus pisteen kohdalla. Muiden työläisten jonoon ei kosketa. */
export function plannedAt(planned: readonly PlannedBuildView[] | undefined, p: Vec, selected: ReadonlySet<number>): { building: BuildingKind; x: number; y: number; by: number[] } | null {
  for (const q of planned ?? []) {
    const mine = q.by.filter((id) => selected.has(id));
    if (mine.length > 0 && covers(q.kind, q, p)) return { building: q.kind, x: q.x, y: q.y, by: mine };
  }
  return null;
}

/** Shiftillä kerätyt vaiheet ilman pisteen kohdalla olevaa rakennusta, tai null, jos siinä ei ole kerättyä rakennusta. */
export function uncollect(steps: readonly Step[], p: Vec): Step[] | null {
  for (let n = steps.length - 1; n >= 0; n--) {
    const { intent: i } = steps[n]!;
    if (i.type !== 'build') continue;
    const tiles = buildTiles(i), left = tiles.filter((t) => !covers(i.building, t, p));
    if (left.length === tiles.length) continue;
    const { tiles: _, ...one } = i;
    const rest: Step[] = left.length ? [{ ...steps[n]!, intent: { ...one, at: left[0]!, ...(left.length > 1 ? { tiles: left } : {}) } }] : [];
    return [...steps.slice(0, n), ...rest, ...steps.slice(n + 1)];
  }
  return null;
}

export interface QueuedBuildGhost { kind: BuildingKind; x: number; y: number; affordable: boolean }

/** Yhdistää jo jonossa olevat ja Shift-kerätyt rakennukset haamukuviksi ja laskee jäljelle jäävät varat. */
export function queuedBuildGhosts(
  resources: Resources,
  planned: readonly PlannedBuildView[] | undefined,
  collected: readonly Step[],
): { ghosts: QueuedBuildGhost[]; remaining: Resources } {
  const ghosts: QueuedBuildGhost[] = [];
  const seen = new Set<string>();
  let remGold = resources.gold;
  let remWood = resources.wood;
  const add = (kind: BuildingKind, x: number, y: number): void => {
    const key = `${kind}:${x},${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    const { cost } = BUILDINGS[kind];
    const ok = resources.free === true || (remGold >= cost.gold && remWood >= cost.wood);
    if (!resources.free) { remGold -= cost.gold; remWood -= cost.wood; }
    ghosts.push({ kind, x, y, affordable: ok });
  };
  // Toisen työläisen jonossa oleva jää pois, kun samaan paikkaan kerätään jotain muuta.
  const under = (p: PlannedBuildView): boolean => collected.some(({ intent: i }) => i.type === 'build'
    && buildTiles(i).some((t) => (i.building !== p.kind || t.x !== p.x || t.y !== p.y) && planOverlaps(p, i.building, t)));
  if (planned) for (const p of planned) if (!under(p)) add(p.kind, p.x, p.y);
  for (const s of collected) {
    if (s.intent.type !== 'build') continue;
    for (const t of buildTiles(s.intent)) add(s.intent.building, t.x, t.y);
  }
  return {
    ghosts,
    remaining: { ...resources, gold: Math.max(0, remGold), wood: Math.max(0, remWood) },
  };
}

// ---- Näyttäminen ----
const buildLabel = (b: BuildingKind): string => `${tr('Build', 'Rakenna')} ${buildingInline(b)}`;
export const returnLabel = (what?: Resource | null): string =>
  (what === 'gold' ? tr('Return gold', 'Palauta kulta') : what === 'wood' ? tr('Return wood', 'Palauta puu') : tr('Return load', 'Palauta kuorma'));
export const gatherLabel = (what: Resource | null): string =>
  (what === 'gold' ? tr('Gather gold', 'Hae kultaa') : what === 'wood' ? tr('Gather wood', 'Hae puuta') : tr('Gather resources', 'Hae resursseja'));

export function stepLabel(i: StepIntent): string {
  const fi = getLang() === 'fi';
  switch (i.type) {
    case 'move': return i.line ? (fi ? 'Liiku linjaan' : 'Move in line') : (fi ? 'Liiku' : 'Move');
    case 'fight': return i.areaRadius ? (fi ? 'Aluetaistelu' : 'Area fight') : i.line ? (fi ? 'Taistelulinjaan' : 'Fight in line') : (fi ? 'Taistele' : 'Fight');
    case 'patrol': return fi ? 'Partioi' : 'Patrol';
    case 'attack': return i.own ? (i.own === 'ally' ? (fi ? 'Hyökkää liittolaiseen' : 'Attack ally') : (fi ? 'Tuhoa oma' : 'Destroy own')) : i.areaRadius ? (i.ground ? (fi ? 'Raivaa puut alueelta' : 'Clear trees in area') : fi ? 'Aluehyökkäys' : 'Area attack') : i.line ? (fi ? 'Hyökkää linjaan' : 'Attack in line') : i.ground ? (fi ? 'Ammu kohtaan' : 'Attack ground') : (fi ? 'Hyökkää alueelle' : 'Attack area');
    case 'gather': return i.areaRadius ? `${gatherLabel(i.what)} (${fi ? 'alue' : 'area'})` : gatherLabel(i.what);
    case 'deliver': return returnLabel(i.what);
    case 'build': return buildLabel(i.building) + (buildTiles(i).length > 1 ? ` × ${buildTiles(i).length}` : '');
    case 'assist': return i.areaRadius ? (fi ? 'Aluerakennus' : 'Area help build') : (fi ? 'Auta rakentamaan' : 'Help build');
    case 'repair': return i.areaRadius ? (fi ? 'Aluekorjaus' : 'Area repair') : (fi ? 'Korjaa' : 'Repair');
    case 'dismantle': return fi ? 'Pura rakennus' : 'Dismantle';
    case 'cast': return SPELL_NAMES[i.spell];
    case 'follow': return fi
      ? `Seuraa ${i.ally ? 'liittolaisen ' : ''}${KIND_NAMES[i.targetKind][1]}`
      : `Follow ${i.ally ? "ally's " : ''}${KIND_NAMES[i.targetKind][0]}`;
    case 'board': return fi ? `Nouse kyytiin (${KIND_NAMES[i.targetKind][0]})` : `Board ${KIND_NAMES[i.targetKind][0]}`;
    case 'unload': return fi ? 'Pura kuljetus' : 'Unload';
    case 'mine': return `${fi ? 'Laske miinoja' : 'Lay mines'} × ${i.tiles.length}`;
  }
}

type Known = { kind: QueueStep['kind']; at: Vec; building?: BuildingKind; fight?: boolean; patrol?: boolean; ground?: boolean; areaRadius?: number; resource?: 'gold' | 'wood' };
/** Mitä paikoista tiedetään: resurssi ja sinne käsketty rakennus. */
export interface Places { resource(p: Vec): Resource | null; building(p: Vec): BuildingKind | null }
function knownLabel(q: Known, places: Places): string {
  const fi = getLang() === 'fi';
  switch (q.kind) {
    case 'move': return q.patrol ? (fi ? 'Partioi' : 'Patrol') : q.fight ? (q.areaRadius ? (fi ? 'Aluetaistelu' : 'Area fight') : (fi ? 'Taistele' : 'Fight')) : (fi ? 'Liiku' : 'Move');
    case 'attack': return q.areaRadius ? (q.ground ? (fi ? 'Raivaa puut alueelta' : 'Clear trees in area') : fi ? 'Aluehyökkäys' : 'Area attack') : q.ground ? (fi ? 'Ammu kohtaan' : 'Attack ground') : (fi ? 'Hyökkää alueelle' : 'Attack area');
    case 'gather': return q.areaRadius ? `${gatherLabel(q.resource ?? places.resource(q.at))} (${fi ? 'alue' : 'area'})` : gatherLabel(places.resource(q.at));
    case 'deliver': return returnLabel(q.resource);
    case 'build': {
      const b = q.building ?? places.building(q.at);
      return b ? buildLabel(b) : (fi ? 'Rakenna' : 'Build');
    }
    case 'assist': return q.areaRadius ? (fi ? 'Aluerakennus' : 'Area help build') : (fi ? 'Auta rakentamaan' : 'Help build');
    case 'repair': return q.areaRadius ? (fi ? 'Aluekorjaus' : 'Area repair') : (fi ? 'Korjaa' : 'Repair');
    case 'dismantle': return fi ? 'Pura rakennus' : 'Dismantle';
    case 'cast': return fi ? 'Loitsi' : 'Cast';
    case 'follow': return fi ? 'Seuraa' : 'Follow';
    case 'board': return fi ? 'Nouse kyytiin' : 'Board';
    case 'unload': return fi ? 'Pura kuljetus' : 'Unload';
    case 'promote': return fi ? 'Ylennä velhoksi' : 'Promote to sorcerer';
    case 'mine': return fi ? 'Laske miinoja' : 'Lay mines';
  }
}

/** Joukon tiedetyt vaiheet nykyisestä käskystä alkaen, samassa järjestyksessä kuin kartan numerot. */
export function knownSteps(u: OwnView, routes: readonly RouteView[]): Known[] {
  const stops = routes.find((r) => r.unitIds.includes(u.id))?.stops ?? [];
  return [...stops.slice(0, Math.max(0, stops.length - u.queue.length)), ...u.queue];
}

/** Valittujen pisin jono tekstinä ja se, montako joukkoa sitä noudattaa. Null, jos käskyjä ei ole. */
export function knownQueue(units: readonly OwnView[], routes: readonly RouteView[], places: Places): { labels: string[]; count: number } | null {
  const seen = new Map<string, { steps: Known[]; count: number }>();
  for (const u of units) {
    const steps = knownSteps(u, routes);
    if (!steps.length) continue;
    const key = steps.map((q) => `${q.kind}${q.fight ? '!' : ''}${q.patrol ? 'p' : ''}${q.ground ? 'g' : ''}${q.building ?? ''}${Math.round(q.at.x)},${Math.round(q.at.y)}`).join(';');
    const s = seen.get(key);
    if (s) s.count++;
    else seen.set(key, { steps, count: 1 });
  }
  const top = [...seen.values()].sort((a, b) => b.steps.length - a.steps.length || b.count - a.count)[0];
  return top ? { count: top.count, labels: top.steps.map((q) => knownLabel(q, places)) } : null;
}

/** Murtoviivan loppuosa pisteestä, joka on lähimpänä annettua paikkaa. */
export function pathFrom(path: readonly Vec[], from: Vec): Vec[] {
  let best = Infinity, cut: Vec[] = [...path];
  for (let n = 0; n + 1 < path.length; n++) {
    const a = path[n]!, b = path[n + 1]!, dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
    const t = len ? Math.min(1, Math.max(0, ((from.x - a.x) * dx + (from.y - a.y) * dy) / len)) : 0;
    const p = { x: a.x + t * dx, y: a.y + t * dy }, d = Math.hypot(p.x - from.x, p.y - from.y);
    if (d < best - 1e-6) { best = d; cut = t === 1 ? path.slice(n + 1) : [p, ...path.slice(n + 1)]; }
  }
  return cut;
}
