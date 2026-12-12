// Käyttöliittymän puhdas logiikka: valinta, käskyjen rakentaminen ja valinnan yhteenveto.
// Ei DOMia, jotta tämän voi testata sellaisenaan.
import { ATTACK_AREA_RADIUS, MAP_SIZE, TPS } from '../sim/types';
import type { CommandSpec, OwnView, Stance, Strength, UnitKind, UnitState, Vec } from '../sim/types';

// ---- Yksikkölajit ----
export const isSoldier = (k: UnitKind): boolean => k === 'swordsman' || k === 'archer';
export const isArmed = (k: UnitKind): boolean => isSoldier(k) || k === 'commander';
/** Lähettejä ei voi valita eikä käskeä. Kaikki muut tottelevat. */
export const isCommandable = (k: UnitKind): boolean => k !== 'messenger';

// ---- Valinta ----
export interface ScreenUnit { id: number; kind: UnitKind; sx: number; sy: number }
export interface Box { x0: number; y0: number; x1: number; y1: number }

/** Lähin kohde säteen sisällä, tai null. */
export function pickNearest<U extends { sx: number; sy: number }>(units: readonly U[], sx: number, sy: number, radius: number): U | null {
  let best: U | null = null;
  let bestD = radius * radius;
  for (const u of units) {
    const d = (u.sx - sx) ** 2 + (u.sy - sy) ** 2;
    if (d <= bestD) { best = u; bestD = d; }
  }
  return best;
}

/** Laatikon sisällä olevat. Komentaja tulee mukaan vain, jos muita ei ole, jottei häntä lähetetä rintamalle vahingossa. */
export function pickBox(units: readonly ScreenUnit[], box: Box): number[] {
  const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1);
  const y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
  const inside = units.filter((u) => isCommandable(u.kind) && u.sx >= x0 && u.sx <= x1 && u.sy >= y0 && u.sy <= y1);
  const troops = inside.filter((u) => u.kind !== 'commander');
  return (troops.length ? troops : inside).map((u) => u.id);
}

/**
 * Uusi valinta, kun osuttiin joukkoihin `hit`.
 * Ilman Shiftiä korvaa. Shiftin kanssa lisää, tai poistaa, jos kaikki osutut olivat jo valittuina.
 */
export function applySelection(current: ReadonlySet<number>, hit: readonly number[], shift: boolean): Set<number> {
  if (!shift) return new Set(hit);
  const next = new Set(current);
  const remove = hit.length > 0 && hit.every((id) => current.has(id));
  for (const id of hit) {
    if (remove) next.delete(id);
    else next.add(id);
  }
  return next;
}

export const sameSet = (a: ReadonlySet<number>, b: ReadonlySet<number>): boolean => a.size === b.size && [...a].every((id) => b.has(id));

/** Kaikki tiedetyt omat sotilaat, myös kaukaiset. Komentaja jää pois. */
export const allSoldiers = (own: readonly OwnView[]): number[] => own.filter((u) => isSoldier(u.kind)).map((u) => u.id);

/** Seuraava yhteydessä oleva joutilas scout nykyisen valinnan jälkeen. */
export function nextIdleScout(own: readonly OwnView[], selected: ReadonlySet<number>): OwnView | null {
  const idle = own.filter((u) => u.kind === 'scout' && u.live && u.state === 'idle').sort((a, b) => a.id - b.id);
  if (!idle.length) return null;
  const at = idle.findIndex((u) => selected.has(u.id));
  return idle[(at + 1) % idle.length] ?? null;
}

// ---- Käskyt ----
export type Intent =
  | { type: 'move'; points: Vec[] }
  | { type: 'fight'; points: Vec[] }
  | { type: 'attack'; points: Vec[]; targetId?: number }
  | { type: 'stop' }
  | { type: 'query' }
  | { type: 'stance'; stance: Stance }
  | { type: 'fightMode'; on: boolean };

export function clampToMap(p: Vec): Vec {
  const c = (v: number): number => Math.min(MAP_SIZE - 0.5, Math.max(0.5, v));
  return { x: c(p.x), y: c(p.y) };
}

/** Joukot, joita käsky koskee. Aseettomia ei lähetetä hyökkäämään, ja tilannetta kysytään vain kaukaisilta. */
export function recipients(units: readonly OwnView[], type: Intent['type']): OwnView[] {
  return units.filter((u) => {
    if (!isCommandable(u.kind)) return false;
    if (type === 'attack' || type === 'stance' || type === 'fightMode') return isArmed(u.kind);
    if (type === 'fight') return true; // scoutit kulkevat mukana
    if (type === 'query') return !u.live;
    return true;
  });
}

/** Rakentaa käskyn valituille, tai null, jos käsky ei koske ketään. */
export function buildCommand(units: readonly OwnView[], intent: Intent, strength: Strength): CommandSpec | null {
  const to = recipients(units, intent.type);
  if (!to.length) return null;
  const unitIds = to.map((u) => u.id);
  // Voimakkuus koskee vain taistelujoukkojen matkaa.
  const s: Strength = to.some((u) => isArmed(u.kind)) ? strength : 1;
  switch (intent.type) {
    case 'move':
    case 'fight': {
      if (!intent.points.length) return null;
      const spec: CommandSpec = { unitIds, kind: 'move', points: intent.points.map(clampToMap), strength: s };
      if (intent.type === 'fight' && to.some((u) => isArmed(u.kind))) spec.fight = true;
      return spec;
    }
    case 'attack': {
      if (!intent.points.length) return null;
      const spec: CommandSpec = { unitIds, kind: 'attack', points: intent.points.map(clampToMap), strength: s };
      if (intent.targetId !== undefined) spec.targetId = intent.targetId;
      return spec;
    }
    case 'stop': return { unitIds, kind: 'stop', points: [], strength: s };
    case 'query': return { unitIds, kind: 'none', points: [], strength: s };
    case 'stance': return { unitIds, kind: 'none', points: [], strength: s, stance: intent.stance };
    case 'fightMode': return { unitIds, kind: 'none', points: [], strength: s, fight: intent.on };
  }
}

// ---- Shiftillä kerättävä reitti ----
export interface Draft { points: Vec[]; type: 'move' | 'fight' | 'attack'; targetId?: number }

/** Lisää pisteen reittiin. Hyökkäys on aina viimeinen piste, joten sen jälkeen palautetaan null. */
export function extendDraft(draft: Draft | null, type: Draft['type'], at: Vec, targetId?: number): Draft | null {
  if (draft?.type === 'attack') return null;
  const next: Draft = {
    points: [...(draft?.points ?? []), clampToMap(at)],
    type: type === 'move' && draft ? draft.type : type,
  };
  if (type === 'attack' && targetId !== undefined) next.targetId = targetId;
  return next;
}

export const draftIntent = (d: Draft): Intent =>
  d.type === 'attack' ? { type: 'attack', points: d.points, targetId: d.targetId } : { type: d.type, points: d.points };

// ---- Reitin esikatselu ----
/** Päättyykö kartasta laskettu reitti selvästi muualle kuin pyydettiin. Hyökkäykselle riittää, että alueelle pääsee. */
export function routeMisses(path: readonly Vec[], to: Vec, type: Draft['type']): boolean {
  const end = path[path.length - 1];
  return !end || Math.hypot(end.x - to.x, end.y - to.y) > (type === 'attack' ? ATTACK_AREA_RADIUS : 2.5);
}

// ---- Valinnan yhteenveto paneelia varten ----
/** Vielä vahvistamattomat pyynnöt: mitä kaukaisen joukon tilaksi on käsketty. */
export interface Requested { stance?: Stance; fight?: boolean }
export type Tally = 'all' | 'some' | 'none';
export interface Summary {
  total: number;
  kinds: { kind: UnitKind; units: OwnView[] }[];
  hp: number; maxHp: number;
  live: number; known: number; missing: number; awaiting: number;
  states: { state: UnitState; count: number }[];
  armed: number;
  stance: Record<Stance, { count: number; tally: Tally; onWay: number }>;
  fight: { count: number; tally: Tally; onWayOn: number; onWayOff: number };
}

export const STANCES: readonly Stance[] = ['fireAtWill', 'whenAttacked', 'dontAttack'];
const KIND_ORDER: readonly UnitKind[] = ['commander', 'swordsman', 'archer', 'scout', 'messenger'];
const STATE_ORDER: readonly UnitState[] = ['fighting', 'blocked', 'moving', 'idle'];
const tally = (n: number, of: number): Tally => (n === 0 ? 'none' : n === of ? 'all' : 'some');

export function summarize(units: readonly OwnView[], requested: ReadonlyMap<number, Requested> = new Map()): Summary {
  const armed = units.filter((u) => isArmed(u.kind));
  const req = armed.map((u) => requested.get(u.id));
  const stanceOf = (s: Stance): Summary['stance'][Stance] => {
    const count = armed.filter((u) => u.stance === s).length;
    return { count, tally: tally(count, armed.length), onWay: req.filter((r) => r?.stance === s).length };
  };
  const fighting = armed.filter((u) => u.fight).length;
  return {
    total: units.length,
    kinds: KIND_ORDER.map((kind) => ({ kind, units: units.filter((u) => u.kind === kind) })).filter((k) => k.units.length),
    hp: units.reduce((n, u) => n + u.hp, 0),
    maxHp: units.reduce((n, u) => n + u.maxHp, 0),
    live: units.filter((u) => u.live).length,
    known: units.filter((u) => !u.live && !u.missing).length,
    missing: units.filter((u) => !u.live && u.missing).length,
    awaiting: units.filter((u) => u.awaiting).length,
    states: STATE_ORDER.map((state) => ({ state, count: units.filter((u) => u.state === state).length })).filter((s) => s.count),
    armed: armed.length,
    stance: { fireAtWill: stanceOf('fireAtWill'), whenAttacked: stanceOf('whenAttacked'), dontAttack: stanceOf('dontAttack') },
    fight: {
      count: fighting, tally: tally(fighting, armed.length),
      onWayOn: req.filter((r) => r?.fight === true).length,
      onWayOff: req.filter((r) => r?.fight === false).length,
    },
  };
}

/** Fight-napin seuraava arvo: pois vain, jos se on (tai on menossa) päälle kaikilla. */
export function nextFight(units: readonly OwnView[], requested: ReadonlyMap<number, Requested>): boolean {
  return !units.filter((u) => isArmed(u.kind)).every((u) => requested.get(u.id)?.fight ?? u.fight);
}

/** Kirjaa kaukaisille lähetetyn tilan muutoksen. */
export function noteRequest(requested: Map<number, Requested>, own: readonly OwnView[], spec: CommandSpec): void {
  if (spec.stance === undefined && spec.fight === undefined) return;
  for (const u of own) {
    if (u.live || !spec.unitIds.includes(u.id)) continue;
    const r: Requested = { ...requested.get(u.id) };
    if (spec.stance !== undefined) r.stance = spec.stance;
    if (spec.fight !== undefined) r.fight = spec.fight;
    requested.set(u.id, r);
  }
}

/** Poistaa pyynnöt, joihin on tullut vahvistus tai joiden joukkoa ei enää ole. */
export function pruneRequests(requested: Map<number, Requested>, own: readonly OwnView[]): void {
  if (!requested.size) return;
  const units = new Map(own.map((u) => [u.id, u]));
  for (const [id, r] of requested) {
    const u = units.get(id);
    if (!u?.awaiting) { requested.delete(id); continue; }
    // Muu käsky voi olla vielä matkalla, vaikka tämä muutos on jo vahvistettu.
    if (r.stance === u.stance) delete r.stance;
    if (r.fight === u.fight) delete r.fight;
    if (r.stance === undefined && r.fight === undefined) requested.delete(id);
  }
}

// ---- Aika ----
/** Montako askelta tällä ruudunpäivityksellä ajetaan. Pitkä tauko (välilehden vaihto) ei kasaudu. */
export function advance(acc: number, dtSeconds: number, speed: number, maxDt = 0.25): { steps: number; acc: number } {
  const total = acc + Math.min(Math.max(dtSeconds, 0), maxDt) * TPS * speed;
  const steps = Math.floor(total + 1e-9);
  return { steps, acc: Math.max(0, total - steps) };
}

export function formatTime(tick: number): string {
  const s = Math.floor(tick / TPS);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Ei helposti sekoittuvia merkkejä (0/o, 1/l/i).
const SEED_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
export function randomSeed(random: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 7; i++) s += SEED_CHARS[Math.floor(random() * SEED_CHARS.length)];
  return s;
}
