// Totuus: mitä pelissä oikeasti on ja tapahtuu. Pelaaja näkee siitä vain sen, minkä belief.ts päästää läpi.
import { Rng } from './rng';
import { idx, type Chart, type CommandSpec, type Stance, type Strength, type Team, type UnitKind, type UnitState, type Vec } from './types';
import type { Trip } from './routes';
import { STATS } from './units';

/** Käsky sellaisena kuin se lähtee komentajalta. */
export interface Order {
  seq: number;
  kind: CommandSpec['kind'];
  points: Vec[];
  dest: Vec;               // kuljettava ruutu, johon ryhmän keskikohta tulee
  slots: Map<number, Vec>; // jokaisen yksikön oma paikka määränpäässä
  strength: Strength;
  stance?: Stance;
  fight?: boolean;
  targetId: number;        // 0 = ei kohdetta
  chart: Uint8Array;       // komentajan kartta käskyn hetkellä, ei saa muuttaa
}

/** Käsky, jota yksikkö on juuri toteuttamassa. */
export interface ActiveOrder {
  seq: number;
  kind: 'move' | 'attack';
  points: Vec[];       // viimeinen on oma paikka määränpäässä
  leg: number;
  strength: Strength;
  center: Vec;         // määränpää ennen ryhmän jakamista omille paikoille
  dest: Vec;           // ryhmän keskikohta kuljettavassa ruudussa
  home: boolean;       // viimeinen piste on scoutin paluu kotiin
  onsite: boolean;     // hyökkäysalueelle on päästy
  targetId: number;
}

/** Osa matkaa, jolle joukko on käsketty: käskyn kartta ja pisteet. */
export interface RouteLeg { seq: number; chart: Uint8Array; points: Vec[] }
export interface CourierTarget { id: number; at: Vec; route: RouteLeg[]; leads: Vec[] | null }
/** Mitä lähetti näki joukosta käskyn antaessaan. */
export interface Report {
  unitId: number; x: number; y: number; hp: number;
  before: UnitState; state: UnitState; stance: Stance; fight: boolean;
  tick: number; ahead: Vec[]; chart: Uint8Array;
  trip: Trip | null; // matka, jolla joukko on
}
/** Lähetin tehtävä. */
export interface Courier {
  order: Order;
  todo: CourierTarget[];
  current: number; // joukko, jota etsitään juuri nyt
  checked: Vec[];
  reports: Report[];
  lost: number[];
  found: { leg: number; x: number; y: number }[]; // missä käsky on jo annettu
  home: boolean;   // paluumatkalla
  sentAt: number;
}

export interface Unit {
  readonly id: number; readonly team: Team; readonly kind: UnitKind;
  x: number; y: number; px: number; py: number;
  hp: number; dead: boolean;
  rooted: boolean; // ei liiku koskaan (vihollisen pääkomentaja)
  stance: Stance; fight: boolean;

  // Käskyt
  orderSeq: number; stanceSeq: number; fightSeq: number;
  received: Set<number>;
  active: ActiveOrder | null;
  blocked: boolean;
  blockedAhead: Vec[]; // minne matka jäi kesken
  post: Vec;           // paikka, jota yksikkö pitää

  // Suunnistus
  nav: Uint8Array;     // mitä yksikkö uskoo maastosta
  claimed: Uint8Array; // mitä käskyn kartta väitti
  navTile: number;     // ruutu, josta on viimeksi katsottu ympärille
  goal: Vec | null;
  path: number[]; pathI: number;
  partial: boolean;    // polku ei yllä maaliin
  cut: boolean;        // polku katkeaa kohtaan, jonka kartta väitti kuljettavaksi
  aim: Vec | null;
  vx: number; vy: number;
  checkX: number; checkY: number; stuck: number;
  ghostUntil: number;  // ei väistele muita tähän asti (ruuhkan purku)

  // Taistelu
  target: number;
  engageFrom: Vec | null;
  pauseUntil: number;
  cool: number;
  attacker: number; attackedAt: number;
  rejected: Map<number, number>; // kohde -> askel, johon asti sitä ei yritetä

  sketch: Chart | null;    // scoutin piirros
  courier: Courier | null; // lähetin tehtävä
}

export interface Hit { kind: 'melee' | 'arrow'; from: Vec; to: Vec }

export interface World {
  tick: number;
  rng: Rng;
  terrain: Uint8Array;
  bases: [Vec, Vec];
  commanders: [Unit, Unit];
  units: Unit[];           // elossa olevat, id-järjestyksessä
  byId: Map<number, Unit>;
  nextId: number;
  nextSeq: number;
  hits: Hit[];
  fallen: Unit[];          // tällä askeleella kuolleet
  scoutHomes: Vec[];
}

export const dist = (a: Vec, b: Vec): number => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
export const tileOf = (v: Vec): number => idx(Math.floor(v.x), Math.floor(v.y));
export const vec = (v: Vec): Vec => ({ x: v.x, y: v.y });

export function addUnit(w: World, team: Team, kind: UnitKind, at: Vec, nav: Uint8Array): Unit {
  const u: Unit = {
    id: w.nextId++, team, kind, x: at.x, y: at.y, px: at.x, py: at.y,
    hp: STATS[kind].hp, dead: false, rooted: false,
    stance: STATS[kind].range > 0 ? 'fireAtWill' : 'dontAttack', fight: false,
    orderSeq: 0, stanceSeq: 0, fightSeq: 0, received: new Set(), active: null, blocked: false, blockedAhead: [], post: vec(at),
    nav, claimed: nav, navTile: -1, goal: null, path: [], pathI: 0, partial: false, cut: false, aim: null,
    vx: 0, vy: 0, checkX: at.x, checkY: at.y, stuck: 0, ghostUntil: 0,
    target: 0, engageFrom: null, pauseUntil: 0, cool: 0, attacker: 0, attackedAt: -1e9, rejected: new Map(),
    sketch: null, courier: null,
  };
  w.units.push(u);
  w.byId.set(u.id, u);
  return u;
}

export const stateOf = (u: Unit): UnitState =>
  u.target ? 'fighting' : u.blocked ? 'blocked' : u.active || u.goal ? 'moving' : 'idle';

/** Matkan jäljellä olevat pisteet. */
export const aheadOf = (u: Unit): Vec[] =>
  u.active ? u.active.points.slice(u.active.leg).map(vec) : u.blocked ? u.blockedAhead.map(vec) : [];
