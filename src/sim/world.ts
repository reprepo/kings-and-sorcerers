// Totuus: mitä pelissä oikeasti on ja tapahtuu. Pelaaja näkee siitä vain sen, minkä belief.ts päästää läpi.
import { Rng } from './rng';
import type { TrainableKind } from './data';
import { idx, type BuildingKind, type Chart, type CommandSpec, type Job, type QueueStep, type Stance, type Strength, type Team, type UnitKind, type UnitState, type Vec } from './types';
import type { Trip } from './routes';
import { STATS } from './units';

/** Käskyn yksi vaihe. Sama olio on kaikilla käskyn saajilla, joten sitä ei saa muuttaa. */
export interface Step {
  id: string;              // järjestysnumero ja vaiheen paikka käskyssä
  seq: number;
  kind: QueueStep['kind'];
  points: Vec[];
  dest: Vec;               // paikka, johon ryhmän keskikohta tulee
  slots: Map<number, Vec>; // jokaisen yksikön oma paikka määränpäässä
  strength: Strength;
  fight?: boolean;         // vaihtuu, kun vaihe alkaa
  targetId: number;        // 0 = ei kohdetta
  gather?: Gather;
  site?: Site;             // build ja assist
  chart: Uint8Array;       // kuninkaan kartta käskyn hetkellä, ei saa muuttaa
  from: Vec;               // missä kuningas oli, kun käsky lähti
}

/** Käsky sellaisena kuin se lähtee kuninkaalta. */
export interface Order {
  seq: number;
  kind: CommandSpec['kind'];
  append: boolean;         // vaiheet lisätään joukon jonon perään
  steps: Step[];
  stance?: Stance;
  fight?: boolean;
  returnHome?: boolean;
  chart: Uint8Array;
  from: Vec;
}

export interface Gather { kind: 'gold' | 'wood'; tile: number } // kaivoksen vasen yläruutu tai metsäruutu
/** Rakennuspaikka. id = 0, kunnes työmaa on aloitettu. */
export interface Site { id: number; kind: BuildingKind; x: number; y: number }

/** Pelaajan rakennus tai työmaa. Työmaa peittää ruutunsa heti alusta. */
export interface Building {
  readonly id: number; readonly kind: BuildingKind;
  readonly x: number; readonly y: number; readonly size: number; // vasen yläruutu
  hp: number; readonly maxHp: number;
  progress: number;  // 0..1
  done: boolean;
  builders: number;  // montako rakensi tällä askeleella
  queue: { kind: TrainableKind; left: number }[]; // left = askelia jäljellä
}

/** Käsky, jota yksikkö on juuri toteuttamassa. Työkäskyistä tässä on vain matka paikalle. */
export interface ActiveOrder {
  seq: number;
  kind: 'move' | 'attack';
  points: Vec[];       // viimeinen on oma paikka määränpäässä
  leg: number;
  strength: Strength;
  center: Vec;         // määränpää ennen ryhmän jakamista omille paikoille
  dest: Vec;           // ryhmän keskikohta kuljettavassa ruudussa
  home: boolean;       // käskyt on täytetty, ja joukko kävelee kotiin
  from: Vec;           // missä kuningas oli, kun käsky lähti
  onsite: boolean;     // hyökkäysalueelle on päästy
  arrivedAt: number;   // milloin omalle paikalle päästiin, 0 = ei vielä
  targetId: number;
}

/** Osa matkaa, jolle joukko on käsketty: käskyn kartta ja pisteet. */
export interface RouteLeg { seq: number; chart: Uint8Array; points: Vec[] }
export interface CourierTarget { id: number; at: Vec; route: RouteLeg[]; leads: Vec[] | null }
/** Mitä lähetti näki joukosta käskyn antaessaan. */
export interface Report {
  unitId: number; x: number; y: number; hp: number;
  before: UnitState; state: UnitState; stance: Stance; fight: boolean; returnHome: boolean;
  job: Job | null; carrying: Gather['kind'] | null;
  tick: number;
  ahead: RouteLeg[];        // minne joukko on menossa
  trip: Trip | null;        // vaihe, jota joukko on tekemässä
  queue: Step[];            // vaiheet sen jälkeen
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
  rooted: boolean; // ei liiku koskaan (vihollisen kuningas)
  stance: Stance; fight: boolean; returnHome: boolean;

  // Käskyt
  orderSeq: number;           // viimeisin käsky, joka korvasi aiemmat. Sitä vanhemmat eivät enää vaikuta
  stanceSeq: number; fightSeq: number; homeSeq: number;
  received: Set<number>;
  active: ActiveOrder | null; // matka, jolla yksikkö on juuri nyt
  current: Step | null;       // vaihe, jota tehdään. null = jouten, kotimatkalla, esteellä tai jatkuvassa keruussa
  queue: Step[];              // vaiheet sen jälkeen
  stepDone: boolean;          // vaihe valmistui tällä askeleella
  blocked: boolean;
  blockedAhead: RouteLeg | null; // minne matka jäi kesken
  blockedAt: string;   // vaihe, joka katkesi
  post: Vec;           // paikka, jota yksikkö pitää
  finished: { seq: number; from: Vec } | null; // täytetty käsky, jonka jälkeen voi lähteä kotiin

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

  siege: number;       // rakennus, jota lyödään, 0 = ei mitään

  // Työ
  gather: Gather | null;                 // jatkuu, kunnes toisin käsketään
  build: (Site & { since: number }) | null; // menee keruun edelle. since = milloin paikalla alettiin odottaa
  carrying: Gather['kind'] | null;
  worked: number;      // askelia tämän kuorman parissa
  spot: Vec | null;    // paikka, johon työn takia kävellään
  misses: number;      // montako paikkaa osoittautui huonoksi
  restUntil: number;

  safe: boolean;           // palaava scout, jota vihollinen ei huomaa ennen kuin piirros on perillä
  sketch: Chart | null;    // scoutin piirros
  courier: Courier | null; // lähetin tehtävä
}

export interface Hit { kind: 'melee' | 'arrow'; from: Vec; to: Vec }

/** Pelaajan rakentamisesta kerrottava asia. Belief päättää, kuuleeko pelaaja siitä. */
export interface News {
  kind: 'done' | 'gold' | 'wood' | 'occupied' | 'unreachable' | 'attacked' | 'destroyed' | 'noTrees';
  what: BuildingKind | null;
  at: Vec;
  unitId: number; // 0 = koskee rakennusta, josta tiedetään aina
}

export interface World {
  tick: number;
  rng: Rng;
  terrain: Uint8Array;
  bases: [Vec, Vec];       // pelaajan aloituspaikka ja vihollisen linna
  mines: Vec[];            // vasemmat yläruudut
  buildings: Building[];
  gold: number; wood: number;
  chopped: Map<number, number>; // metsäruudusta jo otettu puu
  changed: { tile: number; known: boolean }[]; // tällä askeleella muuttuneet ruudut. known = oma rakennus
  news: News[];
  plans: number;           // tällä askeleella lasketut reitit
  commanders: [Unit, Unit];
  units: Unit[];           // elossa olevat, id-järjestyksessä
  byId: Map<number, Unit>;
  nextId: number;
  nextSeq: number;
  hits: Hit[];
  fallen: Unit[];          // tällä askeleella kuolleet
}

export const createWorld = (terrain: Uint8Array, bases: [Vec, Vec], mines: Vec[], rng: Rng): World => ({
  tick: 0, rng, terrain, bases, mines, buildings: [], gold: 0, wood: 0, chopped: new Map(), changed: [], news: [], plans: 0,
  commanders: [null!, null!], units: [], byId: new Map(), nextId: 1, nextSeq: 1, hits: [], fallen: [],
});

export const dist = (a: Vec, b: Vec): number => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
export const tileOf = (v: Vec): number => idx(Math.floor(v.x), Math.floor(v.y));
export const vec = (v: Vec): Vec => ({ x: v.x, y: v.y });

export function addUnit(w: World, team: Team, kind: UnitKind, at: Vec, nav: Uint8Array): Unit {
  const u: Unit = {
    id: w.nextId++, team, kind, x: at.x, y: at.y, px: at.x, py: at.y,
    hp: STATS[kind].hp, dead: false, rooted: false,
    stance: STATS[kind].range > 0 ? 'fireAtWill' : 'dontAttack', fight: false, returnHome: kind === 'scout' && team === 0,
    orderSeq: 0, stanceSeq: 0, fightSeq: 0, homeSeq: 0, received: new Set(),
    active: null, current: null, queue: [], stepDone: false, blocked: false, blockedAhead: null, blockedAt: '', post: vec(at),
    finished: null,
    nav, claimed: nav, navTile: -1, goal: null, path: [], pathI: 0, partial: false, cut: false, aim: null,
    vx: 0, vy: 0, checkX: at.x, checkY: at.y, stuck: 0, ghostUntil: 0,
    target: 0, engageFrom: null, pauseUntil: 0, cool: 0, attacker: 0, attackedAt: -1e9, rejected: new Map(),
    siege: 0, gather: null, build: null, carrying: null, worked: 0, spot: null, misses: 0, restUntil: 0,
    safe: false, sketch: null, courier: null,
  };
  w.units.push(u);
  w.byId.set(u.id, u);
  return u;
}

export const stateOf = (u: Unit): UnitState =>
  u.target || u.siege ? 'fighting' : u.blocked ? 'blocked' : u.active || u.goal ? 'moving' : 'idle';

export const jobOf = (u: Unit): Job | null => (u.build ? 'build' : u.gather ? u.gather.kind : null);
