import type { StateImage } from './image';
import type { LieMsg, LogMsg } from '../i18n';

// Yhteiset tyypit ja vakiot. Tämä tiedosto on pelin osien välinen sopimus:
// piirto (src/render) ja käyttöliittymä (src/ui) saavat tuoda src/sim-kansiosta
// vain tämän tiedoston, luvut tiedostosta data.ts ja julkisen rajapinnan game.ts.

export const TPS = 20;            // pelin askelia sekunnissa
export const MAP_SIZE = 96;       // oletuskartan (keskikoko) sivu ruutuina
export type MapSizeKey = 'small' | 'medium' | 'large' | 'huge' | 'massive';
/** Kartan sivun pituus ruutuina: pieni (~0,56×), keskikoko (1×), suuri (~3×), hyvin suuri (4×), massiivinen (3× sivu = 9× pinta-ala). */
export const MAP_SIZES: Record<MapSizeKey, number> = {
  small: 72,
  medium: 96,
  large: 166,
  huge: 192,
  massive: 288,
};
export const MAX_MAP_SIZE = MAP_SIZES.massive;
/** Karttakoko, josta alkaen myös reunojen keskikohdat ovat spawnauspaikkoja (8 sijaintia). */
export const LARGE_SPAWN_MIN = MAP_SIZES.large;
/** Karttakoko, josta alkaen kartan keskelle syntyy aina iso kultakaivos (hyvin suuri ja massiivinen). */
export const BIG_MINE_MAP_MIN = MAP_SIZES.huge;
export type TeamSpawnMode = 'sides' | 'random';
/** Rakennuksen sivu: n = ylä, e = oikea, s = ala, w = vasen. Telakan laivat lähtevät merta vasten olevalta sivulta. */
export type SeaSide = 'n' | 'e' | 's' | 'w';
/** Karttatyyppi: classic = Manner (joet ja sillat), archipelago = Saaristo: meri ja erilliset saaret (SAARISTO_JA_ILMASOTA.md). */
export type MapKind = 'classic' | 'archipelago';
export const MAP_KINDS: readonly MapKind[] = ['classic', 'archipelago'];
/** Pienin karttakoko, jolla Saaristoa voi pelata (suuri). */
export const ARCHIPELAGO_MIN_SIZE = MAP_SIZES.large;
/** Sallitaanko karttatyyppi tämän kokoisella kartalla. */
export const mapKindFits = (kind: MapKind, size: number): boolean => kind !== 'archipelago' || size >= ARCHIPELAGO_MIN_SIZE;
export type SpectatorMode = 'omniscient' | 'own' | 'follow';
export type SpectatorSettings = Record<SpectatorMode, boolean>;
export const DEFAULT_SPECTATOR: SpectatorSettings = { omniscient: true, own: true, follow: true };
export const MAX_PLAYERS = 6;
/** Pelaajien tunnusvärit, kun pelaajia on enemmän kuin kaksi: FFA ja joukkueottelut (enintään 6 pelaajaa). */
export const PLAYER_COLORS = [0x2e6bd9, 0xc9382b, 0x2e9a4c, 0xd99b1e, 0x8c44c9, 0x1f9da8] as const;
export const PLAYER_COLOR_HEX = ['#2e6bd9', '#c9382b', '#2e9a4c', '#d99b1e', '#8c44c9', '#1f9da8'] as const;
/** Joukkueottelun tunnusvärit pelaajajärjestyksessä: puoli 0 saa kylmiä värejä (sininen, vihreä, turkoosi) ja puoli 1 lämpimiä
 *  (punainen, keltainen, violetti), jotta puolet erottuvat toisistaan. Yli kolmen pelaajan puoli jatkaa toisen puolen vapailla väreillä. */
const SIDE_COLORS = [[0, 2, 5, 4, 3, 1], [1, 3, 4, 5, 2, 0]] as const;
export function sideColors(teams: readonly number[]): number[] {
  const used = new Set<number>(), out = new Array<number>(teams.length).fill(0);
  // Kummankin puolen kolme ensimmäistä ensin, jotta iso puoli ei vie pienen puolen omia värejä.
  const rank = teams.map((t, i) => teams.slice(0, i).filter((o) => o === t).length);
  const order = teams.map((_, i) => i).sort((a, b) => Number(rank[a]! >= 3) - Number(rank[b]! >= 3) || a - b);
  for (const i of order) {
    const c = SIDE_COLORS[teams[i] === 0 ? 0 : 1].find((x) => !used.has(x)) ?? i;
    used.add(c);
    out[i] = c;
  }
  return out;
}
/** Pyörre vesistössä: keskipiste, säde ruutuina ja kiertosuunta. */
export interface Whirlpool { x: number; y: number; r: number; spin: 1 | -1 }
export const COMMAND_RADIUS = 11; // tätä lähempänä komentajaa käsky menee perille heti
export const DONATE_AMOUNT = 100; // kerrallaan liittolaiselle lahjoitettava määrä
export const BASE_RADIUS = 5;     // tätä lähempänä tukikohtaa scout luovuttaa piirroksensa
export const ATTACK_AREA_RADIUS = 6;
export const MARK_FADE_TICKS = 5 * 60 * TPS; // vihollismerkintä on haalein tämän ikäisenä

// ---- Maasto ----
export const T = {
  GRASS: 0, FOREST: 1, MOUNTAIN: 2, WATER: 3, BRIDGE: 4, VILLAGE: 5, KEEP: 6,   // ei enää käytössä, vihollisen linna on tavallinen rakennus
  BUILDING: 7, // rakennus tai sen työmaa, piirretään GameView.buildings-, enemyBuildings- tai Chart.buildings-tiedoista
  MINE: 8,     // kultakaivos, 2×2 (tavallinen) tai 3×3 (iso kultakaivos)
  GATE: 9,     // portti: omistajan joukot kulkevat läpi, muut eivät
  ICE: 10,     // talvella jäätynyt joki (kuljettava maajoukoille, kestää aina)
  UNKNOWN: 255,
} as const;
/** Voiko ruudussa kulkea. UNKNOWN ei ole kuljettava: kutsuja päättää, miten tuntematonta kohdellaan. */
export const passable = (t: number): boolean => t === T.GRASS || t === T.BRIDGE || t === T.ICE;
export const idx = (x: number, y: number, size = MAP_SIZE): number => y * size + x;
export const inMap = (x: number, y: number, size = MAP_SIZE): boolean => x >= 0 && y >= 0 && x < size && y < size;
/** Menevätkö kaksi neliönmuotoista alaa, esimerkiksi rakennusta, päällekkäin. */
export const overlaps = (a: Vec & { size: number }, b: Vec & { size: number }): boolean => a.x < b.x + b.size && b.x < a.x + a.size && a.y < b.y + b.size && b.y < a.y + a.size;
/** Palauttaa neliökartan sivun pituuden maastotaulukosta. */
export const mapSizeOf = (terrain: { length: number }): number => (terrain.length === MAP_SIZE * MAP_SIZE ? MAP_SIZE : Math.round(Math.sqrt(terrain.length)));

/** Paikka ruutuina. Ruudun (x, y) keskipiste on (x + 0.5, y + 0.5). */
export interface Vec { x: number; y: number }
/** Kultakaivoksen määrittely kartan luonnista maailmaan. Oletukset vastaavat tavallista 2×2-kaivosta. */
export interface MineSpec extends Vec { size?: number; gold?: number; maxWorkers?: number; big?: boolean }

/** Kartan mahdolliset aloituspaikat: pienissä/keskikokoisissa 4 kulmaa, isoissa (118+) lisäksi reunojen keskikohdat. */
export function spawnAnchors(size: number = MAP_SIZE): Vec[] {
  const mid = size / 2;
  const off = 31 * (size / 96);
  const dirs: readonly [number, number][] = size >= LARGE_SPAWN_MIN
    ? [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
    : [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  return dirs.map(([ox, oy]) => ({ x: Math.floor(mid + ox * off) + 0.5, y: Math.floor(mid + oy * off) + 0.5 }));
}

/** Montako aloitussaarta Saariston kartalla on: aina kaksi enemmän kuin pelaajia, jotta oma paikka ei kerro vastustajan paikkaa. */
export const homeIslesOf = (players: number): number => players + 2;
// cos ja sin kulmasta 360° / n ilman trigonometriaa: tulos on sama kaikilla alustoilla.
const TURN: Readonly<Record<number, readonly [number, number]>> = {
  4: [0, 1], 5: [0.30901699437494745, 0.9510565162951535], 6: [0.5, 0.8660254037844386], 7: [0.6234898018587336, 0.7818314824680298],
  8: [0.7071067811865476, 0.7071067811865476],
};
/**
 * Saariston kaikki mahdolliset aloituspaikat, myös tyhjiksi jäävät. Aloitussaaret ovat kartan keskipisteen ympärillä samalla kehällä
 * tasavälein, ja kehän kulma arvotaan: siksi muut paikat saadaan kiertämällä mitä tahansa yhtä aloituspaikkaa (start). Järjestys on
 * kehän järjestys startista alkaen, eikä se kerro, mitkä paikat ovat käytössä. Kartan luonti (archipelago.ts) ja tekoäly käyttävät tätä.
 */
export function islandAnchors(start: Vec, mapSize: number, players: number): Vec[] {
  const n = homeIslesOf(players), mid = mapSize / 2, [c, s] = TURN[n]!, out: Vec[] = [{ x: start.x, y: start.y }];
  let dx = start.x - mid, dy = start.y - mid;
  for (let k = 1; k < n; k++) {
    const nx = dx * c - dy * s, ny = dx * s + dy * c;
    dx = nx; dy = ny;
    out.push({ x: Math.floor(mid + dx) + 0.5, y: Math.floor(mid + dy) + 0.5 });
  }
  return out;
}

// ---- Yksiköt ----
export type Team = 0 | 1 | 2 | 3 | 4 | 5;     // puoli: samalla puolella olevat ovat liittolaisia
export type PlayerId = 0 | 1 | 2 | 3 | 4 | 5; // katso docs/PELAAJAT.md
/** commander = kuningas (tai vihollisen kuningas) */
export type Faction = 'brute' | 'noble';
export type UnitKind = 'commander' | 'minicommander' | 'worker' | 'scout' | 'messenger'
  | 'sorcerer' | 'decoy' // decoy = valejoukko
  | 'swordsman' | 'spearman' | 'archer' | 'cavalry' | 'catapult'
  | 'giant' | 'flyingWagon'  // vain Brute
  | 'spy' | 'mole'           // vain Noble
  | 'fighter' | 'bomber' | 'airTransport' // Air complexin ilmajoukot
  | 'transportShip' | 'fighterShip' | 'antiAirShip' | 'battleship' | 'flagship' // Shipyardin laivat (vain Saaristossa)
  | 'fireShip'               // vain Brute
  | 'submarine'              // vain Noble
  // Uudet joukot (UUDET_JOUKOT.md)
  | 'shieldBearer' | 'centaur' | 'apprentice' | 'pigeon' | 'minelayer' // minelayer vain Saaristossa
  | 'scoutPlane' | 'scoutShip'        // tiedustelijat ilmassa ja merellä, laiva vain Saaristossa
  | 'powderCart' | 'necromancer'      // vain Brute
  | 'griffinRider' | 'weatherMage'    // vain Noble
  | SkeletonKind;
/** Manaajan nostamat luurangot. Niitä ei voi kouluttaa, valita eikä käskeä erikseen. */
export type SkeletonKind = 'skeleton' | 'skeletonArcher' | 'skeletonRider';
export type TrainableKind = Exclude<UnitKind, 'commander' | SkeletonKind>;
/** Tasoittain kehitettävät (UPGRADES, data.ts): sepän aseet, haarniskat ja katapultit (siege) sekä sahan jouset (bows) ja nuolet (arrows). */
export type UpgradeKind = 'weapons' | 'armor' | 'siege' | 'bows' | 'arrows';
/** Viisaiden tornin kehitykset: kukin avaa joukkoja (RESEARCH ja TrainInfo.research, data.ts). */
export type ResearchKind = 'explosives' | 'beasts' | 'forbiddenMagic' | 'heavyShips' | 'diving';
/** Kaikki, mitä rakennuksen jonoon voi laittaa. cannonTower ja rocketTower päivittävät archer towerin, fortress/castle päärakennuksen. */
export type ProductKind = TrainableKind | UpgradeKind | ResearchKind | 'cannonTower' | 'rocketTower' | 'fortress' | 'castle';
/** Tulitila (BAR-tyyli): fireAtWill = ampuu kaikkia, whenAttacked = puolustautuu: omia lyöjiä ja lähellä olevien omien lyöjiä (kuningas vain omiaan), dontAttack = ei taistele.
 *  Paikan pitäminen (hold) on erillinen kytkin, joka käy minkä tahansa tulitilan kanssa. */
export type Stance = 'fireAtWill' | 'whenAttacked' | 'dontAttack';
export type BuildingKind = 'main' | 'fortress' | 'castle' | 'barracks' | 'farm' | 'lumberMill' | 'blacksmith' | 'stable' | 'workshop'
  | 'manaFountain' | 'futuristicTech' | 'scoutTower' | 'archerTower' | 'cannonTower' | 'wall' | 'gate'
  | 'airComplex' | 'rocketTower' | 'knowledgeTower'
  | 'shipyard'; // vain Saaristossa
export type RallyKind = 'move' | 'attack' | 'fight' | 'gather' | 'assist' | 'repair' | 'follow';
export interface RallyPoint {
  kind: RallyKind;
  at: Vec;
  resource?: 'gold' | 'wood';
  buildingId?: number;
  targetId?: number;
}
export type Job = 'gold' | 'wood' | 'build' | 'repair' | 'dismantle';
/** Autolautan tehtävä: riders = odottaa kyytiläisiä noutorannassa, shuttle = sukkuloi keräävien työläisten kuormia, unload = purkaa
 *  ruuman kuormia varastosaaren rannassa (ferry.ts). */
export type FerryDuty = 'riders' | 'shuttle' | 'unload';
/** cloak = näkymättömyys (kaikilta), heal = parannus elävälle yksikölle, fireball = tulipallo pisteeseen.
 *  Säävelho: iceBridge, fog, mud ja headwind pisteeseen, lightning yhteen kohteeseen. Manaaja: kaikki kolme kaatuneeseen, joka on lähinnä pistettä. */
export type SpellKind = 'mindControl' | 'cloak' | 'heal' | 'fireball'
  | 'iceBridge' | 'fog' | 'mud' | 'headwind' | 'lightning'
  | 'raiseDead' | 'corpseBlast' | 'deadMemory';
/** Loitsut, jotka velho tai manaaja voi loitsia itse (autocast.ts). */
export type AutoSpell = Extract<SpellKind, 'mindControl' | 'heal' | 'raiseDead'>;
/** Kaikki automaattitilat: loitsut sekä työläisen ja kuninkaan korjaus (autorepair.ts). */
export type AutoKind = AutoSpell | 'repair';
export type AutoCast = Readonly<Record<AutoKind, boolean>>;
export type ProdMode = 'queue' | 'quota';
export type UnitState = 'idle' | 'moving' | 'fighting' | 'blocked';

// ---- Kartta, jonka joku uskoo todeksi ----
export interface Mark { id: number; kind: UnitKind; x: number; y: number; tick: number; owner?: PlayerId; faction?: Faction; color?: number }
/** Vihollisen rakennus sellaisena kuin scout sen piirsi. */
/** under = itse lisätyn alla ollut maasto. Se on vain väärentäjälle avatussa piirroksessa (openSketch), jotta luonnos näyttää poiston samoin kuin peli tekee sen. */
export interface BuildingMark { id: number; kind: BuildingKind; x: number; y: number; size: number; tick: number; owner?: PlayerId; faction?: Faction; color?: number; wet?: number; under?: number[] }
/** Kultakaivoksen tila sellaisena kuin se piirrettiin kartalle. tile = vasemman yläruudun indeksi. */
export interface MineMark { tile: number; x: number; y: number; gold: number; workers: number; tick: number }
/** Kartalle piirretty vihollisen merimiina. */
export interface SeaMineMark { id: number; x: number; y: number }
/** Oma tai liittolaisen merimiina. */
export interface SeaMineView extends SeaMineMark { own: boolean }

export interface Chart {
  terrain: Uint8Array;      // T-koodit, UNKNOWN = piirtämätön
  seenAt: Int32Array;       // askel, jolloin ruutu nähtiin, -1 = ei koskaan
  marks: Map<number, Mark>; // vihollismerkinnät yksikön id:n mukaan
  buildings: Map<number, BuildingMark>; // vihollisen rakennukset, eivät haalistu
  mines: MineMark[];                    // kultakaivosten viimeksi piirretty tila
  seaMines: Map<number, SeaMineMark>;   // vihollisen merimiinat, eivät haalistu
}

// ---- Käsky, jonka pelaaja antaa ----
/** Jonosta poistettava rakennus: laji ja vasen yläruutu. */
export interface Unqueue { building: BuildingKind; x: number; y: number }
export interface CommandSpec {
  unitIds: number[];
  /** move = mene, attack = hyökkää alueelle, stop = seis, none = pelkkä asetusten muutos tai tilannekysely,
   *  gather = hae kultaa tai puuta, build = aloita uusi rakennus, assist = auta keskeneräisen rakentamisessa,
   *  repair = korjaa oma rakennus (buildingId), dismantle = työläinen purkaa oman valmiin rakennuksen (buildingId), puut palautetaan, cast = loitsi spell kohteeseen targetId (vain sorcerer),
   *  promote = ylennä velhon oppilas velhoksi valmiissa magical sanctumissa (buildingId),
   *  follow = seuraa omaa tai liittolaisen yksikköä (targetId), vartioi sitä ja auta sen toimissa.
   *  board = nouse oman kuljetuksen (targetId) kyytiin, unload = kuljetus lentää tai ajaa pisteeseen ja purkaa kaikki kyydissä olevat.
   *  mine = miinalaiva laskee merimiinat pisteisiin järjestyksessä.
   *  deliver = työläinen vie kantamansa kuorman varastoon: rakennukseen buildingId tai lähimpään. points[0] ja resource kertovat, mistä lähin haetaan näytettäväksi.
   *  gather ja deliver koskevat vain työläisiä, build ja assist työläisiä ja kuningasta, unload vain kuljetuksia. Muut yksiköt jätetään pois. */
  kind: 'move' | 'attack' | 'stop' | 'none' | 'gather' | 'deliver' | 'build' | 'assist' | 'repair' | 'dismantle' | 'cast' | 'follow' | 'board' | 'unload' | 'promote' | 'mine';
  /** Reittipisteet järjestyksessä, viimeinen on määränpää. Tyhjä, kun kind on stop, none, assist, repair, dismantle, follow, board tai yksikköloitsu.
   *  cast + pisteloitsu (POINT_SPELLS): yksi kohdepiste. gather: yksi piste kaivoksessa tai metsäruudussa. build: rakennuksen vasen yläruutu kokonaislukuina;
   *  muurille ja portille voi antaa monta ruutua, jotka rakennetaan järjestyksessä. */
  points: Vec[];
  stance?: Stance;    // jos annettu, vaihtaa käytöstilan (tulitilan)
  hold?: boolean;     // jos annettu, kytkee paikan pitämisen: ampuu kantamalla olevia, mutta ei lähde perään
  fight?: boolean;    // move: Taistele (F), matkalla pysähdytään taistelemaan käytöstilasta riippumatta
  patrol?: boolean;   // move: partioi. Partiovaiheet kiertävät loputtomasti, ja lopuksi palataan lähtöpaikkaan
  ground?: boolean;   // attack: ammu haluttuun maapisteeseen (aluevahinkojoukot)
  returnHome?: boolean; // jos annettu, kytkee "Palaa kotiin, kun valmis" -asetuksen
  repeat?: boolean;     // jos annettu, kytkee käskyjonon toiston päälle tai pois
  burrow?: boolean;     // jos annettu, M.O.L.E kaivautuu maan alle (true) tai nousee pintaan (false)
  autocast?: { spell: AutoKind; on: boolean }; // jos annettu, kytkee automaattitilan: velhon tai manaajan loitsun tai työläisen ja kuninkaan korjauksen
  shieldWall?: boolean; // jos annettu, kilpimies nostaa kilpimuurin (true) tai laskee sen (false)
  land?: boolean;       // jos annettu, griippiratsastaja laskeutuu maahan (true) tai nousee ilmaan (false)
  ferry?: boolean;      // true = pelaajan käsky: toisen saaren kohteeseen lähtevät maajoukot hakee vapaa kuljetus (ferry.ts)
  party?: number[];     // ferry: saman klikkauksen muut joukot, joiden käsky samaan kohteeseen tulee erikseen (kuorman kantajat ja tyhjät työläiset)
  pigeon?: boolean;     // true = kaukaisille käsky lähtee viestikyyhkyllä, jos sellainen on vapaana, muuten viestinviejällä. Yöllä viestinviejä on ensisijainen (ei koske tilannekyselyä)
  trap?: boolean;       // jos annettu, ruutikärry naamioituu seistessään puuksi ja räjähtää, kun vihollinen tulee viereen
  trapAll?: boolean;    // jos annettu, myös viestinviejät ja tiedustelijat laukaisevat ansan (true) tai eivät (false)
  building?: BuildingKind; // build
  buildingId?: number;     // assist, repair, dismantle, promote ja deliver
  spell?: SpellKind;       // cast
  looks?: UnitKind;        // jos annettu, valejoukot alkavat näyttää tältä taistelujoukolta
  /** Vaiheet, jotka tehdään tämän käskyn jälkeen järjestyksessä. Koko lista kulkee saman lähetin mukana. */
  then?: QueueStep[];
  /** true (Shift pohjassa) = käsky ja sen then-vaiheet lisätään joukon nykyisten käskyjen perään eivätkä korvaa niitä. */
  append?: boolean;
  /** true (välilyönti pohjassa) = käsky ja sen then-vaiheet tehdään heti, ja keskeytynyt vaihe ja muu jono jatkuvat niiden jälkeen. Voittaa appendin. */
  first?: boolean;
  /** none: poistaa jonosta rakennuksen, jota ei ole vielä aloitettu. Muu jono jää. */
  unqueue?: Unqueue;
  targetId?: number;  // cast: loitsun kohde. follow: seurattava yksikkö. board: kuljetus. attack: ensisijainen kohde (yksikkö tai rakennus), jos se on näkyvissä perillä
  own?: boolean;      // attack: targetId on oman puolen joukko tai rakennus, joka tuhotaan (ei kuningas eikä viimeinen päärakennus)
  /** Vedetty muodostelmaviiva (väh. 2 pistettä) move- tai attack-käskyssä: joukot sijoittuvat riveihin tätä viivaa pitkin. */
  line?: Vec[];
  /** Aluekäskyn säde ruutuina (BAR-tyyli: keskipiste on points[0]). */
  areaRadius?: number;
  /** Resurssilaji aluekeruussa (gather + areaRadius) ja kuorman viennissä (deliver). */
  resource?: 'gold' | 'wood';
}

/** Jonon vaihe: käsky, joka alkaa, kun edellinen on valmis. Kentät kuten CommandSpecissä. */
export type QueueStep = Pick<CommandSpec, 'points' | 'fight' | 'patrol' | 'ground' | 'own' | 'building' | 'buildingId' | 'targetId' | 'spell' | 'line' | 'areaRadius' | 'resource'>
  & { kind: 'move' | 'attack' | 'gather' | 'deliver' | 'build' | 'assist' | 'repair' | 'dismantle' | 'cast' | 'follow' | 'board' | 'unload' | 'promote' | 'mine' };

/** Aktiivinen dynaaminen aluekäsky yksiköllä (BAR-tyyli). */
export interface AreaOrderView {
  kind: 'repair' | 'assist' | 'gather' | 'attack' | 'fight';
  at: Vec;
  radius: number;
  resource?: 'gold' | 'wood';
}

// ---- Näkymä: kaikki, mitä pelaajalle saa näyttää ----
/** Oma yksikkö sellaisena kuin pelaaja sen tietää. Jos live on false, paikka on viimeisin tiedetty. */
export interface OwnView {
  id: number; kind: UnitKind;
  x: number; y: number;   // paikka nyt
  px: number; py: number; // paikka edellisellä askeleella (sulavaa liikettä varten)
  hp: number; maxHp: number;
  state: UnitState; stance: Stance; hold: boolean; returnHome: boolean; repeat: boolean;
  pendingRepeat?: boolean;         // lähetin matkalla oleva toistoasetuksen muutos
  job: Job | null;                 // työläisen nykyinen työ
  duty?: FerryDuty;                // autolautan tehtävä, puuttuu muilta
  lift?: 'free' | number[];        // Saariston kuljetus pelaajan tiedon mukaan: vapaa lautaksi, tai joukot, joille se on jo kutsuttu. Puuttuu, kun lauttaa ei saa
  carrying: 'gold' | 'wood' | null;
  followId: number | null;         // seurattavan yksikön id, null = ei seuraa ketään
  area?: AreaOrderView | null;     // aktiivinen dynaaminen aluekäsky (BAR-tyyli)
  queue: { kind: QueueStep['kind']; at: Vec; fight?: boolean; patrol?: boolean; ground?: boolean; building?: BuildingKind; targetId?: number; areaRadius?: number; resource?: 'gold' | 'wood' }[]; // pelaajan tietämät vaiheet nykyisen käskyn jälkeen
  burrowed: boolean;      // M.O.L.E maan alla
  trap?: true;            // ruutikärry on kytketty ansaksi
  trapAll?: true;         // ansan laukaisevat myös viestinviejät ja tiedustelijat
  fakeTree?: true;        // ruutikärry näyttää viholliselle nyt puulta
  dawnFor?: number[];     // viestikyyhky odottaa kotona aamua: joukot, joille se vie käskyn
  mana: number | null;    // sorcererin mana viimeksi tiedettynä, muilla null
  hidden: 'cloak' | null; // oma joukko on näkymätön
  raised?: { until: number; by: number }; // luuranko: milloin se hajoaa ja kuka sen nosti. Sitä ei voi valita eikä käskeä
  hiddenUntil?: number;   // askel, jolla loitsun näkymättömyys päättyy; puuttuu, jos vain yö piilottaa vakoojan
  autocast?: AutoCast;    // velhon, manaajan, työläisen ja kuninkaan automaattitilat viimeksi tiedettynä, muilta puuttuu
  promoting?: number;     // 0..1 = oppilaan ylennys magical sanctumissa: 0 = matkalla sinne, sisällä aboard on sanctumin id
  looks: UnitKind | null; // miltä valejoukko näyttää viholliselle
  thrall: ThrallView | null; // ei null = vihollisen yksikkö, joka on nyt pelaajan hallinnassa
  live: boolean;          // näkyy reaaliajassa ja tottelee heti
  seenAt: number;         // askel, jolta tieto on
  missing: boolean;       // viestinviejä ei löytänyt joukkoa
  lost?: boolean;         // true = joukko on pelaajan tiedon mukaan menetetty: ei varaa ruokaa eikä täytä kiintiötä
  awaiting: boolean;      // käsky on matkalla, eikä vahvistusta ole tullut
  overdue?: true;         // käsky on matkalla (awaiting), mutta jokaisen sen viejän paluuaika on mennyt: viejä on kadonnut tai vain myöhässä
  busy?: boolean;         // true = viestinviejä on käskymatkalla tai noutamassa käskyä (ei voi ohjata)
  aboard?: number;        // kuljetus, jonka kyydissä joukko on (paikka on kuljetuksen paikka), tai sanctum, jossa oppilas ylennetään. Viestikyyhkyllä kotirakennus, jossa se odottaa
  cargo?: number[];       // kuljetuksen kyydissä olevat joukot nousujärjestyksessä
  loads?: { gold: number; wood: number }; // autolautan ruumassa olevat työläisten kuormat, puuttuu tyhjältä (ferry.ts)
  rowing?: true;          // lähetti tai scout soutaa vedessä (kerros 'sea')
  submerged?: true;       // sukellusvene on yli SUB_SHORE ruudun päässä rannasta: vihollinen ei näe eikä osu siihen
  shieldWall?: true;      // kilpimies on kilpimuurissa
  stunned?: true;         // tainnutettu juuri nyt
  landed?: true;          // griippiratsastaja on laskeutunut maahan
}
/** Pelaajan hallitsema vihollisen yksikkö. edit = mitä siltä voi juuri nyt väärentää sorcererin taialla. */
export interface ThrallView {
  until: number; // askel, jolla hallinta päättyy
  total: number; // hallinnan koko kesto askelina: riippuu loitsijasta ja kohteesta
  edit: null | { what: 'sketch' | 'order' };
  limit?: Vec; // oppilaan hallinta: piirros näkyy ja muuttuu vain tämän paikan ympäriltä (data.ts PUPIL_FORGE)
  faction?: Faction;
  color?: number;
}
/** Kaatunut maassa, näkyy vain elävässä valossa. team: 0 = katsojan puoli, 1 = vastapuoli. Siitä, mitä se kantoi, ei kerrota. */
export interface CorpseView { id: number; kind: UnitKind; x: number; y: number; tick: number; until: number; team: Team; faction?: Faction; color?: number } // faction ja color (kaatuneen tunnusväri): kun pelaajia on yli kaksi
/** Vihollinen, joka näkyy juuri nyt. Valejoukko näyttää jäljittelemältään joukolta, kunnes se tunnistetaan. */
export interface EnemyView {
  id: number; kind: UnitKind; x: number; y: number; px: number; py: number;
  hp: number; maxHp: number; state: UnitState;
  owner?: PlayerId; faction?: Faction; color?: number; // owner: kun pelaajia on yli kaksi, ja kuninkaalla aina
  rowing?: true;          // lähetti tai scout soutaa vedessä
  shieldWall?: true;      // kilpimies on kilpimuurissa
  stunned?: true;         // tainnutettu juuri nyt
  landed?: true;          // griippiratsastaja on maassa: lähitaistelijat osuvat siihen
  fakeTree?: true;        // vain koko kartan näkymissä (devmode ja katsoja): puuksi naamioitunut ruutikärry. Pelaajalle siitä kertoo vain FakeTreeView
  job?: Job;              // työläisen tai kuninkaan työ (työn animaatio)
  carrying?: 'gold' | 'wood'; // kantamus olalla
  crew?: number;          // kuljetuksen kyydissä olevien määrä (kannella näkyvä miehistö)
}
/** Valepuu maisemassa. id kelpaa hyökkäyskäskyn kohteeksi, mutta se ei kerro, että puu on kärry, eikä kenen se on. */
export interface FakeTreeView { id: number; x: number; y: number }
/** Vihollisen rakennus, joka näkyy juuri nyt. */
export interface EnemyBuildingView {
  id: number; kind: BuildingKind; x: number; y: number; size: number; hp: number; maxHp: number; progress: number;
  owner?: PlayerId; faction?: Faction; color?: number;
  dock?: SeaSide;         // telakan merta vasten oleva sivu
  wet?: number;           // telakan vedessä olevat ruudut bitteinä (dy * size + dx)
  gear?: number;          // valmiit kehitykset, jotka näkyvät rakennuksen ulkoasussa (data.ts, gearOf)
}
/** Kuningas pelaajan oman tiedon mukaan. foe = toisen puolen kuningas, down = pelaaja tietää sen kaatuneen,
 *  seenAt = milloin siitä on viimeksi saatu tieto (sekunnin tarkkuudella), null = sitä ei ole vielä nähty tai se on omalta puolelta. */
export interface KingStatus { player: PlayerId; foe: boolean; down: boolean; seenAt: number | null }
export interface PlayerSummary { id: PlayerId; faction: Faction; color: number; alive: boolean; name?: string }
/** Liittolaisen yksikkö, joka näkyy juuri nyt (omassa tai liittolaisen valossa). */
export interface AllyView {
  id: number; kind: UnitKind; x: number; y: number; px: number; py: number;
  hp: number; maxHp: number; state: UnitState; burrowed: boolean; faction: Faction;
  owner?: PlayerId;       // liittolainen, jonka joukko on (kuninkaan ja kuljetuksen viirin nimeä varten)
  rowing?: true;          // lähetti tai scout soutaa vedessä
  submerged?: true;       // liittolaisen sukellusvene on sukelluksissa (vihollinen ei näe sitä)
  shieldWall?: true;      // kilpimies on kilpimuurissa
  stunned?: true;         // tainnutettu juuri nyt
  landed?: true;          // liittolaisen griippiratsastaja on maassa
  fakeTree?: true;        // liittolaisen ruutikärry on puuna
  color?: number;         // omistajan tunnusväri
  king?: true;            // liittolaisen kuningas on tämän kuljetuksen kyydissä (näytetään viirinä)
  job?: Job;              // työläisen tai kuninkaan työ (työn animaatio)
  carrying?: 'gold' | 'wood'; // kantamus olalla
  crew?: number;          // kuljetuksen kyydissä olevien määrä (kannella näkyvä miehistö)
}
/** Liittolaisen rakennus (näkyy aina liittolaiselle). */
export interface AllyBuildingView {
  id: number; kind: BuildingKind; x: number; y: number; size: number;
  hp: number; maxHp: number; progress: number; faction: Faction; color?: number;
  dock?: SeaSide;         // telakan merta vasten oleva sivu
  wet?: number;           // telakan vedessä olevat ruudut bitteinä (dy * size + dx)
  gear?: number;          // valmiit kehitykset, jotka näkyvät rakennuksen ulkoasussa (data.ts, gearOf)
}
/** Liittolaisen perustiedot: kuninkaan elossaolosta tiedetään aina. */
export interface AllyInfo { id: PlayerId; faction: Faction; kingAlive: boolean; linked: boolean; color?: number; name?: string } // linked = pelaa yhä (myös ilman kuningasta): jaettu näkyvyys ja lahjoitukset
/** Maan alla kulkevan M.O.L.E:n jättämä kohouma. Oma näkyy aina, vihollisen vain näkökentässä. team: 0 = katsojan puoli, 1 = vastapuoli. */
export interface TrailView { x: number; y: number; tick: number; team: Team }

// ---- Vuodenajat ja päivä–yö ----
export type Season = 'summer' | 'autumn' | 'winter' | 'spring';
export type Weather = 'clear' | 'fog' | 'snow';
export type ClimatePace = 'short' | 'normal' | 'long';
export type SnowMarkKind = 'foot' | 'hoof' | 'wheel' | 'heavy' | 'scuff' | 'blood' | 'arrow' | 'scorch';
/** Lumijälki tai taistelumerkki talvella. Näkyy elävässä valossa. */
export interface SnowMark {
  id: number;
  x: number;
  y: number;
  angle: number;
  kind: SnowMarkKind;
  tick: number;
}
/** Näkyvissä rikkoutunut jäälaatta tällä askeleella (roiske- ja äänitehostetta varten).
 *  lead = laiva rikkoi jään (railo), muuten jää suli keväällä. drowned = montako hukkui. */
export interface IceBreakView { x: number; y: number; drowned: number; lead?: true }
/** Globaali ilmasto- ja vuorokaudenaikatila pelaajan näkymässä. */
export interface ClimateView {
  seasons: boolean;
  dayNight: boolean;
  season: Season;
  seasonTick: number;      // 0 .. SEASON_TICKS - 1
  seasonLeft: number;      // askelia kauden vaihtumiseen
  weather: Weather;
  isNight: boolean;
  dayTick: number;         // 0 .. dayCycleTicks - 1 (0..dayTicks-1 = päivä, dayTicks.. = yö)
  dayCycleTicks?: number;  // yhden vuorokauden pituus askelina (oletus DAY_CYCLE_TICKS)
  dayPhase: number;        // 0..1 koko vuorokauden kierrosta (0 = aamunkoitto, 0.5 = ilta)
  nightFactor: number;     // 0 = täysi päivä, 1 = täysi yö (pehmeä siirtymä)
  thawWarning: boolean;    // true kevään alun ~20 s sulamisvaroituksen ajan (jää vielä olemassa)
  thawLeft: number;        // askelia jään sulamiseen (0 kun ei varoitusta)
  sightMul: number;        // yksiköiden näkökerroin (yö × sumu)
  lightMul: number;        // rakennusten valokerroin (yö × sumu)
  commandMul: number;      // komentajien käskyalueen kerroin (yö)
}
/** Oma rakennus. Omat rakennukset näkyvät aina reaaliajassa. */
export interface BuildingView {
  id: number; kind: BuildingKind;
  x: number; y: number; size: number; // vasen yläruutu ja sivun pituus ruutuina
  hp: number; maxHp: number;
  progress: number;                   // 0..1, 1 = valmis
  builders: number;                   // montako rakentaa juuri nyt
  dismantle?: number;                 // purkamisen edistyminen 0..1, puuttuu = purkamista ei ole aloitettu
  queue: { kind: ProductKind; progress: number; unpaid?: true; quota?: true }[]; // ensimmäinen on työn alla; unpaid = maksetaan vasta kärjessä alkaessa; quota = kiintiön lisäämä
  repeat?: true;                      // jono toistuu: valmistunut joukko palaa jonon perään
  prodMode?: ProdMode;                // mitä joukkonappi tekee: 'queue' (oletus) = lisää jonoon, 'quota' = muuttaa kiintiötä. Kiintiö on voimassa kummassakin.
  quota?: Partial<Record<UnitKind, number>>; // kiintiötavoitteet yksikkölajeittain (vain > 0)
  rally?: RallyPoint | null;
  dock?: SeaSide;                     // telakan merta vasten oleva sivu: laivat lähtevät siltä
  wet?: number;                       // telakan vedessä olevat ruudut bitteinä (dy * size + dx), puuttuu = kokonaan maalla
  gear?: number;                      // valmiit kehitykset, jotka näkyvät rakennuksen ulkoasussa (data.ts, gearOf)
  aim?: Vec;                          // tykkitornin käsketty maapiste (G), puuttuu = ampuu itse lähintä vihollista
  pigeons?: PigeonView[];             // fortressissa tai castlessa asuvat viestikyyhkyt, myös matkalla olevat
}
/** Viestikyyhky kodissaan: home = vapaana, dawn = odottaa aamua käskyn kanssa, away = matkalla. */
export interface PigeonView { id: number; state: 'home' | 'dawn' | 'away' }
/** Kultakaivos sellaisena kuin pelaaja sen tietää. live = näkyy juuri nyt reaaliajassa. */
export interface MineView {
  tile: number;        // vasemman yläruudun indeksi idx(x, y)
  x: number; y: number;
  size?: number;       // sivun pituus ruutuina (oletus 2, iso kultakaivos 3)
  gold: number;        // jäljellä oleva kulta, 0 = ehtynyt
  maxGold: number;
  workers: number;     // kaivokselle määrättyjä työläisiä
  maxWorkers: number;
  big?: boolean;       // true = iso kultakaivos
  live: boolean;
  seenAt: number;
}
/** free = devmode: mikään ei maksa eikä ruokaraja estä. */
export interface Resources { gold: number; wood: number; foodUsed: number; foodCap: number; free?: true }

/** Lähetetty käsky, jonka perillemenosta ei vielä tiedetä. seq = pelaajan oma juokseva numero. */
export interface PendingView { seq: number; kind: CommandSpec['kind']; from: Vec; points: Vec[]; unitIds: number[] }
/** Pelaajan omassa jonossa oleva, vielä aloittamaton rakennus (ei näy liittolaisille). */
export interface PlannedBuildView { kind: BuildingKind; x: number; y: number; by: number[] } // by = työläiset, joiden jonossa se on
/** Reitti, jota pelaaja uskoo joukkonsa kulkevan. Laskettu pelaajan kartasta, joten se voi kulkea väärän sillan yli. */
export interface RouteView {
  kind: 'move' | 'attack';
  path: Vec[];        // murtoviiva joukon tiedetystä paikasta määränpäähän, vain taitekohdat
  unitIds: number[];
  stops: { at: Vec; kind: QueueStep['kind']; fight?: boolean; patrol?: boolean; ground?: boolean; areaRadius?: number; resource?: 'gold' | 'wood' }[]; // vaiheiden paikat järjestyksessä, nykyinen käsky ensin. Reitti kulkee kaikkien kautta.
  confirmed: boolean; // false = käsky on vielä lähetin matkassa
  sea?: { from: Vec; to: Vec }[]; // lauttamatkat järjestyksessä: laituri ja maihinnousuruutu, molemmat ovat polun taitekohtia
}
export interface LogEntry { id: number; tick: number; text: string; msg?: LogMsg; at?: Vec; unitId?: number; tone: 'info' | 'good' | 'bad' } // unitId = hallittu, jonka käskyn tai kartan voi väärentää
/** Näkyvissä tapahtunut lyönti tai laukaus tällä askeleella. */
/** splash = räjähdyksen säde ruutuina, 0 = osuu vain kohteeseen */
/** z = lentäneen ammuksen korkeus pisteessä from. Silloin tämä on osuma, ja from on ammuksen paikka askelta aiemmin eikä ampuja. */
/** blocked = kilpimies torjui iskun: se ei tehnyt vahinkoa. dive = griipin syöksyisku ilmasta. */
/** gun = hävittäjän tykit, rocket = ilotulitustornin raketti (molemmat osuvat heti, lento näkyy vain kuvassa). */
export interface HitView { kind: 'melee' | 'arrow' | 'cannon' | 'stone' | 'bomb' | 'magic' | 'fireball' | 'heal' | 'bolt' | 'gun' | 'rocket' | 'lightning'; from: Vec; to: Vec; splash: number; z?: number; blocked?: true; dive?: true }
/** Ilmassa oleva räjähtävä ammus. px, py, pz = paikka askelta aiemmin, z = korkeus maasta, angle = lentosuunta.
 *  from = lähtöpaikka, null jos se ei ole valossa: ammus näkyy, mutta ampujaa ei kerrota. */
export interface ShotView {
  id: number; kind: 'cannon' | 'stone' | 'bomb' | 'fireball';
  x: number; y: number; px: number; py: number; z: number; pz: number;
  angle: number; from: Vec | null;
}

/** Ammutun viestikyyhkyn kirje maassa. left = askelia, ennen kuin se katoaa. Sisältöä ei kerrota ennen kuin se on luettu. */
export interface FallenLetterView { id: number; x: number; y: number; left: number }
/** Poimittu kirje. letter = käsky sellaisena kuin se luki kirjeessä: voi olla väärennetty. at = mistä kirje löytyi. */
export interface ReadLetterView { id: number; tick: number; kind: UnitKind; at: Vec; letter: LetterView }

/** Säävelhon loitsun alue. tiles = jääsillan näkyvät ruudut (muilla alueilla tyhjä), cracking = jää halkeilee ja sulaa 5 sekunnin sisällä. */
export interface SpellAreaView { id: number; kind: 'iceBridge' | 'fog' | 'mud' | 'headwind'; x: number; y: number; r: number; tiles: number[]; cracking: boolean }

export interface GameView {
  razed?: number[]; // omat joukot ja rakennukset, joita pelaajan omat joukot juuri nyt tuhoavat käskystä (ei hälytystä)
  tick: number;
  mapSize?: number;         // kartan sivun pituus ruutuina (oletus MAP_SIZE)
  mapKind?: MapKind;        // karttatyyppi, puuttuu = 'classic'
  result: null | 'won' | 'lost';
  base: Vec;                // lähimmän valmiin päärakennuksen keskikohta kuninkaasta katsoen, muuten aloituspaikka
  faction: Faction;
  enemyFaction: Faction;
  resources: Resources;
  upgrades: Record<UpgradeKind, number>; // valmiit tasot 0..3
  research?: ResearchKind[];             // valmiit viisaiden tornin kehitykset, puuttuu = ei yhtään
  buildings: BuildingView[];
  mines: MineView[];        // pelaajan tuntemat kultakaivokset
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
  ally: AllyInfo | null;    // null 1 vs. 1 -ottelussa. Sama kuin lahjoituksen oletusvastaanottaja
  allies?: AllyInfo[];      // kaikki liittolaiset pelaajanumeron mukaan, puuttuu = ei liittolaisia
  allyUnits: AllyView[];
  allyBuildings: AllyBuildingView[];
  spectating: boolean;      // true, kun pelaaja on lähtenyt tai pudonnut ja vain katsoo
  enemies: EnemyView[];
  enemyBuildings: EnemyBuildingView[];
  fakeTrees?: FakeTreeView[]; // valossa näkyvät valepuut
  seaMines?: SeaMineView[]; // omat ja liittolaisten merimiinat. Vihollisen miinat ovat kartalla (chart.seaMines)
  trails: TrailView[];
  pending: PendingView[];
  plannedMines?: Vec[];     // paikat, joihin omat miinalaivat laskevat vielä miinan
  plannedBuilds?: PlannedBuildView[]; // omien työläisten jonossa olevat, vielä aloittamattomat rakennukset (vain omistajalle)
  routes: RouteView[];      // voimassa olevat käskyt, sekä vahvistetut että vahvistamattomat
  log: LogEntry[];          // vanhin ensin, enintään 50
  hits: HitView[];
  shots?: ShotView[];       // valossa lentävät ammukset
  whirlpools?: Whirlpool[]; // pelaajan havaitsemat pyörteet vesistöissä
  climate?: ClimateView;    // globaali vuodenaika-, sää- ja vuorokaudenaikatila
  snowMarks?: SnowMark[];   // elävässä valossa näkyvät lumijäljet ja taistelumerkit talvella
  corpses?: CorpseView[];   // elävässä valossa näkyvät kaatuneet
  mudMask?: Uint8Array;     // kevään muta-alueiden ruutumaski (N×N, 0 = kuiva, 1 = muta; näkyy elävässä valossa)
  mudVersion?: number;      // kasvaa aina, kun muta-alueet luodaan tai kuivuvat
  spellAreas?: SpellAreaView[]; // säävelhon loitsut, joista edes osa on valossa
  iceBreaks?: IceBreakView[]; // tällä askeleella valossa rikkoutuneet jäälaatat
  letters?: FallenLetterView[]; // valossa maassa olevat kirjeet, jotka ammuttu viestikyyhky pudotti
  readLetters?: ReadLetterView[]; // vihollisen käskyt, jotka oma joukko poimi kyyhkyltä tai manaaja luki kuolleelta, vanhin ensin
  kings?: KingStatus[];     // kaikkien pelaajien kuninkaat sen mukaan, mitä pelaaja niistä tietää
  ffa?: boolean;            // true = kaikki kaikkia vastaan -ottelu
  playerColor?: number;     // katsojan oma tunnusväri (0..5), kun pelaajia on enemmän kuin kaksi tai ottelu on FFA
  eliminated?: boolean;     // true = pelaajan kuningas on kaatunut, mutta FFA-ottelu jatkuu muille
  omniscient?: boolean;     // true = kaikkinäkevä katsojatila
  spectateMode?: SpectatorMode;
  spectateTarget?: PlayerId | null;
  players?: PlayerSummary[]; // ottelun pelaajat nimineen (kuninkaiden nimet)
}

/** Totuus, jonka saa pyytää vasta ottelun päätyttyä. team: 0 = katsojan puoli, 1 = vastapuoli. Maasto on katsojan puolen kannalta. */
export interface RevealView {
  mapSize?: number;
  mapKind?: MapKind;         // puuttuu = 'classic'
  terrain: Uint8Array;
  whirlpools?: Whirlpool[];
  units: { team: Team; kind: UnitKind; x: number; y: number; faction?: Faction; color?: number; landed?: true }[];
  buildings: (BuildingView & { team: Team; faction?: Faction; color?: number })[];
  mines: { x: number; y: number; gold: number; size?: number }[];
  seaMines?: { id: number; team: Team; x: number; y: number }[]; // kaikkien merimiinat
  corpses?: CorpseView[];
  spellAreas?: SpellAreaView[];
  lies: string[];            // väärennökset lauseina pelaajalle
  lieEntries?: LieMsg[];     // jäsennellyt väärennökset kielen vaihtoa varten
  fakes?: RevealLie[];       // samat väärennökset kartalla, samassa järjestyksessä kuin lies
}
/** Väärennetty tai kumitettu joukko ja rakennus sellaisena kuin se oli piirroksessa. */
export interface LieUnit { kind: UnitKind; x: number; y: number; faction: Faction; color?: number }
export interface LieHouse { kind: BuildingKind; x: number; y: number; size: number; faction: Faction; color?: number }
/** Yhden väärennöksen paikat kartalla. Tyhjät kentät puuttuvat. */
export interface RevealLie {
  by?: Team;                 // tekijän puoli katsojan kannalta. Puuttuu alun tiedustelijalta, jonka piirrosta kukaan pelaaja ei väärentänyt
  color?: number;            // tekijän tunnusväri, kun pelaajia on yli kaksi
  delivered: boolean;
  tiles?: number[];          // ruutu ja sen väärä maasto vuorotellen
  units?: LieUnit[]; goneUnits?: LieUnit[];
  houses?: LieHouse[]; goneHouses?: LieHouse[];
  mines?: Vec[]; goneMines?: Vec[]; // merimiinat
  order?: { kind: LetterView['kind']; from: Vec; to: Vec | null; was: Vec | null }; // to = väärennetty kohde, was = alkuperäinen
}

// ---- Väärentäminen (docs/VAIHE3.md) ----
export type MapEdit =
  | { type: 'terrain'; tile: number; value: number } // T.GRASS, FOREST, MOUNTAIN, WATER, BRIDGE tai UNKNOWN
  | { type: 'addMark'; kind: UnitKind; x: number; y: number }
  | { type: 'removeMark'; id: number }
  | { type: 'addBuilding'; kind: BuildingKind; x: number; y: number }
  | { type: 'removeBuilding'; id: number }
  | { type: 'addMine'; x: number; y: number }
  | { type: 'removeMine'; id: number };
/** Lähetin käsky sellaisena kuin sen voi lukea ja kirjoittaa uudestaan. */
export interface LetterView { kind: 'move' | 'attack' | 'stop'; at: Vec | null; stance?: Stance; unitKinds: UnitKind[]; from: Vec; recipients: LetterRecipient[]; owner?: PlayerId }
export type Letter = Pick<LetterView, 'kind' | 'at' | 'stance'> & { recipients?: number[] }; // recipients = saajien tunnukset, puuttuu = alkuperäiset
/** Käskyn saaja ilman paikkaa: sen hallitsija tietää vain omalta kartaltaan. on = saa käskyn, added = ei kuulunut alkuperäiseen käskyyn. */
export interface LetterRecipient { id: number; kind: UnitKind; on: boolean; added?: true }
/** far = sorcerer ei ole kantamalla, limit = muutoksia on liikaa, mana = mana ei riitä */
export type ForgeResult = 'ok' | 'far' | 'limit' | 'mana' | 'notPossible';

// ---- Julkinen rajapinta, toteutus tiedostossa game.ts ----
/** unknown = paikkaa ei näy kartalla eikä reaaliajassa */
export type PlaceResult = 'ok' | 'blocked' | 'unknown';
export type TrainResult = 'ok' | 'gold' | 'wood' | 'food' | 'queueFull' | 'notPossible' | 'requires' | 'limit';
  /** Ottelun asetelma: 1 vs. 1 (2 pelaajaa), 2 vs. 2 (4 pelaajaa) tai FFA (2–6 pelaajaa). */
export interface MatchSetup {
  seed: string;
  mapSize?: number; // kartan sivun pituus ruutuina, oletus MAP_SIZE (96)
  mapKind?: MapKind; // oletus 'classic'. 'archipelago' vaatii vähintään suuren kartan eikä salli harjoitusvihollista (control: 'script').
  teamSpawn?: TeamSpawnMode; // 2 vs. 2 -sijoittelu: 'sides' (tiimit omilla puolillaan) tai 'random' (kaikki satunnaisesti)
  ffa?: boolean; // true = kaikki kaikkia vastaan -ottelu (enintään 6 pelaajaa)
  // paikka listassa on pelaajan numero. bot = tekoäly pelaa paikkaa: sen reittejä ei lasketa, ellei joku ihminen voi nähdä sen näkymää.
  players: { faction: Faction; team: Team; control: 'seat' | 'script'; color?: number; name?: string; bot?: boolean }[];
  forgedStart?: boolean; // alussa palaavan scoutin piirros on väärennetty
  seasons?: boolean;     // vuodenajat päällä (oletus true)
  dayNight?: boolean;    // päivä ja yö päällä (oletus true)
  startSeason?: Season;  // aloitusvuodenaika (oletus 'summer'; jos seasons=false, pysyvä vuodenaika)
  startNight?: boolean;  // aloitetaanko yöstä (oletus false; jos dayNight=false, pysyvä yö)
  climatePace?: ClimatePace; // kausien ja päivä–yö-syklin kesto ('short'=0.5×, 'normal'=1×, 'long'=2×)
}
export interface MatchHandle {
  /** Etenee yhden askeleen kaikille. Anna saman askeleen käskyt ensin pelaajan numeron järjestyksessä: silloin ottelu on toistettavissa. */
  step(): void;
  /** Pelaaja luovuttaa: hänen kuninkaansa kuolee seuraavalla askeleella. */
  resign(id: PlayerId): void;
  /** Pelaajan oma rajapinta. Kaikki siinä koskee vain häntä. */
  seat(id: PlayerId): Game;
  /** Katsojan näkymä pudonneelle pelaajalle FFA-ottelussa. */
  spectatorView?(viewer: PlayerId, mode: SpectatorMode, target?: PlayerId): GameView;
  readonly tick: number;
  readonly over: boolean;
  /** Putosiko pelaaja kesken FFA-ottelun. Sama kuin seat(id).view().eliminated, mutta näkymää ei tarvitse laskea. */
  eliminated?(id: PlayerId): boolean;
  /** Tarkistussumma koko simulaation tilasta: sama syöte samasta alusta antaa saman summan. */
  checksum?(): string;
  /** Unohtaa simulaation välitulokset. Kuvasta jatkava ottelu aloittaa ilman niitä, joten toistettavissa oleva ottelu unohtaa ne samoilla askelilla. */
  forget?(): void;
  /** Tilan kuva luojan paluuta varten (image.ts). extra = tekoälyjen muistit. Kutsu ensin forget(). */
  takeImage?(extra: readonly object[]): MatchImage;
  /** Avaa kuvan samoilla asetuksilla juuri luotuun otteluun. Heittää virheen, jos kuva ei sovi. */
  openImage?(image: MatchImage, extra: readonly object[]): void;
}

/** Ottelun tila yhdellä askeleella. Pelkkää dataa. */
export interface MatchImage { tick: number; over: boolean; terrainVersion: number; resigned: PlayerId[]; state: StateImage }

/** Alkuvalikon taustapeli: normaali ottelu sekä kaikkinäkevä näkymä esittelyä varten. */
export interface ShowcaseMatch extends MatchHandle {
  omniscientView(perspective?: PlayerId): GameView;
}

/** Yhden pelaajan paikka ottelussa. */
export interface Game {
  readonly seed: string;
  /** Etenee yhden askeleen (1 / TPS sekuntia). Ottelun päätyttyä ei tee mitään. Vain yhden paikan ottelussa, muuten MatchHandle.step(). */
  step(): void;
  /** Pelaajan käsky. Menee heti perille lähelle, kauas lähetin mukana. */
  command(spec: CommandSpec): void;
  view(): GameView;
  /** Tekoälyn muisti: vihollisen rakennukset, jotka pelaaja on nähnyt omin silmin ja joita ei ole sen jälkeen pyyhitty hänen kartaltaan.
   *  Ei kuulu näkymään, joten sitä ei piirretä eikä lähetetä verkkopelin asiakkaalle. Puuttuu asiakkaan pelistä (net/remote-game.ts). */
  remembered?(): { has(buildingId: number): boolean };
  /** Reitti, jonka joukko saisi, jos se käskettäisiin nyt näihin pisteisiin. Laskee vain pelaajan tiedoista,
   *  ei muuta mitään. Lähtee unitIds-joukon suurimman ryhmän tiedetystä paikasta tai kohdasta from. Tyhjä, jos reittiä ei ole. */
  planRoute(unitIds: number[], points: Vec[], from?: Vec): Vec[];
  /** Paikat, joihin joukot asettuisivat vedetylle muodostelmaviivalle pelaajan kartan mukaan. Ei muuta mitään. */
  planFormation(unitIds: number[], line: Vec[], from?: Vec): Vec[];
  /** Voiko rakennuksen sijoittaa tähän (vasen yläruutu) sen mukaan, mitä pelaaja tietää. Ei tarkista varoja. */
  canPlace(kind: BuildingKind, at: Vec): PlaceResult;
  /** Miksi rakennusta ei vielä voi rakentaa: puuttuva edellytys tai null. Ei tarkista varoja. */
  missingFor(kind: BuildingKind): BuildingKind | null;
  /** Lisää joukon, kehityksen tai päivityksen jonoon (count kpl, oletus 1). Maksetaan vasta, kun kohta alkaa jonon kärjessä. */
  train(buildingId: number, kind: ProductKind, count?: number): TrainResult;
  /** Tarkistaa voiko kohdan aloittaa heti ('ok'), puuttuuko vain varoja/ruokaa ('gold'/'wood'/'food') vai onko esto. */
  canTrain(buildingId: number, kind: ProductKind): TrainResult;
  /** Peruu jonon kohdan; jos kohta oli jo alkanut, palauttaa jäljellä olevan osuuden hinnasta. */
  cancelTrain(buildingId: number, index: number): void;
  /** Peruu jonon lopusta alkaen enintään count kpl annetun lajin kohtia (ensin maksamattomat). */
  cancelTrainKind(buildingId: number, kind: ProductKind, count?: number): boolean;
  /** Peruu keskeneräisen rakennustyömaan, vapauttaa sen ruudut ja palauttaa rakentamattoman osuuden hinnasta. */
  cancelBuild(buildingId: number): void;
  /** Asettaa tai poistaa rakennuksen kokoontumispisteen. */
  setRally(buildingId: number, rally: RallyPoint | null): void;
  /** Kytkee jonon toiston: valmistunut joukko palaa jonon perään ja maksetaan, kun se on taas kärjessä. */
  setRepeat(buildingId: number, on: boolean): void;
  /** Käskee tykkitornin ampumaan maapistettä kantamansa sisällä (G), tai null = palaa automaattiseen tulitukseen. */
  aimTower(buildingId: number, at: Vec | null): void;
  /** Vaihtaa rakennuksen tuotantotilan jonon ja kiintiötuotannon välillä. */
  setProdMode(buildingId: number, mode: ProdMode): boolean;
  /** Asettaa yksikkölajin kiintiötavoitteen (0..99) rakennuksessa. */
  setQuota(buildingId: number, kind: UnitKind, target: number): boolean;
  /** Vapauttaa hallitun yksikön heti. */
  release(unitId: number): void;
  /** Lahjoittaa 100 kultaa tai puuta liittolaiselle, kun yhteys on auki. to = vastaanottaja, puuttuu = ensimmäinen
   *  yhä pelaava liittolainen. Palauttaa true, jos onnistui. */
  donate(what: 'gold' | 'wood', to?: PlayerId): boolean;
  /** Hallitun scoutin piirros luettavaksi, tai null, jos sorcerer ei ole kantamalla. */
  openSketch(unitId: number): Chart | null;
  /** Muuttaa piirrosta. Joko kaikki muutokset tehdään tai ei yhtäkään. */
  forgeSketch(unitId: number, edits: MapEdit[]): ForgeResult;
  openLetter(unitId: number): LetterView | null;
  forgeLetter(unitId: number, letter: Letter): ForgeResult;
  /** Heittää virheen, jos ottelu on kesken. */
  reveal(): RevealView;
}

// ---- Devmode (vain yksinpeli, toteutus tiedostossa dev.ts) ----
/** Säännöt, jotka koskevat pelaajaa who. endless ja scriptOff koskevat koko ottelua. */
export interface DevRules {
  who: PlayerId;
  contact: boolean;    // kaikki omat joukot ovat yhteydessä: käskyt perille heti, kuten Futuristic techillä
  free: boolean;       // rakentaminen, koulutus ja korjaus eivät maksa, eikä ruokaraja estä
  fastBuild: boolean;  // aloitettu työmaa valmistuu heti
  fastTrain: boolean;  // jonon kärki valmistuu joka askeleella
  god: boolean;        // omat joukot ja rakennukset eivät ota vahinkoa eivätkä huku
  mana: boolean;       // velhojen mana on aina täynnä
  endless: boolean;    // ottelu jatkuu, vaikka kuninkaita kaatuu
  scriptOff: boolean;  // harjoitusvihollinen ei tee mitään
}
export interface DevPlayer { id: PlayerId; name: string; faction: Faction; team: Team; color: number; seat: boolean; playing: boolean }
/** Joukko tai rakennus sellaisena kuin se oikeasti on. */
export interface DevThing {
  id: number; type: 'unit' | 'building'; kind: UnitKind | BuildingKind; owner: PlayerId;
  x: number; y: number; hp: number; maxHp: number; state: UnitState | null; known: string; // known = omistajan nimi
}
/** Missä pelaajan oma kartta eroaa totuudesta. forged = väärennös, muuten vanhentunut tieto. */
export interface DevLies {
  tiles: { x: number; y: number; believed: number; real: number; forged: boolean }[];
  marks: { x: number; y: number; kind: UnitKind; forged: boolean; now: Vec | null }[];   // now = missä joukko oikeasti on, null = ei missään
  houses: { x: number; y: number; size: number; kind: BuildingKind; forged: boolean }[]; // rakennuksia, joita ei ole
}
export interface DevClimate { season?: Season; night?: boolean; weather?: Weather }
/** Ottelun tallennettu tila. Sisältö on vain dev.ts:n ja snapshot.ts:n asia. */
export interface DevSave { readonly tick: number; restore(): void }
export interface DevHandle {
  readonly rules: DevRules | null;
  setRules(rules: DevRules | null): void;
  players(): DevPlayer[];
  /** Pelaajan näkymä, johon on lisätty koko totuus: maasto, joukot ja rakennukset. */
  truth(view: GameView, me: PlayerId): GameView;
  lies(me: PlayerId): DevLies;
  /** Lähin joukko tai rakennus pisteessä, kenen tahansa. */
  pick(at: Vec): DevThing | null;
  thing(id: number): DevThing | null;
  count(): { units: number; buildings: number };
  /** Palauttaa, montako joukkoa mahtui. */
  spawnUnits(owner: PlayerId, kind: UnitKind, count: number, at: Vec): number;
  spawnBuilding(owner: PlayerId, kind: BuildingKind, at: Vec): PlaceResult;
  /** Poisto ilman kuolemaa. Kuningasta ei voi poistaa. Nämä palauttavat, moneenko toiminto vaikutti. */
  remove(ids: readonly number[]): number;
  kill(ids: readonly number[]): number;
  heal(ids: readonly number[]): number;
  teleport(ids: readonly number[], at: Vec): number;
  give(ids: readonly number[], to: PlayerId): number;
  addResources(owner: PlayerId, gold: number, wood: number): void;
  /** null palauttaa ottelun oman kellon. */
  setClimate(change: DevClimate | null): void;
  /** Kaataa vastapuolen (won) tai oman puolen kuninkaat. Ottelu ratkeaa seuraavalla askeleella. */
  finish(me: PlayerId, won: boolean): void;
  /** extra = oliot simulaation ulkopuolelta, joiden sisältö tallennetaan mukana (tekoälyjen muisti). */
  save(extra: readonly object[]): DevSave;
}

// ---- Tutoriaali ----
/** basics = perusteet (tutorial.ts), special = Erikoisjoukot (tutorial-special.ts), sea = Saaristo (tutorial-sea.ts). */
export type TutorialPart = 'basics' | 'special' | 'sea';
export type TutorialCommandKey =
  | 'move' | 'attack' | 'fight' | 'stop'
  | 'gather' | 'assist' | 'repair'
  | 'stance' | 'queue' | 'formation' | 'patrol'
  | 'returnHome' | 'follow' | 'query' | 'burrow' | 'shieldWall' | 'land' | 'pigeon'
  | 'forgeSketch' | 'forgeLetter' | 'release' | 'looks'
  | 'trap' | 'mine'; // ruutikärryn ansa ja miinojen laskeminen

export interface TutorialPermissions {
  readonly buildings: readonly BuildingKind[];
  readonly products: readonly ProductKind[];
  readonly spells: readonly SpellKind[];
  readonly commands: Readonly<Record<TutorialCommandKey, boolean>>;
}

export interface TutorialChecklistItem {
  readonly id: string;
  readonly done: boolean;
  readonly labelEn: string;
  readonly labelFi: string;
  readonly optional?: boolean; // vapaaehtoinen kohta: vaihe valmistuu ilmankin
}

export interface TutorialSpotlight {
  readonly at: Vec;
  readonly radius: number;
  readonly key: string;
}

export type TutorialUiEvent = 'formation' | 'queue' | 'stance' | 'continue' | 'skip';

export interface TutorialState {
  readonly stepIndex: number;
  readonly stepCount: number;
  readonly stepId: string;
  readonly chapterIndex: number;
  readonly chapterCount: number;
  readonly chapterTitleEn: string;
  readonly chapterTitleFi: string;
  readonly titleEn: string;
  readonly titleFi: string;
  readonly bodyEn: string;
  readonly bodyFi: string;
  readonly tipEn?: string;
  readonly tipFi?: string;
  readonly checklist: readonly TutorialChecklistItem[];
  readonly permissions: TutorialPermissions;
  readonly spotlight: TutorialSpotlight | null;
  readonly canContinue: boolean;
  readonly slowMoHint: boolean;
  /** Kuningas voi kuolla tässä vaiheessa, ja hävityn vaiheen voi aloittaa uudestaan: createTutorial(puoli, osa, stepIndex). */
  readonly canRetry?: boolean;
  /** Omat rakennukset, joita vaihe tarvitsee: niitä ei voi tuhota itse. */
  readonly kept: readonly number[];
}

export interface TutorialGame extends Game {
  tutorialState(): TutorialState;
  notifyTutorial(event: TutorialUiEvent): void;
}
