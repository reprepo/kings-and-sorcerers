// Selaimen ja palvelimen viestit. Yhteistä koodia: ei Nodea eikä DOMia.
// Selain lähettää vain JSON-tekstiä. Palvelin lähettää JSON-tekstiä ja tavuviestejä, joiden ensimmäinen tavu on FRAME-koodi.
import { BUILDINGS, RESEARCH, TRAINING, UPGRADES } from '../sim/data';
import {
  MAP_KINDS, MAX_MAP_SIZE, T,
  type AutoKind, type BuildingKind, type ClimatePace, type CommandSpec, type Faction, type ForgeResult, type Letter, type LetterView, type MapEdit, type MapKind, type MapSizeKey, type PlayerId, type ProdMode, type ProductKind, type QueueStep, type Unqueue,
  type RallyKind, type RallyPoint, type Season, type SpectatorMode, type SpectatorSettings, type SpellKind, type Stance, type Team, type TeamSpawnMode, type UnitKind, type Vec,
} from '../sim/types';

export const PROTOCOL_VERSION = 31; // 2: huoneen luoja aloittaa ottelun (begin). 3: karttatyyppi (Saaristo), laivat ja ilmajoukot. 4: suljetut paikat ja vapaat puolten koot. 5: pingit ja piirrokset omalle puolelle, lippulaivan maatykin osumat (HitView 'volley'). 6: käskyillä ei ole voimakkuutta, väärennetyn käskyn saajat (Letter.recipients, LetterView.recipients). 7: taistelutilaa ei ole, vaan fight koskee vain liikkumisvaihetta. 8: uudet joukot ja loitsut asetuksineen, lippulaivan nopean kanuunan kuulat. 9: kyyhky on käskyjen oletusviejä, kyyhkyt rakennuksen tiedoissa (BuildingView.pigeons). 10: manaajan automaattinosto ja työläisen automaattikorjaus (AutoKind raiseDead, repair), luurankoja enintään 5. 11: talli, ja velhon oppilas tulee alun scoutin mukana. 12: ruutikärryn ansa on puu (GameView.fakeTrees). 13: viisaiden torni ja sen kehitykset (GameView.research). 14: oman rakennuksen purku (CommandSpec dismantle). 15: luojan paluu: ottelu toistetaan kirjauksesta (MatchStatus.restoring), ja vieras odottaa poissa olevaa luojaa (sulkemiskoodi CLOSE.hostAway). 16: autolautan tehtävä omissa joukoissa (OwnView.duty). 17: autolautan ruuman kuormat omissa joukoissa (OwnView.loads) ja niiden menetys (LogMsg holdLost). 18: jousien, nuolten ja katapulttien kehitykset (UpgradeKind bows, arrows, siege). 19: tiedustelukone ja tiedustelulaiva (UnitKind scoutPlane, scoutShip). 20: kuninkaiden tila näkymässä (kings) ja ilmoitus vihollisen kuninkaan kaatumisesta. 21: käsky jonon edelle (CommandSpec first), rakennuksen poisto jonosta (unqueue) ja jonossa olevien rakennusten työläiset (PlannedBuildView.by). 22: kuorman vienti varastoon (käskylaji deliver). 23: rakennuksen ulkona näkyvät kehitykset (BuildingView.gear). 24: saman klikkauksen muut joukot lautan kutsussa (CommandSpec party). 25: oppilaan hallinnan raja kartan väärennyksessä (ThrallView.limit), eikä kartan väärennys maksa manaa. 27: oman väärennetyn rakennuksen alla ollut maasto avatussa piirroksessa (BuildingMark.under). 28: kuljetuksen saatavuus lautaksi omissa joukoissa (OwnView.lift). 29: käskyn viejästä ei ole kuulunut ajoissa (OwnView.overdue). 30: lauttamatkat reiteissä (RouteView.sea). 31: jonosta väliin jäänyt kohta lokissa (LogMsg orderMissed).
export const WS_PATH = '/ws';

export const LIMITS = {
  message: 128 * 1024,   // tavua
  perSecond: 60,
  name: 20, seed: 40, chat: 200,
  // Pitkä muuri portteineen ja pitkä Shift-jono mahtuvat yhteen käskyyn. Koko viestin raja (message) pitää käskyn silti pienenä.
  units: 400, points: 1000, steps: 400, edits: 2000,
  // Muurin ruutuja ja miinoja voi olla paljon, muissa vaiheissa on yksi paikka. Jokainen paikka haetaan kartalta, joten palvelin rajaa
  // myös vaiheiden määrää: work kerralla ja workPerSecond jatkuvasti (hub.ts, orderWork).
  places: 20, work: 500, workPerSecond: 100,
  pingText: 60, strokePoints: 64, // pingin teksti ja yhden piirrosviestin pisteet
} as const;
/** Sulkemisen syyt, joiden jälkeen selain ei yritä uudestaan. */
/** Näin kauan vieraat odottavat poissa olevaa luojaa, ja näin tuoreeseen tallennettuun otteluun luoja voi palata. */
export const HOST_RETURN_MS = 180_000;
/** hostAway = huoneen luoja on poissa, mutta voi palata: kannattaa yrittää uudestaan (sama kuin välittäjän RELAY_CLOSE.absent). */
export const CLOSE = { replaced: 4001, flood: 4002, hostAway: 4010 } as const;
/** Tavuviestin laji. full = näkymä alusta, delta = muutos edelliseen, sketch = { unitId, chart }. */
export const FRAME = { full: 1, delta: 2, sketch: 3, reveal: 4 } as const;

// ---- Huone ----
export const SPEED_VALUES = [0.5, 1, 1.5, 2] as const;
export const MAP_SIZE_KEYS: readonly MapSizeKey[] = ['small', 'medium', 'large', 'huge', 'massive'];
export const TEAM_SPAWN_MODES: readonly TeamSpawnMode[] = ['sides', 'random'];
export const SPECTATOR_MODES: readonly SpectatorMode[] = ['omniscient', 'own', 'follow'];
export const SEASON_KEYS: readonly Season[] = ['summer', 'autumn', 'winter', 'spring'];
export const CLIMATE_PACES: readonly ClimatePace[] = ['short', 'normal', 'long'];
export type AiLevel = 'easy' | 'normal' | 'hard';
/**
 * duel = 1 vs. 1, teams = kaksi puolta (alussa 2 vs. 2, luoja voi lisätä ja sulkea paikkoja), ffa = kaikki kaikkia vastaan (enintään 6).
 * LAYOUTS on huoneen alkuasetelma: luku on paikan puoli.
 */
export type Mode = 'duel' | 'teams' | 'ffa';
export const LAYOUTS: Record<Mode, readonly Team[]> = { duel: [0, 1], teams: [0, 0, 1, 1], ffa: [0, 1, 2, 3, 4, 5] };
/** Pelaajia ottelussa enintään, ja paikkoja yhdellä puolella enintään (joukkueottelussa). */
export const MAX_SEATS = 6;
export const MAX_SIDE_SEATS = 5;

export interface SeatView {
  team: Team; kind: 'open' | 'closed' | 'human' | 'ai'; // closed = luoja sulki paikan: siihen ei voi liittyä, ja se jää ottelusta pois
  name: string; faction: Faction; level: AiLevel | null; // level vain tekoälyllä
  ready: boolean; connected: boolean; host: boolean;
}
export interface RoomView {
  code: string;
  phase: 'lobby' | 'match' | 'over'; // over = ottelu päättyi, ja uusi alkaa, kun kaikki ovat taas valmiita
  mode: Mode; modes: Mode[]; ai: boolean; // mitä palvelin osaa
  speed: number;
  mapKind?: MapKind;       // puuttuu = 'classic'. Saaristossa koko on aina vähintään suuri
  mapSize: MapSizeKey;
  teamSpawn: TeamSpawnMode;
  seasons: boolean;
  dayNight: boolean;
  startSeason?: Season;
  startNight?: boolean;
  climatePace?: ClimatePace;
  spectator?: SpectatorSettings; // FFA-katsojatilan sallitut tilat
  seats: SeatView[];       // paikka listassa on pelaajan numero
  you: number;
  customSeed: boolean;     // luoja kirjoitti kartan seedin itse
  seed: string | null;     // vain luojalle, ja vain, jos hän kirjoitti sen itse
}

// ---- Ottelu ----
export interface StartPlayer { seat: number; name: string; faction: Faction; color: number }
export interface MatchStatus {
  paused: { by: number; othersMayResumeIn: number } | null; // millisekunteja
  waiting: { seat: number; left: number }[];                // katkenneet yhteydet ja odotusaika millisekunteina
  pausesLeft: number;                                       // omat jäljellä olevat tauot
  restoring?: number;                                       // luoja palasi, ja ottelua toistetaan kirjauksesta: edistyminen 0..1
}
export type EndReason = 'king' | 'resign' | 'timeout' | 'error';
export interface MatchEnd {
  result: 'won' | 'lost' | null; // null = palvelimen virhe keskeytti ottelun
  reason: EndReason;
  by: number | null;  // luovuttanut tai kadonnut pelaaja
  winner?: number | null; // FFA-voittajan paikka ottelussa
  seed: string;
}
export interface EliminatedNotice {
  reason: EndReason;
  by: number | null;
  allowed: SpectatorSettings;
}

export type GameMessage =
  | { t: 'cmd'; spec: CommandSpec }
  | { t: 'train'; buildingId: number; kind: ProductKind; count?: number }
  | { t: 'cancelTrain'; buildingId: number; index: number }
  | { t: 'cancelTrainKind'; buildingId: number; kind: ProductKind; count?: number }
  | { t: 'prodMode'; buildingId: number; mode: ProdMode }
  | { t: 'quota'; buildingId: number; kind: UnitKind; target: number }
  | { t: 'cancelBuild'; buildingId: number }
  | { t: 'rally'; buildingId: number; rally: RallyPoint | null }
  | { t: 'repeat'; buildingId: number; on: boolean }
  | { t: 'towerAim'; buildingId: number; at: Vec | null }
  | { t: 'release'; unitId: number }
  | { t: 'donate'; what: 'gold' | 'wood'; to?: PlayerId } // to = vastaanottaja, puuttuu = ensimmäinen liittolainen
  | { t: 'openSketch'; unitId: number }
  | { t: 'forgeSketch'; unitId: number; edits: MapEdit[] }
  | { t: 'openLetter'; unitId: number }
  | { t: 'forgeLetter'; unitId: number; letter: Letter };

export type LobbyMessage =
  | { t: 'create'; name: string; faction: Faction; players?: number; mapKind?: MapKind; mapSize?: MapSizeKey; seasons?: boolean; dayNight?: boolean; startSeason?: Season; startNight?: boolean; climatePace?: ClimatePace }
  | { t: 'join'; code: string; name: string; faction: Faction }
  | { t: 'rejoin'; token: string }
  | { t: 'leave' }
  | { t: 'name'; name: string }
  | { t: 'faction'; faction: Faction }
  | { t: 'ready'; ready: boolean }
  | { t: 'seat'; seat: number }                    // siirry tyhjälle paikalle
  // Vain huoneen luoja:
  | { t: 'begin' }                                 // aloita ottelu, kun muut ovat valmiita
  | { t: 'setSeat'; seat: number; use: 'open' | 'ai' | 'closed'; level: AiLevel; faction: Faction }
  | { t: 'addSeat'; team: Team }                   // joukkueottelussa uusi vapaa paikka puolelle
  | { t: 'mode'; mode: Mode }
  | { t: 'speed'; speed: number }
  | { t: 'mapKind'; mapKind: MapKind }               // Saaristo vaihtaa pienen ja keskikokoisen kartan suureksi
  | { t: 'mapSize'; mapSize: MapSizeKey }            // Saaristossa vähintään suuri
  | { t: 'teamSpawn'; teamSpawn: TeamSpawnMode }
  | { t: 'seasons'; seasons: boolean }
  | { t: 'dayNight'; dayNight: boolean }
  | { t: 'startSeason'; startSeason: Season }
  | { t: 'startNight'; startNight: boolean }
  | { t: 'climatePace'; climatePace: ClimatePace }
  | { t: 'spectator'; spectator: SpectatorSettings }
  | { t: 'seed'; seed: string };                   // tyhjä = arvotaan

/** Pingi tai piirros omalle puolelle. Ei kuulu simulaatioon: palvelin välittää sen kuten chatin, mutta vain samalle puolelle. */
export type MarkMessage =
  | { t: 'teamPing'; at: Vec; text?: string }
  | { t: 'teamDraw'; points: Vec[] };
/** Sama perillä: seat = lähettäjän paikka ottelussa, color = hänen tunnusvärinsä ottelussa (PLAYER_COLORS). */
export type TeamMark = MarkMessage & { seat: number; name: string; color: number };

export type ClientMessage = LobbyMessage | GameMessage | MarkMessage
  | { t: 'pause' } | { t: 'resume' } | { t: 'resign' }
  | { t: 'spectate'; mode: SpectatorMode; target?: number }
  | { t: 'chat'; text: string }
  | { t: 'pong' };

export type ErrorCode = 'badMessage' | 'noRoom' | 'full' | 'started' | 'gone' | 'tooMany' | 'slow' | 'notAllowed' | 'failed';
export type ServerMessage =
  | { t: 'hello'; version: number }
  | { t: 'joined'; token: string }
  | { t: 'room'; room: RoomView }
  | { t: 'left' }
  | { t: 'error'; code: ErrorCode; text: string }
  | { t: 'start'; match: number; seat: number; speed: number; players?: StartPlayer[]; spectator?: SpectatorSettings }
  | { t: 'status'; status: MatchStatus }
  | { t: 'chat'; seat: number; name: string; text: string }
  | TeamMark
  | { t: 'letter'; unitId: number; letter: LetterView | null }
  | { t: 'forged'; unitId: number; what: 'sketch' | 'letter'; result: ForgeResult }
  | { t: 'eliminated'; reason: EndReason; by: number | null; allowed: SpectatorSettings }
  | { t: 'over'; end: MatchEnd }
  | { t: 'ping' };

// ---- Tarkistus ----
// Jokainen lukija palauttaa puhtaan arvon, jossa on vain tunnetut kentät, tai heittää Bad-virheen.

class Bad extends Error {}
type Raw = Record<string, unknown>;
type Read<V> = (v: unknown) => V;

const bad = (): never => { throw new Bad(); };
const record: Read<Raw> = (v) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Raw : bad());
const bool: Read<boolean> = (v) => (typeof v === 'boolean' ? v : bad());
const int = (min: number, max: number): Read<number> => (v) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? v as number : bad());
const oneOf = <V extends string | number>(...all: readonly V[]): Read<V> => (v) => (all.includes(v as V) ? v as V : bad());
const list = <V>(read: Read<V>, max: number): Read<V[]> => (v) => (Array.isArray(v) && v.length <= max ? Array.from(v, read) : bad());
const text = (max: number): Read<string> => (v) => (typeof v === 'string' && v.length <= max ? v : bad());

const id = int(0, 2 ** 40);
/** Kartan ulkopuolinen piste kelpaa vähän matkaa, koska säännöt siirtävät sen reunalle. */
const coordinate: Read<number> = (v) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 10 * MAX_MAP_SIZE ? v : bad());
const inside: Read<number> = (v) => (typeof v === 'number' && v >= 0 && v < MAX_MAP_SIZE ? v : bad());
const point: Read<Vec> = (v) => { const o = record(v); return { x: coordinate(o.x), y: coordinate(o.y) }; };
/** Pingin ja piirroksen piste on aina suurimmankin kartan sisällä. Palvelin tarkistaa vielä ottelun oman kartan koon. */
const markCoordinate: Read<number> = (v) => (typeof v === 'number' && v >= 0 && v <= MAX_MAP_SIZE ? v : bad());
const markPoint: Read<Vec> = (v) => { const o = record(v); return { x: markCoordinate(o.x), y: markCoordinate(o.y) }; };

const named = <V extends string>(table: Record<V, unknown>): Read<V> => (v) => (typeof v === 'string' && Object.hasOwn(table, v) ? v as V : bad());
const UNITS: Record<UnitKind, true> = {
  commander: true, minicommander: true, worker: true, scout: true, messenger: true, sorcerer: true, decoy: true, swordsman: true, spearman: true,
  archer: true, cavalry: true, catapult: true, giant: true, flyingWagon: true, spy: true, mole: true, fighter: true, bomber: true, airTransport: true,
  transportShip: true, fighterShip: true, antiAirShip: true, battleship: true, flagship: true, fireShip: true, submarine: true, scoutPlane: true, scoutShip: true,
  shieldBearer: true, centaur: true, powderCart: true, minelayer: true, pigeon: true, griffinRider: true, weatherMage: true, necromancer: true, apprentice: true,
  skeleton: true, skeletonArcher: true, skeletonRider: true,
};
const SPELL_NAMES: Record<SpellKind, true> = { mindControl: true, cloak: true, heal: true, fireball: true, iceBridge: true, fog: true, mud: true, headwind: true, lightning: true, raiseDead: true, corpseBlast: true, deadMemory: true };
const unitKind = named<UnitKind>(UNITS);
const building = named<BuildingKind>(BUILDINGS);
const product = named<ProductKind>({ ...TRAINING, ...UPGRADES, ...RESEARCH, cannonTower: true, rocketTower: true, fortress: true, castle: true });
const spell = named<SpellKind>(SPELL_NAMES);
const trainCount = int(1, 99);
const faction = oneOf<Faction>('brute', 'noble');
const stance = oneOf<Stance>('fireAtWill', 'whenAttacked', 'dontAttack');
const level = oneOf<AiLevel>('easy', 'normal', 'hard');
const mapSizeKey = oneOf<MapSizeKey>(...MAP_SIZE_KEYS);
const mapKindKey = oneOf<MapKind>(...MAP_KINDS);
const teamSpawnMode = oneOf<TeamSpawnMode>(...TEAM_SPAWN_MODES);
const seasonKey = oneOf<Season>(...SEASON_KEYS);
const climatePaceKey = oneOf<ClimatePace>(...CLIMATE_PACES);
const spectatorMode = oneOf<SpectatorMode>(...SPECTATOR_MODES);
const spectatorSettings: Read<SpectatorSettings> = (v) => {
  const o = record(v);
  return { omniscient: bool(o.omniscient), own: bool(o.own), follow: bool(o.follow) };
};
const seat = int(0, 5);

/** Vapaaehtoiset kentät: puuttuva jää pois eikä muutu undefined-arvoksi. */
function optional<V extends object>(o: Raw, reads: { [K in keyof V]?: Read<V[K]> }): Partial<V> {
  const out: Partial<V> = {};
  for (const k of Object.keys(reads) as (keyof V & string)[]) if (o[k] !== undefined) out[k] = reads[k]!(o[k]);
  return out;
}

const areaRadius: Read<number> = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_MAP_SIZE ? v : bad());
const resourceKind = oneOf<'gold' | 'wood'>('gold', 'wood');
const autocast: Read<NonNullable<CommandSpec['autocast']>> = (v) => {
  const o = record(v);
  return { spell: oneOf<AutoKind>('mindControl', 'heal', 'raiseDead', 'repair')(o.spell), on: bool(o.on) };
};
const places = (kind: unknown): Read<Vec[]> => list(point, kind === 'build' || kind === 'mine' ? LIMITS.points : LIMITS.places);
const STEP_KINDS: readonly QueueStep['kind'][] = ['move', 'attack', 'gather', 'deliver', 'build', 'assist', 'repair', 'dismantle', 'cast', 'follow', 'board', 'unload', 'promote', 'mine'];
const queueStep: Read<QueueStep> = (v) => {
  const o = record(v);
  return {
    kind: oneOf(...STEP_KINDS)(o.kind),
    points: places(o.kind)(o.points),
    ...optional<QueueStep>(o, { fight: bool, patrol: bool, ground: bool, own: bool, building, buildingId: id, targetId: id, spell, line: list(point, LIMITS.points), areaRadius, resource: resourceKind }),
  };
};
const unqueue: Read<Unqueue> = (v) => {
  const o = record(v), tile = int(0, MAX_MAP_SIZE - 1);
  return { building: building(o.building), x: tile(o.x), y: tile(o.y) };
};
const commandSpec: Read<CommandSpec> = (v) => {
  const o = record(v);
  return {
    unitIds: list(id, LIMITS.units)(o.unitIds),
    kind: oneOf<CommandSpec['kind']>(...STEP_KINDS, 'stop', 'none')(o.kind),
    points: places(o.kind)(o.points),
    ...optional<CommandSpec>(o, {
      stance, hold: bool, fight: bool, patrol: bool, ground: bool, own: bool, returnHome: bool, repeat: bool, burrow: bool, autocast, shieldWall: bool, land: bool, pigeon: bool, ferry: bool, party: list(id, LIMITS.units), trap: bool, trapAll: bool, building, buildingId: id, spell, looks: unitKind,
      then: list(queueStep, LIMITS.steps), append: bool, first: bool, unqueue, targetId: id, line: list(point, LIMITS.points), areaRadius, resource: resourceKind,
    }),
  };
};
const mapEdit: Read<MapEdit> = (v) => {
  const o = record(v);
  switch (o.type) {
    case 'terrain': return {
      type: 'terrain', tile: int(0, MAX_MAP_SIZE * MAX_MAP_SIZE - 1)(o.tile), value: oneOf<number>(T.GRASS, T.FOREST, T.MOUNTAIN, T.WATER, T.BRIDGE, T.UNKNOWN)(o.value),
    };
    case 'addMark': return { type: 'addMark', kind: unitKind(o.kind), x: inside(o.x), y: inside(o.y) };
    case 'addBuilding': return { type: 'addBuilding', kind: building(o.kind), x: inside(o.x), y: inside(o.y) };
    case 'removeMark': return { type: 'removeMark', id: id(o.id) };
    case 'removeBuilding': return { type: 'removeBuilding', id: id(o.id) };
    case 'addMine': return { type: 'addMine', x: inside(o.x), y: inside(o.y) };
    case 'removeMine': return { type: 'removeMine', id: id(o.id) };
  }
  return bad();
};
const rallyKind = oneOf<RallyKind>('move', 'attack', 'fight', 'gather', 'assist', 'repair', 'follow');
const rallyPoint: Read<RallyPoint> = (v) => {
  const o = record(v);
  return {
    kind: rallyKind(o.kind),
    at: point(o.at),
    ...optional<RallyPoint>(o, {
      resource: oneOf<'gold' | 'wood'>('gold', 'wood'),
      buildingId: id,
      targetId: id,
    }),
  };
};
/** Saajat: ainakin yksi, eikä ketään kahdesti. */
const recipients: Read<number[]> = (v) => {
  const ids = list(id, LIMITS.units)(v);
  return ids.length > 0 && new Set(ids).size === ids.length ? ids : bad();
};
const letter: Read<Letter> = (v) => {
  const o = record(v);
  return {
    kind: oneOf<Letter['kind']>('move', 'attack', 'stop')(o.kind), at: o.at === null ? null : point(o.at),
    ...optional<Letter>(o, { stance, recipients }),
  };
};

/** Pelaajan kirjoittama teksti ilman ohjausmerkkejä ja turhia välejä. */
export const cleanText = (s: string, max: number): string => s.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, max).trim();
export const cleanName = (s: string): string => cleanText(s, LIMITS.name) || 'Pelaaja';
export const cleanCode = (s: string): string => s.toUpperCase().replace(/[^A-Z]/g, '');
const name: Read<string> = (v) => cleanName(text(4 * LIMITS.name)(v));

function readMark(o: Raw): MarkMessage {
  if (o.t === 'teamDraw') {
    const points = list(markPoint, LIMITS.strokePoints)(o.points);
    return points.length >= 2 ? { t: 'teamDraw', points } : bad();
  }
  const words = o.text === undefined ? '' : cleanText(text(4 * LIMITS.pingText)(o.text), LIMITS.pingText);
  return { t: 'teamPing', at: markPoint(o.at), ...(words ? { text: words } : {}) };
}

function read(o: Raw): ClientMessage {
  switch (o.t) {
    case 'create': return {
      t: 'create', name: name(o.name), faction: faction(o.faction),
      ...optional<{ players?: number; mapKind?: MapKind; mapSize?: MapSizeKey; seasons?: boolean; dayNight?: boolean; startSeason?: Season; startNight?: boolean; climatePace?: ClimatePace }>(
        o, { players: int(2, MAX_SEATS), mapKind: mapKindKey, mapSize: mapSizeKey, seasons: bool, dayNight: bool, startSeason: seasonKey, startNight: bool, climatePace: climatePaceKey },
      ),
    };
    case 'join': return { t: 'join', code: cleanCode(text(20)(o.code)), name: name(o.name), faction: faction(o.faction) };
    case 'rejoin': return { t: 'rejoin', token: text(64)(o.token) };
    case 'name': return { t: 'name', name: name(o.name) };
    case 'faction': return { t: 'faction', faction: faction(o.faction) };
    case 'ready': return { t: 'ready', ready: bool(o.ready) };
    case 'seat': return { t: 'seat', seat: seat(o.seat) };
    case 'setSeat': return { t: 'setSeat', seat: seat(o.seat), use: oneOf<'open' | 'ai' | 'closed'>('open', 'ai', 'closed')(o.use), level: level(o.level), faction: faction(o.faction) };
    case 'addSeat': return { t: 'addSeat', team: oneOf<Team>(0, 1)(o.team) };
    case 'mode': return { t: 'mode', mode: oneOf<Mode>('duel', 'teams', 'ffa')(o.mode) };
    case 'speed': return { t: 'speed', speed: oneOf<number>(...SPEED_VALUES)(o.speed) };
    case 'mapKind': return { t: 'mapKind', mapKind: mapKindKey(o.mapKind) };
    case 'mapSize': return { t: 'mapSize', mapSize: mapSizeKey(o.mapSize) };
    case 'teamSpawn': return { t: 'teamSpawn', teamSpawn: teamSpawnMode(o.teamSpawn) };
    case 'seasons': return { t: 'seasons', seasons: bool(o.seasons) };
    case 'dayNight': return { t: 'dayNight', dayNight: bool(o.dayNight) };
    case 'startSeason': return { t: 'startSeason', startSeason: seasonKey(o.startSeason) };
    case 'startNight': return { t: 'startNight', startNight: bool(o.startNight) };
    case 'climatePace': return { t: 'climatePace', climatePace: climatePaceKey(o.climatePace) };
    case 'spectator': return { t: 'spectator', spectator: spectatorSettings(o.spectator) };
    case 'spectate': return { t: 'spectate', mode: spectatorMode(o.mode), ...optional<{ target?: number }>(o, { target: seat }) };
    case 'seed': return { t: 'seed', seed: cleanText(text(4 * LIMITS.seed)(o.seed), LIMITS.seed) };
    case 'leave': case 'begin': case 'pause': case 'resume': case 'resign': case 'pong': return { t: o.t };
    case 'chat': return { t: 'chat', text: cleanText(text(4 * LIMITS.chat)(o.text), LIMITS.chat) };
    case 'teamPing': case 'teamDraw': return readMark(o);
    case 'cmd': return { t: 'cmd', spec: commandSpec(o.spec) };
    case 'train': return { t: 'train', buildingId: id(o.buildingId), kind: product(o.kind), ...optional<{ count?: number }>(o, { count: trainCount }) };
    case 'cancelTrain': return { t: 'cancelTrain', buildingId: id(o.buildingId), index: int(0, 100)(o.index) };
    case 'cancelTrainKind': return { t: 'cancelTrainKind', buildingId: id(o.buildingId), kind: product(o.kind), ...optional<{ count?: number }>(o, { count: trainCount }) };
    case 'prodMode': return { t: 'prodMode', buildingId: id(o.buildingId), mode: oneOf<ProdMode>('queue', 'quota')(o.mode) };
    case 'quota': return { t: 'quota', buildingId: id(o.buildingId), kind: unitKind(o.kind), target: int(0, 99)(o.target) };
    case 'cancelBuild': return { t: 'cancelBuild', buildingId: id(o.buildingId) };
    case 'rally': return { t: 'rally', buildingId: id(o.buildingId), rally: o.rally === null ? null : rallyPoint(o.rally) };
    case 'repeat': return { t: 'repeat', buildingId: id(o.buildingId), on: bool(o.on) };
    case 'towerAim': return { t: 'towerAim', buildingId: id(o.buildingId), at: o.at === null ? null : point(o.at) };
    case 'release': case 'openSketch': case 'openLetter': return { t: o.t, unitId: id(o.unitId) };
    case 'donate': return { t: 'donate', what: oneOf<'gold' | 'wood'>('gold', 'wood')(o.what), ...optional<{ to?: PlayerId }>(o, { to: seat as Read<PlayerId> }) };
    case 'forgeSketch': return { t: 'forgeSketch', unitId: id(o.unitId), edits: list(mapEdit, LIMITS.edits)(o.edits) };
    case 'forgeLetter': return { t: 'forgeLetter', unitId: id(o.unitId), letter: letter(o.letter) };
  }
  return bad();
}

/** Selaimen viesti tarkistettuna, tai null, jos muoto on väärä. */
export function parseClientMessage(raw: string): ClientMessage | null {
  if (raw.length > LIMITS.message) return null;
  try {
    return read(record(JSON.parse(raw)));
  } catch (e) {
    if (e instanceof Bad || e instanceof SyntaxError) return null;
    throw e;
  }
}

const SERVER_TYPES: Record<ServerMessage['t'], true> = {
  hello: true, joined: true, room: true, left: true, error: true, start: true, status: true, chat: true, teamPing: true, teamDraw: true, letter: true, forged: true, eliminated: true, over: true, ping: true,
};
/** Oman palvelimen viesti. Sisältöön luotetaan, mutta tuntematon laji ohitetaan. Merkit tarkistetaan, koska ne ovat toisen pelaajan tekemiä. */
export function parseServerMessage(raw: string): ServerMessage | null {
  try {
    const o = JSON.parse(raw) as { t?: unknown } | null;
    if (typeof o?.t !== 'string' || !Object.hasOwn(SERVER_TYPES, o.t)) return null;
    if (o.t === 'teamPing' || o.t === 'teamDraw') {
      const m = o as Raw;
      return { ...readMark(m), seat: seat(m.seat), name: name(m.name), color: seat(m.color) };
    }
    return o as ServerMessage;
  } catch {
    return null;
  }
}
