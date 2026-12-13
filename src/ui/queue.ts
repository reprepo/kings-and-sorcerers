// Käskyjono: Shift pohjassa annetut käskyt kerätään ja lähetetään yhdessä. Puhdas logiikka, ei DOMia.
import { BUILDINGS } from '../sim/data';
import { MAP_SIZE, type BuildingKind, type CommandSpec, type OwnView, type PlaceResult, type QueueStep, type Resources, type RouteView, type Strength, type Vec } from '../sim/types';
import { footprintCenter, type Resource } from './economy';
import { clampToMap, isArmed, isCommandable, recipients, type StepIntent } from './logic';
import { BUILDING_NAMES, KIND_NAMES, SPELL_NAMES } from './names';

export interface Step {
  intent: StepIntent;
  strength: Strength;     // käskyn antohetkellä valittu voimakkuus
  othersMove?: boolean;   // ne valitut, joille käsky ei sovi, kulkevat samaan paikkaan
}

/** Rakennuksen ruudut. Muurilinjassa niitä on monta. */
export const buildTiles = (i: StepIntent & { type: 'build' }): Vec[] => i.tiles ?? [i.at];
/** Paikka, jossa vaihe tapahtuu. Rakennuksella se on keskikohta, muurilinjalla ensimmäisen palan. */
export const stepPlace = (i: StepIntent): Vec => (i.type === 'build' ? footprintCenter({ ...i.at, size: BUILDINGS[i.building].size }) : i.at);

function toQueueStep(i: StepIntent, strength: Strength, mapSize = MAP_SIZE): QueueStep {
  const line = 'line' in i && i.line && i.line.length >= 2 ? i.line.map((p) => clampToMap(p, mapSize)) : undefined;
  switch (i.type) {
    case 'move': return { kind: 'move', points: [clampToMap(i.at, mapSize)], strength, ...(line ? { line } : {}) };
    case 'fight': return { kind: 'move', points: [clampToMap(i.at, mapSize)], strength, fight: true, ...(line ? { line } : {}) };
    case 'attack': return { kind: 'attack', points: [clampToMap(i.at, mapSize)], strength, ...(i.targetId === undefined ? {} : { targetId: i.targetId }), ...(i.ground ? { ground: true } : {}), ...(line ? { line } : {}) };
    case 'gather': return { kind: 'gather', points: [clampToMap(i.at, mapSize)], strength: 1 };
    case 'build': return { kind: 'build', points: buildTiles(i), strength: 1, building: i.building };
    case 'assist': case 'repair': return { kind: i.type, points: [], strength: 1, buildingId: i.buildingId };
    case 'cast': return i.spell === 'fireball'
      ? { kind: 'cast', points: [clampToMap(i.at, mapSize)], strength: 1, spell: i.spell }
      : { kind: 'cast', points: [], strength: 1, spell: i.spell, targetId: i.targetId };
    case 'follow': return { kind: 'follow', points: [], strength, targetId: i.targetId };
  }
}

/** Keitä vaihe koskee. Loitsun tekee aina yksi sorcerer, seuranta jättää kohteen itsensä pois. */
const doers = (units: readonly OwnView[], i: StepIntent): OwnView[] =>
  (i.type === 'cast' ? units.filter((u) => u.id === i.casterId)
    : i.type === 'follow' ? units.filter((u) => isCommandable(u) && u.id !== i.targetId)
    : recipients(units, i.type, i.type === 'build' ? i.building : undefined));

/**
 * Käskyt, jotka vievät vaiheet valituille. Joukot, joille sopivat samat vaiheet, saavat yhteisen käskyn,
 * joten samanlaisille joukoille syntyy aina vain yksi.
 */
export function buildSpecs(units: readonly OwnView[], steps: readonly Step[], append: boolean, mapSize = MAP_SIZE): CommandSpec[] {
  const fits = steps.map((s) => new Set(doers(units, s.intent).map((u) => u.id)));
  const groups = new Map<string, { units: OwnView[]; intents: { intent: StepIntent; strength: Strength }[] }>();
  for (const u of units) {
    if (!isCommandable(u)) continue;
    const roles = steps.map((s, n) => (fits[n]!.has(u.id) ? 'x' : s.othersMove ? 'm' : '-'));
    const key = roles.join('');
    let g = groups.get(key);
    if (!g) {
      const intents = steps.flatMap((s, n) => (roles[n] === '-' ? [] : [{ strength: s.strength, intent: roles[n] === 'x' ? s.intent : { type: 'move' as const, at: stepPlace(s.intent) } }]));
      groups.set(key, (g = { units: [], intents }));
    }
    g.units.push(u);
  }
  return [...groups.values()].filter((g) => g.intents.length).map((g) => {
    const armed = g.units.some((u) => isArmed(u.kind)); // voimakkuus koskee vain taistelujoukkoja
    const [first, ...then] = g.intents.map(({ intent, strength }): QueueStep => {
      const q = toQueueStep(intent, armed ? strength : 1, mapSize);
      if (!armed) delete q.fight;
      return q;
    });
    return { unitIds: g.units.map((u) => u.id), ...first!, ...(then.length ? { then } : {}), ...(append ? { append: true } : {}) };
  });
}

/**
 * Portti kesken olevaan muuriin: ensin aloitetut palat valmiiksi, sitten aiemmin käsketyt portit ja tämä, lopuksi muurin
 * puuttuvat ruudut. Muuten työn alla ollut pala jäisi kesken tai aiemman portin paikalle tulisi muuria.
 */
export function gateFirstSteps(gate: Step, sites: readonly { id: number; x: number; y: number; size: number }[], gates: readonly Vec[], rest: readonly Vec[]): Step[] {
  const step = (intent: StepIntent): Step => ({ intent, strength: gate.strength });
  return [
    ...sites.map((b) => step({ type: 'assist', buildingId: b.id, at: footprintCenter(b) })),
    ...gates.map((at) => step({ type: 'build', building: 'gate', at })),
    gate,
    ...(rest.length ? [step({ type: 'build', building: 'wall', at: rest[0]!, tiles: [...rest] })] : []),
  ];
}

/** Haku ja seuranta eivät lopu itse, joten niiden jälkeen ei voi tulla muuta. */
export const isEndless = (steps: readonly Step[]): boolean => steps.some((s) => s.intent.type === 'gather' || s.intent.type === 'follow');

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

/** Osuuko uusi rakennus jonoon jo kerätyn päälle. */
export function overlapsQueued(steps: readonly Step[], kind: BuildingKind, at: Vec, result: PlaceResult): PlaceResult {
  const size = BUILDINGS[kind].size;
  const hit = steps.some(({ intent: i }) => i.type === 'build'
    && buildTiles(i).some((t) => at.x < t.x + BUILDINGS[i.building].size && t.x < at.x + size && at.y < t.y + BUILDINGS[i.building].size && t.y < at.y + size));
  return hit ? 'blocked' : result;
}

// ---- Näyttäminen ----
const buildLabel = (b: BuildingKind): string => `Rakenna ${BUILDING_NAMES[b].toLowerCase()}`;
const gatherLabel = (what: Resource | null): string => (what === 'gold' ? 'Hae kultaa' : what === 'wood' ? 'Hae puuta' : 'Hae resursseja');

export function stepLabel(i: StepIntent): string {
  switch (i.type) {
    case 'move': return i.line ? 'Liiku linjaan' : 'Liiku';
    case 'fight': return i.line ? 'Fight-linjaan' : 'Fight';
    case 'attack': return i.line ? 'Hyökkää linjaan' : i.ground ? 'Ammu kohtaan' : 'Hyökkää alueelle';
    case 'gather': return gatherLabel(i.what);
    case 'build': return buildLabel(i.building) + (buildTiles(i).length > 1 ? ` × ${buildTiles(i).length}` : '');
    case 'assist': return 'Auta rakentamaan';
    case 'repair': return 'Korjaa';
    case 'cast': return SPELL_NAMES[i.spell];
    case 'follow': return `Seuraa ${i.ally ? 'liittolaisen ' : ''}${KIND_NAMES[i.targetKind][1]}`;
  }
}

type Known = { kind: QueueStep['kind']; at: Vec; building?: BuildingKind; fight?: boolean; ground?: boolean };
/** Mitä paikoista tiedetään: resurssi ja sinne käsketty rakennus. */
export interface Places { resource(p: Vec): Resource | null; building(p: Vec): BuildingKind | null }
function knownLabel(q: Known, places: Places): string {
  switch (q.kind) {
    case 'move': return q.fight ? 'Fight' : 'Liiku';
    case 'attack': return q.ground ? 'Ammu kohtaan' : 'Hyökkää alueelle';
    case 'gather': return gatherLabel(places.resource(q.at));
    case 'build': {
      const b = q.building ?? places.building(q.at);
      return b ? buildLabel(b) : 'Rakenna';
    }
    case 'assist': return 'Auta rakentamaan';
    case 'repair': return 'Korjaa';
    case 'cast': return 'Loitsi';
    case 'follow': return 'Seuraa';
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
    const key = steps.map((q) => `${q.kind}${q.fight ? '!' : ''}${q.ground ? 'g' : ''}${q.building ?? ''}${Math.round(q.at.x)},${Math.round(q.at.y)}`).join(';');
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
