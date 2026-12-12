// Yhteiset tyypit ja vakiot. Tämä tiedosto on pelin osien välinen sopimus:
// piirto (src/render) ja käyttöliittymä (src/ui) saavat tuoda src/sim-kansiosta
// vain tämän tiedoston, luvut tiedostosta data.ts ja julkisen rajapinnan game.ts.

export const TPS = 20;            // pelin askelia sekunnissa
export const MAP_SIZE = 96;       // kartan sivu ruutuina
export const COMMAND_RADIUS = 11; // tätä lähempänä komentajaa käsky menee perille heti
export const BASE_RADIUS = 5;     // tätä lähempänä tukikohtaa scout luovuttaa piirroksensa
export const ATTACK_AREA_RADIUS = 6;
export const MARK_FADE_TICKS = 5 * 60 * TPS; // vihollismerkintä on haalein tämän ikäisenä

// ---- Maasto ----
export const T = {
  GRASS: 0, FOREST: 1, MOUNTAIN: 2, WATER: 3, BRIDGE: 4, VILLAGE: 5, KEEP: 6,   // ei enää käytössä, vihollisen linna on tavallinen rakennus
  BUILDING: 7, // rakennus tai sen työmaa, piirretään GameView.buildings-, enemyBuildings- tai Chart.buildings-tiedoista
  MINE: 8,     // kultakaivos, aina 2×2 ruutua
  GATE: 9,     // portti: omistajan joukot kulkevat läpi, muut eivät
  UNKNOWN: 255,
} as const;
/** Voiko ruudussa kulkea. UNKNOWN ei ole kuljettava: kutsuja päättää, miten tuntematonta kohdellaan. */
export const passable = (t: number): boolean => t === T.GRASS || t === T.BRIDGE;
export const idx = (x: number, y: number): number => y * MAP_SIZE + x;
export const inMap = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;

/** Paikka ruutuina. Ruudun (x, y) keskipiste on (x + 0.5, y + 0.5). */
export interface Vec { x: number; y: number }

// ---- Yksiköt ----
export type Team = 0 | 1; // 0 = pelaaja, 1 = vihollinen
/** commander = kuningas (tai vihollisen kuningas) */
export type Faction = 'brute' | 'noble';
export type UnitKind = 'commander' | 'minicommander' | 'worker' | 'scout' | 'messenger'
  | 'swordsman' | 'spearman' | 'archer' | 'cavalry' | 'catapult'
  | 'giant' | 'flyingWagon'  // vain Brute
  | 'spy' | 'mole';          // vain Noble
export type TrainableKind = Exclude<UnitKind, 'commander' | 'messenger'>;
export type UpgradeKind = 'weapons' | 'armor';
/** Kaikki, mitä rakennuksen jonoon voi laittaa. cannonTower päivittää archer towerin. */
export type ProductKind = TrainableKind | UpgradeKind | 'cannonTower';
export type Stance = 'fireAtWill' | 'whenAttacked' | 'dontAttack';
/** 1 = normaali, 2 = voimakas (ohittaa käytöstilan), 3 = ehdoton (ohittaa myös fightin) */
export type Strength = 1 | 2 | 3;
export type BuildingKind = 'main' | 'barracks' | 'farm' | 'lumberMill' | 'blacksmith' | 'workshop'
  | 'scoutTower' | 'archerTower' | 'cannonTower' | 'wall' | 'gate';
export type Job = 'gold' | 'wood' | 'build';
export type UnitState = 'idle' | 'moving' | 'fighting' | 'blocked';

// ---- Kartta, jonka joku uskoo todeksi ----
export interface Mark { id: number; kind: UnitKind; x: number; y: number; tick: number }
/** Vihollisen rakennus sellaisena kuin scout sen piirsi. */
export interface BuildingMark { id: number; kind: BuildingKind; x: number; y: number; size: number; tick: number }
export interface Chart {
  terrain: Uint8Array;      // T-koodit, UNKNOWN = piirtämätön
  seenAt: Int32Array;       // askel, jolloin ruutu nähtiin, -1 = ei koskaan
  marks: Map<number, Mark>; // vihollismerkinnät yksikön id:n mukaan
  buildings: Map<number, BuildingMark>; // vihollisen rakennukset, eivät haalistu
}

// ---- Käsky, jonka pelaaja antaa ----
export interface CommandSpec {
  unitIds: number[];
  /** move = mene, attack = hyökkää alueelle, stop = seis, none = pelkkä asetusten muutos tai tilannekysely,
   *  gather = hae kultaa tai puuta, build = aloita uusi rakennus, assist = auta keskeneräisen rakentamisessa.
   *  gather koskee vain työläisiä, build ja assist työläisiä ja kuningasta. Muut yksiköt jätetään pois. */
  kind: 'move' | 'attack' | 'stop' | 'none' | 'gather' | 'build' | 'assist';
  /** Reittipisteet järjestyksessä, viimeinen on määränpää. Tyhjä, kun kind on stop, none tai assist.
   *  gather: yksi piste kaivoksessa tai metsäruudussa. build: rakennuksen vasen yläruutu kokonaislukuina;
   *  muurille ja portille voi antaa monta ruutua, jotka rakennetaan järjestyksessä. */
  points: Vec[];
  strength: Strength;
  stance?: Stance;    // jos annettu, vaihtaa käytöstilan
  fight?: boolean;    // jos annettu, kytkee fightin päälle tai pois
  returnHome?: boolean; // jos annettu, kytkee "Palaa kotiin, kun valmis" -asetuksen
  burrow?: boolean;     // jos annettu, M.O.L.E kaivautuu maan alle (true) tai nousee pintaan (false)
  building?: BuildingKind; // build
  buildingId?: number;     // assist
  /** Vaiheet, jotka tehdään tämän käskyn jälkeen järjestyksessä. Koko lista kulkee saman lähetin mukana. */
  then?: QueueStep[];
  /** true (Shift pohjassa) = käsky ja sen then-vaiheet lisätään joukon nykyisten käskyjen perään eivätkä korvaa niitä. */
  append?: boolean;
  targetId?: number;  // attack: ensisijainen kohde (yksikkö tai rakennus), jos se on näkyvissä perillä
}

/** Jonon vaihe: käsky, joka alkaa, kun edellinen on valmis. Kentät kuten CommandSpecissä. */
export type QueueStep = Pick<CommandSpec, 'points' | 'strength' | 'fight' | 'building' | 'buildingId' | 'targetId'>
  & { kind: 'move' | 'attack' | 'gather' | 'build' | 'assist' };

// ---- Näkymä: kaikki, mitä pelaajalle saa näyttää ----
/** Oma yksikkö sellaisena kuin pelaaja sen tietää. Jos live on false, paikka on viimeisin tiedetty. */
export interface OwnView {
  id: number; kind: UnitKind;
  x: number; y: number;   // paikka nyt
  px: number; py: number; // paikka edellisellä askeleella (sulavaa liikettä varten)
  hp: number; maxHp: number;
  state: UnitState; stance: Stance; fight: boolean; returnHome: boolean;
  job: Job | null;                 // työläisen nykyinen työ
  carrying: 'gold' | 'wood' | null;
  queue: { kind: QueueStep['kind']; at: Vec; fight?: boolean; building?: BuildingKind }[]; // pelaajan tietämät vaiheet nykyisen käskyn jälkeen
  burrowed: boolean;      // M.O.L.E maan alla
  live: boolean;          // näkyy reaaliajassa ja tottelee heti
  seenAt: number;         // askel, jolta tieto on
  missing: boolean;       // lähetti ei löytänyt joukkoa
  awaiting: boolean;      // käsky on matkalla, eikä vahvistusta ole tullut
}
/** Vihollinen, joka näkyy juuri nyt. */
export interface EnemyView {
  id: number; kind: UnitKind; x: number; y: number; px: number; py: number;
  hp: number; maxHp: number; state: UnitState;
}
/** Vihollisen rakennus, joka näkyy juuri nyt. */
export interface EnemyBuildingView { id: number; kind: BuildingKind; x: number; y: number; size: number; hp: number; maxHp: number; progress: number }
/** Maan alla kulkevan M.O.L.E:n jättämä kohouma. Oma näkyy aina, vihollisen vain näkökentässä. */
export interface TrailView { x: number; y: number; tick: number; team: Team }
/** Oma rakennus. Omat rakennukset näkyvät aina reaaliajassa. */
export interface BuildingView {
  id: number; kind: BuildingKind;
  x: number; y: number; size: number; // vasen yläruutu ja sivun pituus ruutuina
  hp: number; maxHp: number;
  progress: number;                   // 0..1, 1 = valmis
  builders: number;                   // montako rakentaa juuri nyt
  queue: { kind: ProductKind; progress: number }[]; // ensimmäinen on työn alla
}
export interface Resources { gold: number; wood: number; foodUsed: number; foodCap: number }

/** Lähetetty käsky, jonka perillemenosta ei vielä tiedetä. */
export interface PendingView { seq: number; kind: CommandSpec['kind']; from: Vec; points: Vec[]; unitIds: number[] }
/** Reitti, jota pelaaja uskoo joukkonsa kulkevan. Laskettu pelaajan kartasta, joten se voi kulkea väärän sillan yli. */
export interface RouteView {
  kind: 'move' | 'attack';
  path: Vec[];        // murtoviiva joukon tiedetystä paikasta määränpäähän, vain taitekohdat
  unitIds: number[];
  stops: { at: Vec; kind: QueueStep['kind']; fight?: boolean }[]; // vaiheiden paikat järjestyksessä, nykyinen käsky ensin. Reitti kulkee kaikkien kautta.
  confirmed: boolean; // false = käsky on vielä lähetin matkassa
}
export interface LogEntry { id: number; tick: number; text: string; at?: Vec; tone: 'info' | 'good' | 'bad' }
/** Näkyvissä tapahtunut lyönti tai laukaus tällä askeleella. */
/** splash = räjähdyksen säde ruutuina, 0 = osuu vain kohteeseen */
export interface HitView { kind: 'melee' | 'arrow' | 'cannon' | 'stone' | 'bomb'; from: Vec; to: Vec; splash: number }

export interface GameView {
  tick: number;
  result: null | 'won' | 'lost';
  base: Vec;                // lähimmän valmiin päärakennuksen keskikohta kuninkaasta katsoen, muuten aloituspaikka
  faction: Faction;
  enemyFaction: Faction;
  resources: Resources;
  upgrades: Record<UpgradeKind, number>; // valmiit tasot 0..3
  buildings: BuildingView[];
  commander: Vec;
  commandAreas: { x: number; y: number; px: number; py: number; r: number }[]; // kuninkaan ja minikomentajien käskyalueet
  chart: Chart;             // pelaajan kartta, VAIN LUETTAVAKSI
  chartVersion: number;     // kasvaa aina, kun chart muuttuu
  /** Alueet, jotka näkyvät reaaliajassa. */
  lights: { x: number; y: number; px: number; py: number; r: number }[];
  /** Oikea maasto niissä ruuduissa, jotka ovat joskus olleet reaaliaikaisesti näkyvissä. Muualla UNKNOWN.
   *  Näytetään vain lights-alueiden sisällä. */
  liveTerrain: Uint8Array;
  liveTerrainVersion: number;
  own: OwnView[];           // sisältää myös näkyvissä olevat lähetit
  enemies: EnemyView[];
  enemyBuildings: EnemyBuildingView[];
  trails: TrailView[];
  pending: PendingView[];
  routes: RouteView[];      // voimassa olevat käskyt, sekä vahvistetut että vahvistamattomat
  log: LogEntry[];          // vanhin ensin, enintään 50
  hits: HitView[];
}

/** Totuus, jonka saa pyytää vasta ottelun päätyttyä. */
export interface RevealView {
  terrain: Uint8Array;
  units: { team: Team; kind: UnitKind; x: number; y: number }[];
  buildings: (BuildingView & { team: Team })[];
  fakeBridgeTiles: number[]; // idx-ruudut, joissa väärennetty silta oli
  fakeMarks: Vec[];          // väärennetyt joukot
  lies: string[];            // väärennökset lauseina pelaajalle
}

// ---- Julkinen rajapinta, toteutus tiedostossa game.ts ----
/** unknown = paikkaa ei näy kartalla eikä reaaliajassa */
export type PlaceResult = 'ok' | 'blocked' | 'unknown';
export type TrainResult = 'ok' | 'gold' | 'wood' | 'food' | 'queueFull' | 'notPossible' | 'requires' | 'limit';
export interface Game {
  readonly seed: string;
  /** Etenee yhden askeleen (1 / TPS sekuntia). Ottelun päätyttyä ei tee mitään. */
  step(): void;
  /** Pelaajan käsky. Menee heti perille lähelle, kauas lähetin mukana. */
  command(spec: CommandSpec): void;
  view(): GameView;
  /** Reitti, jonka joukko saisi, jos se käskettäisiin nyt näihin pisteisiin. Laskee vain pelaajan tiedoista,
   *  ei muuta mitään. Lähtee unitIds-joukon suurimman ryhmän tiedetystä paikasta. Tyhjä, jos reittiä ei ole. */
  planRoute(unitIds: number[], points: Vec[]): Vec[];
  /** Voiko rakennuksen sijoittaa tähän (vasen yläruutu) sen mukaan, mitä pelaaja tietää. Ei tarkista varoja. */
  canPlace(kind: BuildingKind, at: Vec): PlaceResult;
  /** Miksi rakennusta ei vielä voi rakentaa: puuttuva edellytys tai null. Ei tarkista varoja. */
  missingFor(kind: BuildingKind): BuildingKind | null;
  /** Lisää joukon, kehityksen tai päivityksen jonoon ja maksaa hinnan. Toimii aina heti. */
  train(buildingId: number, kind: ProductKind): TrainResult;
  /** Sama tarkistus ilman ostamista. */
  canTrain(buildingId: number, kind: ProductKind): TrainResult;
  /** Peruu jonon kohdan ja palauttaa hinnan. */
  cancelTrain(buildingId: number, index: number): void;
  /** Heittää virheen, jos ottelu on kesken. */
  reveal(): RevealView;
}
