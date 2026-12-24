// Pelaajan tieto: mitä hän luulee. Päivittyy vain siitä, mitä yhteydessä olevat joukot näkevät,
// mitä scoutit tuovat tukikohtaan ja mitä palaavat lähetit kertovat.
import { formatLogMsg, type LogMsg } from '../i18n';
import { clampAreaRadius } from './area';
import { canPlaceOn, dropInherited, foodCap, missingFor, queuedFood } from './buildings';
import { clearChart, emptyChart, mergeChart } from './chart';
import { claimOf, claimsOf } from './claims';
import { buildingLight, commandRadius, mudForWay, unitSight } from './climate';
import { cargoSize, BUILDINGS, MACHINES, MINE_WORKERS, MUD_SPEED_MUL, NEAR_BASE, RAISED, SEA_MINE, PROMOTION, SPELLS, TRAINING, TRANSPORT_SLOTS, canAutocast, gearOf, isBuildingUpgrade, isCarrier, isCarrierOfNews, isMachine, isResearch, isPointSpell, isScout, isShip, isSkeleton, satisfiesBuilding } from './data';
import { forgeryOf, type Forgery } from './deceit';
import { bared } from './forge';
import { corpseView, readSketch } from './corpses';
import { curveMidpoint, formationTargets, simplifyCurve } from './formation';
import { guiseOf, stateSeen } from './magic';
import { LitGrid } from './litgrid';
import { HANDOFF_RADIUS, cancelAllDispatches, cancelDispatch, cancelErrand, startCourier } from './messengers';
import { chartMines, dropGone, minedTiles, recallMines, shareMines } from './mines';
import { halt } from './movement';
import { dropsHere, dutyOf, ferryDrop, giveUpFerry, headingOf, landingAt, planFerry, returning, sameShore, shuttleOf, type Carrier, type FerryPlan, type Rider, type Trip as FerryTrip } from './ferry';
import { isSea } from './regions';
import { ROW_WATER_COST, SAIL_ICE_COST, findPath, lineClear, slotsAround, type Way } from './path';
import { RING_TRIP, dawnComes, isLoft, roosting } from './pigeons';
import { aheadOf, atMain, atYard, centreOf, centreOfTile, homePoint, sanctumOf, stepLeg, takesLoad, tilesOf, workRound } from './places';
import { canDo, clampToMap, drop, makeOrder, receiveOrder, stepSpecs, willDo, workTarget } from './orders';
import {
  DONATE_AMOUNT, T, TPS, idx, mapSizeOf,
  type Unqueue, type AllyBuildingView, type AllyView, type AutoCast, type BuildingKind, type BuildingView, type Chart, type CommandSpec, type CorpseView, type EnemyBuildingView, type EnemyView, type FallenLetterView, type GameView, type FakeTreeView, type HitView, type IceBreakView, type FerryDuty, type Job, type KingStatus, type LetterView, type LogEntry, type MapKind, type MineMark, type MineView, type PigeonView, type PlaceResult,
  type PlayerId, type QueueStep, type ReadLetterView, type Resources, type ShotView, type RouteView, type SnowMark, type SpellAreaView, type Stance, type UnitKind, type UnitState, type Vec,
} from './types';
import { protectedFromOwn } from './raze';
import { hides } from './powder';
import { poseOf } from './shield';
import { createRouteCache, believedSteps, lifts, moves, previewRoute, replaces, tripOf, updateRoutes, type RouteCache, type Trip } from './routes';
import { hitView, shotView } from './shots';
import { STATS, TRAIL_TICKS, canAttack, canHealPassively, flies, isChief, isSoldier, isTrainable, speedOf, wayOf } from './units';
import { noticeable } from './weapons';
import { seenAreas, soaked, throughFog } from './weather';
import { canStart, mineAt, mineByTile } from './workers';
import { alliesOf, asOwned, devRule, dist, holdOf, isPlaying, jobOf, lentKings, maxHpOf, rowsOn, tileOf, vec, type Building, type Courier, type Dispatch, type Order, type Player, type SeaMine, type RouteLeg, type Step, type Trail, type Unit, type World } from './world';

const LOG_LIMIT = 50;
const EDGE = 0.75;            // valaisee myös ruudut, joihin valon reuna vain osuu
const MERGE_EVERY = 10;
const WORTHWHILE_TILES = 12;  // näin monesta uudesta ruudusta kannattaa kertoa
const ALARM_GAP = 30 * TPS;
const REPEAT_GAP = 2 * TPS;   // sama rakentamisen ongelma kerrotaan vain kerran, vaikka rakentajia olisi monta
const WALL_MAX = 200;         // muuriruutuja yhdessä käskyssä
const LATE_FACTOR = 1.5;      // lähetin matka-arvion vara
const LATE_EXTRA = 20 * TPS;
const RING_SHARED = 5;        // näin lähekkäin olevia viestikyyhky etsii samoilla ympyröillä
const LETTERS_KEPT = 5;       // näin monta viimeisintä luettua käskyä säilyy
export const MISSING_EXPIRE_TICKS = 60 * TPS;

/** Oma yksikkö sellaisena kuin pelaaja sen tuntee. */
export interface Ghost {
  id: number; kind: UnitKind;
  x: number; y: number; px: number; py: number;
  hp: number; state: UnitState; stance: Stance; hold: boolean; returnHome: boolean; repeat: boolean; autocast: AutoCast; burrowed: boolean; shieldWall: boolean; landed: boolean;
  trap: boolean; trapAll: boolean; fakeTree: boolean; // ruutikärryn ansa ja sen asetus, fakeTree = näyttää nyt puulta
  job: Job | null; carrying: 'gold' | 'wood' | null;
  duty?: FerryDuty;   // autolautan tehtävä viimeksi tiedettynä (ferry.ts)
  served?: number;    // sukkula, joka viimeksi tiedettynä vei tämän työläisen kuormat, 0 = ei mikään (ferry.ts shuttleOf)
  loads?: { gold: number; wood: number }; // autolautan ruuman kuormat viimeksi tiedettynä, puuttuu tyhjältä
  followId: number;
  mana: number; cloakUntil: number; looks: UnitKind | null;
  thrall: boolean;    // vihollisen yksikkö pelaajan hallinnassa. Oman yksikön hallinnasta haamu ei tiedä mitään
  busy: boolean;      // viestinviejä on käskymatkalla tai noutamassa käskyä
  aboard: number;     // kuljetus, jonka kyydissä joukko viimeksi tiedettiin olevan, 0 = ei kyydissä
  cargo: number[];    // kuljetuksen kyydissä viimeksi tiedetyt joukot
  sought?: number;    // joukon oma viejä ei löytänyt sitä, mutta sen kuljetus on yhä matkalla (withCarrier): milloin viejä lähti. Ratkeaa, kun kuljetuksesta kuullaan (checkMissing)
  fetchBy?: { heard: number; by: number }; // kuljetus, jonka matkustajia etsitään: mihin mennessä sen pitäisi olla perillä, kun siitä kuultiin viimeksi hetkellä heard (overdue)
  told?: number;      // kuljetus: milloin viestikyyhky kertoi sen saaneen käskyn. Kyyhky ei kerro muuta, joten seenAt ei muutu
  detour?: true;      // autolautta, jonka omistaja lähetti lasteineen tuntematonta rantaa kohti: seuraava käsky maalle purkaa lastin (commandUnits)
  raised?: { until: number; by: number; hp: number }; // luuranko: milloin se hajoaa, kuka sen nosti ja sen täysi kesto
  oars: boolean;      // Saariston lähetti tai scout: soutaa vedessä (kulkutapa 'row')
  rowing: boolean;    // souti viimeksi nähtäessä
  live: boolean; seenAt: number; missing: boolean;
  missingAt: number;   // askel, jolloin joukko merkittiin kadonneeksi, 0 = ei kadoksissa
  returnDueAt: number; // askel, jolloin kotiin palaavan joukon pitäisi viimeistään palata, 0 = ei odoteta
  primary: boolean;   // yhteydessä kuninkaan tai rakennuksen kautta: valaisee itse ympäristönsä
  lost: boolean;      // lähetti ei löytänyt joukkoa tai jäi itse sille tielle: ruokaa ei enää varata. Pelkkä missing ei riitä
  route: RouteLeg[];  // minne joukon pitäisi olla matkalla viimeisen tiedon jälkeen
  trip: Trip | null;  // viimeksi tiedetty vaihe piirtämistä varten, kun yhteyttä ei ole
  queue: Step[];      // viimeksi tiedetyt vaiheet sen jälkeen
  unqueued?: (Unqueue & { seq: number })[]; // kuitatut jonosta poistot, joita vanhempi rakennuskäsky on vielä matkalla
  litX: number; litY: number; // paikka, josta liveTerrain on viimeksi päivitetty
}

/** Valaistu ympyrä: yhteydessä oleva joukko tai oma valmis rakennus. */
export interface Light { x: number; y: number; px: number; py: number; r: number; scout?: boolean } // scout = scoutin tai vakoojan valo, jossa heikosti näkymätön ei näy

/** Matkalla oleva lähetti ja askel, jolloin sen pitäisi viimeistään olla takaisin. */
export interface Expected { courierId: number; seq: number; sentAt: number; dueAt: number; unitIds: number[]; at: Vec; pigeon?: true; roost?: number } // seq = käskyn numero (Order), roost = viestikyyhkyn koti lähtiessä

/** seq = pelaajan oma numero: käskyjen yhteisestä numeroinnista näkyisi, milloin toinen käskee. late = milloin käskyn viejän todettiin jääneen matkalle. */
export interface Pending { seq: number; order: Order; from: Vec; unitIds: number[]; late?: number }

export interface Belief {
  readonly me: PlayerId;  // kenen käsitys tämä on
  chart: Chart; chartVersion: number;
  /** Kartta, jolla käskyt ja reitit suunnitellaan tällä askeleella. null = laskematta. Valmista taulukkoa ei muuteta. */
  planning: Uint8Array | null;
  ghosts: Map<number, Ghost>;
  pending: Pending[];
  expected: Expected[];
  ownLights: Light[];     // omat valot ennen liittolaisyhteyttä
  lights: Light[];        // kaikki valot (yhteydessä mukana liittolaisen valot)
  contact: Map<number, boolean>;
  contactRest: Unit[];
  allyLinked: boolean;    // onko juuri nyt yhteys elävään liittolaiseen
  allyChartVer: Map<PlayerId, number>; // kunkin liittolaisen chartVersion viimeisimmän yhdistämisen jälkeen, puuttuu = ei yhteyttä
  routes: RouteView[]; routeCache: RouteCache;
  liveTerrain: Uint8Array; liveTerrainVersion: number;
  litBuildings: Map<number, number>; // rakennukset ja suurin näköetäisyys, joka niistä on viety liveTerrainiin
  buildings: BuildingView[];
  mines: MineView[];
  seenMines: Map<number, MineMark>; // viimeksi valossa nähty kaivoksen tila
  toldEmptyMines: Set<number>;      // kaivokset, joiden ehtymisestä on jo kerrottu
  minesGone: Set<number>;           // merimiinat, joiden on nähty kadonneen
  ownMines: Map<number, SeaMine>;   // oman puolen miinat, joiden pelaaja luulee olevan paikallaan: kadonnut poistuu vasta, kun paikka nähdään
  resources: Resources;
  allyUnits: AllyView[];
  allyBuildings: AllyBuildingView[];
  enemies: EnemyView[];
  enemyBuildings: EnemyBuildingView[];
  sighted: Map<number, { x: number; y: number; tick: number }>; // omin silmin nähdyt vihollisen rakennukset (keskikohta), joita ei ole pyyhitty kartalta (Game.remembered)
  fakeTrees: FakeTreeView[]; // valossa olevat valepuut: vihollisen naamioituneet ruutikärryt
  trails: Trail[];        // pelaajan näkemät kohoumat
  corpses: CorpseView[];  // pelaajan valossa näkemät kaatuneet
  snowMarks: SnowMark[];  // pelaajan valossa näkemät lumijäljet ja taistelumerkit
  spellAreas: SpellAreaView[]; // valossa näkyvät säävelhon loitsut
  iceBreaks: IceBreakView[]; // tällä askeleella valossa rikkoutuneet jäälaatat
  areas: GameView['commandAreas'];
  letters: FallenLetterView[];   // valossa maassa olevat kirjeet
  readLetters: ReadLetterView[]; // poimitut ja kuolleilta luetut vihollisen käskyt
  hits: HitView[];
  shots: ShotView[];      // valossa lentävät ammukset
  log: LogEntry[];
  nextLogId: number; nextPending: number;
  away: Set<number>;      // scoutit, jotka ovat käyneet poissa viime luovutuksen jälkeen
  toldBlocked: Set<string>; // vaiheet, joiden katkeamisesta on jo kerrottu
  toldMissed?: Set<string>; // väliin jääneet jonokäskyt (joukko:käsky), joista on jo kerrottu (tellMissed)
  alarmAt: number; fieldAlarmAt: number; chiefAlarmAt: number; siegeAlarmAt: number; wallAlarmAt: number;
  kingSeen: Map<PlayerId, number>;   // milloin vihollisen kuninkaasta on viimeksi saatu tieto (nähty tai piirroksessa)
  kingsDown: Set<PlayerId>;          // vihollisen kuninkaat, joiden pelaaja tietää kaatuneen
  betrayedAt: Map<PlayerId, number>; // milloin kukin liittolainen viimeksi hyökkäsi omien kimppuun
  readonly mapKind: MapKind; // karttatyyppi tiedetään aina (telakka vain Saaristossa)
}

export function createBelief(me: PlayerId, chart: Chart, mapKind: MapKind = 'classic'): Belief {
  return {
    me, chart, mapKind, chartVersion: 1, planning: null, ghosts: new Map(), pending: [], expected: [], ownLights: [], lights: [], contact: new Map(), contactRest: [], allyLinked: false, allyChartVer: new Map(),
    routes: [], routeCache: createRouteCache(),
    liveTerrain: new Uint8Array(chart.terrain.length).fill(T.UNKNOWN), liveTerrainVersion: 1,
    litBuildings: new Map(), buildings: [], mines: [], seenMines: new Map(), toldEmptyMines: new Set(), minesGone: new Set(), ownMines: new Map(), resources: { gold: 0, wood: 0, foodUsed: 0, foodCap: 0 },
    allyUnits: [], allyBuildings: [],
    enemies: [], enemyBuildings: [], sighted: new Map(), fakeTrees: [], trails: [], corpses: [], snowMarks: [], spellAreas: [], iceBreaks: [], areas: [], letters: [], readLetters: [], hits: [], shots: [], log: [], nextLogId: 1, nextPending: 1, away: new Set(), toldBlocked: new Set(),
    alarmAt: -1e9, fieldAlarmAt: -1e9, chiefAlarmAt: -1e9, siegeAlarmAt: -1e9, wallAlarmAt: -1e9, betrayedAt: new Map(), kingSeen: new Map(), kingsDown: new Set(),
  };
}

const mine = (b: Belief, o: { owner: PlayerId }): boolean => o.owner === b.me;
const holds = (b: Belief, u: Unit): boolean => u.thrall !== null && u.master === b.me;
const groundOf = (w: World, b: Belief): Uint8Array => w.ground[w.players[b.me].team];

export function say(w: World, b: Belief, msg: LogMsg, tone: LogEntry['tone'], at?: Vec, unitId?: number): void {
  const text = formatLogMsg(msg);
  b.log.push({ id: b.nextLogId++, tick: w.tick, text, msg, tone, ...(at ? { at: vec(at) } : {}), ...(unitId ? { unitId } : {}) });
  if (b.log.length > LOG_LIMIT) b.log.shift();
}

export function addGhost(b: Belief, u: Unit, live: boolean, tick: number): Ghost {
  const g: Ghost = { ...looksNow(b, u), id: u.id, kind: u.kind, live, seenAt: tick, missing: false, missingAt: 0, returnDueAt: 0, primary: false, lost: false, route: [], trip: null, queue: [], litX: -99, litY: -99 };
  b.ghosts.set(u.id, g);
  return g;
}

/** Yksikkö sellaisena kuin tämä pelaaja sen tuntee. Omistajalle hallittu tottelee yhä häntä: kaikki muu kuin se, minkä näkee, tulee varjosta. */
export const knownAs = (b: Belief, u: Unit): Unit => (mine(b, u) ? asOwned(u) : u);
export const unitOf = (w: World, b: Belief, id: number): Unit | undefined => { const u = w.byId.get(id); return u && knownAs(b, u); };

/** Näyttääkö kärry puulta tämän pelaajan tiedon mukaan. Omistajalle hallittu ansa näyttää yhä ansalta: kaappaajan ansa tai sen purku ei saa näkyä. */
const fakeTreeKnown = (u: Unit, o: Unit): boolean => (o === u ? u.fakeTree !== 0 : hides(o));
/** Yhteydessä olevan joukon tiedot juuri nyt. */
function looksNow(b: Belief, u: Unit): Pick<Ghost, 'x' | 'raised' | 'y' | 'px' | 'py' | 'hp' | 'state' | 'burrowed' | 'trap' | 'trapAll' | 'fakeTree' | 'landed' | 'shieldWall' | 'carrying' | 'followId' | 'mana' | 'looks' | 'stance' | 'hold' | 'returnHome' | 'repeat' | 'autocast' | 'job' | 'cloakUntil' | 'thrall' | 'busy' | 'aboard' | 'cargo' | 'loads' | 'oars' | 'rowing'> {
  const o = knownAs(b, u);
  const held = holds(b, u);
  return {
    x: u.x, y: u.y, px: u.px, py: u.py, hp: u.hp, state: stateSeen(u), burrowed: u.burrowed, shieldWall: o.shieldWall, landed: u.landed, carrying: u.carrying, followId: o.followId, mana: u.mana, looks: u.looks,
    stance: o.stance, hold: o.hold, returnHome: o.returnHome, repeat: o.repeat, autocast: o.autocast, trap: o.trap, trapAll: o.trapAll, fakeTree: fakeTreeKnown(u, o), job: jobOf(o), cloakUntil: o.cloakUntil, thrall: held,
    busy: (u.kind === 'messenger' || u.kind === 'pigeon') && !held && (u.courier !== null || u.meetChiefId !== 0),
    aboard: u.aboard, cargo: u.cargo.slice(), oars: u.oars, rowing: u.rowing,
    ...(!held && holdOf(u) ? { loads: holdOf(u) } : {}), // hallitun vihollisen ruumasta ei kerrota
    ...(u.raised ? { raised: { until: u.raised.until, by: u.raised.by, hp: u.raised.hp } } : {}),
  };
}

// ---- Yhteys ----

const EDGE_SLACK = 0.5; // yhteydessä ollut joukko putoaa vasta vähän reunan ulkopuolella, jotta se ei välky

/** Komentajan käskyalueella tai oman valmiin rakennuksen valossa. Komentaja itse on aina. */
function primaryTouch(b: Belief, u: Unit, slack: number, buildings: number): boolean {
  if (isChief(u.kind)) return true;
  const areas = b.areas, ux = u.x, uy = u.y;
  for (let i = 0; i < areas.length; i++) {
    const a = areas[i];
    const dx = ux - a.x, dy = uy - a.y, r = a.r + slack;
    if (dx * dx + dy * dy <= r * r) return true;
  }
  return isLit(b, u, slack, buildings);
}

/**
 * Ensimmäinen vaihe: komentajat, rakennukset (myös yhteydessä olevan liittolaisen) ja niiden kautta yhteydessä
 * olevat omat joukot merkitään ensisijaisiksi ja valaisevat ympäristönsä. Muut jäävät b.contactRest-listaan
 * toissijaista tarkistusta varten (linkAllies yhdistää liittolaisten valot väliin).
 */
function findPrimaryContact(w: World, b: Belief): void {
  const contact = b.contact;
  contact.clear();
  const rest = b.contactRest;
  rest.length = 0;
  b.lights = [];
  b.areas = [];
  const me = b.me, mePlayer = w.players[me], units = w.units;
  const linkedAllies = new Set<PlayerId>();
  for (let i = 0; i < w.players.length; i++) {
    const other = w.players[i];
    if (areAlliesLinked(w, mePlayer, other)) linkedAllies.add(other.id);
  }
  const allyAreas: { x: number; y: number; r: number }[] = [];
  const lent = lentKings(w, me); // oman kuninkaan kuoltua liittolaisen kuninkaan käskyalue on myös oma
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.dead || !isChief(u.kind)) continue;
    if (u.owner === me || lent.includes(u)) {
      b.areas.push({ x: u.x, y: u.y, px: u.px, py: u.py, r: commandRadius(w, u.kind) });
    } else if (linkedAllies.has(u.owner)) {
      allyAreas.push({ x: u.x, y: u.y, r: commandRadius(w, u.kind) });
    }
  }
  let radio = devRule(w, 'contact', me);
  const allyBldLights: { x: number; y: number; r: number }[] = [];
  const blds = w.buildings;
  for (let i = 0; i < blds.length; i++) {
    const o = blds[i];
    if (!o.done) continue;
    if (o.owner === me) {
      if (o.kind === 'futuristicTech') radio = true;
      const baseLight = BUILDINGS[o.kind].light;
      if (baseLight === 0) continue;
      const half = o.size * 0.5, cx = o.x + half, cy = o.y + half, r = buildingLight(w, o.kind, { x: cx, y: cy });
      b.lights.push({ x: cx, y: cy, px: cx, py: cy, r });
    } else if (linkedAllies.has(o.owner)) {
      const baseLight = BUILDINGS[o.kind].light;
      if (baseLight === 0) continue;
      const half = o.size * 0.5, cx = o.x + half, cy = o.y + half, r = buildingLight(w, o.kind, { x: cx, y: cy });
      allyBldLights.push({ x: cx, y: cy, r });
    }
  }
  const buildings = b.lights.length;
  const ghosts = b.ghosts;
  for (let pass = 0; pass < 2; pass++) {
    const list = pass === 0 ? units : w.fallen;
    for (let i = 0; i < list.length; i++) {
      const u = list[i];
      const held = u.thrall !== null && u.master === me; // hallittu on isännälleen aina yhteydessä
      if (!held && u.owner !== me) continue;
      const g = ghosts.get(u.id);
      const slack = g?.live && g.primary ? EDGE_SLACK : 0;
      if (!held && !radio && !primaryTouch(b, u, slack, buildings) && !inCircles(allyAreas, u, slack) && !inCircles(allyBldLights, u, slack)) {
        rest.push(u);
        continue;
      }
      contact.set(u.id, true);
      if (!u.dead) {
        const r = unitSight(w, u.kind, u);
        b.lights.push({ x: u.x, y: u.y, px: u.px, py: u.py, r, scout: isScout(u.kind) || u.kind === 'spy' });
      }
    }
  }
  b.ownLights = b.lights.slice();
}

function inCircles(list: { x: number; y: number; r: number }[], p: Vec, slack: number): boolean {
  const px = p.x, py = p.y;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const dx = px - c.x, dy = py - c.y, r = c.r + slack;
    if (dx * dx + dy * dy <= r * r) return true;
  }
  return false;
}

/** Toissijainen yhteys yhdistettyjä valoja vasten: valossa seisovat ovat yhteydessä, mutta eivät itse valaise. */
function applySecondaryContact(b: Belief): void {
  const rest = b.contactRest;
  if (rest.length === 0) return;
  const lights = b.lights;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < lights.length; i++) {
    const l = lights[i];
    if (l.x - l.r < minX) minX = l.x - l.r;
    if (l.x + l.r > maxX) maxX = l.x + l.r;
    if (l.y - l.r < minY) minY = l.y - l.r;
    if (l.y + l.r > maxY) maxY = l.y + l.r;
  }
  const ghosts = b.ghosts;
  const contact = b.contact;
  for (let i = 0; i < rest.length; i++) {
    const u = rest[i];
    const slack = ghosts.get(u.id)?.live ? EDGE_SLACK : 0;
    if (u.x < minX - slack || u.x > maxX + slack || u.y < minY - slack || u.y > maxY + slack) continue;
    if (isLit(b, u, slack)) contact.set(u.id, false);
  }
}

/** Toinen vaihe: tarkistaa toissijaisen yhteyden yhdistetyillä valoilla ja päivittää kaatuneet, haamut sekä maaston. */
function finishContact(w: World, b: Belief): void {
  applySecondaryContact(b);
  buryFallen(w, b, b.contact);
  syncGhosts(w, b, b.contact);
  lightTerrain(w, b);
}

let lastHitLight = 0;

/** Onko paikka valossa. count = montako ensimmäistä valoa katsotaan: rakennukset ovat listan alussa. */
function isLit(b: Belief, p: Vec, slack = 0, count = b.lights.length): boolean {
  const lights = b.lights;
  const px = p.x, py = p.y;
  if (lastHitLight < count) {
    const l = lights[lastHitLight];
    const dx = l.x - px, dy = l.y - py, r = l.r + slack;
    if (dx * dx + dy * dy <= r * r) return true;
  }
  for (let i = 0; i < count; i++) {
    if (i === lastHitLight) continue;
    const l = lights[i];
    const dx = l.x - px, dy = l.y - py, r = l.r + slack;
    if (dx * dx + dy * dy <= r * r) { lastHitLight = i; return true; }
  }
  return false;
}

// ---- Käskyt ----

/** Asetukset, jotka kulkevat käskyn mukana omina kenttinään. */
const SETTINGS = ['stance', 'hold', 'returnHome', 'repeat', 'burrow', 'shieldWall', 'land', 'trap', 'trapAll'] as const;
const isQuery = (o: Order): boolean => !moves(o) && !o.unqueue && SETTINGS.every((k) => o[k] === undefined) && o.autocast === undefined;

/** Kumoaako uusi käsky vanhan vielä vahvistamattoman. Jonoon lisätty käsky ei kumoa aiempia vaiheita. */
function supersedes(next: Order, old: Order): boolean {
  if (isQuery(old)) return true;
  if (moves(old) || old.unqueue) return replaces(next);
  return SETTINGS.every((k) => old[k] === undefined || next[k] !== undefined)
    && (old.autocast === undefined || next.autocast?.spell === old.autocast.spell);
}

/** Kuitattu rakennuksen poisto muistetaan, kun sitä vanhempi käsky on vielä matkalla: joukko jättää rakennuksen pois, kun se saa käskyn. */
function noteUnqueued(b: Belief, unitId: number, o: Order): void {
  const g = b.ghosts.get(unitId);
  if (!g || !o.unqueue) return;
  const older = b.pending.filter((p) => p.order.seq < o.seq && p.unitIds.includes(unitId));
  const kept = (g.unqueued ?? []).filter((q) => b.pending.some((p) => p.order.seq < q.seq && p.unitIds.includes(unitId)));
  if (older.length > 0) kept.push({ ...o.unqueue, seq: o.seq });
  g.unqueued = kept.length > 0 ? kept : undefined;
}

function dropPending(b: Belief, unitId: number, match: (o: Order) => boolean): void {
  for (const p of b.pending) if (match(p.order)) p.unitIds = p.unitIds.filter((i) => i !== unitId);
  b.pending = b.pending.filter((p) => p.unitIds.length > 0);
}

/** Pelaajan käsky: lähellä olevat tottelevat heti, muille lähtee koulutettu viestinviejä. Koko jono kulkee saman käskyn mukana. */
export function commandUnits(w: World, b: Belief, given: CommandSpec): void {
  let group: Ghost[] = [];
  for (const id of new Set(given.unitIds)) {
    const g = b.ghosts.get(id);
    if (g && !g.raised && obeys(g)) group.push(g); // luurankoa ei voi käskeä
  }
  if (group.length === 0) return;
  if (given.looks !== undefined) {
    dressUp(w, b, group, given.looks);
    // Pelkkä ulkoasun vaihto ei ole tilannekysely, joten viestinviejää ei lähde.
    if (given.kind === 'none' && !given.then?.length && given.autocast === undefined && SETTINGS.every((k) => given[k] === undefined)) { refresh(w, b); return; }
  }

  if (given.autocast && given.kind === 'none' && !given.then?.length) { // automaattitila on vain loitsun osaavilla: muille ei lähde viestinviejää
    const { spell } = given.autocast;
    group = group.filter((g) => canAutocast(g.kind, spell) && !g.thrall);
    if (group.length === 0) return;
  }
  if (given.unqueue && !given.then?.length) { // jonosta poisto koskee vain niitä, joiden jonossa rakennus omistajan tiedon mukaan on
    const q = given.unqueue;
    group = given.kind === 'none' ? group.filter((g) => plannedSites(w, b, g).some((s) => s.kind === q.building && s.x === q.x && s.y === q.y)) : [];
    if (group.length === 0) return;
  }
  const wanted = stepSpecs(given);
  const steps: QueueStep[] = [];
  for (const one of wanted) {
    const ok = usableStep(w, b, one as QueueStep, group, steps);
    if (ok) steps.push(ok);
  }
  if (wanted.length > 0) {
    if (steps.length === 0) return;
    // Ne, jotka eivät osaa yhtäkään vaihetta (tai seuraisivat vain itseään), jäävät pois.
    group = group.filter((g) => steps.some((one) => willDo(g.kind, g.thrall, one) && (one.kind !== 'follow' || g.id !== one.targetId) && (!one.own || razes(g, one))));
    if (group.length === 0) return;
  }
  const rest = given.kind === 'none' || given.kind === 'stop';
  const spec: CommandSpec = rest ? { ...given, points: [], then: steps } : {
    ...given, ...steps[0], fight: steps[0].fight, patrol: steps[0].patrol, ground: steps[0].ground, own: steps[0].own, building: steps[0].building, buildingId: steps[0].buildingId, targetId: steps[0].targetId, line: steps[0].line, areaRadius: steps[0].areaRadius, resource: steps[0].resource, then: steps.slice(1),
  };
  if (given.ferry && given.append && !given.first && !rest) {
    const goal = steps[0].kind === 'deliver' ? null : ferryTarget(w, b, steps[0]);
    if (goal) group = queueFerries(w, b, given, spec, steps, goal, group);
    if (group.length === 0) { refresh(w, b); return; }
  }
  const target = given.ferry && !given.append && !rest ? ferryTarget(w, b, steps[0]) : null;
  const ashore = target && !isSea(planningMap(b)[tileOf(target, w.mapSize)]) ? target : null; // käsky maalle
  // Valittu autolautta, jolla on jo matkustajia kyydissä: käsky maalle koskee heitä, ja lautta purkaa heidät sinne. Pelkkä liikekäsky
  // jättäisi heidät ruumaan. Ne, jotka ovat jo menossa samaan paikkaan töihin, jatkavat käskyään.
  const picked = new Set([...group.map((g) => g.id), ...(given.party ?? [])]);
  const ships = given.append || (wanted.length === 0 && given.kind !== 'stop') ? [] : group.filter((g) => isCarrier(g.kind)); // näiden matka vaihtuu
  for (const one of steps) if (one.kind === 'board') { const g = b.ghosts.get(one.targetId ?? 0); if (g?.cargo.length === 0) delete g.detour; } // tyhjä laiva lastataan käsin
  let mates: readonly number[] = given.party ?? [], detour: Ghost[] = [];
  if (ashore) {
    // Jos kohteen rantaan ei pääse tai sitä ei tunneta (sumu), laiva menee itse sinne päin lasteineen.
    const laden = [...picked].flatMap((id) => b.ghosts.get(id) ?? []).filter((g) => ferrying(w, b, g)), full = laden.filter((g) => ferryDrop(planningMap(b), ashore, g));
    detour = laden.filter((g) => !full.includes(g));
    if (full.length > 0) {
      const riders = full.map((g) => cargoOf(w, b, g));
      mates = [...mates, ...riders.flat()];
      group = group.flatMap((g) => {
        const i = full.indexOf(g);
        if (i < 0) return [g];
        return riders[i].flatMap((id) => b.ghosts.get(id) ?? []).filter((r) => steps.some((one) => willDo(r.kind, r.thrall, one) && one.targetId !== r.id) && !bound(w, b, r, steps[0], ashore));
      });
      group = [...new Set(group)]; // sekä laiva että sen matkustajat voivat olla valittuna
      if (group.length === 0) return;
    }
  }
  // Valittu kuljetus, jonka saman klikkauksen edellinen käsky juuri kutsui lautaksi, pitää lautan käskyn: oma liikekäsky veisi sen tyhjänä pois.
  if (target && given.party?.length) {
    const party = new Set(given.party);
    group = group.filter((g) => !isCarrier(g.kind) || !legsOf(w, b, g).some((s) => justCalled(w, b, s, target) && s.riders!.ids.some((id) => party.has(id))));
    if (group.length === 0) return;
  }
  // Toisen saaren kohteeseen lähtevät maajoukot hakee vapaa kuljetus (ferry.ts). Muut saavat käskyn sellaisenaan.
  const plan = target ? ferryPlan(w, b, steps[0], target, group, mates, picked) : null;
  if (plan) { // valittu kuljetus voi itse olla lautta: silloin se saa lautan käskyn
    const riding = new Set([...plan.trips.flatMap((t) => [t.carrier.id, ...t.riders.map((g) => g.id)]), ...plan.redirects.map((r) => r.carrier.id)]);
    group = group.filter((g) => !riding.has(g.id));
    const left = plan.noShore ? plan.stranded : joinFerry(w, b, given, steps, plan.target, plan.stranded);
    group = group.filter((g) => left.some((r) => r.id === g.id) || !plan.stranded.some((r) => r.id === g.id));
    // Kaukainen lautta, jonka uusi käsky lähtee nyt, hakee myös ne matkustajansa, jotka on nähty maissa: heillä on kuljetus.
    const fetched = new Set(plan.redirects.flatMap((r) => (r.carrier.live ? [] : r.carrier.cargo)));
    const without = left.find((g) => !fetched.has(g.id));
    if (without) say(w, b, { k: plan.noShore ? 'ferryNoShore' : 'noFreeCarrier' }, 'bad', without);
  }
  // Lautat, joiden oma käsky ei ole purku tunnettuun rantaan: matka tuntematonta rantaa kohti, seuraaminen tai purkunappi.
  const loaded = given.ferry && !given.append && steps.length > 0 ? group.filter((g) => ferrying(w, b, g)) : [];
  for (const g of [...ships, ...(plan?.redirects ?? []).map((x) => x.carrier)]) if (detour.includes(g)) g.detour = true; else delete g.detour;
  // Kyydissä olevien uusi kohde: heidän lauttansa purkaa heidät sen rantaan. Kaukaisen lautan käsky lähtee ensin: jos viejiä on
  // vain yksi, joukot pääsevät silti klikattuun paikkaan.
  const main = group.length > 0 ? makeOrder(w, b.me, spec, group, planningMap(b)) : null;
  // Lautta lähtee lasteineen. Jos kaukainen lautta ehtii purkaa ennen käskyn tuloa, se hakee matkustajat takaisin ruumaan. Heillä
  // itsellään ei ole käskyä.
  const go = main?.steps[0];
  if (main && go && (go.kind === 'unload' || ((go.kind === 'move' || go.kind === 'follow') && ashore))) {
    if (go.kind === 'unload' && loaded.length > 0 && group.every((g) => loaded.includes(g))) go.ferried = true; // seuraava käsky maalle vie heidät sinne
    const full = loaded.filter((g) => !g.live);
    if (full.length > 0) go.mates = full.map((g) => ({ ship: g.id, ids: [...cargoOf(w, b, g)], order: { ...main, steps: [] } }));
  }
  const redirect = (live: boolean): void => {
    for (const { carrier, drop } of plan?.redirects ?? []) {
      if (carrier.live !== live) continue;
      const order = makeOrder(w, b.me, { unitIds: [carrier.id], kind: 'unload', points: [drop] }, [carrier], planningMap(b));
      // Joukot ovat käskyn saajia: maissa jo tiedetytkin haetaan, jos pelaaja käski juuri heitä. Pelkkä laivan klikkaus ei koske heitä.
      const mates = main && !live ? carrier.cargo.filter((id) => group.some((g) => g.id === id)) : [];
      for (const s of order.steps) if (s.kind === 'unload') { // lautan purku: keräämään menevien lautta jää sukkulaksi
        s.ferried = true; escorts(s, steps[0], plan!.target);
        if (main && mates.length > 0) s.mates = [{ ship: carrier.id, ids: mates, order: main }];
      }
      deliver(w, b, order, [carrier], !!given.pigeon);
    }
  };
  redirect(false);
  if (main) deliver(w, b, main, group, !!given.pigeon);
  redirect(true);
  if (plan) callFerries(w, b, given, spec, steps, plan.trips, plan.target);
  refresh(w, b);
}

/** Lähettää lauttojen ja niiden matkustajien käskyt. queued = käsky lisättiin jonoon (queueFerries). */
function callFerries(w: World, b: Belief, given: CommandSpec, spec: CommandSpec, steps: QueueStep[], trips: readonly FerryTrip[], goal: Vec, queued?: Queued): void {
  // Lautta, jolle käsky ei lähtenyt (ei viestinviejää), ei tule: sen matkustajat jatkavat käskyä ilman sitä. Yhteydessä olevat
  // saavat käskyn sellaisenaan heti, kaukaiset luopuvat lautasta saatuaan käskyn (lautta ei saanut omaansa).
  let told = false;
  for (const t of trips) {
    const sent = sendFerry(w, b, given, steps, t, goal, queued);
    if (sent === 'sent') {
      if (!told) say(w, b, { k: t.air ? 'ferryComingAir' : 'ferryComing' }, 'info', t.pickup);
      told = true;
      continue;
    }
    if (sent === 'none') continue; // matkustajille ei ollut viejää: lauttaa ei kutsuta turhaan (noFreeMessengers on jo kerrottu)
    if (sent === 'carrier') say(w, b, { k: 'ferryNoMessenger' }, 'bad', t.riders[0]);
    const near = t.riders.map((r) => b.ghosts.get(r.id)!).filter((g) => sent === 'plain' || g.live);
    if (near.length > 0) deliver(w, b, makeOrder(w, b.me, spec, near, planningMap(b)), near, !!given.pigeon);
  }
}

/** Jonoon lisätyn käskyn lautta. ends = missä ja monenko askeleen päästä kukin joukko (ja itse valittu laiva) on tehnyt aiemmat käskynsä,
 *  own = lautat, joiden uusi matka lisätään jonon perään: ryhmän jo kutsutut ja itse valitut. */
interface Queued { ends: ReadonlyMap<number, { at: Vec; ticks: number }>; own: ReadonlySet<number> }

/** Missä joukko on, kun se on tehnyt tähän asti annetut käskyt, ja väljä arvio siitä, montako askelta niihin menee. */
function queueEnd(w: World, b: Belief, g: Ghost): { at: Vec; ticks: number } {
  const map = planningMap(b), legs = legsOf(w, b, g), first = !g.live && g.trip && movesTo(b, g.id).length === 0 ? [{ kind: g.trip.stop.kind, dest: g.trip.dest, site: undefined, tiles: undefined }] : [];
  let at = vec(g), ticks = 0;
  for (const s of [...first, ...legs]) {
    ticks += (dist(at, s.dest) * 2) / STATS[g.kind].speed + (s.kind === 'move' ? 0 : LATE_EXTRA);
    if (!sameShore(map, at, s.dest)) ticks += FERRY_SLACK * 2; // edellinen lauttamatka
    if (s.kind === 'build' && s.site) ticks += BUILDINGS[s.site.kind].seconds * TPS * (s.tiles?.length ?? 1);
    at = vec(s.dest);
  }
  return { at, ticks: Math.ceil(ticks * LATE_FACTOR) };
}

/**
 * Jonoon lisätty käsky (Shift) toiselle saarelle: lautta kutsutaan sinne, missä joukot ovat aiempien käskyjensä jälkeen, ja se odottaa heitä
 * noutorannassa. Jos sama ryhmä menee jo lautalla, se jatkaa samalla. Palauttaa ne, jotka eivät lauttaa tarvitse tai saaneet.
 */
function queueFerries(w: World, b: Belief, given: CommandSpec, spec: CommandSpec, steps: QueueStep[], goal: Vec, chosen: Ghost[]): Ghost[] {
  const map = planningMap(b);
  if (isSea(map[tileOf(goal, w.mapSize)]!)) return chosen;
  // Kyydissä olevien valinta osuu heidän lauttaansa: käsky koskee matkustajia, kuten tavallinen klikkaus maalle.
  const group = [...new Set(chosen.flatMap((g) => (ferrying(w, b, g) ? cargoOf(w, b, g).flatMap((id) => b.ghosts.get(id) ?? []).filter((p) => steps.some((one) => willDo(p.kind, p.thrall, one))) : [g])))];
  const ends = new Map(group.filter((g) => !g.thrall && !isCarrier(g.kind)).map((g) => [g.id, queueEnd(w, b, g)]));
  const riders: Rider[] = group.flatMap((g) => { const e = ends.get(g.id); return e ? [{ id: g.id, kind: g.kind, x: e.at.x, y: e.at.y }] : []; });
  const carriers: Carrier[] = [], own = new Set<number>();
  for (const c of b.ghosts.values()) {
    if (!ownCarrier(c)) continue;
    // Kaukaisen lautan meneillään oleva purku on sen matkassa (trip), ei jonossa.
    const last = legsOf(w, b, c).at(-1), far = !last && lifting(b, c), drop = far ? c.trip!.dest : last?.dest;
    const mine = far ? cargoOf(w, b, c).some((id) => ends.has(id)) : !!last?.riders?.ids.some((id) => ends.has(id));
    // Keräämään menevien lautta jää heidän sukkulakseen: sitä ei viedä pois.
    if (mine && !riders.some((r) => legsOf(w, b, b.ghosts.get(r.id)!).some((s) => s.gather))) { own.add(c.id); carriers.push({ id: c.id, kind: c.kind, x: drop!.x, y: drop!.y, own: true }); }
    else if (!mine && freeCarrier(w, b, c, false)) carriers.push(riderOf(w, b, c));
    // Itse valittu tyhjä laiva liikkuu ensin saman jonon aiempiin kohtiin: se noutaa joukot, kun se on tehnyt ne.
    else if (!mine && chosen.includes(c) && freeCarrier(w, b, c, true) && onlyMoves(w, b, c)) {
      const e = queueEnd(w, b, c), at = isShip(c.kind) && !isSea(map[tileOf(e.at, w.mapSize)]!) ? riderOf(w, b, c) : e.at; // klikattu maa: laiva pysähtyy sen lähivesille
      own.add(c.id); ends.set(c.id, e); carriers.push({ id: c.id, kind: c.kind, x: at.x, y: at.y, picked: true });
    }
  }
  const plan = planFerry(map, goal, riders, carriers);
  if (!plan) return group;
  const left = plan.noShore ? plan.stranded : joinFerry(w, b, given, steps, goal, plan.stranded);
  if (left.length > 0) say(w, b, { k: plan.noShore ? 'ferryNoShore' : 'noFreeCarrier' }, 'bad', left[0]);
  callFerries(w, b, given, spec, steps, plan.trips, goal, { ends, own });
  const riding = new Set([...plan.trips.flatMap((t) => [t.carrier, ...t.riders]), ...plan.stranded.filter((r) => !left.includes(r))].map((r) => r.id));
  return group.filter((g) => !riding.has(g.id));
}

/** Joukon jonossa olevat, vielä aloittamattomat rakennukset sen mukaan, mitä omistaja tietää, järjestyksessä. */
export function plannedSites(w: World, b: Belief, g: Ghost): { kind: BuildingKind; x: number; y: number }[] {
  const out: { kind: BuildingKind; x: number; y: number }[] = [];
  if (g.thrall) return out;
  const push = (kind: BuildingKind, tiles: readonly Vec[]): void => { for (const t of tiles) out.push({ kind, x: t.x, y: t.y }); };
  let steps: readonly Step[];
  if (g.live) {
    const u = unitOf(w, b, g.id);
    if (!u) return out;
    const job = u.build;
    if (job && !job.repair) {
      if (job.id === 0) push(job.kind, [job]);
      if (job.tiles) push(job.kind, job.tiles.filter((t) => t.x !== job.x || t.y !== job.y));
    }
    steps = u.queue;
  } else {
    const told = believedSteps(b, g);
    if (told.trip?.build) push(told.trip.build.kind, told.trip.build.tiles);
    steps = told.steps;
  }
  for (const s of steps) if (s.kind === 'build' && s.site) push(s.site.kind, s.tiles ?? [s.site]);
  return out;
}

/** Käsky perille: yhteydessä olevat tottelevat heti, kaukaisille lähtee viestinviejä tai kyyhky. false = kaukaisille ei lähtenyt kukaan. */
function deliver(w: World, b: Belief, order: Order, group: Ghost[], pigeon: boolean, quiet = false): boolean {
  const far: Ghost[] = [];
  for (const g of group) {
    if (g.live) {
      dropPending(b, g.id, (old) => supersedes(order, old));
      receiveOrder(w, w.byId.get(g.id)!, order);
    } else far.push(g);
  }
  if (far.length > 0) {
    // Kyyhky on nopeampi, joten se vie käskyn aina kun voi. Yöllä se lähtisi vasta aamulla, joten silloin viestinviejä menee edelle.
    const byPigeon = (): boolean => pigeon && !isQuery(order) && dispatchPigeon(w, b, order, far);
    if (w.climate.isNight) return dispatchFarOrder(w, b, order, far, quiet, byPigeon);
    return byPigeon() || dispatchFarOrder(w, b, order, far, quiet);
  }
  return true;
}

// ---- Autolautta (ferry.ts) ----

const FERRY_KINDS: ReadonlySet<QueueStep['kind']> = new Set(['move', 'attack', 'gather', 'deliver', 'build', 'assist', 'repair', 'dismantle', 'follow']);

/** Oma kuljetus, jota pelaaja voi käskeä: ei hallittu, kateissa eikä menetetty. */
const ownCarrier = (g: Ghost): boolean => isCarrier(g.kind) && !g.thrall && !g.missing && !g.lost;
/** Joukon liikekäskyt, jotka ovat vielä viejällä, vanhin ensin. */
const movesTo = (b: Belief, id: number): Belief['pending'] => b.pending.filter((p) => p.unitIds.includes(id) && moves(p.order));
/** Samoin, mutta ilman käskyjä, joiden viejä jäi matkalle, kun joukosta on kuultu sen jälkeen: ne eivät ole enää tulossa. */
const comingTo = (b: Belief, g: Ghost): Belief['pending'] => movesTo(b, g.id).filter((p) => p.late === undefined || g.seenAt <= p.late);
/** Kuljetuksen kyydissä olevat pelaajan tiedon mukaan. Kaukaisen laivan lista vanhenee: maissa sen jälkeen nähty joukko ei ole enää kyydissä. */
const cargoOf = (w: World, b: Belief, g: Ghost): readonly number[] => (g.live ? w.byId.get(g.id) : undefined)?.cargo
  ?? g.cargo.filter((id) => { const r = b.ghosts.get(id); return !r || r.aboard === g.id || r.seenAt <= g.seenAt; });
/** Autolautta, jolla on matkustajia kyydissä. Käsin lastattu kuljetus ei ole sellainen: sen lastin purkaa pelaaja. */
const ferrying = (w: World, b: Belief, g: Ghost): boolean =>
  ownCarrier(g) && cargoOf(w, b, g).length > 0 && (!!g.detour || legsOf(w, b, g).some(lifts) || lifting(b, g));
/** Kaukaisen lautan meneillään oleva purku on viimeksi tiedetyssä matkassa (trip), ei jonossa. Matkalla oleva uusi käsky korvaa sen. */
const lifting = (b: Belief, g: Ghost): boolean => !g.live && !!g.trip?.lift && movesTo(b, g.id).length === 0;
/** Milloin kuljetuksesta on viimeksi kuultu mitä tahansa, myös pelkkä kyyhkyn tieto käskyn perilletulosta. */
const heardOf = (c: Ghost): number => Math.max(c.seenAt, c.told ?? 0);
/** Joukon oma kuljetus omistajan tiedon mukaan. Myös sellainen, jonka viejä ei palannut (lost): sen kohtaloa ei tiedetä. Kadonnut (missing) ei kelpaa. */
function carrierOf(b: Belief, g: Ghost): Ghost | undefined {
  const c = g.aboard !== 0 ? b.ghosts.get(g.aboard) : undefined;
  return c && isCarrier(c.kind) && !c.thrall && !c.missing ? c : undefined;
}
/**
 * Onko joukko omistajan tiedon mukaan yhä oman kuljetuksensa matkassa: kyydissä, tai kuljetus on hakemassa sitä takaisin (trip.lift) tai
 * saa siihen käskyn (mates). Joukon omaa viejää ei silloin tarvita, ja kuljetuksen kohtalo ratkaisee. since = milloin viejä lähti:
 * kuljetuksesta pitää olla kuultu sen jälkeen, tai sen oman käskyn pitää olla vielä matkalla. Muuten vanha tieto peittäisi katoamisen.
 */
function withCarrier(w: World, b: Belief, g: Ghost, since: number): boolean {
  const c = carrierOf(b, g);
  if (!c) return false;
  const coming = comingTo(b, c), legs = c.live ? legsOf(w, b, c) : [...coming.flatMap((p) => p.order.steps), ...c.queue];
  if (legs.some((s) => s.riders?.ids.includes(g.id) || s.mates?.some((m) => m.ship === c.id && m.ids.includes(g.id)))) return true;
  return (c.live || heardOf(c) > since || coming.length > 0) && (cargoOf(w, b, c).includes(g.id) || (!c.live && !!c.trip?.lift));
}
/** Hakeeko laiva maihin ehtineet matkustajansa takaisin (transport.ts, refetch): tyhjäkin laiva on silloin yhä heidän lauttansa. */
const refetches = (steps: readonly (Step | null)[]): boolean => steps.some((s) => !!(s?.mates || s?.riders));
const SAME_PLACE = 8; // ruutua: näin lähelle vievä liikekäsky ei keskeytä työtä, jota kyydissä oleva on menossa tekemään
/** Onko kyydissä oleva jo menossa tekemään työtä klikattuun paikkaan (esimerkiksi viemään kuormaa klikattuun päärakennukseen). */
function bound(w: World, b: Belief, r: Ghost, first: QueueStep, target: Vec): boolean {
  const leg = legsOf(w, b, r)[0];
  return first.kind === 'move' && !!leg && leg.kind !== 'move' && dist(leg.dest, target) <= SAME_PLACE;
}
/** Seuraamaan vievä lautta kääntyy seurattavan perään, jos se vaihtaa saarta matkan aikana (ferry.ts, chaseLeader). */
function escorts(unload: Step, first: QueueStep | undefined, at: Vec): void {
  if (first?.kind === 'follow') unload.escort = { id: first.targetId!, at: vec(at) };
}

/**
 * Määränpää, johon tyhjän kaukaisen kuljetuksen arvioidaan jo ehtineen, tai null. Siitä ei ole kuultu, mutta sen voi kutsua lautaksi:
 * viejä etsii sitä matkan varrelta ja määränpäästä. Vain pelkkä siirto kelpaa, sillä muu tehtävä (nouto, purku, partio) voi olla kesken.
 */
function berthed(w: World, b: Belief, g: Ghost, ticks = estimateReturnTicks): Vec | null {
  if (g.live || g.lost || g.route.length === 0 || !g.trip) return null;
  if (g.trip.stop.kind !== 'move' || g.trip.stop.patrol || g.trip.lift || g.queue.some((s) => s.kind !== 'move' || s.patrol)) return null;
  if (w.tick < heardOf(g) + ticks(w, b, g)) return null;
  return g.route.at(-1)!.points.at(-1) ?? null;
}

const SAIL_RECHECK = 5 * TPS; // näin usein muistettu matka-aika lasketaan uudestaan (sää ja matkatoverit voivat muuttua)
let sailTimes = new WeakMap<Ghost, { key: string; leg: RouteLeg | undefined; ticks: number }>();
/** Unohtaa näkymän muistamat matka-ajat, kun maailmaa on muutettu tai ottelua jatketaan kuvasta (dev.ts). */
export function forgetSailTimes(): void { sailTimes = new WeakMap(); }
/** Kuljetuksen matka-aika näkymää varten: reittiä ei haeta joka askeleella. Käskyt eivät saa käyttää tätä, sillä muuten simulaation
 *  tulos riippuisi siitä, milloin näkymä on rakennettu. Ennen kuin laiva olisi ehtinyt perille edes linnuntietä, reittiä ei haeta
 *  lainkaan: yhtä aikaa yhteydestä katoavan laivaston haut eivät siksi osu samaan askeleeseen. */
function sailTicks(w: World, b: Belief, g: Ghost): number {
  let at: Vec = g, straight = 0;
  for (const l of g.route) for (const p of l.points) { straight += dist(at, p); at = p; }
  const least = Math.ceil((straight / speedOf(walking(g))) * LATE_FACTOR) + LATE_EXTRA; // arvio on aina vähintään tämä
  if (w.tick < heardOf(g) + least) return least;
  const leg = g.route.at(-1), key = `${heardOf(g)}|${g.trip?.id}|${g.queue.length}|${g.route.length}|${leg?.points.length}|${Math.floor((w.tick + g.id) / SAIL_RECHECK)}`;
  let known = sailTimes.get(g);
  if (known?.key !== key || known.leg !== leg) sailTimes.set(g, known = { key, leg, ticks: estimateReturnTicks(w, b, g) });
  return known.ticks;
}

/** Vapaa kuljetus pelaajan tiedon mukaan: oma, ei käskyä matkalla eikä tekemässä mitään, ei lastia eikä sukkulointia.
 *  Myös tyhjäksi jäänyt lautta, joka on vasta palaamassa lähtöpaikkaansa: muuten uusi käsky ei saisi sitä, vaikka se on joutilas.
 *  picked = kuljetus on itse valittuna: klikkaus korvaa sen oman käskyn joka tapauksessa, joten tyhjä laiva kelpaa liikkeeltäkin. */
function freeCarrier(w: World, b: Belief, g: Ghost, picked: boolean, ticks = estimateReturnTicks): boolean {
  if (!ownCarrier(g) || g.aboard !== 0 || g.cargo.length > 0 || g.duty) return false;
  if (picked) return cargoOf(w, b, g).length === 0 && !(g.live && w.byId.get(g.id)?.shuttle) && !legsOf(w, b, g).some((s) => s.riders);
  if (movesTo(b, g.id).length > 0) return false;
  if (!g.live) return (g.state === 'idle' ? g.route.length === 0 && !g.trip : returning(g.trip) && g.queue.length === 0) || berthed(w, b, g, ticks) !== null;
  const u = w.byId.get(g.id);
  if (!u || u.dead || u.cargo.length > 0 || u.queue.length > 0 || u.followId !== 0 || u.shuttle) return false;
  return returning(u.current) || (g.state === 'idle' && !u.active && !u.current);
}

/** Kuljetuksen saatavuus lautaksi esikatselua varten (OwnView.lift): samat säännöt kuin käskyllä. */
export function liftOf(w: World, b: Belief, g: Ghost): 'free' | number[] | null {
  if (w.mapKind !== 'archipelago' || !ownCarrier(g)) return null;
  const last = legsOf(w, b, g).at(-1), riders = !last && lifting(b, g) ? cargoOf(w, b, g) : last?.riders?.ids;
  return riders ? [...riders] : freeCarrier(w, b, g, false, sailTicks) ? 'free' : null;
}

/** Onko kuljetuksella omistajan tiedon mukaan jäljellä vain tavallisia liikekäskyjä (ei partiota, seuraamista eikä muuta työtä). */
function onlyMoves(w: World, b: Belief, g: Ghost): boolean {
  const u = g.live ? w.byId.get(g.id) : undefined;
  if (u ? u.followId !== 0 : g.trip && g.trip.stop.kind !== 'move') return false;
  return legsOf(w, b, g).every((s) => s.kind === 'move' && !s.patrol);
}

/** Lautan laituri: paikka, johon se palaa, jos kukaan ei tule kyytiin. Jo kutsutulla tai kotiin palaavalla lautalla se on
 *  alkuperäinen lähtöpaikka, ei paikka matkan varrella, jossa lautta sattuu olemaan käskyn uusimisen hetkellä. */
function berthOf(w: World, b: Belief, carrier: Ghost): Vec {
  for (const s of legsOf(w, b, carrier)) {
    if (s.riders?.back) return vec(s.riders.back.dest);
    if (returning(s)) return vec(s.dest);
  }
  return !carrier.live && returning(carrier.trip) ? vec(carrier.trip!.dest) : vec(berthed(w, b, carrier) ?? carrier);
}

/** Joukon viimeisin liikekäsky, joka on vielä viejällä. */
const lastMove = (b: Belief, id: number): Belief['pending'][number] | undefined => movesTo(b, id).at(-1);

/** Onko joukon viimeisin matkalla oleva liikekäsky nousu lauttaan, jonka käskyn numero on seq. */
function boards(b: Belief, id: number, seq: number): boolean {
  return lastMove(b, id)?.order.steps.some((s) => s.ferry === seq) ?? false;
}

/** Kutsuiko tämän klikkauksen edellinen käsky lautan juuri nyt samaan rantaan. */
const justCalled = (w: World, b: Belief, s: Step, target: Vec): boolean => { const c = s.riders?.call; return !!c && w.tick - c.at <= JOIN_TICKS && sameShore(planningMap(b), c.goal, target); };
/** Joukon vaiheet: yhteydessä olevan todelliset, kaukaisen matkalla olevat ja viimeksi kuullut. */
function legsOf(w: World, b: Belief, g: Ghost): Step[] {
  if (!g.live) return [...movesTo(b, g.id).flatMap((p) => p.order.steps), ...g.queue];
  const u = w.byId.get(g.id);
  return u && !u.dead ? [u.current, ...u.queue].filter((s): s is Step => !!s) : [];
}

/** Lautta, joka palvelee jo vain käskyn saajia: kaikki sen matkustajat ovat ryhmässä. Myös joutilas kuljetus, jonka koko lasti
 *  on ryhmässä (esimerkiksi pysäytetty lautta), ja kaukainen lautta, jonka käsky on vasta matkalla. left = se on jo lähtenyt noutorannasta.
 *  Itse valittuna oleva lautta (picked) tottelee pelaajaa, vaikka joku muukin odottaisi sitä. */
function ownFerry(w: World, b: Belief, g: Ghost, group: ReadonlySet<number>, party: readonly number[], target: Vec, picked: ReadonlySet<number>): { load: number; left: boolean } | null {
  if (!ownCarrier(g)) return null;
  // Saman klikkauksen muut joukot (party) saavat oman käskynsä: niitä odottava vanha lautta on yhä ryhmän oma. Lautta, jonka saman
  // klikkauksen edellinen käsky juuri kutsui, on niiden: tähän käskyyn kuuluvat liittyvät siihen (joinFerry).
  const wide = party.length > 0 ? new Set([...group, ...party]) : group;
  if (!g.live) {
    const orders = movesTo(b, g.id);
    const ids = legsOf(w, b, g).some((s) => justCalled(w, b, s, target)) ? group : wide;
    const serves = (steps: readonly Step[]): boolean => steps.some((s) => s.riders?.ids.every((id) => ids.has(id)));
    // Lastissa oleva lautta, jonka koko lasti on ryhmässä: se saa uuden purkupaikan samoin kuin yhteydessä oleva.
    // Myös silloin, kun sen edellinen uusi kohde on vasta viejällä: muuten vain matkustajat saisivat tämän käskyn ja jäisivät noudosta.
    if (g.cargo.length > 0) return (g.detour || lifting(b, g) || orders.at(-1)?.order.steps.some(lifts)) && g.cargo.some((id) => wide.has(id)) && cargoOf(w, b, g).every((id) => wide.has(id)) ? { load: g.cargo.length, left: true } : null; // maissa tiedetyt eivät estä
    // Lähetin palattua käsky ei ole enää matkalla, mutta omistaja tietää lautan yhä noudattavan sitä (queue = viimeksi kuullut vaiheet).
    return (orders.length > 0 ? orders.every((p) => serves(p.order.steps)) : serves(g.queue)) ? { load: 0, left: false } : null;
  }
  const u = w.byId.get(g.id), leg = legsOf(w, b, g).find((s) => s.riders), ids = leg && justCalled(w, b, leg, target) ? group : wide;
  if (!u || u.cargo.some((id) => !ids.has(id))) return null;
  const load = u.cargo.reduce((s, id) => s + cargoSize(w.byId.get(id)!.kind), 0);
  if (!leg) {
    if (load === 0) return null;
    if (g.detour || [u.current, ...u.queue].some(lifts)) return { load, left: true }; // jo kerran uuteen kohteeseen käännetty (ferried)
    return !u.active && !u.current && u.queue.length === 0 && u.followId === 0 ? { load, left: false } : null;
  }
  // joku muukin odottaa sitä, tai hänen käskynsä nousta siihen on vielä viejällä
  if (!(picked.has(g.id) && ids === wide) && leg.riders!.ids.some((id) => { const p = w.byId.get(id); return !!p && !p.dead && !ids.has(id) && (p.aboard === u.id || p.current?.ferry === leg.seq || boards(b, id, leg.seq)); })) return null;
  return { load, left: u.ferry?.seq === leg.seq && u.ferry.left };
}

/** Joukon tiedot lautan suunnittelua varten. Kaukaisen lähtöä viivästää käskyn vienti lähimmän kuninkaan tai komentajan luota
 *  siihen, missä omistaja luulee joukon olevan. */
function riderOf(w: World, b: Belief, g: Ghost): Carrier {
  if (g.live) return { id: g.id, kind: g.kind, x: g.x, y: g.y };
  const one = { id: g.id, kind: g.kind, ...(isCarrier(g.kind) && g.cargo.length === 0 && berthed(w, b, g) || vec(g)) };
  const legs = w.units.filter((u) => u.owner === b.me && !u.dead && isChief(u.kind)).map((u) => dist(u, one));
  return legs.length > 0 ? { ...one, delay: Math.ceil(Math.min(...legs) / STATS.messenger.speed) } : one;
}

/** Minne käskyn ensimmäinen vaihe vie joukon, tai null, jos lautta ei koske sitä. */
function ferryTarget(w: World, b: Belief, first: QueueStep | undefined): Vec | null {
  if (w.mapKind !== 'archipelago' || !first || first.patrol || !FERRY_KINDS.has(first.kind)) return null;
  if (first.kind === 'follow') {
    const g = b.ghosts.get(first.targetId!), kind = g?.kind ?? b.allyUnits.find((u) => u.id === first.targetId)?.kind;
    if (!kind || flies(kind) || isShip(kind)) return null; // laivan ja lentävän luo ei ole rantaa, jolle laskea
    return g ? headingOf(g, g.aboard !== 0, legsOf(w, b, g)) : first.points[0] ?? null;
  }
  return (first.kind === 'move' || first.kind === 'attack' ? first.points[first.areaRadius ? 0 : first.points.length - 1] : workTarget(w, b.me, first, planningMap(b))?.at) ?? null;
}

/** Lautat käskylle, jonka ensimmäinen vaihe on first. null = käsky ei vie ketään toiselle saarelle. */
function ferryPlan(w: World, b: Belief, first: QueueStep, target: Vec, group: Ghost[], party: readonly number[], picked: ReadonlySet<number>): (FerryPlan & { target: Vec; redirects: { carrier: Ghost; drop: Vec }[] }) | null {
  const map = planningMap(b);
  const ids = new Set(group.filter((g) => !g.thrall).map((g) => g.id)); // myös ne, jotka jäävät lautasta: vanha lautta ei odota heitä enää
  // Kuorma, jota klikattu varasto ei ota (tai pelkkä palautusnappi): lautta haetaan vain, jos omalla saarella ei ole varastoa eikä sukkulaa
  // ja kohdesaarella on. Muuten kulta päätyisi sahan rantaan, josta sitä ei saa mihinkään.
  if (first.kind === 'deliver') {
    const clicked = w.buildings.find((o) => o.id === first.buildingId);
    // Työläinen, jonka kuormat sukkula vie, vie tämänkin sille ja jatkaa keruuta: toista lauttaa ei haeta.
    const served = (g: Ghost): boolean => { const u = g.live ? w.byId.get(g.id) : undefined; return u ? shuttleOf(w, u) !== null : !!g.served && b.ghosts.get(g.served)?.duty === 'shuttle'; };
    const here = (g: Ghost): boolean => served(g) || dropsHere(w, map, undefined, b.me, g, g.carrying!);
    const rides = (g: Ghost): boolean => !g.carrying || (!served(g) && !!clicked && takesLoad(clicked, g.carrying)) || (!here(g) && dropsHere(w, map, undefined, b.me, target, g.carrying));
    const stuck = group.find((g) => g.live && !rides(g) && !here(g)); // kuormalle ei ole paikkaa kummallakaan saarella: työläinen pysähtyy
    if (stuck) say(w, b, { k: 'pathBlocked', who: 'unit' }, 'bad', stuck);
    group = group.filter(rides);
  }
  const carriers: Carrier[] = [], loaded: Ghost[] = [];
  for (const g of b.ghosts.values()) {
    const own = ownFerry(w, b, g, ids, party, target, picked);
    if (own && own.load > 0) loaded.push(g);
    if (own && !own.left) carriers.push({ ...riderOf(w, b, g), load: own.load, own: true });
    else if (!own && freeCarrier(w, b, g, picked.has(g.id))) carriers.push({ ...riderOf(w, b, g), picked: picked.has(g.id) });
  }
  const plan = planFerry(map, target, group.filter((g) => !g.thrall && g.aboard === 0).map((g) => riderOf(w, b, g)), carriers);
  const redirects = loaded.filter((g) => !plan?.trips.some((t) => t.carrier.id === g.id)).flatMap((carrier) => {
    const drop = ferryDrop(map, target, carrier);
    return drop ? [{ carrier, drop }] : [];
  });
  return plan || redirects.length > 0 ? { target, trips: plan?.trips ?? [], stranded: plan?.stranded ?? [], noShore: plan?.noShore ?? false, redirects } : null;
}

const FERRY_SLACK = 30 * TPS; // lautan odotuksen vara matka-arvion päälle

/** Kuinka kauan matkustajat odottavat lauttaa: kaukaisen lautan käskyn vienti lähimmän kuninkaan tai komentajan luota ja lautan
 *  matka noutorantaan, molemmat väljästi. Sen jälkeen ne jatkavat käskyään ilman lauttaa (ferry.ts, ferryLate).
 *  Laivan matka haetaan pelaajan kartalta laivan reitinhaulla (kierto saarten ympäri), kerran käskyä kohden. */
function ferryPatience(w: World, b: Belief, carrier: Ghost, pickup: Vec): number {
  const map = planningMap(b), way = wayOf(carrier), berth = berthed(w, b, carrier), from = berth ?? carrier;
  // Avoimella suoralla ei tarvita hakua. Haku: muutama millisekunti pahimmillaankin suurella kartalla; tulos on vähintään suora matka.
  const length = lineClear(map, from, pickup, way) ? dist(from, pickup) : knownDistance(map, from, pickup, way);
  const sail = Math.ceil((length * 2 * LATE_FACTOR) / STATS[carrier.kind].speed) + FERRY_SLACK;
  if (carrier.live) return sail;
  const chiefs = w.units.filter((u) => u.owner === b.me && !u.dead && isChief(u.kind)).sort((p, q) => dist(p, carrier) - dist(q, carrier) || p.id - q.id);
  return sail + tripLimit(b, chiefs[0] ?? carrier, [{ x: carrier.x, y: carrier.y, route: berth ? carrier.route : [], ...(berth ? { berth } : {}) }]);
}

/** Matkustajien käsky: nousu lautan kyytiin kohdassa at ja sitten alkuperäiset vaiheet. */
function rideOrder(w: World, b: Belief, given: CommandSpec, steps: QueueStep[], riders: Ghost[], carrierId: number, at: Vec): Order {
  const map = planningMap(b);
  const ride = makeOrder(w, b.me, {
    ...given, fight: undefined, patrol: undefined, ground: undefined, own: undefined, building: undefined, buildingId: undefined, spell: undefined, line: undefined, areaRadius: undefined, resource: undefined,
    unitIds: riders.map((g) => g.id), kind: 'board', targetId: carrierId, points: [at], then: steps,
  }, riders, map);
  // Aina maalta, ei jäältä: odotus voi jatkua jään sulamiseen asti.
  const spots = slotsAround(map, at, riders.length, undefined, true);
  if (ride.steps[0]?.kind === 'board') ride.steps[0].slots = new Map(riders.map((g, i) => [g.id, spots[i] ?? vec(at)]));
  return ride;
}

const JOIN_TICKS = 5; // saman klikkauksen käskyt voivat tulla palvelimelle eri askelilla

/** Sekavalinnasta syntyy monta käskyä (kantavat vievät kuorman, muut kävelevät), ja ensimmäinen varaa lautan. Muut pääsevät samaan
 *  juuri kutsuttuun lauttaan, jos se vie samalle saarelle ja siinä on tilaa. Lautan omat matkustajat pääsevät siihen myöhemminkin:
 *  uusi klikkaus ei vie paikkaa niiltä, joiden käsky tulee toisena. Palauttaa ne, jotka eivät päässeet. */
function joinFerry(w: World, b: Belief, given: CommandSpec, steps: QueueStep[], target: Vec, stranded: Rider[]): Rider[] {
  const map = planningMap(b);
  let left = stranded;
  for (const g of b.ghosts.values()) {
    if (left.length === 0) break;
    if (!ownCarrier(g)) continue;
    const u = g.live ? w.byId.get(g.id) : undefined;
    // Yhteyden ulkopuolella olevan lautan käsky on tämän klikkauksen kirjeessä, joka lähti juuri: liittyvät kirjataan siihen.
    const letter = g.live ? undefined : lastMove(b, g.id);
    const leg = letter ? letter.order.steps.find((s) => s.riders?.call) : u && !u.ferry?.left ? legsOf(w, b, g).find((s) => s.riders?.call) : undefined, riders = leg?.riders, call = riders?.call;
    if (!leg || !riders || !call || !sameShore(map, call.goal, target) || (letter && w.tick - call.at > JOIN_TICKS)) continue;
    let room = (TRANSPORT_SLOTS[g.kind] ?? 0) - [...new Set([...(u ?? g).cargo, ...riders.ids])].reduce((n, id) => n + (w.byId.has(id) ? cargoSize(w.byId.get(id)!.kind) : 0), 0);
    const us: Ghost[] = [], fresh = w.tick - call.at <= JOIN_TICKS;
    for (const r of left) {
      const again = riders.ids.includes(r.id), size = again ? 0 : cargoSize(r.kind); // oma paikka on jo laskettu
      if (sameShore(map, r, call.board) && (again || fresh) && size <= room) { us.push(b.ghosts.get(r.id)!); room -= size; }
    }
    if (us.length === 0) continue;
    const ride = rideOrder(w, b, given, steps, us, g.id, call.board), board = ride.steps[0];
    if (board?.kind !== 'board') continue;
    board.ferry = leg.seq; board.ferryBy = call.by; board.over = call.over;
    deliver(w, b, ride, us, !!given.pigeon);
    const got = us.filter((r) => r.live || b.pending.some((p) => p.order.seq === ride.seq && p.unitIds.includes(r.id)));
    left = left.filter((r) => !us.some((o) => o.id === r.id)); // viejän puuttuminen on jo kerrottu
    // Uusi klikkaus samaan paikkaan: sen toinen käsky voi tulla muutaman askeleen päästä ja kuuluu tähän lauttaan.
    const at = us.some((r) => riders.ids.includes(r.id)) ? w.tick : call.at;
    const more = { ...riders, call: { ...call, at }, ids: [...new Set([...riders.ids, ...got.map((r) => r.id)])], joined: [...(riders.joined ?? []).filter((o) => !got.some((r) => r.id === o.id)), ...got.map((r) => ({ id: r.id, seq: ride.seq }))] };
    if (!u) leg.riders = more; // kirje on vasta matkalla
    else if (u.current === leg) u.current = { ...leg, riders: more };
    else u.queue = u.queue.map((s) => (s === leg ? { ...leg, riders: more } : s));
  }
  return left;
}

/**
 * Lautan ja sen matkustajien käskyt. Matkustajat nousevat lautan kyytiin ja tekevät maihin päästyään alkuperäiset vaiheet.
 * Matkustajien käsky lähtee ensin: jos sitä ei voi viedä kenellekään, lauttaa ei kutsuta odottamaan turhaan ('none'). Lautta odottaa
 * vain niitä, joille käsky lähti. 'carrier' = lautalle ei ollut viejää, vaikka matkustajille oli. 'plain' = lautan käskyä ei voi
 * tehdä, eikä kukaan ole saanut mitään: matkustajat saavat käskyn sellaisenaan.
 */
function sendFerry(w: World, b: Belief, given: CommandSpec, steps: QueueStep[], t: FerryTrip, goal: Vec, queued?: Queued): 'sent' | 'none' | 'carrier' | 'plain' {
  const map = planningMap(b), riders = t.riders.map((r) => b.ghosts.get(r.id)!), carrier = b.ghosts.get(t.carrier.id)!;
  const on = queued?.own.has(carrier.id) ?? false, ready = queued ? Math.max(0, ...[...riders, carrier].map((g) => queued.ends.get(g.id)?.ticks ?? 0)) : 0;
  const lift = makeOrder(w, b.me, { unitIds: [carrier.id], kind: 'move', ...(on ? { append: true } : {}), points: [t.pickup], then: [{ kind: 'unload', points: [t.drop] }] }, [carrier], map);
  const ride = rideOrder(w, b, given, steps, riders, carrier.id, t.board);
  const unload = lift.steps.find((s) => s.kind === 'unload'), board = ride.steps[0];
  if (!unload || board?.kind !== 'board') return 'plain';
  escorts(unload, steps[0], goal);
  const earlier = on && !carrier.live ? Math.max(0, ...b.pending.filter((p) => p.unitIds.includes(carrier.id)).map((p) => p.order.seq)) : 0;
  if (earlier > 0) lift.steps[0]!.after = earlier;
  board.ferry = lift.seq;
  const over = board.over = { pickup: vec(t.pickup), drop: vec(t.drop), land: t.air ? vec(t.drop) : vec(landingAt(map, t.drop, goal)), air: t.air };
  board.ferryBy = w.tick + ferryPatience(w, b, carrier, t.pickup) + ready;
  deliver(w, b, ride, riders, !!given.pigeon);
  const got = riders.filter((g) => g.live || b.pending.some((p) => p.order.seq === ride.seq && p.unitIds.includes(g.id)));
  if (got.length === 0) return 'none';
  // Paluu lähtöpaikkaan, jos kukaan ei tule kyytiin (ferry.ts, ferryHold). Saman käskyn vaihe: lautan uusi käsky korvaa sen.
  const berth = berthOf(w, b, carrier);
  const back = dist(berth, t.pickup) > 2 ? makeOrder(w, b.me, { unitIds: [carrier.id], kind: 'move', points: [berth] }, [carrier], map, lift.seq).steps[0] : undefined;
  if (back) back.id = `${lift.seq}.back`;
  unload.riders = { seq: ride.seq, ids: got.map((g) => g.id), call: { at: w.tick, goal: vec(goal), board: vec(t.board), by: board.ferryBy, over }, ...(back ? { back } : {}), ...(ready > 0 ? { hold: board.ferryBy } : {}) };
  return deliver(w, b, lift, [carrier], !!given.pigeon, true) ? 'sent' : 'carrier';
}

/** Voiko joukolle antaa käskyjä: matkalla olevaa viestinviejää ei ohjata, ja viestikyyhkyä ei ohjata käsin koskaan. Hallittu tottelee isäntäänsä. */
export const obeys = (g: Pick<Ghost, 'kind' | 'thrall' | 'busy'>): boolean => g.thrall || (g.kind !== 'pigeon' && (g.kind !== 'messenger' || !g.busy));

/** Lähettää lähimmän vapaan viestikyyhkyn suoraan sen kodista: kuninkaan luona ei käydä. Yöllä se odottaa kotona aamua.
 *  Palauttaa false, jos vapaata kyyhkyä ei ole tai aamu ei koskaan tule. */
function dispatchPigeon(w: World, b: Belief, order: Order, far: Ghost[]): boolean {
  if (!dawnComes(w)) return false;
  const farIds = new Set(far.map((g) => g.id));
  // Kotona aamua odottava vapautuu, jos tämä käsky korvaa sen käskyn kokonaan.
  const freed = (c: Courier): boolean => c.sentAt < 0 && supersedes(order, c.order) && c.todo.every((t) => farIds.has(t.id));
  const free = w.units.filter((u) => u.owner === b.me && !u.dead && !u.thrall && roosting(u) && (!u.courier || freed(u.courier)));
  const gap = (u: Unit): number => Math.min(...far.map((g) => dist(u, g)));
  const pigeon = free.sort((p, q) => gap(p) - gap(q) || p.id - q.id)[0];
  if (!pigeon) return false;
  recallWaiting(w, b, order, farIds);
  for (const g of far) dropPending(b, g.id, (old) => supersedes(order, old));
  const { targets } = recordFar(w, b, order, far, pigeon);
  startCourier(w, pigeon, order, targets);
  if (!w.climate.isNight) { noteCourierDeparted(w, b, pigeon, order, targets); return true; }
  pigeon.courier!.sentAt = -1; // odottaa aamua (pigeons.ts)
  say(w, b, { k: 'pigeonWaits' }, 'info', pigeon);
  return true;
}

/** Uusi käsky korvaa kotona aamua odottavan kyyhkyn käskyn samoille joukoille. */
function recallWaiting(w: World, b: Belief, order: Order, ids: ReadonlySet<number>): void {
  for (const u of w.units) {
    const c = u.courier;
    if (u.kind !== 'pigeon' || u.owner !== b.me || !c || c.sentAt >= 0 || !supersedes(order, c.order)) continue;
    const before = c.todo.length;
    c.todo = c.todo.filter((t) => !ids.has(t.id));
    if (c.todo.length === before) continue;
    for (const id of ids) { const g = b.ghosts.get(id); if (g) g.route = g.route.filter((leg) => leg.seq !== c.order.seq); }
    if (c.todo.length === 0) u.courier = null;
  }
}

/** Aamua odottanut kyyhky lähtee. Yhteyteen yöllä tulleet ovat jo saaneet käskyn suoraan. false = kenellekään ei ole enää vietävää. */
export function pigeonLeaves(w: World, b: Belief, u: Unit, c: Courier): boolean {
  c.todo = c.todo.filter((t) => b.ghosts.get(t.id)?.live === false && b.pending.some((p) => p.order.seq === c.order.seq && p.unitIds.includes(t.id)));
  if (c.todo.length === 0) return false;
  c.sentAt = w.tick;
  noteCourierDeparted(w, b, u, c.order, c.todo);
  return true;
}

/** Etsii vapaan viestinviejän ja lähimmän kuninkaan/komentajan; ojentaa käskyn heti tai lähettää heidät toisiaan vastaan.
 *  Oman kuninkaan kuoltua käskyn voi hakea myös liittolaisen kuninkaalta, joka ei itse lähde vastaan: siksi sinne kelpaa vain yhteydessä oleva.
 *  quiet = kutsuja kertoo itse, ettei viestinviejää ollut (lautta).
 *  instead = kokeillaan, kun viestinviejää ei ole: palauttaa, lähtikö käsky muuten. */
function dispatchFarOrder(w: World, b: Belief, order: Order, far: Ghost[], quiet = false, instead: () => boolean = () => false): boolean {
  const chiefs = w.units.filter((u) => u.owner === b.me && !u.dead && isChief(u.kind));
  const me = w.players[b.me], lent = lentKings(w, b.me);
  const farIds = new Set(far.map((g) => g.id));
  const reserved = new Set<number>(me.errands.map((e) => e.messengerId));
  for (const c of chiefs) for (const d of c.dispatches) reserved.add(d.messengerId);

  const isFreeGhost = (g: Ghost, ignoreReserved = false): boolean => {
    if (g.kind !== 'messenger' || g.thrall || g.missing || g.lost || farIds.has(g.id)) return false;
    if (chiefs.length === 0 && !g.live) return false;
    if (!ignoreReserved && reserved.has(g.id)) return false;
    if (g.live) {
      const u = w.byId.get(g.id);
      return !!u && !u.dead && !u.courier;
    }
    return !g.busy;
  };

  let hasFree = [...b.ghosts.values()].some((g) => isFreeGhost(g));
  if (!hasFree) {
    // Jos vanha vielä ojentamaton nouto korvautuu kokonaan tällä käskyllä, sen viestinviejä vapautuu käyttöön.
    const freed = (d: Dispatch): boolean => supersedes(order, d.order) && d.targets.every((t) => farIds.has(t.id));
    hasFree = chiefs.some((c) => c.dispatches.some(freed)) || me.errands.some(freed);
  }
  if (chiefs.length + lent.length === 0 || !hasFree) {
    if (instead()) return true;
    if (!quiet) say(w, b, { k: 'noFreeMessengers' }, 'bad');
    return false;
  }

  for (const g of far) dropPending(b, g.id, (old) => supersedes(order, old));

  // Karsitaan korvautuneet kohteet vielä ojentamattomista noudoista.
  const prune = (d: Dispatch): boolean => { // true = jokin kohde karsittiin
    if (!supersedes(order, d.order)) return false;
    const before = d.targets.length;
    d.targets = d.targets.filter((t) => !farIds.has(t.id));
    if (d.targets.length === before) return false;
    for (const id of farIds) {
      const g = b.ghosts.get(id);
      if (g) g.route = g.route.filter((leg) => leg.seq !== d.order.seq);
    }
    return true;
  };
  for (const e of me.errands.slice()) if (prune(e) && e.targets.length === 0) { cancelErrand(w, me, e); reserved.delete(e.messengerId); }
  for (const c of chiefs) {
    for (let i = c.dispatches.length - 1; i >= 0; i--) {
      const d = c.dispatches[i]!;
      if (prune(d) && d.targets.length === 0) {
        c.dispatches.splice(i, 1);
        cancelDispatch(w, b, c, d);
        reserved.delete(d.messengerId);
        if (i === 0 && c.dispatches.length === 0) { halt(c); c.post = vec(c); }
      }
    }
  }

  const free = [...b.ghosts.values()].filter((g) => isFreeGhost(g));
  if (free.length === 0) {
    if (instead()) return true;
    if (!quiet) say(w, b, { k: 'noFreeMessengers' }, 'bad');
    return false;
  }

  // Valitaan kuningas/komentaja + sen lähin vapaa viestinviejä parhaan kokonaismatkan mukaan.
  let bestChief = chiefs[0] ?? lent[0]!;
  let bestMessenger = free[0]!;
  let bestScore = Infinity;
  for (const c of [...chiefs, ...lent]) {
    let nearM = free[0]!, nearD = Infinity;
    for (const m of free) {
      if (c.owner !== b.me && !m.live) continue;
      const d = dist(c, m);
      if (d < nearD) { nearD = d; nearM = m; }
    }
    let targetD = Infinity;
    for (const f of far) targetD = Math.min(targetD, dist(nearM, f));
    const score = nearD * 2 + targetD + (c.owner === b.me ? c.dispatches.length * 8 : 0);
    if (score < bestScore) { bestScore = score; bestChief = c; bestMessenger = nearM; }
  }

  recallWaiting(w, b, order, farIds);
  const { pendingSeq, targets } = recordFar(w, b, order, far, bestChief);

  const mUnit = w.byId.get(bestMessenger.id);
  const ownChief = bestChief.owner === b.me;
  if ((!ownChief || bestChief.dispatches.length === 0) && mUnit && !mUnit.dead && !mUnit.courier && dist(bestChief, mUnit) <= HANDOFF_RADIUS) {
    startCourier(w, mUnit, order, targets);
    noteCourierDeparted(w, b, mUnit, order, targets);
    return true;
  }

  const d: Dispatch = {
    order, pendingSeq, messengerId: bestMessenger.id, mLive: bestMessenger.live, lastAt: vec(bestMessenger), targets, stuckTicks: 0,
  };
  if (ownChief) bestChief.dispatches.push(d); else me.errands.push({ ...d, chief: bestChief });
  bestMessenger.busy = true;
  if (ownChief && bestChief.dispatches.length === 1) { drop(bestChief); halt(bestChief); }
  if (mUnit && !mUnit.dead && !mUnit.courier) {
    mUnit.meetChiefId = bestChief.id;
    if (bestMessenger.live && !mUnit.thrall) { drop(mUnit); halt(mUnit); }
  }
  return true;
}

/** Kirjaa kaukaisille lähtevän käskyn: pelaaja uskoo niiden kulkevan sen vaiheet, kun käsky on viety. from = mistä käsky lähtee. */
function recordFar(w: World, b: Belief, order: Order, far: Ghost[], from: Vec): { pendingSeq: number; targets: Dispatch['targets'] } {
  const pendingSeq = b.nextPending++;
  b.pending.push({ seq: pendingSeq, order, from: vec(from), unitIds: far.map((g) => g.id) });
  const targets = far.map((g) => ({ id: g.id, kind: g.kind, at: vec(g), route: g.route.slice() }));
  if (order.steps.length > 0) {
    const last = order.steps[order.steps.length - 1];
    for (const g of far) {
      const legs = order.steps.filter((one) => canDo(g.kind, one)).map(stepLeg);
      if (legs.length === 0) continue;
      const end = legs[legs.length - 1];
      if (last.gather) end.points.push(...workRound(w, b.me, last.gather, last.dest));
      else if (order.returnHome ?? g.returnHome) end.points.push(homePoint(w, b.me, last.dest, order.from));
      g.route.push(...legs);
      if (!g.missing && (order.returnHome ?? g.returnHome) && g.returnDueAt > 0) {
        g.returnDueAt = Math.max(g.returnDueAt, w.tick + estimateReturnTicks(w, b, g));
      }
    }
  }
  return { pendingSeq, targets };
}

/** Kirjaa käskymatkalle lähteneen viestinviejän odotusajan ja lokimerkinnän. */
export function noteCourierDeparted(w: World, b: Belief, courier: Unit, order: Order, targets: { id: number; at: Vec; route: RouteLeg[] }[]): void {
  const tripTargets = targets.map((t) => {
    const g = b.ghosts.get(t.id);
    return g ? { x: g.x, y: g.y, route: g.route, rings: b.mapKind === 'archipelago' && g.kind === 'worker' } : { x: t.at.x, y: t.at.y, route: t.route };
  });
  b.expected.push({
    courierId: courier.id, seq: order.seq, sentAt: w.tick,
    dueAt: w.tick + (courier.kind === 'pigeon' ? flightLimit(courier, tripTargets) : tripLimit(b, courier, tripTargets)),
    unitIds: targets.map((t) => t.id), at: vec(targets[0]!.at), ...(courier.kind === 'pigeon' ? { pigeon: true as const, roost: courier.roost } : {}),
  });
  if (courier.kind === 'pigeon') { say(w, b, { k: 'pigeonSent' }, 'info'); return; }
  say(w, b, { k: 'courierSent', query: isQuery(order) }, 'info');
}

/** Pelaajan tieto joukoistaan heti käskyn jälkeen, ennen seuraavaa askelta. */
export function refresh(w: World, b: Belief): void {
  findPrimaryContact(w, b);
  const mePlayer = w.players[b.me];
  for (let i = 0; i < w.players.length; i++) {
    const other = w.players[i];
    if (areAlliesLinked(w, mePlayer, other) && other.belief) {
      b.lights.push(...other.belief.ownLights);
    }
  }
  applySecondaryContact(b);
  syncGhosts(w, b, b.contact);
  seeMines(w, b, GRID.reset(b.lights, w.mapSize));
  if (w.news.length > 0) {
    const mineNews = w.news.filter((n) => n.owner === b.me && (n.kind === 'mineFull' || n.kind === 'mineDepleted'));
    if (mineNews.length > 0) {
      w.news = w.news.filter((n) => !mineNews.includes(n));
      hearNewsList(w, b, mineNews);
    }
  }
  updateRoutes(w, b);
}

/** Valejoukon ulkoasun voi vaihtaa vain yhteydessä olevalta. */
function dressUp(w: World, b: Belief, group: Ghost[], looks: UnitKind): void {
  if (!Object.hasOwn(STATS, looks) || !isSoldier(looks) || ![undefined, w.players[b.me].faction].includes(TRAINING[looks as keyof typeof TRAINING].faction)) return;
  for (const g of group) if (g.live && g.kind === 'decoy') w.byId.get(g.id)!.looks = looks;
}

/** Vaihe siistittynä, tai null, jos siinä ei ole järkeä sen mukaan, mitä pelaaja tietää. */
function usableStep(w: World, b: Belief, one: QueueStep, group: Ghost[], before: QueueStep[]): QueueStep | null {
  if (one.own) {
    const t = one.kind === 'attack' ? ownTarget(w, b, one.targetId) : null;
    if (!t || !group.some((g) => razes(g, one))) return null;
    if (t.kept) { say(w, b, { k: 'cantRaze' }, 'bad'); return null; }
    return { kind: 'attack', points: [t.at], targetId: one.targetId, own: true };
  }
  if (one.kind === 'move' || one.kind === 'attack') {
    const points = validPoints(one.points, w.mapSize);
    if (one.patrol && one.kind === 'move') return points.length > 0 ? { ...one, points: [points[points.length - 1]!], fight: undefined, line: undefined, areaRadius: undefined } : null;
    if (one.areaRadius !== undefined && one.areaRadius > 0 && (one.kind === 'attack' || one.fight === true)) {
      return points.length > 0 ? { ...one, points: [points[0]!], line: undefined, areaRadius: clampAreaRadius(one.areaRadius, w.mapSize) } : null;
    }
    const rawLine = one.line ? validPoints(one.line, w.mapSize) : undefined;
    if (rawLine && rawLine.length >= 2) {
      const line = simplifyCurve(rawLine);
      return { ...one, points: points.length > 0 ? points : [curveMidpoint(line)], line };
    }
    return points.length > 0 ? { ...one, points, line: undefined } : null;
  }
  if (one.kind === 'cast') {
    const at = spellTarget(b, one);
    const foe = one.spell === 'mindControl' ? b.enemies.find((e) => e.id === one.targetId) ?? b.chart.marks.get(one.targetId!) : undefined;
    return at && group.some((g) => willDo(g.kind, g.thrall, one) && !(g.kind === 'apprentice' && foe && !isCarrierOfNews(foe.kind))) ? { ...one, points: [at] } : null;
  }
  if (one.kind === 'follow') {
    const at = followTarget(b, one.targetId);
    return at && group.some((g) => g.id !== one.targetId) ? { ...one, points: [at] } : null;
  }
  if (one.kind === 'board') {
    const at = carrierTarget(b, one.targetId);
    return at && group.some((g) => g.id !== one.targetId && willDo(g.kind, g.thrall, one)) ? { ...one, points: [at], line: undefined, areaRadius: undefined } : null;
  }
  if (one.kind === 'promote') {
    const s = sanctumOf(w, b.me, one.buildingId);
    return s && group.some((g) => willDo(g.kind, g.thrall, one)) ? { kind: 'promote', points: [centreOf(s)], buildingId: s.id } : null;
  }
  if (one.kind === 'unload') {
    const points = validPoints(one.points, w.mapSize);
    return points.length > 0 && group.some((g) => willDo(g.kind, g.thrall, one)) ? { ...one, points, line: undefined, areaRadius: undefined, targetId: undefined } : null;
  }
  const able = group.filter((g) => willDo(g.kind, g.thrall, one));
  if (one.kind === 'mine') {
    if (able.length === 0) return null;
    const N = w.mapSize, map = planningMap(b);
    const points = validPoints(one.points, N).filter((p) => { const t = map[idx(Math.floor(p.x), Math.floor(p.y), N)]; return t === T.WATER || t === T.UNKNOWN; }).slice(0, SEA_MINE.max);
    if (points.length === 0) { say(w, b, { k: 'seaMineWater' }, 'bad'); return null; }
    return { kind: 'mine', points };
  }
  if (one.areaRadius !== undefined && one.areaRadius > 0 && (one.kind === 'repair' || one.kind === 'assist' || (one.kind === 'gather' && (one.resource === 'wood' || one.resource === 'gold')))) {
    const points = validPoints(one.points, w.mapSize);
    return able.length > 0 && points.length > 0 ? { ...one, points: [points[0]!], areaRadius: clampAreaRadius(one.areaRadius, w.mapSize) } : null;
  }
  if (one.kind === 'repair' && one.targetId !== undefined) {
    if (able.length === 0) return null;
    const at = repairUnitTarget(w, b, one.targetId);
    if (at) return { ...one, points: [at] };
    if (one.buildingId === undefined) return null;
  }
  if (able.length === 0 || !workTarget(w, b.me, one, planningMap(b))) return null;
  if (one.kind === 'build') {
    if (!able.some((g) => canStart(g, one.building!))) { say(w, b, { k: 'kingOnlyMain' }, 'info'); return null; }
    if (one.building === 'cannonTower' || one.building === 'rocketTower' || one.building === 'fortress' || one.building === 'castle') return null; // vain päivityksenä
    // Edellytys voi olla jo työn alla, päivityksenä jonossa tai samassa jonossa.
    const coming = (k: BuildingKind): boolean => w.buildings.some((o) => mine(b, o) && (satisfiesBuilding(o.kind, k) || o.queue.some((q) => isBuildingUpgrade(q.kind) && satisfiesBuilding(q.kind, k))))
      || before.some((s) => s.building !== undefined && satisfiesBuilding(s.building, k))
      || able.some((g) => [...(g.live ? [unitOf(w, b, g.id)?.current] : []), ...g.queue].some((s) => s?.site !== undefined && satisfiesBuilding(s.site.kind, k)));
    const missing = (BUILDINGS[one.building!].requires ?? []).find((k) => !w.buildings.some((o) => mine(b, o) && o.done && satisfiesBuilding(o.kind, k)) && !coming(k));
    if (missing) { say(w, b, { k: 'needBuilding', building: missing }, 'bad'); return null; }
    const size = BUILDINGS[one.building!].size;
    const used = new Set<number>();
    const points: Vec[] = [];
    for (const p of one.points.slice(0, WALL_MAX)) {
      if (canPlace(b, one.building!, p) !== 'ok') continue;
      const footprint = tilesOf({ x: p.x, y: p.y, size }, w.mapSize);
      if (footprint.some((t) => used.has(t))) continue;
      for (const t of footprint) used.add(t);
      points.push(p);
    }
    if (points.length === 0) { say(w, b, { k: 'cantBuildThere' }, 'bad'); return null; }
    return { ...one, points };
  }
  return one;
}

/** Seurattavan yksikön tunnettu paikka, tai null, jos kohdetta ei tunneta tai sitä ei voi seurata. */
function followTarget(b: Belief, targetId?: number): Vec | null {
  if (!targetId) return null;
  const g = b.ghosts.get(targetId);
  if (g && !g.raised && obeys(g)) return vec(g); // luuranko seuraa itse manaajaa
  const a = b.allyUnits.find((u) => u.id === targetId);
  return a ? vec(a) : null;
}

/** Osallistuuko yksikkö oman kohteen tuhoamiseen: aseistettu ja muu kuin kohde itse. */
const razes = (g: Ghost, one: QueueStep): boolean => canAttack(g.kind) && g.id !== one.targetId;

/** Tuhottavan oman puolen kohteen paikka pelaajan tiedon mukaan, tai null, jos kohdetta ei tunneta. kept = sitä ei saa tuhota. */
function ownTarget(w: World, b: Belief, targetId?: number): { at: Vec; kept: boolean } | null {
  if (!targetId) return null;
  const house = w.buildings.find((o) => o.id === targetId && o.hp > 0 && (mine(b, o) || b.allyBuildings.some((a) => a.id === o.id)));
  if (house) return { at: centreOf(house), kept: protectedFromOwn(w, house) };
  const g = b.ghosts.get(targetId), at = g ? (g.lost || g.aboard ? undefined : g) : b.allyUnits.find((u) => u.id === targetId);
  if (!at) return null;
  const t = w.byId.get(targetId);
  return { at: vec(at), kept: t !== undefined && protectedFromOwn(w, t) };
}

/** Oman kuljetuksen tunnettu paikka, tai null, jos kohde ei ole oma kuljetus. */
function carrierTarget(b: Belief, targetId?: number): Vec | null {
  if (!targetId) return null;
  const g = b.ghosts.get(targetId);
  return g && !g.thrall && !g.lost && isCarrier(g.kind) ? vec(g) : null;
}

/** Korjattavan koneen tunnettu paikka, tai null, jos kohdetta ei tunneta tai sitä ei voi korjata. */
function repairUnitTarget(w: World, b: Belief, targetId: number): Vec | null {
  const g = b.ghosts.get(targetId);
  if (g) {
    return !g.thrall && isMachine(g.kind) && !g.burrowed && g.hp > 0 && g.hp < w.players[b.me].power[g.kind].hp ? vec(g) : null;
  }
  const a = b.allyUnits.find((u) => u.id === targetId);
  return a && isMachine(a.kind) && !a.burrowed && a.hp > 0 && a.hp < a.maxHp ? vec(a) : null;
}

/** Missä loitsun kohde on pelaajan tiedon mukaan, tai null, jos siihen ei voi loitsia. Tuntematon tunnus ja väärä kohde ovat sama asia. */
function spellTarget(b: Belief, { spell, targetId, points }: QueueStep): Vec | null {
  if (!spell || !Object.hasOwn(SPELLS, spell)) return null;
  if (isPointSpell(spell)) return validPoints(points, mapSizeOf(b.liveTerrain))[0] ?? null;
  if (targetId === undefined) return null;
  if (spell === 'heal') {
    // Parannus: oma tai liittolaisen elävä joukko maan päällä.
    const g = b.ghosts.get(targetId);
    if (g) return !g.lost && !g.burrowed && canHealPassively(g.kind) ? vec(g) : null;
    const a = b.allyUnits.find((u) => u.id === targetId);
    return a && !a.burrowed && canHealPassively(a.kind) ? vec(a) : null;
  }
  if (spell === 'cloak') {
    const g = b.ghosts.get(targetId);
    return g && !g.burrowed ? vec(g) : null;
  }
  const t = b.enemies.find((e) => e.id === targetId) ?? b.chart.marks.get(targetId);
  if (t && spell === 'lightning') return vec(t);
  if (!t || isChief(t.kind) || isSkeleton(t.kind) || (flies(t.kind) && !isCarrierOfNews(t.kind)) || t.kind === 'decoy') return null; // lentävistä vain kyyhky ja tiedustelukone
  return vec(t);
}

/** Voiko rakennuksen sijoittaa tähän sen mukaan, mitä pelaaja tietää. */
export const canPlace = (b: Belief, kind: BuildingKind, at: Vec): PlaceResult => canPlaceOn(planningMap(b), kind, at, b.mapKind);

const validPoints = (points: Vec[], N: number): Vec[] => points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).map((p) => clampToMap(p, N));

/**
 * Pelaajan kartta, jonka päällä on oikea maasto niissä ruuduissa, jotka ovat juuri nyt valossa: ne pelaaja näkee itse.
 * Vain suunnittelua varten. Pelaajan karttaan tämä ei jää, eikä aiemmin nähty pimeä ruutu kelpaa.
 */
export function planningMap(b: Belief): Uint8Array {
  if (b.planning) return b.planning;
  const N = mapSizeOf(b.liveTerrain);
  const map = b.chart.terrain.slice();
  for (const l of b.lights) {
    for (let y = Math.max(0, Math.floor(l.y - l.r)); y <= Math.min(N - 1, Math.floor(l.y + l.r)); y++) {
      for (let x = Math.max(0, Math.floor(l.x - l.r)); x <= Math.min(N - 1, Math.floor(l.x + l.r)); x++) {
        const dx = x + 0.5 - l.x, dy = y + 0.5 - l.y, i = idx(x, y, N);
        if (dx * dx + dy * dy <= l.r * l.r && b.liveTerrain[i] !== T.UNKNOWN) map[i] = b.liveTerrain[i];
      }
    }
  }
  return (b.planning = map);
}

/** Reitin esikatselu ennen käskyä. from = lähtöpaikka, kun se ei ole joukon oma paikka (lauttamatkan jälkeen). */
export const planRoute = (b: Belief, unitIds: number[], points: Vec[], mudMask: Uint8Array | null = null, thaw = false, from?: Vec): Vec[] =>
  previewRoute(b, planningMap(b), unitIds, validPoints(points, mapSizeOf(b.liveTerrain)), mudMask, thaw, minedTiles(b.chart), from);

/** Muodostelmaviivan paikkojen esikatselu pelaajan kartan mukaan. */
export function planFormation(b: Belief, unitIds: number[], line: Vec[], from?: Vec): Vec[] {
  const N = mapSizeOf(b.liveTerrain);
  const pts = validPoints(line, N);
  if (pts.length < 2) return [];
  const group: Ghost[] = [];
  for (const id of new Set(unitIds)) {
    const g = b.ghosts.get(id);
    if (g && obeys(g)) group.push(g);
  }
  if (group.length === 0) return [];
  const { slots } = formationTargets(simplifyCurve(pts), group, planningMap(b), from);
  return [...slots.values()];
}

// ---- Joka askel ----

export function observe(w: World, b: Belief): void {
  observeOwn(w, b);
  seeWorld(w, b);
}

/** Ensimmäinen vaihe: oma kartta, ensisijaiset valot ja scouttien piirrokset. */
export function observeOwn(w: World, b: Belief): void {
  b.planning = null;
  b.allyLinked = false;
  drawOwnBuildings(w, b);
  findPrimaryContact(w, b);
  collectSketches(w, b);
}

/** Ovatko kaksi liittolaista yhteydessä: aina, kun molemmat pelaavat yhä, myös kuninkaansa menettänyt. */
export function areAlliesLinked(w: World, a: Player, b: Player): boolean {
  return a.id !== b.id && a.team === b.team && isPlaying(w, a) && isPlaying(w, b);
}

/** Yhdistää yhä pelaavien liittolaisten valot, maaston ja kartat joka askeleella. Puolella voi olla useampi liittolainen. */
export function linkAllies(w: World): void {
  // Valot: oma ja kaikkien yhteydessä olevien liittolaisten. Ensimmäinen pari aloittaa omista valoista.
  const lit = new Set<Belief>();
  const lights = (x: Belief): Light[] => {
    if (!lit.has(x)) { lit.add(x); x.lights = x.ownLights.slice(); }
    return x.lights;
  };
  for (let i = 0; i < w.players.length; i++) {
    const a = w.players[i];
    if (!a.belief || !isPlaying(w, a)) continue;
    for (let j = i + 1; j < w.players.length; j++) {
      const b = w.players[j];
      if (a.team !== b.team || !b.belief || !isPlaying(w, b)) continue;
      const ba = a.belief, bb = b.belief;
      if (!areAlliesLinked(w, a, b)) { ba.allyChartVer.delete(b.id); bb.allyChartVer.delete(a.id); continue; }
      ba.allyLinked = true;
      bb.allyLinked = true;
      shareMines(ba.ownMines, bb.ownMines);
      shareKings(w, ba, bb);
      // Kartat yhdistyvät kumpaankin suuntaan heti alusta alkaen ja aina, kun jommankumman kartta muuttuu.
      if (ba.allyChartVer.get(b.id) !== bb.chartVersion || bb.allyChartVer.get(a.id) !== ba.chartVersion) {
        const ground = w.ground[a.team];
        const ga = mergeChart(ba.chart, bb.chart);
        for (const t of a.ours) ba.chart.terrain[t] = ground[t];
        for (const t of b.ours) ba.chart.terrain[t] = ground[t];
        if (ga.changed) ba.chartVersion++;
        const gb = mergeChart(bb.chart, ba.chart);
        for (const t of b.ours) bb.chart.terrain[t] = ground[t];
        for (const t of a.ours) bb.chart.terrain[t] = ground[t];
        if (gb.changed) bb.chartVersion++;
        for (const id of ba.minesGone) bb.minesGone.add(id);
        for (const id of bb.minesGone) ba.minesGone.add(id);
        if (dropGone(ba.chart, ba.minesGone)) ba.chartVersion++;
        if (dropGone(bb.chart, bb.minesGone)) bb.chartVersion++;
        ba.allyChartVer.set(b.id, bb.chartVersion);
        bb.allyChartVer.set(a.id, ba.chartVersion);
      }
      lights(ba).push(...bb.ownLights);
      lights(bb).push(...ba.ownLights);
      let newsA = false, newsB = false;
      for (const l of bb.ownLights) if (reveal(w, ba, l, l.r)) newsA = true;
      for (const l of ba.ownLights) if (reveal(w, bb, l, l.r)) newsB = true;
      if (newsA) ba.liveTerrainVersion++;
      if (newsB) bb.liveTerrainVersion++;
    }
  }
}

const GRID = new LitGrid();

/** Toinen vaihe: yhteyden viimeistely, viholliset, liittolaiset, uutiset ja varat yhdistetyillä valoilla. */
export function seeWorld(w: World, b: Belief): void {
  finishContact(w, b);
  hearMemories(w, b);
  const lit = GRID.reset(b.lights, w.mapSize); // valot eivät muutu ennen seuraavaa askelta
  seeEnemies(w, b, lit);
  seeAllies(w, b, lit);
  trackKings(w, b);
  hearNews(w, b);
  seeMines(w, b, lit);
  if (w.seaMines.length > 0 && chartMines(w, b.chart, b.minesGone, w.units.filter((u) => b.contact.has(u.id) && !u.dead && u.aboard === 0), w.players[b.me].team)) b.chartVersion++;
  noticeLate(w, b);
  checkMissing(w, b);
  syncHoldings(w, b);
}

/** Vihollisen kuningas on pelaajan tietojen mukaan kaatunut. FFA:ssa ja ottelun lopussa siitä kerrotaan jo muuten. */
function learnKingFell(w: World, b: Belief, id: PlayerId, at?: Vec): void {
  if (b.kingsDown.has(id)) return;
  b.kingsDown.add(id);
  const team = w.players[b.me].team, goesOn = w.players.some((p) => p.team !== team && !p.king.dead);
  if (w.dev?.endless || (!w.ffa && goesOn)) say(w, b, { k: 'enemyKingFell', name: w.players[id].name }, 'good', at);
}

/** Yhteydessä olevat liittolaiset kertovat toisilleen, mitä tietävät vihollisen kuninkaista. */
function shareKings(w: World, a: Belief, b: Belief): void {
  for (const [from, to] of [[a, b], [b, a]] as const) {
    for (const id of from.kingsDown) learnKingFell(w, to, id);
    for (const [id, tick] of from.kingSeen) if (tick > (to.kingSeen.get(id) ?? -1)) to.kingSeen.set(id, tick);
  }
}

/** Uusin tieto vihollisen kuninkaista: juuri nyt näkyvät ja kartalle piirretyt. Kuninkaalta näyttävä valejoukko käy kuninkaasta. */
function trackKings(w: World, b: Belief): void {
  const team = w.players[b.me].team;
  const seen = (id: PlayerId, tick: number): void => { if (w.players[id].team !== team && tick > (b.kingSeen.get(id) ?? -1)) b.kingSeen.set(id, tick); };
  for (const e of b.enemies) if (e.kind === 'commander' && e.owner !== undefined) seen(e.owner, w.tick);
  if (w.tick % TPS !== 0) return;
  const rivals = w.players.filter((p) => p.team !== team);
  for (const m of b.chart.marks.values()) {
    const owner = m.kind === 'commander' ? m.owner ?? (rivals.length === 1 ? rivals[0]!.id : undefined) : undefined;
    if (owner === undefined) continue;
    seen(owner, m.tick);
    if (b.kingsDown.has(owner)) { b.chart.marks.delete(m.id); b.chartVersion++; } // kaatuneeksi tiedettyä ei jätetä kartalle
  }
}

/** Kaikkien kuninkaat pelaajan tietojen mukaan. Oman puolen kuninkaan kaatumisesta kerrotaan aina. */
export const kingStatuses = (w: World, b: Belief): KingStatus[] => w.players.map((p) => {
  const foe = p.team !== w.players[b.me].team, seen = b.kingSeen.get(p.id);
  return { player: p.id, foe, down: foe ? b.kingsDown.has(p.id) : p.king.dead, seenAt: foe && seen !== undefined ? seen - seen % TPS : null };
});

/** Lahjoittaa 100 kultaa tai puuta yhä pelaavalle liittolaiselle. Kumpikaan ei tarvitse elävää kuningasta.
 *  to = vastaanottaja, jonka pitää olla yhteydessä oleva liittolainen. Puuttuu = ensimmäinen yhä pelaava liittolainen. */
export function donateResources(w: World, from: PlayerId, what: 'gold' | 'wood', to?: PlayerId): boolean {
  const me = w.players[from], b = me.belief;
  if (!b || !isPlaying(w, me) || !b.allyLinked) return false;
  const ally = to === undefined ? alliesOf(w, from).find((p) => isPlaying(w, p) && p.belief) : w.players[to];
  if (!ally || !ally.belief || !areAlliesLinked(w, me, ally) || me[what] < DONATE_AMOUNT) return false;
  me[what] -= DONATE_AMOUNT;
  ally[what] += DONATE_AMOUNT;
  say(w, b, { k: 'donated', what, amount: DONATE_AMOUNT, name: ally.name }, 'info');
  say(w, ally.belief, { k: 'receivedDonation', what, amount: DONATE_AMOUNT, name: me.name }, 'good');
  syncHoldings(w, b);
  syncHoldings(w, ally.belief);
  return true;
}

/** Pelaajan lähdettyä joukot, rakennukset, resurssit ja kaukaiset haamut siirtyvät liittolaiselle, jonka kuningas elää. */
export function transferEstate(w: World, fallen: Player, heir: Player): void {
  fallen.heir = heir.id;
  for (const p of w.players) if (p.heir === fallen.id) p.heir = heir.id; // aiemmin lähtenyt katsoo nyt uutta perijää
  for (const e of fallen.errands.slice()) cancelErrand(w, fallen, e);
  heir.gold += fallen.gold;
  heir.wood += fallen.wood;
  fallen.gold = 0;
  fallen.wood = 0;

  const ground = w.ground[heir.team], hb = heir.belief, fb = fallen.belief;
  dropInherited(w, fallen.id, heir.id);
  for (const o of w.buildings) if (o.owner === fallen.id) o.owner = heir.id;
  for (const t of fallen.ours) {
    heir.ours.add(t);
    if (hb) {
      hb.chart.terrain[t] = hb.liveTerrain[t] = ground[t];
      hb.chart.seenAt[t] = w.tick;
    }
  }
  fallen.ours.clear();

  for (const u of w.units) {
    if (u.dead) continue;
    if (u.owner === fallen.id) {
      if (u.dispatches.length > 0) cancelAllDispatches(w, u);
      u.meetChiefId = 0;
      u.owner = heir.id;
      if (!u.thrall) u.master = heir.id;
      else u.thrall.shadow.owner = u.thrall.shadow.master = heir.id; // vapautuessaan yksikkö palaa perijälle
      u.hp = Math.min(u.hp, maxHpOf(w, u));
      for (const m of u.learned) if (m.by === fallen.id) m.by = heir.id;
      if (u.courier) {
        u.courier.order.by = heir.id;
        if (u.courier.forged) u.courier.forged.by = heir.id;
      }
    } else if (u.thrall && u.master === fallen.id) {
      u.master = heir.id;
    }
  }
  for (const m of w.seaMines) if (m.owner === fallen.id) m.owner = heir.id;
  for (const t of w.trails) {
    if (t.owner === fallen.id) t.owner = heir.id;
    if (t.master === fallen.id) t.master = heir.id;
  }

  if (hb && fb) {
    // Kaukana olleista joukoista liittolainen saa tiedon siitä, missä lähtenyt pelaaja luuli niiden olevan.
    for (const [id, g] of fb.ghosts) {
      if (g.kind === 'commander' || (g.kind === 'messenger' && g.busy) || g.kind === 'pigeon' || hb.ghosts.has(id)) continue;
      hb.ghosts.set(id, { ...g, live: false, primary: false, busy: false, route: g.route.slice(), queue: g.queue.slice() });
    }
    mergeChart(hb.chart, fb.chart);
    for (const id of fb.minesGone) hb.minesGone.add(id);
    dropGone(hb.chart, hb.minesGone);
    shareMines(hb.ownMines, fb.ownMines);
    for (const t of heir.ours) hb.chart.terrain[t] = ground[t];
    hb.chartVersion++;
    hb.liveTerrainVersion++;
    for (const p of fb.pending) hb.pending.push({ ...p, seq: hb.nextPending++, unitIds: p.unitIds.slice() });
    for (const e of fb.expected) hb.expected.push({ ...e, unitIds: e.unitIds.slice() });
    fb.pending = [];
    fb.expected = [];
    fb.ghosts.clear();
    say(w, hb, { k: 'allyLeft' }, 'bad', fallen.king);
    say(w, fb, { k: 'leftSpectateAlly' }, 'bad', fallen.king);
  }
}

/** Pelaaja putosi kesken FFA-ottelun: oma käsitys jäädytetään viimeiseen karttaan ilman uutta näkyvyyttä. */
export function freezeBelief(w: World, fallen: Player): void {
  const b = fallen.belief;
  if (!b) return;
  b.lights = [];
  b.areas = [];
  b.contact.clear();
  b.contactRest = [];
  b.ghosts.clear();
  b.buildings = [];
  b.enemies = [];
  b.enemyBuildings = [];
  b.fakeTrees = [];
  b.allyUnits = [];
  b.allyBuildings = [];
  b.letters = [];
  b.hits = [];
  b.shots = [];
  b.trails = [];
  b.corpses = [];
  b.readLetters = [];
  b.snowMarks = [];
  b.iceBreaks = []; b.spellAreas = []; b.ownMines.clear();
  b.pending = [];
  b.expected = [];
  b.routes = [];
  b.resources = { gold: 0, wood: 0, foodUsed: 0, foodCap: 0 };
  say(w, b, { k: 'kingFellEliminated' }, 'bad', fallen.king);
}

/** Omat ja liittolaisen rakennukset sekä niiden jättämät tyhjät paikat ovat aina pelaajan kartalla oikein. */
function drawOwnBuildings(w: World, b: Belief): void {
  const ground = groundOf(w, b);
  const team = w.players[b.me].team;
  let news = false;
  for (const { tile, owner } of w.changed) {
    if (owner === null || w.players[owner].team !== team) continue;
    b.chart.terrain[tile] = b.liveTerrain[tile] = ground[tile];
    b.chart.seenAt[tile] = w.tick;
    news = true;
  }
  if (news) { b.chartVersion++; b.liveTerrainVersion++; }
}

/** Rakennuksen ulkoasussa näkyvät kehitykset näkymään. Puuttuu, kun näytettävää ei ole. */
export function gearSeen(w: World, o: Building): { gear?: number } {
  const { upgrades, research } = w.players[o.owner], gear = o.progress >= 1 ? gearOf(o.kind, upgrades, research) : 0;
  return gear > 0 ? { gear } : {};
}
/** Rakennus niin kuin sivullinen sen näkee: ilman jonoa, rakentajia ja muuta omistajan tietoa. */
export function outsideOf(w: World, o: Building): EnemyBuildingView {
  const { id, kind, x, y, size, hp, maxHp, progress, dock, wet } = buildingView(o);
  return { id, kind, x, y, size, hp, maxHp, progress, ...(dock ? { dock } : {}), ...(wet ? { wet } : {}), ...gearSeen(w, o) };
}
export function buildingView(o: Building): BuildingView {
  const v: BuildingView = {
    id: o.id, kind: o.kind, x: o.x, y: o.y, size: o.size, hp: Math.max(1, Math.ceil(o.hp - 1e-6)), maxHp: o.maxHp,
    progress: o.done ? 1 : Math.min(0.999, o.progress), builders: o.builders,
    queue: o.queue.length === 0 ? [] : o.queue.map((q, i) => ({
      kind: q.kind,
      progress: i === 0 && !q.unpaid ? 1 - q.left / q.total : 0,
      ...(q.unpaid ? { unpaid: true as const } : {}),
      ...(q.fromQuota ? { quota: true as const } : {}),
    })),
  };
  if (o.repeat) v.repeat = true;
  if (o.prodMode === 'quota') v.prodMode = 'quota';
  if (o.quota) {
    const quota: Partial<Record<UnitKind, number>> = {};
    let any = false;
    for (const [k, n] of Object.entries(o.quota) as [UnitKind, number][]) if (n > 0) { quota[k] = n; any = true; }
    if (any) v.quota = quota;
  }
  if (o.rally) v.rally = { ...o.rally, at: { x: o.rally.at.x, y: o.rally.at.y } };
  if (o.dock) v.dock = o.dock;
  if (o.wet) v.wet = o.wet;
  if (o.aim) v.aim = { x: o.aim.at.x, y: o.aim.at.y };
  if (o.dismantle !== undefined) v.dismantle = o.dismantle;
  return v;
}

/** Omistajan tuntemat viestikyyhkyt kodeittain. Kuten rajassa (buildings.ts, countOf), matkalla oleva lasketaan, kunnes sitä ei enää odoteta:
 *  kuolema ei saa näkyä tästä. Kotinsa menettäneen kyyhkyn koti on ensimmäinen jäljellä oleva, jotta se ei paljasta kyyhkyn paikkaa. */
export function loftsOf(w: World, b: Belief): Map<number, PigeonView[]> {
  const lofts = new Map<number, PigeonView[]>();
  for (const o of b.buildings) if (isLoft(o.kind) && o.progress >= 1) lofts.set(o.id, []);
  const first = lofts.values().next().value;
  if (!first) return lofts;
  const add = (id: number, roost: number, state: PigeonView['state']): void => { (lofts.get(roost) ?? first).push({ id, state }); };
  for (const g of b.ghosts.values()) {
    if (g.kind !== 'pigeon' || g.thrall || g.lost) continue;
    const u = w.byId.get(g.id);
    add(g.id, g.aboard || (u?.roost ?? 0), !g.aboard ? 'away' : u?.courier && u.courier.sentAt < 0 ? 'dawn' : 'home');
  }
  for (const e of b.expected) if (e.pigeon && !b.ghosts.has(e.courierId)) add(e.courierId, e.roost ?? 0, 'away');
  for (const birds of lofts.values()) birds.sort((p, q) => p.id - q.id); // paikka ei vaihdu lähtiessä
  return lofts;
}

/** Rakennukset ja varat. Ruoka lasketaan pelaajan tuntemista joukoista, jotta se ei paljasta kaukaista kuolemaa. */
export function syncHoldings(w: World, b: Belief): void {
  const p = w.players[b.me];
  b.buildings = w.buildings.filter((o) => mine(b, o)).map((o) => ({ ...buildingView(o), ...gearSeen(w, o) }));
  b.resources = { gold: p.gold, wood: p.wood, foodUsed: knownFoodUsed(w, b), foodCap: foodCap(w, b.me), ...(devRule(w, 'free', b.me) ? { free: true as const } : {}) };
}

/** Käytössä oleva ruoka pelaajan tuntemista joukoista ja jonoista. */
export function knownFoodUsed(w: World, b: Belief): number {
  let used = queuedFood(w, b.me);
  for (const g of b.ghosts.values()) if (isTrainable(g.kind) && !g.lost && !g.thrall) used += TRAINING[g.kind].food;
  for (const u of w.units) if (u.promotion && mine(b, u)) used += PROMOTION.food;
  return used;
}

/** Käskyn viejä katosi: kadonneen käskyn lauttoja ei jäädä odottamaan. */
const giveUpFerries = (w: World, b: Belief, ids: readonly number[]): void => { for (const id of ids) giveUpFerry(w, b.me, id); };

/** Kuolemasta kuullaan vain, jos se tapahtui yhteyden sisällä. */
function buryFallen(w: World, b: Belief, contact: Map<number, boolean>): void {
  for (const u of w.fallen) {
    if (!contact.has(u.id)) continue;
    if (u.kind === 'pigeon') for (const e of b.expected) if (e.courierId === u.id) {
      giveUpFerries(w, b, e.unitIds);
      for (const p of b.pending) if (p.order.seq === e.seq) p.late ??= w.tick;
    }
    if (u.kind === 'pigeon') b.expected = b.expected.filter((e) => e.courierId !== u.id); // kuolema nähtiin, joten paluuta ei enää odoteta
    b.ghosts.delete(u.id);
    if (u.raised) continue; // luurangon hajoaminen ei ole uutinen
    dropPending(b, u.id, () => true);
    if (w.climate.drownedIds.has(u.id)) {
      if (u.kind !== 'commander') say(w, b, { k: 'unitDrowned', kind: u.kind }, 'bad', u);
    } else if (u.kind !== 'commander') {
      say(w, b, { k: 'unitLost', kind: u.kind, machine: MACHINES.has(u.kind) }, 'bad', u);
    }
  }
}

/** Vieko käsky työläisen pois keruusta, jota sukkula palvelee. Kuorman vienti ei vie. */
const leavesShuttle = (o: Order, job: Job | null): boolean =>
  o.kind === 'stop' || (job !== 'gold' && job !== 'wood' && o.steps.some((s) => s.kind !== 'deliver'));

/** Väliin jääneet jonokäskyt. Niistä kertoo palaava viejä tai joukko itse, kumpi ehtii ensin: samasta kerrotaan kerran. Joukon nykyistä
 *  tilaa ei katsota, sillä viejä ei tiedä, mitä sille on sen jälkeen tapahtunut. */
function tellMissed(w: World, b: Belief, all: readonly { unitId: number; seq: number; at: Vec }[]): void {
  if (all.length === 0) return;
  const told = (b.toldMissed ??= new Set()), bySeq = new Map<number, Vec[]>();
  for (const { unitId, seq, at } of all) {
    const key = `${unitId}:${seq}`;
    if (told.has(key)) continue;
    told.add(key);
    bySeq.set(seq, [...(bySeq.get(seq) ?? []), at]);
  }
  for (const those of bySeq.values()) say(w, b, { k: 'orderMissed', count: those.length }, 'bad', those[0]);
}

/** Päivittää yhteydessä olevat joukot. Muut jäävät siihen, missä ne viimeksi tiedettiin. */
function syncGhosts(w: World, b: Belief, contact: Map<number, boolean>): void {
  const served = new Map<number, number>(); // työläinen -> sukkula
  const missed: { unitId: number; seq: number; at: Vec }[] = [];
  for (const c of w.units) if (c.shuttle && !c.dead && c.owner === b.me && c.thrall === null) for (const id of c.shuttle.workers) if (!served.has(id)) served.set(id, c.id);
  for (const u of w.units) {
    const primary = contact.get(u.id);
    if (primary === undefined) continue;
    let g = b.ghosts.get(u.id);
    if (!g) g = addGhost(b, u, true, w.tick);
    else if (!g.live) {
      // Joukko tuli kuuluville: matkalla olevat käskyt voi antaa sille suoraan.
      for (const p of b.pending) if (p.unitIds.includes(u.id) && !knownAs(b, u).received.has(p.order.seq)) receiveOrder(w, u, p.order);
      dropPending(b, u.id, () => true);
    }
    const o = knownAs(b, u);
    const held = holds(b, u);
    if (u.missedOrders && u.owner === b.me && !u.thrall) { for (const seq of u.missedOrders) missed.push({ unitId: u.id, seq, at: vec(u) }); u.missedOrders = undefined; }
    g.x = u.x; g.y = u.y; g.px = u.px; g.py = u.py; g.hp = u.hp;
    g.state = stateSeen(u); g.burrowed = u.burrowed; g.landed = u.landed; g.carrying = u.carrying;
    g.followId = o.followId; g.mana = u.mana; g.looks = u.looks;
    g.kind = u.kind; // oppilaasta on voinut tulla velho
    g.stance = o.stance; g.hold = o.hold; g.returnHome = o.returnHome; g.repeat = o.repeat; g.autocast = o.autocast; g.shieldWall = o.shieldWall;
    g.trap = o.trap; g.trapAll = o.trapAll; g.fakeTree = fakeTreeKnown(u, o);
    g.job = jobOf(o); g.cloakUntil = o.cloakUntil; g.duty = dutyOf(o) ?? undefined;
    if (g.served || served.size > 0) g.served = served.get(u.id) ?? 0;
    g.thrall = held;
    g.busy = (u.kind === 'messenger' || u.kind === 'pigeon') && !held && (u.courier !== null || u.meetChiefId !== 0);
    g.aboard = u.aboard; g.rowing = u.rowing;
    if (!sameIds(g.cargo, u.cargo)) g.cargo = u.cargo.slice();
    if (g.detour && u.cargo.length === 0 && !refetches([u.current, ...u.queue])) delete g.detour;
    g.loads = held ? undefined : holdOf(u);
    if (held && b.chart.marks.delete(g.id)) b.chartVersion++; // hallittu näkyy omien joukossa, ei vanhana vihollismerkintänä
    g.live = true; g.seenAt = w.tick; g.missing = false; g.missingAt = 0; g.returnDueAt = 0; g.lost = false; g.primary = primary;
    g.queue = o.queue;
    if (g.state === 'blocked' && !b.toldBlocked.has(u.blockedAt)) {
      b.toldBlocked.add(u.blockedAt);
      say(w, b, { k: 'pathBlocked', who: u.kind === 'commander' ? 'commander' : u.kind === 'minicommander' ? 'minicommander' : 'unit' }, 'bad', u);
    }
  }
  tellMissed(w, b, missed);
  for (const g of b.ghosts.values()) {
    if (g.thrall && !contact.has(g.id)) {
      b.ghosts.delete(g.id);
      say(w, b, { k: 'controlEnded' }, 'info', g);
      continue;
    }
    if (!g.live || g.seenAt === w.tick) continue;
    const u = unitOf(w, b, g.id) ?? w.fallen.find((f) => f.id === g.id); // kaatuminen yhteyden reunalla ei saa näkyä
    if (g.kind === 'pigeon' || (g.kind === 'messenger' && u?.courier)) { b.ghosts.delete(g.id); continue; }
    // Yhteys katkesi juuri: muistetaan, minne joukko oli menossa.
    g.live = false; g.px = g.x; g.py = g.y;
    g.route = u ? aheadOf(w, u) : [];
    g.queue = g.queue.slice();
    g.trip = u ? tripOf(w, u, g) : null;
    const returning = Boolean(u?.active?.home) || (g.returnHome && !u?.gather && (g.route.length > 0 || g.trip !== null || g.queue.length > 0));
    g.returnDueAt = returning ? w.tick + estimateReturnTicks(w, b, g) : 0;
  }
}

const sameIds = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Piirroksesta pyyhitty joukko tai rakennus katoaa vastaanottajan kartalta kokonaan, myös vanha merkintä muualla. Samoin käy sille, mitä
 * kartalla on tyhjäksi pyyhittyjen ruutujen kohdalla. Mitä tiedustelija näki vielä vapauduttuaan, jää voimaan, samoin se, minkä joku
 * muu on nähnyt vasta väärennöksen jälkeen: uudempi tieto voittaa. Omin silmin nähdyt (sighted) eivät ole kartalla, joten ne eivät muuta sitä.
 */
function forgetErased({ chart, sighted }: Belief, sketch: Chart, f: Forgery): boolean {
  const N = mapSizeOf(chart.terrain), until = f.changed ?? f.tick;
  /** Pyyhittiinkö kohdassa at ollut merkintä: kept = piirrokseen jääneet, tick = milloin se nähtiin. */
  const erased = (id: number, tick: number, at: Vec, kept: ReadonlyMap<number, unknown>): boolean => {
    if (tick > until || kept.has(id)) return false;
    const t = idx(Math.floor(at.x), Math.floor(at.y), N);
    return !!f.goneIds?.has(id) || (f.tiles.get(t)?.now === T.UNKNOWN && sketch.terrain[t] === T.UNKNOWN);
  };
  let changed = false;
  for (const [id, o] of sighted) if (erased(id, o.tick, o, sketch.buildings)) sighted.delete(id);
  for (const [id, m] of chart.marks) if (erased(id, m.tick, m, sketch.marks)) { chart.marks.delete(id); changed = true; }
  for (const [id, o] of chart.buildings) if (erased(id, o.tick, centreOf(o), sketch.buildings)) {
    chart.buildings.delete(id); changed = true;
    for (const [t, value] of bared(o, N)) if (chart.terrain[t] === T.BUILDING) chart.terrain[t] = value; // muuten pohja jäisi näkyviin
  }
  return changed;
}

/** Scout luovuttaa piirroksensa minkä tahansa valmiin päärakennuksen luona, laivat vain oman telakan luona. */
function collectSketches(w: World, b: Belief): void {
  for (const u of w.units) {
    if (!u.sketch || !mine(b, u)) continue;
    if (!(isShip(u.kind) ? atYard(w, u) : atMain(w, u))) { b.away.add(u.id); continue; }
    if (u.thrall) continue;
    const back = b.away.has(u.id);
    if (!back && (w.tick + u.id) % MERGE_EVERY !== 0) continue;
    const got = mergeChart(b.chart, u.sketch), fake = forgeryOf(w, u.sketch);
    for (const id of u.minesGone) b.minesGone.add(id);
    u.minesGone.clear();
    if (dropGone(b.chart, b.minesGone)) got.changed = true;
    if (fake) {
      fake.delivered = true;
      // Omista ja liittolaisen rakennuksista tiedetään itse, joten niiden päälle ei voi valehdella.
      const team = w.players[b.me].team;
      const ground = groundOf(w, b);
      for (const p of w.players) if (p.team === team) for (const t of p.ours) b.chart.terrain[t] = ground[t];
      // Liittolaisten kartat ovat yhteiset: liittolaiselle jäänyt merkintä palaisi heti takaisin.
      for (const p of w.players) if (p.team === team && p.belief && forgetErased(p.belief, u.sketch, fake)) {
        if (p.belief === b) got.changed = true; else p.belief.chartVersion++;
      }
    }
    if (fake) u.sketch = emptyChart(w.mapSize);
    else clearChart(u.sketch);
    u.pen = null; // piirros on luovutettu: kesken jäänyt väärennös ei enää ehdi siihen
    u.safe = false;
    u.sparedBy = null;
    u.blind = []; // piirros on perillä: seuraava piirros näyttää taas kaiken
    b.away.delete(u.id);
    if (got.changed) b.chartVersion++;
    if (!back || (got.newTiles < WORTHWHILE_TILES && got.newMarks === 0)) continue;
    say(w, b, { k: 'sketchReturned', kind: u.kind, newMarks: got.newMarks }, 'good', u);
  }
}

/** Kuolleilta luettu tieto tulee pelaajalle, kun lukenut manaaja on yhteydessä: käsky luettavaksi ja piirros kartalle. */
function hearMemories(w: World, b: Belief): void {
  for (const u of w.units) {
    if (u.learned.length === 0 || !b.contact.has(u.id)) continue;
    for (const m of u.learned) {
      if (m.by !== b.me) continue;
      if (m.king !== undefined) learnKingFell(w, b, m.king, m.at);
      else if (m.letter) say(w, b, { k: 'letterRead', id: keepLetter(w, b, m.kind, m.at, m.letter), kind: m.kind }, 'good', m.at);
      else if (m.sketch) {
        if (readSketch(w, b.me, b.chart, m).changed) b.chartVersion++;
        say(w, b, { k: 'sketchRead', kind: m.kind }, 'good', m.at);
      }
    }
    u.learned = u.learned.filter((m) => m.by !== b.me);
  }
}

function lightTerrain(w: World, b: Belief): void {
  const ground = groundOf(w, b);
  let news = false;
  for (const o of w.buildings) {
    if (!mine(b, o) || !o.done || BUILDINGS[o.kind].light === 0) continue;
    const light = buildingLight(w, o.kind, centreOf(o));
    if (light === 0 || (b.litBuildings.get(o.id) ?? 0) >= light) continue;
    b.litBuildings.set(o.id, light);
    if (reveal(w, b, centreOf(o), light)) news = true;
  }
  for (const g of b.ghosts.values()) {
    if (!g.live || !g.primary) continue;
    if (Math.abs(g.x - g.litX) + Math.abs(g.y - g.litY) < 0.25) continue;
    g.litX = g.x; g.litY = g.y;
    if (reveal(w, b, g, unitSight(w, g.kind, g))) news = true;
  }
  // Valossa kaatunut puu näkyy heti, pimeässä kaatunut vasta, kun paikka taas valaistaan.
  for (const { tile } of w.changed) {
    if (b.liveTerrain[tile] === ground[tile]) continue;
    if (isLit(b, centreOfTile(tile, w.mapSize), EDGE)) { b.liveTerrain[tile] = ground[tile]; news = true; }
  }
  if (news) b.liveTerrainVersion++;
}

function reveal(w: World, b: Belief, at: Vec, sight: number): boolean {
  const N = w.mapSize, r = sight + EDGE, r2 = r * r, ground = groundOf(w, b), live = b.liveTerrain;
  const ax = at.x, ay = at.y;
  const y0 = Math.max(0, Math.floor(ay - r)), y1 = Math.min(N - 1, Math.floor(ay + r));
  let news = false;
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - ay;
    const rem = r2 - dy * dy;
    if (rem < 0) continue;
    const span = Math.sqrt(rem);
    const x0 = Math.max(0, Math.ceil(ax - span - 0.5));
    const x1 = Math.min(N - 1, Math.floor(ax + span - 0.5));
    const row = y * N;
    for (let x = x0; x <= x1; x++) {
      const i = row + x;
      if (live[i] !== ground[i]) { live[i] = ground[i]; news = true; }
    }
  }
  return news;
}

/** Muiden joukon näkyvä työ, kantamus ja kannella oleva miehistö. */
export function labourOf(u: Unit, known = u): { job?: Job; carrying?: 'gold' | 'wood'; crew?: number } {
  const job = jobOf(known); // known = joukko sellaisena kuin katsoja sen tuntee (hallittu: omistajan käsitys)
  return { ...(job ? { job } : {}), ...(u.carrying ? { carrying: u.carrying } : {}), ...(u.cargo.length > 0 ? { crew: u.cargo.length } : {}) };
}

function seeEnemies(w: World, b: Belief, grid: LitGrid): void {
  const { team, king } = w.players[b.me], lit = (p: Vec): boolean => grid.point(p);
  // Loitsitun sumun sisällä olevan joukon näkee vain läheltä, vaikka paikka olisi valossa.
  const shown = (p: Vec): boolean => lit(p) && (!soaked(w, p) || b.lights.some((l) => dist(l, p) <= throughFog(w, l.r, p)));
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity; // valojen yhteinen kehys karsii kaukaiset halvalla
  for (const l of b.lights) { left = Math.min(left, l.x - l.r); right = Math.max(right, l.x + l.r); top = Math.min(top, l.y - l.r); bottom = Math.max(bottom, l.y + l.r); }
  const outside = (x: number, y: number, size: number): boolean => x > right || x + size < left || y > bottom || y + size < top;
  b.enemies = [];
  b.fakeTrees = [];
  for (const u of w.units) {
    // Valepuu näkyy valon reunalla yhtä kaukaa kuin oikea puu (reveal).
    if (u.fakeTree !== 0 && u.team !== team && w.players[u.owner].team !== team && !outside(u.x - EDGE, u.y - EDGE, 2 * EDGE) && isLit(b, u, EDGE)) b.fakeTrees.push({ id: u.fakeTree, x: u.x, y: u.y });
    if (u.team === team || u.burrowed || outside(u.x, u.y, 0) || !noticeable(w, u) || !shown(u)) continue; // maan alla olevasta näkyy vain kohouma
    if (u.thrall && w.players[u.owner].team === team) continue; // hallittu oma on omannäköinen
    const { kind, hp, maxHp } = guiseOf(w, u);
    const owner = w.players[u.owner];
    b.enemies.push({
      id: u.id, kind, x: u.x, y: u.y, px: u.px, py: u.py, hp, maxHp, state: stateSeen(u),
      // Kuninkaan omistaja kerrotaan aina, jotta sen päälle voi kirjoittaa pelaajan nimen. Valejoukko näyttää omistajansa kuninkaalta.
      ...(w.colored ? { owner: u.owner, faction: owner.faction, color: owner.color } : kind === 'commander' ? { owner: u.owner } : {}),
      ...(u.rowing ? { rowing: true as const } : {}), ...poseOf(w, u), ...(u.landed ? { landed: true as const } : {}),
      // Työ, kantamus ja kuljetuksen miehistön määrä näkyvät tarkoituksella myös vihollisesta: täyden ja tyhjän aluksen erottaa.
      ...(kind === u.kind ? labourOf(u) : {}), // valejoukko ei tee töitä
    });
  }
  // Vihollisen kuninkaan kaatuminen tiedetään, kun sen näkee. Kuljetuksen kyydissä olleesta ei tiedä.
  for (const u of w.fallen) if (u.kind === 'commander' && w.players[u.owner].team !== team && u.aboard === 0 && shown(u)) learnKingFell(w, b, u.owner, u);
  b.enemyBuildings = [];
  for (const o of w.buildings) {
    if (o.team === team || outside(o.x, o.y, o.size) || !grid.rect(o)) continue;
    const owner = w.players[o.owner], seen = b.sighted.get(o.id);
    if (seen) seen.tick = w.tick; else b.sighted.set(o.id, { ...centreOf(o), tick: w.tick });
    b.enemyBuildings.push({ ...outsideOf(w, o), ...(w.colored ? { owner: o.owner, faction: owner.faction, color: owner.color } : {}) });
  }
  seeTrails(w, b, lit);
  b.corpses = [];
  for (const c of w.corpses) if (!outside(c.x, c.y, 0) && lit(c)) b.corpses.push(corpseView(w, team, c));
  // Lumijäljet ja rikkoutuneet jäälaatat näkyvät elävässä valossa.
  b.snowMarks = [];
  const allMarks = w.climate.snowMarks;
  for (let i = 0; i < allMarks.length; i++) {
    const m = allMarks[i]!;
    if (!outside(m.x, m.y, 0) && lit(m)) b.snowMarks.push(m);
  }
  recallMines(w, b.ownMines, team, shown);
  b.letters = w.letters.filter((l) => l.holder === 0 && lit(l)).map((l) => ({ id: l.id, x: l.x, y: l.y, left: l.until - w.tick }));
  b.spellAreas = seenAreas(w, b.lights);
  b.iceBreaks = [];
  const breaks = w.climate.iceBreaks;
  for (let i = 0; i < breaks.length; i++) {
    const br = breaks[i]!;
    if (!outside(br.x, br.y, 0) && lit(br)) b.iceBreaks.push({ x: br.x, y: br.y, drowned: br.drowned, ...(br.lead ? { lead: true as const } : {}) });
  }
  // Lyönti näytetään vain, kun sen molemmat päät ovat valossa: muuten nuoli paljastaisi ampujan. Ammuksen osumassa from ei ole ampuja.
  b.hits = w.hits.filter((h) => (h.z !== undefined || shown(h.from)) && shown(h.to) && (!h.seenBy || h.seenBy[team])).map(hitView);
  // Ammus näkyy kuten yksikkö: aina valossa, vaikka se olisi ammuttu pimeästä.
  b.shots = w.shots.filter(lit).map((s) => shotView(s, shown(s.from)));

  if (king.attackedAt === w.tick && w.tick - b.chiefAlarmAt > ALARM_GAP) {
    b.chiefAlarmAt = w.tick;
    say(w, b, { k: 'kingAttacked' }, 'bad', king);
  }
  const byBase = (e: Vec): boolean => w.buildings.some((o) => mine(b, o) && dist(e, centreOf(o)) <= NEAR_BASE);
  const atBase = b.enemies.find(byBase);
  if (atBase) {
    if (w.tick - b.alarmAt > ALARM_GAP) say(w, b, { k: 'enemiesNearBase' }, 'bad', atBase);
    b.alarmAt = w.tick;
  }
  const inField = b.enemies.find((e) => !byBase(e));
  if (inField) {
    if (w.tick - b.fieldAlarmAt > ALARM_GAP) say(w, b, { k: king.dead ? 'enemiesNearUnits' : 'enemiesNearKing' }, 'bad', inField);
    b.fieldAlarmAt = w.tick;
  }
}

/** Liittolaisen joukot ja kaikki liittolaisen rakennukset (liittolaiset näkevät aina toisensa ja alueensa). */
function seeAllies(w: World, b: Belief, grid: LitGrid): void {
  const { team } = w.players[b.me], lit = (p: Vec): boolean => grid.point(p);
  b.allyUnits = [];
  b.allyBuildings = [];
  if (alliesOf(w, b.me).length === 0) return;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const l of b.lights) { left = Math.min(left, l.x - l.r); right = Math.max(right, l.x + l.r); top = Math.min(top, l.y - l.r); bottom = Math.max(bottom, l.y + l.r); }
  const outside = (x: number, y: number, size: number): boolean => x > right || x + size < left || y > bottom || y + size < top;
  for (const u of w.units) {
    // Vihollisen hallitsema liittolaisen joukko näyttää yhä liittolaiselta: katoaminen paljastaisi hallinnan.
    const held = u.team !== team;
    if (u.dead || u.owner === b.me || (held && w.players[u.owner].team !== team) || u.aboard !== 0 || outside(u.x, u.y, 0)) continue; // kyydissä olevista näkyy vain kuljetus
    if (u.burrowed && !b.allyLinked) continue;
    if (!lit(u)) continue;
    b.allyUnits.push({
      id: u.id, kind: u.kind, x: u.x, y: u.y, px: u.px, py: u.py, owner: u.owner,
      hp: Math.ceil(u.hp), maxHp: maxHpOf(w, u), state: stateSeen(u), burrowed: u.burrowed, faction: w.players[u.owner].faction, ...(w.colored ? { color: w.players[u.owner].color } : {}),
      ...(u.rowing ? { rowing: true as const } : {}), ...(u.landed ? { landed: true as const } : {}), ...(u.dived ? { submerged: true as const } : {}), ...poseOf(w, u, asOwned(u)), ...(fakeTreeKnown(u, asOwned(u)) ? { fakeTree: true as const } : {}),
      ...(!held && u.cargo.length > 0 && u.cargo.some((id) => w.byId.get(id)?.kind === 'commander') ? { king: true as const } : {}),
      ...labourOf(u, asOwned(u)),
    });
  }
  for (const o of w.buildings) {
    if (o.owner === b.me || o.team !== team) continue;
    if (!b.allyLinked && (outside(o.x, o.y, o.size) || !grid.rect(o))) continue;
    const owner = w.players[o.owner];
    b.allyBuildings.push({ ...outsideOf(w, o), faction: owner.faction, ...(w.colored ? { color: owner.color } : {}) });
  }
}

/** Kohoumat, jotka ovat valossa, ja omat, jotka tehtiin yhteyden aikana. Kaukaisen oman kohouma paljastaisi sen paikan. */
function seeTrails(w: World, b: Belief, lit: (p: Vec) => boolean): void {
  b.trails = b.trails.filter((t) => (mine(b, t) || t.master === b.me) && w.tick - t.tick <= TRAIL_TICKS && !lit(t));
  for (const t of w.trails) if (lit(t)) b.trails.push(t);
}

// ---- Rakentaminen ----

const isWall = (k: BuildingKind | null): boolean => k === 'wall' || k === 'gate';

/** Pelaajan tuntemat kultakaivokset: valossa reaaliajassa, pimeässä viimeksi nähty tai scoutin piirtämä tila. */
function seeMines(w: World, b: Belief, lit: LitGrid): void {
  const out: MineView[] = [];
  let counts: Map<number, number> | null = null;
  const countOf = (tile: number): number => {
    if (!counts) {
      // Kuten workers.ts mineWorkers: kaivamassa olevat kaikilta puolilta ja omalta puolelta myös matkalla olevat.
      const team = w.players[b.me].team;
      counts = new Map();
      for (let i = 0; i < w.units.length; i++) {
        const o = w.units[i];
        if (!o.dead && o.kind === 'worker' && !o.thrall && (!o.build || o.build.auto) && o.gather?.kind === 'gold' && (o.gather.held || o.team === team)) {
          counts.set(o.gather.tile, (counts.get(o.gather.tile) ?? 0) + 1);
        }
      }
    }
    return counts.get(tile) ?? 0;
  };
  // Pimeässä omat kaivokselle määrätyt tiedetään aina: säännöt (workers.ts canAssignMine) laskevat ne, vaikka kaivosta ei näe.
  let ours: Map<number, number> | null = null;
  const ownOf = (tile: number): number => {
    if (!ours) {
      const team = w.players[b.me].team;
      ours = new Map();
      for (let i = 0; i < w.units.length; i++) {
        const o = w.units[i];
        if (!o.dead && o.team === team && o.kind === 'worker' && !o.thrall && (!o.build || o.build.auto) && o.gather?.kind === 'gold') {
          ours.set(o.gather.tile, (ours.get(o.gather.tile) ?? 0) + 1);
        }
      }
    }
    return ours.get(tile) ?? 0;
  };
  for (const m of w.mines) {
    if (lit.rect(m)) {
      const workers = m.gold > 0 ? countOf(m.tile) : 0;
      b.seenMines.set(m.tile, { tile: m.tile, x: m.x, y: m.y, gold: m.gold, workers, tick: w.tick });
      out.push({ tile: m.tile, x: m.x, y: m.y, size: m.size, gold: m.gold, maxGold: m.maxGold, workers, maxWorkers: m.maxWorkers, big: m.big, live: true, seenAt: w.tick });
      continue;
    }
    const seen = b.seenMines.get(m.tile), sketched = b.chart.mines.find((o) => o.tile === m.tile);
    let onMap = b.chart.terrain[m.tile] === T.MINE || b.liveTerrain[m.tile] === T.MINE;
    if (!seen && !sketched && !onMap && m.size > 2) {
      const N = w.mapSize;
      for (let dy = 0; dy < m.size && !onMap; dy++) for (let dx = 0; dx < m.size && !onMap; dx++) {
        const t = (m.y + dy) * N + m.x + dx;
        if (b.chart.terrain[t] === T.MINE || b.liveTerrain[t] === T.MINE) onMap = true;
      }
    }
    if (!seen && !sketched && !onMap) continue;
    const rec = seen && sketched ? (sketched.tick > seen.tick ? sketched : seen) : (seen ?? sketched);
    out.push({
      tile: m.tile, x: m.x, y: m.y, size: m.size,
      gold: rec ? rec.gold : m.maxGold, maxGold: m.maxGold,
      workers: Math.max(rec ? rec.workers : 0, ownOf(m.tile)), maxWorkers: m.maxWorkers, big: m.big,
      live: false, seenAt: rec ? rec.tick : Math.max(0, b.chart.seenAt[m.tile]),
    });
  }
  b.mines = out;
}

/** Omista rakennuksista tiedetään aina, rakentajan ongelmista vain, jos hän on näkyvissä. */
function hearNews(w: World, b: Belief): void {
  hearNewsList(w, b, w.news);
}

function hearNewsList(w: World, b: Belief, list: World['news']): void {
  const me = w.players[b.me];
  for (const n of list) {
    if (!mine(b, n)) continue; // vihollisen rakennuksen tuhoutumisesta ei kerrota
    if (n.kind === 'betrayed') { // yhdestä iskusta kaatunut ei ole enää tiedossa, joten silloin riittää, että paikka näkyy
      if (n.unitId !== 0 && !b.ghosts.get(n.unitId)?.live && !isLit(b, n.at)) continue;
      if (w.tick - (b.betrayedAt.get(n.by!) ?? -1e9) > ALARM_GAP) say(w, b, { k: 'allyAttacks', name: w.players[n.by!].name, ...(n.what ? { what: n.what } : { unit: n.unit! }) }, 'bad', n.at);
      b.betrayedAt.set(n.by!, w.tick);
      continue;
    }
    if (n.kind === 'holdLost') { // haamu on jo haudattu: menetyksestä kuullaan, jos kuolema tapahtui yhteyden sisällä (buryFallen)
      if (b.contact.has(n.unitId)) say(w, b, { k: 'holdLost', gold: n.gold ?? 0, wood: n.wood ?? 0 }, 'bad', n.at);
      continue;
    }
    if (n.unitId !== 0 && !b.ghosts.get(n.unitId)?.live) continue;
    const cost = n.what ? BUILDINGS[n.what].cost : { gold: 0, wood: 0 };
    if (isWall(n.what) && (n.kind === 'done' || n.kind === 'destroyed')) {
      if (n.kind === 'destroyed' && w.tick - b.wallAlarmAt > ALARM_GAP) { say(w, b, { k: 'wallBreached', what: n.what! }, 'bad', n.at); b.wallAlarmAt = w.tick; }
    } else if (n.kind === 'researched') say(w, b, isResearch(n.research!) ? { k: 'learned', research: n.research } : { k: 'researched', research: n.research!, level: me.upgrades[n.research!] }, 'good', n.at);
    else if (n.kind === 'caught') say(w, b, { k: 'preyCaught', kind: n.unit! }, 'good', n.at, n.unitId);
    else if (n.kind === 'promoted') say(w, b, { k: 'promoted' }, 'good', n.at);
    else if (n.kind === 'exposed') say(w, b, { k: 'spyExposed' }, 'bad', n.at);
    else if (n.kind === 'done') say(w, b, { k: 'buildingDone', what: n.what! }, 'good', n.at);
    else if (n.kind === 'destroyed') say(w, b, { k: 'buildingDestroyed', what: n.what! }, 'bad', n.at);
    else if (n.kind === 'dismantled') { if (!isWall(n.what)) say(w, b, { k: 'buildingDismantled', what: n.what!, wood: n.wood ?? 0 }, 'good', n.at); }
    else if (n.kind === 'attacked') {
      if (w.tick - b.siegeAlarmAt > ALARM_GAP) say(w, b, { k: 'buildingAttacked', what: n.what! }, 'bad', n.at);
      b.siegeAlarmAt = w.tick;
    } else if (n.kind === 'mineEmpty') {
      const N = w.mapSize;
      const mt = mineAt(w, idx(Math.floor(n.at.x), Math.floor(n.at.y), N));
      const m = mt !== null ? mineByTile(w, mt) : null;
      if (mt !== null) {
        b.seenMines.set(mt, { tile: mt, x: mt % N, y: Math.floor(mt / N), gold: 0, workers: 0, tick: w.tick });
        if (b.toldEmptyMines.has(mt)) continue;
        b.toldEmptyMines.add(mt);
      }
      say(w, b, { k: 'mineDepleted', big: Boolean(m?.big) }, 'bad', n.at);
    } else {
      const mt = n.kind === 'mineFull' || n.kind === 'mineDepleted' ? mineAt(w, idx(Math.floor(n.at.x), Math.floor(n.at.y), w.mapSize)) : null;
      const mineInfo = mt !== null ? mineByTile(w, mt) : null;
      const cap = mineInfo?.maxWorkers ?? MINE_WORKERS;
      const msg: LogMsg = n.kind === 'gold' ? { k: 'lackResource', res: 'gold', what: n.what!, gold: cost.gold, wood: cost.wood }
        : n.kind === 'wood' ? { k: 'lackResource', res: 'wood', what: n.what!, gold: cost.gold, wood: cost.wood }
        : n.kind === 'requires' ? { k: 'buildingRequires', what: n.what!, need: missingFor(w, b.me, n.what!) ?? 'main' }
        : n.kind === 'occupied' ? { k: 'siteOccupied' }
        : n.kind === 'unreachable' ? { k: 'siteUnreachable' }
        : n.kind === 'noDrop' ? { k: 'pathBlocked', who: 'unit' }
        : n.kind === 'noShore' ? { k: 'noShore' }
        : n.kind === 'ferryLate' ? { k: 'ferryLate' }
        : n.kind === 'ferryEmpty' ? { k: 'ferryEmpty' }
        : n.kind === 'repair' ? { k: 'repairLack' }
        : n.kind === 'seaMineMax' ? { k: 'seaMineMax', max: SEA_MINE.max }
        : n.kind === 'seaMineGold' ? { k: 'seaMineGold', gold: SEA_MINE.gold }
        : n.kind === 'mana' ? { k: 'manaLack' }
        : n.kind === 'promoteLack' ? { k: 'promoteLack', ...PROMOTION.cost, food: PROMOTION.food }
        : n.kind === 'skeletonLimit' ? { k: 'skeletonLimit', max: RAISED.max }
        : n.kind === 'noCorpse' || n.kind === 'noMemory' || n.kind === 'emptyMemory' ? { k: n.kind }
        : n.kind === 'noBridge' ? { k: 'noIceBridge' }
        : n.kind === 'wasted' ? { k: 'mindControlDecoy' }
        : n.kind === 'mineFull' ? { k: 'mineFull', big: Boolean(mineInfo?.big), cap }
        : n.kind === 'mineDepleted' ? { k: 'mineEmpty', big: Boolean(mineInfo?.big) }
        : { k: 'noTrees' };
      const text = formatLogMsg(msg);
      if (!b.log.some((l) => l.text === text && w.tick - l.tick < REPEAT_GAP)) say(w, b, msg, 'bad', n.at);
    }
  }
}

// ---- Myöhässä oleva lähetti ----

/** Ruudun hidaste kulkutavalle: soutaja on vedessä hitaampi, laiva jäässä. */
function wayCost(way: Way, tile: number): number {
  return way === 'row' && tile === T.WATER ? ROW_WATER_COST : way === 'sail' && tile === T.ICE ? SAIL_ICE_COST : 1;
}

/** Matkan pituus pelaajan kartalla (Saaristossa lähetti soutaa salmien yli, ja soutu on hitaampaa). */
function knownDistance(chart: Uint8Array, a: Vec, b: Vec, way: Way = 'walk'): number {
  const direct = dist(a, b);
  if (direct < 4) return direct;
  const N = mapSizeOf(chart);
  let sum = 0, prev = -1;
  for (const t of findPath(chart, a, b, way)) {
    sum += (prev >= 0 && t % N !== prev % N && Math.floor(t / N) !== Math.floor(prev / N) ? Math.SQRT2 : 1) * wayCost(way, chart[t]);
    prev = t;
  }
  return Math.max(sum, direct);
}

/** Kuinka monessa askeleessa viestinviejän pitäisi ehtiä takaisin. Perustuu vain siihen, mitä pelaaja tietää. */
function tripLimit(b: Belief, chief: Vec, targets: { x: number; y: number; route: RouteLeg[]; rings?: boolean }[]): number {
  const chart = planningMap(b);
  const way: Way = rowsOn(b.mapKind, 'messenger') ? 'row' : 'walk';
  // Samalla käskyllä lähteneet kulkevat yhdessä, joten heistä riittää yksi.
  const legOf = (g: { route: RouteLeg[] }): number => g.route.at(-1)?.seq ?? 0;
  const rest = targets.filter((g, i) => legOf(g) === 0 || targets.findIndex((o) => legOf(o) === legOf(g)) === i);
  const searched: Vec[] = [];
  let at: Vec = chief, length = 0;
  while (rest.length > 0) {
    const next = rest.reduce((p, q) => (dist(at, q) < dist(at, p) ? q : p));
    rest.splice(rest.indexOf(next), 1);
    length += knownDistance(chart, at, next, way);
    at = next;
    for (const leg of next.route) for (const p of leg.points) { length += knownDistance(leg.chart, at, p, way); at = p; }
    // Saaristossa viejä etsii työläistä myös ympyröinä viimeisen paikan ympäriltä (messengers.ts nextLead), osin vedessä.
    const end = at;
    if (next.rings && !searched.some((p) => dist(p, end) < RING_SHARED)) { searched.push(vec(end)); length += RING_TRIP; }
  }
  const back = knownDistance(chart, at, chief, way);
  return Math.ceil(((length + back) / STATS.messenger.speed) * LATE_FACTOR) + LATE_EXTRA;
}

/** Kuinka monessa askeleessa viestikyyhkyn pitäisi ehtiä kotiin: suorat lennot kaikkien reittien varsia pitkin ja etsintäympyrät kunkin eri paikan luona. */
function flightLimit(home: Vec, targets: { x: number; y: number; route: RouteLeg[] }[]): number {
  const rest = targets.slice(), searched: Vec[] = [];
  let at: Vec = home, length = 0;
  while (rest.length > 0) {
    const next = rest.reduce((p, q) => (dist(at, q) < dist(at, p) ? q : p));
    rest.splice(rest.indexOf(next), 1);
    length += dist(at, next);
    at = next;
    for (const leg of next.route) for (const p of leg.points) { length += dist(at, p); at = p; }
    const end = at;
    if (!searched.some((p) => dist(p, end) < RING_SHARED)) { searched.push(vec(end)); length += RING_TRIP; }
  }
  return Math.ceil(((length + dist(at, home)) / STATS.pigeon.speed) * LATE_FACTOR) + LATE_EXTRA;
}

/** Matkan pituus pelaajan kartalla kulkutavan ja mudan mukaan (mudassa askel kestää kauemmin). */
function knownTravelDistance(chart: Uint8Array, way: Way, a: Vec, b: Vec, mud: Uint8Array | null): number {
  const direct = dist(a, b);
  const N = mapSizeOf(chart);
  if (direct < 4) return direct * (mud && mud[tileOf(a, N)] ? 1 / MUD_SPEED_MUL : 1);
  let sum = 0, prev = -1;
  for (const t of findPath(chart, a, b, way, mud)) {
    const step = prev >= 0 && t % N !== prev % N && Math.floor(t / N) !== Math.floor(prev / N) ? Math.SQRT2 : 1;
    sum += step * (mud && mud[t] ? 1 / MUD_SPEED_MUL : 1) * wayCost(way, chart[t]);
    prev = t;
  }
  return Math.max(sum, direct);
}

const walking = (g: Ghost): { kind: UnitKind; burrowed: boolean; shieldWall: boolean } => ({ kind: g.kind, burrowed: g.burrowed, shieldWall: g.shieldWall });

/** Arvioi askelina, milloin kotiin palaavan joukon pitäisi viimeistään olla takaisin. Perustuu vain pelaajan tietoon. */
function estimateReturnTicks(w: World, b: Belief, g: Ghost): number {
  const way = wayOf(g);
  const mud = mudForWay(w, way);
  const legs: RouteLeg[] = g.route.length > 0
    ? g.route
    : g.returnHome || g.trip?.id.startsWith('h')
      ? [{ seq: 0, chart: planningMap(b), points: [homePoint(w, b.me, g, g)] }]
      : [];
  if (legs.length === 0) return 0;

  let at: Vec = g;
  let travelTicks = 0;
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    let legSpeed = speedOf(walking(g)); // soutu lasketaan ruutujen hidasteena (wayCost)
    const isHomeLeg = (g.trip?.id.startsWith('h') && i === 0) || (i === legs.length - 1 && g.returnHome && g.route.length > 1);
    if (leg.seq > 0 && !isHomeLeg) {
      for (const o of b.ghosts.values()) {
        if (o.route.some((r) => r.seq === leg.seq)) legSpeed = Math.min(legSpeed, speedOf(walking(o)));
      }
    }
    for (const p of leg.points) {
      travelTicks += knownTravelDistance(leg.chart, way, at, p, mud) / legSpeed;
      at = p;
    }
  }
  if (g.trip?.build) travelTicks += BUILDINGS[g.trip.build.kind].seconds * TPS * g.trip.build.tiles.length;
  for (const s of g.queue) {
    if (s.kind === 'build' && s.site) travelTicks += BUILDINGS[s.site.kind].seconds * TPS * (s.tiles?.length ?? 1);
  }
  return Math.ceil(travelTicks * LATE_FACTOR) + LATE_EXTRA;
}

/** Joukkoa on etsitty koko sen reitiltä, eikä sitä ollut siellä. */
function loseGhost(w: World, g: Ghost): void {
  if (!g.missing) g.missingAt = w.tick;
  g.missing = true; g.lost = true; g.returnDueAt = 0;
  g.trip = null; g.queue = [];
  delete g.sought;
}

/**
 * Pitäisikö matkustajiaan hakevan kuljetuksen olla jo perillä. Jos hakijasta ei ole siihen mennessä kuultu, pelaajalle kerrotaan, ettei
 * matkustajia löytynyt. Heitä ei julisteta kuolleiksi: laiva on voinut viedä heidät perille yhteyden ulkopuolelle.
 */
function overdue(w: World, b: Belief, c: Ghost): boolean {
  if (c.live || comingTo(b, c).some((p) => p.late === undefined)) return false;
  const heard = heardOf(c);
  if (c.fetchBy?.heard !== heard) c.fetchBy = { heard, by: heard + Math.max(LATE_EXTRA, estimateReturnTicks(w, b, c)) };
  return w.tick >= c.fetchBy.by;
}

/** Merkitsee myöhässä olevat kotiin palaavat joukot kadonneiksi ja poistaa liian kauan kadoksissa olleet. */
function checkMissing(w: World, b: Belief): void {
  const expired: Ghost[] = [], unfound: Ghost[] = [], unsure: Ghost[] = [];
  for (const g of b.ghosts.values()) {
    if (g.live) { delete g.sought; continue; }
    if (g.sought !== undefined) {
      if (g.missing || g.seenAt > g.sought) delete g.sought;
      else if (carrierOf(b, g)?.lost) g.lost = true; // kuljetuksen viejä ei palannut: matkustajien kohtalo on yhtä auki kuin kuljetuksen
      else if (!withCarrier(w, b, g, g.sought)) unfound.push(g); // kuljetuksesta on kuultu, eikä joukko ole sen mukana
      else if (!g.lost && overdue(w, b, carrierOf(b, g)!)) { g.lost = true; unsure.push(g); }
    }
    if (g.raised && w.tick >= g.raised.until) { b.ghosts.delete(g.id); continue; } // aika loppui: se on varmasti hajonnut
    if (!g.missing && g.returnDueAt > 0 && w.tick >= g.returnDueAt) {
      g.missing = true;
      g.missingAt = w.tick;
      g.returnDueAt = 0;
    }
    if (g.missing && g.missingAt > 0 && w.tick - g.missingAt > MISSING_EXPIRE_TICKS) {
      expired.push(g);
    }
  }
  for (const g of unfound) loseGhost(w, g);
  for (const those of [unfound, unsure]) if (those.length > 0) say(w, b, { k: 'courierLostUnits', count: those.length }, 'bad', those[0]);
  for (const g of expired) {
    b.ghosts.delete(g.id);
    dropPending(b, g.id, () => true);
    if (g.kind !== 'commander') {
      say(w, b, { k: 'unitPresumedDead', kind: g.kind, machine: MACHINES.has(g.kind) }, 'bad', g);
    }
  }
}

/** Kertoo kerran jokaisesta lähetistä, joka ei ole palannut ajoissa. Ei erota kuollutta myöhästyneestä. */
function noticeLate(w: World, b: Belief): void {
  const late = b.expected.filter((e) => w.tick >= e.dueAt);
  if (late.length === 0) return;
  b.expected = b.expected.filter((e) => w.tick < e.dueAt);
  for (const e of late) {
    giveUpFerries(w, b, e.unitIds);
    for (const p of b.pending) if (p.order.seq === e.seq) p.late ??= w.tick;
    // Muuten kaukana kaatuneen armeijan ruoka jäisi varatuksi, jos lähetitkin kaatuvat samaan paikkaan.
    // Viestikyyhky on voitu ampua alas, joten sen katoaminen ei kerro joukoista mitään.
    if (!e.pigeon) for (const id of e.unitIds) { const g = b.ghosts.get(id); if (g && !g.live && g.seenAt <= e.sentAt) g.lost = true; }
    const known = e.unitIds.map((id) => b.ghosts.get(id)).find((g) => g !== undefined);
    say(w, b, { k: e.pigeon ? 'pigeonLate' : 'courierLate' }, 'bad', known ?? e.at);
  }
}

// ---- Lähetin kertomus ----

/** Viestinviejä on palannut: vasta nyt pelaaja saa tietää, mitä se näki. Se jää eloon vapaaksi komentajan luo. */
export function hearCourier(w: World, b: Belief, courier: Unit, c: Courier): void {
  if (courier.kind === 'pigeon') { hearPigeon(w, b, courier, c); return; }
  const seq = c.order.seq;
  const query = isQuery(c.order);
  const gSelf = b.ghosts.get(courier.id);
  if (gSelf) gSelf.busy = false;
  b.expected = b.expected.filter((e) => e.courierId !== courier.id);

  const reports = c.dropped.length > 0 ? [...c.reports, ...claimsOf(w, b, courier, c)] : c.reports;
  for (const r of reports) {
    let g = b.ghosts.get(r.unitId);
    dropPending(b, r.unitId, (o) => o.seq === seq);
    noteUnqueued(b, r.unitId, c.order);
    if (!g) {
      g = {
        id: r.unitId, kind: r.kind, x: r.x, y: r.y, px: r.x, py: r.y,
        hp: r.hp, state: r.state, stance: r.stance, hold: r.hold, returnHome: r.returnHome, repeat: r.repeat, autocast: r.autocast, burrowed: r.burrowed, shieldWall: r.shieldWall, landed: r.landed, trap: r.trap, trapAll: r.trapAll, fakeTree: r.fakeTree, aboard: r.aboard, cargo: r.cargo,
        oars: rowsOn(b.mapKind, r.kind), rowing: false,
        job: r.job, carrying: r.carrying, followId: r.followId,
        mana: r.mana, cloakUntil: r.cloakUntil, looks: r.looks,
        thrall: false, busy: false, live: false, seenAt: r.tick, missing: false, missingAt: 0, returnDueAt: 0,
        primary: false, lost: false, route: [...r.ahead], trip: r.trip, queue: r.queue, litX: -99, litY: -99, ...(r.duty ? { duty: r.duty } : {}), ...(r.loads ? { loads: r.loads } : {}),
      };
      b.ghosts.set(r.unitId, g);
    } else {
      if (g.live || r.tick < g.seenAt) continue;
      g.x = g.px = r.x; g.y = g.py = r.y;
      g.hp = r.hp; g.state = r.state; g.stance = r.stance; g.hold = r.hold; g.returnHome = r.returnHome; g.repeat = r.repeat; g.autocast = r.autocast; g.kind = r.kind; g.burrowed = r.burrowed; g.shieldWall = r.shieldWall; g.landed = r.landed; g.trap = r.trap; g.trapAll = r.trapAll; g.fakeTree = r.fakeTree; g.aboard = r.aboard; g.cargo = r.cargo; g.job = r.job; g.carrying = r.carrying; g.rowing = false;
      if (g.detour && r.cargo.length === 0 && !r.trip?.lift && !refetches([...c.order.steps, ...legsOf(w, b, g)])) delete g.detour;
      g.followId = r.followId;
      g.mana = r.mana; g.cloakUntil = r.cloakUntil; g.looks = r.looks;
      g.seenAt = r.tick; g.missing = false; g.missingAt = 0; g.lost = false;
      g.trip = r.trip; g.queue = r.queue; g.duty = r.duty; g.loads = r.loads;
      if (leavesShuttle(c.order, r.job)) g.served = 0;
      const later = g.route.filter((leg) => leg.seq > seq);
      g.route = [...r.ahead, ...later];
    }
    // Kuljetuksen lastissa nähty joukko on löytynyt, vaikka sen oma viejä ei tavannut sitä.
    for (const id of r.cargo) {
      const p = b.ghosts.get(id);
      if (!p || p.live || p.seenAt >= r.tick) continue;
      p.aboard = g.id; p.missing = false; p.missingAt = 0; p.lost = false;
      delete p.sought;
    }
    const returning = Boolean(g.trip?.id.startsWith('h')) || (g.returnHome && g.job !== 'gold' && g.job !== 'wood' && (g.route.length > 0 || g.trip !== null || g.queue.length > 0));
    g.returnDueAt = returning ? r.tick + estimateReturnTicks(w, b, g) : 0;
  }

  let lost = 0;
  let lostAt: Vec | undefined;
  for (const id of c.lost) {
    const g = b.ghosts.get(id), waited = b.pending.some((p) => p.order.seq === seq && p.unitIds.includes(id));
    dropPending(b, id, (o) => o.seq === seq);
    if (!g || g.live) continue;
    const adrift = !!carrierOf(b, g)?.lost;
    if (withCarrier(w, b, g, c.sentAt) || (adrift && g.sought !== undefined)) { // käsky tulee perille kuljetuksen mukana, tai kuljetuksen viejä kertoo, ettei sitä löytynyt
      g.route = g.route.filter((leg) => leg.seq !== seq);
      if (g.seenAt <= c.sentAt) g.sought = c.sentAt;
      if (adrift) { g.lost = true; lost++; lostAt ??= g; } // kuljetuksestakaan ei kuultu: joukkoja ei löytynyt, mutta niitä ei julisteta kuolleiksi
      continue;
    }
    if (g.seenAt > c.sentAt) {
      // Joukosta on kuultu muualta tämän lähdön jälkeen, joten se ei ole kadonnut. Käsky jäi silti viemättä: pelaaja saa tietää siitä,
      // ellei uudempi käsky ole jo korvannut sitä (supersedes), eikä joukon enää uskota noudattavan sitä.
      g.route = g.route.filter((leg) => leg.seq !== seq);
      if (waited) { lost++; lostAt ??= g; }
      continue;
    }
    // Kadonneen kuljetuksen matkustajat katoavat sen mukana.
    const riders = g.cargo.flatMap((r) => b.ghosts.get(r) ?? []).filter((r) => !r.live && !r.missing && r.aboard === g.id && r.seenAt <= c.sentAt && !c.lost.includes(r.id));
    for (const r of [g, ...riders]) { loseGhost(w, r); lost++; }
    lostAt ??= g;
  }

  const n = reports.length;
  const where = n > 0 ? reports[0] : undefined;
  if (n > 0 && !query) say(w, b, { k: 'courierDelivered', count: n }, 'good', where);
  for (const state of ['blocked', 'fighting', 'moving', 'idle'] as const) {
    const those = reports.filter((r) => r.before === state);
    if (those.length === 0 || (!query && (state === 'moving' || state === 'idle'))) continue;
    const left = query && state === 'moving' ? Math.round(Math.max(...those.map((r) => (r.trip ? distanceLeft(r) : 0)))) : 0;
    say(w, b, { k: 'courierReport', state, count: those.length, left }, state === 'blocked' || state === 'fighting' ? 'bad' : 'info', those[0]);
  }
  tellMissed(w, b, reports.filter((r) => r.missed).map((r) => ({ unitId: r.unitId, seq, at: r })));
  if (lost > 0) say(w, b, { k: 'courierLostUnits', count: lost }, 'bad', lostAt);
}

/**
 * Viestikyyhky on palannut: joukoista kuullaan vain, menikö käsky niille perille. Kertomuksista (Report) käytetään pelkkää joukon tunnusta.
 * Joukon uskotaan noudattavan käskyä, mutta se päätellään vain käskystä ja omistajan aiemmasta tiedosta (claims.ts). Haamun paikka, kunto, tila
 * ja näkemisaika pysyvät ennallaan, koska kyyhky ei kerro niistä.
 */
function hearPigeon(w: World, b: Belief, pigeon: Unit, c: Courier): void {
  const seq = c.order.seq, kindOf = (id: number): UnitKind[] => { const g = b.ghosts.get(id); return g ? [g.kind] : []; };
  const own = b.ghosts.get(pigeon.id);
  if (own) own.busy = false;
  b.expected = b.expected.filter((e) => e.courierId !== pigeon.id);
  const told = [...c.reports.map((r) => r.unitId), ...c.dropped.map((t) => t.id)];
  for (const id of told) {
    const g = b.ghosts.get(id);
    if (!g || g.live || g.seenAt > c.sentAt) continue;
    if (isCarrier(g.kind)) g.told = w.tick;
    const r = claimOf(w, b, pigeon, c, g);
    if (!r) continue;
    g.stance = r.stance; g.hold = r.hold; g.returnHome = r.returnHome; g.repeat = r.repeat;
    g.autocast = r.autocast; g.shieldWall = r.shieldWall; g.trap = r.trap; g.trapAll = r.trapAll; g.fakeTree = r.fakeTree;
    if (c.order.kind === 'stop' || c.order.steps.length > 0) {
      g.job = r.job; g.followId = r.followId; g.trip = r.trip; g.queue = r.queue; g.duty = r.duty;
      if (leavesShuttle(c.order, r.job)) g.served = 0;
      g.route = [...r.ahead, ...g.route.filter((leg) => leg.seq > seq)];
    }
  }
  for (const id of c.lost) { const g = b.ghosts.get(id); if (g && !g.live) g.route = g.route.filter((leg) => leg.seq !== seq); }
  const done = told.flatMap(kindOf), missed = c.lost.flatMap(kindOf);
  for (const id of [...told, ...c.lost]) dropPending(b, id, (o) => o.seq === seq);
  for (const id of told) noteUnqueued(b, id, c.order);
  if (done.length > 0 || missed.length > 0) say(w, b, { k: 'pigeonBack', done, missed }, missed.length > 0 ? 'bad' : 'good');
}

/** Luettu vihollisen käsky talteen. kind = kuka sitä kantoi. Palauttaa tunnuksen, jolla sen voi avata. */
function keepLetter(w: World, b: Belief, kind: UnitKind, at: Vec, letter: LetterView): number {
  const id = (b.readLetters.at(-1)?.id ?? 0) + 1;
  b.readLetters.push({ id, tick: w.tick, kind, at: vec(at), letter });
  if (b.readLetters.length > LETTERS_KEPT) b.readLetters.shift();
  return id;
}
/** Oma joukko poimi vihollisen viestikyyhkyn kirjeen. */
export function readLetter(w: World, b: Belief, at: Vec, letter: LetterView): void {
  const id = keepLetter(w, b, 'pigeon', at, letter);
  say(w, b, { k: 'letterFound', id, kinds: letter.unitKinds, action: letter.kind }, 'good', at);
}

/** Matkaa jäljellä siinä vaiheessa, jota joukko oli tekemässä. */
function distanceLeft(r: { x: number; y: number; ahead: RouteLeg[] }): number {
  let sum = 0;
  let from: Vec = r;
  for (const p of r.ahead[0]?.points ?? []) { sum += dist(from, p); from = p; }
  return sum;
}
