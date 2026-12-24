// Totuus: mitä pelissä oikeasti on ja tapahtuu. Pelaaja näkee siitä vain sen, minkä belief.ts päästää läpi.
import { Rng } from './rng';
import { BIG_MINE_GOLD, BIG_MINE_SIZE, BIG_MINE_WORKERS, CASTERS, FACTIONS, MINE_GOLD, MINE_SIZE, MINE_WORKERS, NO_UPGRADES, canRow, type Cost } from './data';
import type { Forgery } from './deceit';
import {
  MAP_SIZE, idx, mapSizeOf,
  type AutoCast, type AutoKind, type BuildingKind, type Chart, type CommandSpec, type Faction, type GameView, type HitView, type Job, type LetterView, type MineSpec, type PlayerId, type ProdMode, type ProductKind, type QueueStep, type RallyPoint, type SpellKind, type Stance, type Team,
  type DevRules, type FerryDuty, type MapKind, type SeaSide, type UnitKind, type UnitState, type ResearchKind, type UpgradeKind, type Vec, type Whirlpool, sideColors, type Unqueue,
} from './types';
import { computeRegions, type Regions } from './regions';
import type { IslandSpec } from './archipelago';
import type { Belief } from './belief';
import type { SpellArea } from './weather';
import { createClimate, type ClimateOptions, type ClimateState } from './climate';
import type { Corpse, Memory } from './corpses';
import type { Trip } from './routes';
import { isArmed, isChief, isSupport, powerTable, sketches, type Multipliers, type PowerTable, type Weapon } from './units';

/** Juuri kutsuttu lautta: saman klikkauksen toinen käsky pääsee kyytiin (belief.ts, joinFerry). goal = käskyn kohde, board = nousupaikka, by = matkustajien määräaika. */
export interface FerryJoin { at: number; goal: Vec; board: Vec; by: number; over: Crossing }
/** Lauttamatka sellaisena kuin se suunniteltiin käskyä annettaessa: laituri, purkupaikka ja ruutu, johon joukot nousevat maihin. Vain reittiviivaa varten. */
export interface Crossing { pickup: Vec; drop: Vec; land: Vec; air: boolean }

/** Käskyn yksi vaihe. Sama olio on kaikilla käskyn saajilla, joten sitä ei saa muuttaa. */
export interface Step {
  wet?: true;          // käskettiin rantaveteen: kahlaajien paikat ovat vedessä (orderTargets)
  id: string;              // järjestysnumero ja vaiheen paikka käskyssä
  seq: number;
  kind: QueueStep['kind'];
  points: Vec[];
  dest: Vec;               // paikka, johon ryhmän keskikohta tulee
  slots: Map<number, Vec>; // jokaisen yksikön oma paikka määränpäässä
  fight?: boolean;         // Taistele (F): matkalla pysähdytään taistelemaan, vain tämän vaiheen ajan
  patrol?: boolean;        // partiovaihe: valmistuttuaan se palaa jonon perään, joten partioreitti kiertää loputtomasti
  ground?: boolean;        // attack: ammu maapisteeseen (aluevahinkojoukot)
  targetId: number;        // 0 = ei kohdetta
  own?: boolean;           // attack: kohde on omalla puolella ja tuhotaan (raze.ts)
  spell?: SpellKind;       // cast
  gather?: Gather;
  site?: Site;             // build, assist, repair ja dismantle
  tiles?: Vec[];           // muurin tai portin ruudut järjestyksessä, kun niitä on monta
  line?: boolean;          // true = joukot sijoitettiin vedetylle linjalle (jokaisella oma hyökkäyskeskipiste)
  area?: AreaSpec;         // BAR-tyylinen dynaaminen ympyräalue (repair, assist, gather, attack, fight)
  auto?: true;             // deliver: itse alkanut kuorman vienti työn jälkeen, väistyy jonoon lisätyn työn tieltä
  once?: true;             // jonon edelle otettu vaihe: se ei jää toistuvaan jonoon
  surface?: boolean;       // M.O.L.E:n käskettiin pysyä pinnalla
  mined?: Uint8Array;      // ruudut, jotka laiva kiertää pelaajan karttaan merkittyjen miinojen takia (mines.ts)
  ferry?: number;          // board: autolautan nousu, lautan käskyn numero (ferry.ts)
  ferryBy?: number;        // board: askel, johon mennessä lautan pitää olla noutorannassa, muuten jatketaan ilman sitä (ferry.ts)
  after?: number;     // autolautan jonomatka: aiemman matkan käskyn numero, kun se oli vielä viejällä. Lautta odottaa sitä ennen lähtöään (ferry.ts, awaitsEarlier)
  afterBy?: number;   // mihin asti lautta odottaa sitä
  over?: Crossing;         // board: lauttamatka nousun jälkeen (routes.ts)
  riders?: { seq: number; ids: number[]; back?: Step; hold?: number; call?: FerryJoin; joined?: { id: number; seq: number }[] }; // unload: autolautan purku, matkustajien käskyn numero ja matkustajat (ferry.ts).
  //   back = paluu lautan lähtöpaikkaan, jos kukaan ei tullut kyytiin, hold = tähän askeleeseen asti odotetaan matkustajia, joilla on vielä jonoa ennen nousua (Shift)
  escort?: { id: number; at: Vec }; // unload: matkustajat seuraavat joukkoa id, joka oli kohdassa at, kun purkupaikka valittiin (ferry.ts, chaseLeader)
  ferried?: boolean;       // unload: kyydissä olevien uusi kohde, jonne heidän lauttansa vie heidät. Noutorannassa ei odoteta (ferry.ts)
  mates?: { ship: number; ids: number[]; order: Order; back?: true }[]; // kaukaisten lauttojen matkustajat ja heidän käskynsä. Jos he ehtivät jo maihin, lautta hakee heidät (transport.ts, refetch). back = se on jo palannut purkupaikkaan
  chart: Uint8Array;       // kuninkaan kartta käskyn hetkellä, ei saa muuttaa
  from: Vec;               // missä kuningas oli, kun käsky lähti
}

/** Autolautan odotus noutorannassa: seq = lautan käsky, until = lähtee viimeistään, aboard = kyydissä viimeksi, left = lähti. */
export interface FerryState { seq: number; until: number; aboard: number; left: boolean }
/** Autolautan sukkulointi keräämään viedyille työläisille (ferry.ts). dock = lautan paikka keruusaaren rannassa, board = rannan
 *  kohta, jossa työläiset luovuttavat kuormansa, home = purkupaikka kotisaarella (matkalla sinne), leg = mitä lautta tekee nyt,
 *  lastAt = viimeisin luovutus tai saapuminen laituriin, handed = luovutuksia edellisen lähdön jälkeen. */
/** Autolautan sukkulointi (ferry.ts). leg: toDock = palaa laituriin, dock = ottaa kuormia vastaan, home = vie kuormat kotisaaren
 *  rantaan, unload = purkaa niitä kotisaaren rannassa (Hold.unload). */
export interface Shuttle { workers: number[]; dock: Vec; board: Vec; home: Vec | null; leg: 'toDock' | 'dock' | 'home' | 'unload'; lastAt: number; handed: number }
/** Kuljetuksen ruuman kuormat. unload = purku käynnissä varastosaaren rannassa: alkoi tikillä since paikassa at, ja kuormat
 *  kirjataan tuloiksi aikaisintaan tikillä until (työläisen kävely rannasta varastoon, ferry.ts unloadHold). */
export interface Hold { gold: number; wood: number; unload?: { since: number; until: number; at: Vec } }

/** Käsky sellaisena kuin se lähtee kuninkaalta. */
export interface Order {
  seq: number;
  by: PlayerId;            // kenen käsky
  kind: CommandSpec['kind'];
  append: boolean;         // vaiheet lisätään joukon jonon perään
  first?: true;            // vaiheet tehdään heti, ja keskeytynyt vaihe ja jono jatkuvat niiden jälkeen
  unqueue?: Unqueue;       // jonosta poistettava, vielä aloittamaton rakennus
  steps: Step[];
  stance?: Stance;
  hold?: boolean;
  autocast?: { spell: AutoKind; on: boolean };
  fight?: boolean;
  returnHome?: boolean;
  repeat?: boolean;
  burrow?: boolean;
  shieldWall?: boolean;
  land?: boolean;          // griippiratsastaja laskeutuu tai nousee
  trap?: boolean;
  trapAll?: boolean;
  chart: Uint8Array;
  from: Vec;
}

export interface AreaSpec {
  center: Vec;
  radius: number;
  resource?: 'gold' | 'wood';
}

/** Yksikön meneillään oleva dynaaminen BAR-aluekäsky. */
export interface AreaState {
  kind: 'repair' | 'assist' | 'gather' | 'attack' | 'fight';
  center: Vec;
  radius: number;
  resource?: 'gold' | 'wood';
  arrived: boolean;       // onko yksikkö jo saapunut alueelle (tärkeää, jos alueella ei vielä näkynyt kohteita)
  sweep: Vec[];           // taistelualueen tarkistuspisteet isolle ympyrälle
  sweepI: number;         // seuraavan tarkistuspisteen indeksi
  skip: Set<number>;      // saavuttamattomiksi todetut rakennus-id:t tai ruudut tässä vaiheessa
  groundTree?: boolean;   // katapultin tai pommittajan aluepuiden raivaus
}

// tile = kaivoksen vasen yläruutu tai metsäruutu. held = työläinen pääsi kaivamaan ja pitää kaivospaikkansa kuljetusmatkoillakin (workers.ts)
export interface Gather { kind: 'gold' | 'wood'; tile: number; held?: boolean }
/** Hallitun scoutin kaappauspaikka: säteellä BLIND_RADIUS puolen team rakennukset ja joukot jäävät piirtämättä vapautuksen jälkeenkin. */
export interface Blind { x: number; y: number; team: Team }
/** Kultakaivos. tile = vasemman yläruudun indeksi idx(x, y). gold = jäljellä oleva kulta. */
export interface Mine {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly tile: number;
  gold: number;
  readonly maxGold: number;
  readonly maxWorkers: number;
  readonly big: boolean;
  emptiedBy: number;
}
/** Rakennuspaikka. id = 0, kunnes työmaa on aloitettu. */
export interface Site { id: number; kind: BuildingKind; x: number; y: number }

/** Rakentajan työ. since = milloin paikalla alettiin odottaa. tiles = muurin ruudut, joita on vielä jäljellä.
 *  dodged = on jo siirtynyt muurin toiselle puolelle, jotta ei jää itse umpikujaan. */
export interface BuildJob extends Site { since: number; tiles: Vec[] | null; dodged: boolean; repair?: boolean; dismantle?: true; auto?: true; unitId?: number } // repair = valmista rakennusta tai konetta (unitId) korjataan, dismantle = valmis oma rakennus puretaan (dismantle.ts), auto = aloitti itse (autorepair.ts)

/** Rakennus tai työmaa. Työmaa peittää ruutunsa heti alusta. team on aina omistajan puoli. */
export interface Building {
  readonly id: number; owner: PlayerId; team: Team;
  kind: BuildingKind; // vaihtuu vain päivityksessä (archer towerista cannon tai rocket tower, päärakennuksen tasot)
  readonly x: number; readonly y: number; readonly size: number; // vasen yläruutu
  hp: number; maxHp: number;
  progress: number;  // 0..1
  done: boolean;
  builders: number;  // montako rakensi, korjasi tai purki tällä askeleella
  dismantle?: number; // purkamisen edistyminen 0..1, puuttuu = purkamista ei ole aloitettu (dismantle.ts)
  owed: Cost;        // korjauksen hinnasta vielä maksamatta oleva osuus, alle yksi kumpaakin
  queue: Product[];   // työmaankin jonoon saa lisätä joukkoja; koulutus alkaa, kun rakennus valmistuu
  repeat?: boolean;   // valmistunut joukko palaa jonon perään maksamattomana
  prodMode?: ProdMode;
  quota?: Partial<Record<UnitKind, number>>;
  rally?: RallyPoint | null;
  cool: number; target: number; // torni
  aim?: { at: Vec; tree: boolean }; // tykkitornin käsketty maapiste (G); tree = puuruutu, ampuminen loppuu sen kaaduttua
  attacker: number; attackedAt: number;
  readonly dock?: SeaSide; // telakan merta vasten oleva sivu: laivat lähtevät siltä
  readonly wet?: number;   // telakan vedessä olevat ruudut bitteinä (dy * size + dx), puuttuu = kokonaan maalla
}
/** Jonon kohta. left ja total askelina, cost on maksettu hinta, josta jäljellä oleva osuus palautetaan peruttaessa.
 *  unpaid = aloittamaton jonon kohta, joka maksetaan vasta jonon kärjessä. Sille ei varata ruokaa eikä palauteta mitään. */
export interface Product { kind: ProductKind; left: number; total: number; cost: Cost; unpaid?: true; fromQuota?: true }

/** Käsky, jota yksikkö on juuri toteuttamassa. Työkäskyistä tässä on vain matka paikalle. */
export interface ActiveOrder {
  seq: number;
  kind: 'move' | 'attack';
  points: Vec[];       // viimeinen on oma paikka määränpäässä
  leg: number;
  center: Vec;         // määränpää ennen ryhmän jakamista omille paikoille
  dest: Vec;           // ryhmän keskikohta kuljettavassa ruudussa
  home: boolean;       // käskyt on täytetty, ja joukko kävelee kotiin
  from: Vec;           // missä kuningas oli, kun käsky lähti
  onsite: boolean;     // hyökkäysalueelle on päästy
  arrivedAt: number;   // milloin omalle paikalle päästiin, 0 = ei vielä
  fakeTree?: true; // kohteeksi käskettiin valepuu, joka on naamioitunut ruutikärry
  targetId: number;
  seenAt?: number;     // milloin puoli näki käsketyn kohteen viimeksi (combat.ts): sen perässä pysytään vain näkyvissä
  aimed?: true;        // ampumapaikkaa omalta puolelta on jo haettu tai siellä on käyty (combat.ts)
  bank?: 'shot' | 'left'; // ampunut omalta rannalta joen yli, tai lähtenyt sieltä kiertämään kohteen perään (combat.ts, banked)
  own?: boolean;       // kohde on omalla puolella ja tuhotaan (raze.ts)
  ground?: boolean;    // ampuu suoraan maapisteeseen center
  groundTree?: boolean; // katapultti tai pommittaja ampuu puuruutuun ja lopettaa, kun se kaatuu
  patrol?: boolean;    // partiomatka: taistelee matkalla tulitilan mukaan ja palaa sitten reitille
  areaRadius?: number; // dynaamisen aluehyökkäyksen / aluetaistelun säde
  march?: string;      // yhteisen marssin tunnus (step.id), kun ryhmässä on >= 2 yksikköä
  fleet?: true;        // marssi on lippulaivan johtama laivasto: muut laivat pitävät paikkansa sen ympärillä (movement.ts)
  startRem?: number;   // jäljellä oleva matka vaiheen alussa marssin etenemistä varten
}

/** Osa matkaa, jolle joukko on käsketty: käskyn kartta ja pisteet. */
export interface RouteLeg { seq: number; chart: Uint8Array; points: Vec[] }
/** since = montako tarkistettua paikkaa lähetillä oli, kun saaja lisättiin: niistä ei vielä etsitty sitä. */
export interface CourierTarget { id: number; kind: UnitKind; at: Vec; route: RouteLeg[]; leads: Vec[] | null; since?: number }
/** Mitä lähetti näki joukosta käskyn antaessaan. */
export interface Report {
  unitId: number; kind: UnitKind; x: number; y: number; hp: number;
  before: UnitState; state: UnitState; stance: Stance; hold: boolean; returnHome: boolean; repeat: boolean; autocast: AutoCast; burrowed: boolean; shieldWall: boolean; landed: boolean;
  trap: boolean; trapAll: boolean; fakeTree: boolean;
  aboard: number; cargo: number[];
  job: Job | null; carrying: Gather['kind'] | null;
  duty?: FerryDuty;         // autolautan tehtävä (ferry.ts)
  loads?: { gold: number; wood: number }; // autolautan ruuman kuormat, puuttuu tyhjältä
  followId: number;
  mana: number; cloakUntil: number; looks: UnitKind | null;
  tick: number;
  ahead: RouteLeg[];        // minne joukko on menossa
  trip: Trip | null;        // vaihe, jota joukko on tekemässä
  queue: Step[];            // vaiheet sen jälkeen
  missed?: true;            // laiva oli jo vienyt joukon pois, joten käsky jäi väliin
}
/** Lähetin tehtävä. */
export interface Courier {
  order: Order;          // se, minkä omistaja lähetti: hänen kertomuksensa syntyy aina tästä
  forged: Order | null;  // se, minkä joukot saavat, jos käsky on väärennetty
  todo: CourierTarget[];
  dropped: CourierTarget[]; // alkuperäiset saajat, joilta väärentäjä jätti käskyn pois: lähetti väittää silti vieneensä sen (claims.ts)
  added: Set<number>;       // väärentäjän lisäämät saajat: näistä lähetti ei kerro omistajalle mitään
  current: number; // joukko, jota etsitään juuri nyt
  checked: Vec[];
  reports: Report[];
  lost: number[];
  found: { leg: number; x: number; y: number }[]; // missä käsky on jo annettu
  home: boolean;   // paluumatkalla
  sentAt: number;
}

/** Kuninkaan tai komentajan jonossa oleva kaukokäsky, joka ojennetaan viestinviejälle kohtaamisessa. */
export interface Dispatch {
  order: Order;
  pendingSeq: number;        // b.pending:n seq perumista varten
  messengerId: number;       // varatun viestinviejän id
  mLive: boolean;            // tiesikö viestinviejä lähteä vastaan (oli yhteydessä)
  lastAt: Vec;               // viestinviejän viimeisin tunnettu paikka
  targets: { id: number; kind: UnitKind; at: Vec; route: RouteLeg[] }[];
  stuckTicks: number;        // laskuri, jos reitti on täysin poikki
}
/** Kuninkaansa menettäneen nouto liittolaisen kuninkaalta. Kuningas ei kävele vastaan eikä hänen omiin käskyihinsä kosketa. */
export interface Errand extends Dispatch { chief: Unit }

/** Vihollisen hallinta. shadow = yksikkö sellaisena kuin omistaja sen yhä luulee olevan: sen asetukset, vaiheet ja tieto maastosta.
 *  Omistajan käskyt menevät sille. Paikka ja kunto päivittyvät oikeasta. */
export interface Thrall {
  until: number; total: number; by: number; struck: boolean; readonly shadow: Unit; // total = koko kesto askelina, by = loitsinut sorcerer, struck = on lyönyt omistajan puolta
  limit?: Vec;   // kaappauspaikka, kun oppilas otti piirtäjän hallintaan: piirros näkyy ja muuttuu vain sen ympäriltä (PUPIL_FORGE)
  wait?: number; // automaattihallinnan saalis odottaa velhon luona, kunnes isäntä käskee sitä. Arvo on orderSeq kaappaushetkellä
}

/** Oppilaan ylennys. left ja total askelina, cost on maksettu hinta, josta jäljellä oleva osuus palautetaan, jos sanctum tuhoutuu. */
export interface Promotion { left: number; total: number; cost: Cost }

/** Viimeisin hetki, jolloin hallitsija olisi voinut väärentää yksikön piirroksen tai käskyn, ja sorcerer, jonka mana siihen kuluu.
 *  Kesken jäänyt muokkaus ehtii tämän avulla perille (deceit.ts). */
export interface Pen { tick: number; by: PlayerId; thing: Chart | Courier; caster: Unit; limit?: Vec }

export interface Unit {
  readonly id: number; owner: PlayerId;
  kind: UnitKind; // vaihtuu vain, kun velhon oppilas ylennetään (promote.ts)
  master: PlayerId; team: Team; // kenen käskyjä tottelee ja kenen puolella taistelee. Muu kuin omistaja vain hallinnan aikana
  thrall: Thrall | null;
  pen: Pen | null;
  x: number; y: number; px: number; py: number;
  hp: number; dead: boolean;
  rooted: boolean; // ei liiku koskaan (vihollisen kuningas)
  stance: Stance; hold: boolean; returnHome: boolean; repeat: boolean; // hold = pitää paikkansa (BAR Hold position)
  autocast: AutoCast; // velhon ja manaajan automaattiloitsut sekä automaattikorjaus. Olio vaihdetaan aina uuteen, joten varjo voi jakaa sen

  // Käskyt
  orderSeq: number;           // viimeisin käsky, joka korvasi aiemmat. Sitä vanhemmat eivät enää vaikuta
  stanceSeq: number; holdSeq: number; homeSeq: number; repeatSeq: number; burrowSeq: number;
  autocastSeq: Readonly<Record<AutoKind, number>>; shieldSeq: number; landSeq: number; trapSeq: number; trapAllSeq: number;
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
  followId: number;            // seurattavan yksikön id, 0 = ei seuraa ketään
  followWork: boolean;         // true = nykyinen rakentaminen tai keruu alkoi seurannan kautta
  followLast: Vec | null;      // seurattavan viimeisin paikka lähettien etsintää varten
  area: AreaState | null;      // aktiivinen dynaaminen BAR-aluekäsky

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
  mx: number; my: number;  // edellisen askeleen toteutunut siirtymä: tästä ampuja ennakoi liikkeen
  checkX: number; checkY: number; stuck: number;
  stunUntil: number;   // tainnutettu tähän askeleeseen asti: ei liiku, lyö eikä loitsi (kilpimiehen torjunta)
  ghostUntil: number;  // ei väistele muita tähän asti (ruuhkan purku)

  // Taistelu
  target: number;
  engageFrom: Vec | null;
  pauseUntil: number;
  cool: number;
  attacker: number; attackedAt: number; foughtAt: number;
  rejected: Map<number, number>; // kohde -> askel, johon asti sitä ei yritetä
  repairAt: number;              // automaattikorjaus odottaa vaaran jälkeen tähän askeleeseen

  siege: number;       // rakennus, jota lyödään, 0 = ei mitään
  shoreTarget: number; // joukko tai rakennus, jota laivan maatykki ampuu (Stats.shore), 0 = ei mitään
  repairOwed: Map<PlayerId, Cost>; // koneen korjauksen hinnasta maksamatta oleva osuus maksajittain

  // Kilpimies (shield.ts)
  shieldWall: boolean; // kilpimuuri: puolet nopeudesta, suojaa takana olevia nuolilta
  parryAt: number;     // askel, josta alkaen seuraavan lähitaisteluiskun voi torjua

  // Työ
  gather: Gather | null;                 // jatkuu, kunnes toisin käsketään
  build: BuildJob | null; // menee keruun edelle
  carrying: Gather['kind'] | null;
  worked: number;      // askelia tämän kuorman parissa
  spot: Vec | null;    // paikka, johon työn takia kävellään
  misses: number;      // montako paikkaa osoittautui huonoksi
  restUntil: number;
  fleeUntil: number;   // työläinen on paossa tähän asti

  // M.O.L.E
  burrowed: boolean;
  wantBurrow: boolean; // mihin pyritään: ero burrowed-tietoon aloittaa kaivautumisen tai nousun
  autoDig: boolean;    // kaivautui itse hyökkäystä varten ja nousee sen lopuksi
  turnUntil: number;   // kaivautuminen tai nousu kesken, 0 = ei
  mound: { x: number; y: number; tick: number } | null; // tuorein kohouma
  exposedUntil: number; // vakooja on paljastunut tähän asti

  // Griippiratsastaja (griffins.ts). turnUntil on laskeutumisen ja nousun kello samoin kuin M.O.L.E:lla
  landed: boolean;     // maassa: kerros 'ground', ei liiku ennen nousua
  wantLand: boolean;   // mihin pyritään: ero landed-tietoon aloittaa laskeutumisen tai nousun
  diveAt: number;      // seuraava syöksyisku on valmis tällä askeleella

  roost: number;       // viestikyyhkyn kotirakennus (pigeons.ts), 0 = ei kotia. Kotona ollessa myös aboard on tämä

  // Ruutikärry (powder.ts)
  trap: boolean;       // ansa: paikallaan seisova kärry naamioituu puuksi
  trapAll: boolean;    // myös viestinviejät ja tiedustelijat laukaisevat ansan
  fakeTree: number; // valepuun tunnus, jonka vihollinen näkee, 0 = ei naamiossa
  mined: Uint8Array | null; // laivan kiertämät miinaruudut viimeisimmästä käskystä
  minesGone: Set<number>;   // piirtäjä: kadonneiksi nähdyt miinat, jotka poistuvat pelaajan kartalta piirroksen mukana

  // Huijaaminen
  mana: number; castAt: number; castWait: number; // sorcerer. castAt = viimeisin loitsu, castWait = mistä lähtien manaa on odotettu, 0 = ei odota
  cloakUntil: number;                     // näkymättömyyden loppu
  looks: UnitKind | null;                 // miltä valejoukko näyttää
  letGo: { team: Team; at: number } | null; // minkä puolen hallinnasta yksikkö viimeksi vapautui: automaattihallinta ei kaappaa sitä heti uudestaan
  unmasked: boolean;                      // vihollinen on nyt niin lähellä, että tunnistaa valejoukon

  safe: boolean;           // alussa saapuva scout tai oppilas, jota vihollinen ei huomaa ennen kuin se on perillä
  sparedBy: Team | null;   // tämän puolen joukot, tornit ja räjähdykset eivät vahingoita hallittua scoutia tai viestinviejää ennen perille pääsyä
  sketch: Chart | null;    // scoutin piirros
  blind: Blind[];          // hallinnan jälkeen piirros ei näytä näillä alueilla hallinneen puolen rakennuksia eikä joukkoja (scouts.ts)

  // Manaaja ja luurangot (corpses.ts)
  raised: { from: UnitKind; by: number; until: number; hp: number; damage: number; arrow: number } | null; // luuranko: kenestä ja kenen nostama, milloin hajoaa, oma kesto, vahinkokerroin ja sen lisä nuolten tasoa kohti
  learned: Memory[];       // manaajan kuolleilta lukemat tiedot ja nähdyt kuninkaan kaatumiset, joita pelaaja ei ole vielä saanut

  // Merellä
  readonly oars: boolean;  // Saariston lähetti tai scout: soutaa vedessä omalla veneellään (kulkutapa 'row')
  wade: boolean;           // reitti tai laivan lyöminen vie rantaveteen: kulkutapa on 'wade' (movement.ts, plan)
  wading: boolean;         // seisoo juuri nyt rantavedessä: hitaampi ja haavoittuvampi; päivittyy liikkeen jälkeen
  rowing: boolean;         // soutaa juuri nyt vedessä (kerros 'sea'); päivittyy liikkeen jälkeen
  dived: boolean;          // sukellusvene yli SUB_SHORE ruudun päässä maasta (kerros 'deep'); päivittyy liikkeen jälkeen (naval.ts)
  iceSlow: number;         // laiva rikkoo jäätä: kulkee puolella nopeudella tähän askeleeseen asti (naval.ts)
  iceDodge: number;        // laiva kiertää jäällä seisovaa joukkoa tähän askeleeseen asti: ei oikaise reitillä (movement.ts)
  iceStuck: number;        // jääsilta jäätyi laivan ympärille: ei liiku eikä riko jäätä ennen tätä askelta (weather.ts)
  icePlow: number;         // jääruutu, jolla seisovan joukon läpi laiva on päättänyt mennä, koska kiertotietä ei ole. -1 = ei mikään

  // Kuljetus (transport.ts)
  aboard: number;          // kuljetus, jonka kyydissä yksikkö on, tai sanctum, jossa oppilas ylennetään, tai viestikyyhkyn kotirakennus. 0 = ei missään näistä
  promotion: Promotion | null; // oppilaan ylennys on käynnissä sanctumin (aboard) sisällä
  cargo: number[];         // kuljetuksen kyydissä olevat nousujärjestyksessä
  ferry: FerryState | null; // autolautta noutorannassa (ferry.ts)
  landing?: { ids: number[]; at: Vec; shore: Vec }; // kuljetuksen viimeisin purku: ketkä, missä kuljetus oli ja mihin he nousivat (transport.ts, refetch)
  shuttle: Shuttle | null; // autolautta sukkuloi keräävien työläisten kuormia kotisaarelle (ferry.ts)
  loads: Hold | null; // kuljetuksen ruumassa olevat kuormat, jotka se purkaa kotisaaren rantaan (ferry.ts)
  unqueued?: (Unqueue & { seq: number })[]; // jonosta poistetut rakennukset, joiden rakennuskäsky on vielä matkalla (orders.ts)
  missedOrders?: number[]; // jonokäskyt, jotka tulivat perille vasta, kun laiva oli jo vienyt joukon pois: joukko kertoo niistä, kun siihen on yhteys (belief.ts)
  rode?: Step;             // nousu, jolla joukko on autolautan kyydissä: aiemmin annettu käsky voi tulla perille vasta kyydissä (orders.ts)
  courier: Courier | null; // viestinviejän käskymatka
  dispatches: Dispatch[];  // kuninkaan/komentajan jonossa olevat käskyt, jotka ojennetaan viestinviejille
  meetChiefId: number;     // viestinviejä kävelee tämän kuninkaan/komentajan luo hakemaan käskyä, 0 = vapaa
}

/** Lentävä ammus (shots.ts). Lentää pisteestä from pisteeseen to, mutta räjähtää jo matkalla, jos osuu johonkin. */
export interface Shot {
  id: number; from: Vec; to: Vec;
  x: number; y: number; px: number; py: number; z: number; pz: number; // paikka ja korkeus nyt ja askelta aiemmin
  length: number; step: number; steps: number; // koko matka ruutuina, lennetyt ja kaikki askeleet
  born: number; team: Team; weapon: Weapon; damage: number; attacker: number;
}

/** Tapahtuma, joka kuuluu omistajalle. Belief päättää, kuuleeko hän tai joku muu siitä. */
/** Merimiina vedessä. gone = räjähtänyt, raivattu tai alusta asti väärennetty: vain kartan päivitystä varten (mines.ts). */
export interface SeaMine { id: number; owner: PlayerId; team: Team; x: number; y: number; gone?: boolean }

export interface News {
  kind: 'done' | 'gold' | 'wood' | 'occupied' | 'unreachable' | 'requires' | 'attacked' | 'destroyed' | 'noTrees' | 'researched' | 'exposed'
    | 'mana' | 'wasted' | 'repair' | 'mineEmpty' | 'mineDepleted' | 'mineFull' | 'noShore' | 'noDrop' | 'betrayed' | 'caught' | 'promoteLack' | 'promoted' | 'seaMineMax' | 'seaMineGold'
    | 'noCorpse' | 'skeletonLimit' | 'noMemory' | 'emptyMemory' | 'noBridge' | 'dismantled' | 'ferryLate' | 'ferryEmpty' | 'holdLost';
  owner: PlayerId;
  by?: PlayerId;      // betrayed: liittolainen, joka hyökkää
  unit?: UnitKind;    // betrayed: kohteena oleva joukko, caught: automaattihallinnan saalis
  what: BuildingKind | null;
  research?: UpgradeKind | ResearchKind;
  wood?: number;      // dismantled: palautettu puu, holdLost: ruuman mukana menetetty puu
  gold?: number;      // holdLost: ruuman mukana menetetty kulta
  at: Vec;
  unitId: number; // 0 = koskee rakennusta, josta tiedetään aina
}

/** Kaikki pelaajakohtainen (docs/PELAAJAT.md). */
export interface Player {
  readonly id: PlayerId; readonly team: Team; readonly faction: Faction;
  readonly control: 'seat' | 'script'; // seat = käskyt tulevat Game-rajapinnasta, script = enemy.ts:n harjoitusvihollinen
  readonly bot: boolean;   // tekoäly pelaa Game-rajapinnan kautta (MatchSetup): sen piirrettäviä reittejä ei tarvita aina
  readonly color: number;
  readonly name: string;
  gold: number; wood: number;
  upgrades: Record<UpgradeKind, number>; // valmiit kehitystasot
  research: ResearchKind[];              // valmiit viisaiden tornin kehitykset
  multipliers: Multipliers; power: PowerTable;
  readonly base: Vec;      // aloituspaikka
  king: Unit;              // sama yksikkö myös kuoltuaan
  left: boolean;           // luovutti tai katosi lopullisesti (MatchHandle.resign)
  heir: PlayerId | null;   // liittolainen, jolle lähteneen omaisuus siirtyi (katsojatila)
  errands: Errand[];       // noudot liittolaisen kuninkaalta, kun oma on kuollut
  eliminated: boolean;     // true, kun pelaaja putosi kesken FFA-ottelun
  ours: Set<number>;       // ruudut, joiden viimeisin rakennus on tai oli oma: niistä tiedetään aina
  belief: Belief | null;   // null = script, joka tuntee maaston aina
  ids: { next: number };   // seuraavan yksikön tai rakennuksen id
}
export type PlayerSetup = Pick<Player, 'team' | 'faction' | 'control' | 'base'> & { color?: number; name?: string; bot?: boolean };

/** Kohouma maassa. Katsojan näkökulma (TrailView) lasketaan vasta näkymään. */
export interface Trail { x: number; y: number; tick: number; owner: PlayerId; master: PlayerId; team: Team }

/** seenBy = puolet, jotka näkivät loitsussa kummankin pään. Ilman sitä ratkaisee pelkkä valo. */
/** by = puoli, joka ampui maapisteeseen: se näkee laukauksensa, vaikka piste olisi pimeässä. */
export type Hit = HitView & { seenBy?: boolean[] };

/** Ammutun viestikyyhkyn kirje. team = lähettäjän puoli, letter = käsky sellaisena kuin joukot olisivat sen saaneet.
 *  holder = kirjeen poiminut joukko, 0 = kirje on vielä maassa. */
export interface FallenLetter { holder: number; id: number; x: number; y: number; until: number; team: Team; letter: LetterView }

export interface World {
  readonly mapSize: number;
  readonly mapKind: MapKind;
  /** Saaret ja merialueet oikeasta maastosta ottelun alussa. Maan ja veden raja ei muutu, joten numerointi pysyy oikeana (regions.ts). */
  readonly regions: Regions;
  /** Saariston saaret siinä järjestyksessä kuin kartta ne loi (archipelago.ts). Mantereella tyhjä. */
  readonly islands: readonly IslandSpec[];
  readonly ffa: boolean;
  readonly colored: boolean; // näkyykö pelaajien tunnusvärit: FFA ja yli kahden pelaajan joukkueottelut
  tick: number;
  rng: Rng;
  players: Player[];       // paikka listassa on pelaajan id
  ground: Uint8Array[];    // oikea maasto kunkin puolen kannalta: oman puolen portti on GATE, muiden BUILDING
  occupied: Int32Array;    // ruudun rakennuksen id, 0 = ei mitään
  mines: Mine[];           // 2×2- tai 3×3-kultakaivokset (vasen yläruutu, koko ja jäljellä oleva kulta)
  readonly whirlpools: Whirlpool[]; // pyörteet vesistöissä
  buildings: Building[];
  chopped: Map<number, number>; // metsäruudusta jo otettu puu
  changed: { tile: number; owner: PlayerId | null }[]; // tällä askeleella muuttuneet ruudut. owner = kenen rakennus muuttui
  news: News[];
  plans: number;           // tällä askeleella reittihakuihin käytetty työ
  units: Unit[];           // elossa olevat, syntymäjärjestyksessä
  byId: Map<number, Unit>;
  seaMines: SeaMine[];
  nextSeq: number;         // kaikkien käskyillä on yhteinen numerointi, joten kahden käskyn järjestys on aina selvä
  hits: Hit[];
  shots: Shot[];
  trails: Trail[];         // kohoumat, vanhin ensin
  fallen: Unit[];          // tällä askeleella kuolleet
  letters: FallenLetter[]; // ammuttujen viestikyyhkyjen kirjeet maassa (pigeons.ts)
  corpses: Corpse[];       // maassa olevat kaatuneet, vanhin ensin
  forgeries: Forgery[];    // väärennökset, jotka kerrotaan vasta lopuksi
  spellAreas: SpellArea[]; // säävelhon loitsujen alueet, vanhin ensin (weather.ts)
  climate: ClimateState;   // vuodenajat, päivä–yö, jää, lumijäljet ja muta
  /** Tutoriaalin vaiheen tarvitsemat pelaajan rakennukset, joita hän ei voi tuhota itse (tutorial-needs.ts). Tavallisessa ottelussa puuttuu. */
  kept?: ReadonlySet<number>;
  dev: DevRules | null;    // yksinpelin devmoden säännöt, null = tavallinen ottelu (dev.ts)
}

/** Onko devmoden sääntö voimassa tällä pelaajalla. Tavallisessa ottelussa aina epätosi, samoin verkkopelin asiakkaan vajaassa maailmassa (net/local.ts). */
export const devRule = (w: World, rule: 'contact' | 'free' | 'fastBuild' | 'fastTrain' | 'god' | 'mana', who: PlayerId): boolean =>
  w.dev?.who === who && w.dev[rule];

const ID_BLOCK = 1_000_000;

/** Karttatyyppi ja Saariston saaret maailmaa luotaessa. Oletus on Manner ilman saaria. */
export interface MapInfo { mapKind?: MapKind; islands?: readonly IslandSpec[] }

/** Kuninkaat lisää kutsuja. */
export function createWorld(
  terrain: Uint8Array, setups: PlayerSetup[], mines: readonly MineSpec[], rng: Rng,
  whirlpools: Whirlpool[] = [], ffa = false, climate: boolean | ClimateOptions = true, dayNight = true,
  info: MapInfo = {},
): World {
  // Yhteisestä numeroinnista toinen paikka voisi päätellä, montako joukkoa muut ovat tehneet. Siksi usealla paikalla on omat numerot.
  const shared = { next: 1 }, many = setups.filter((p) => p.control === 'seat').length > 1;
  const sides = sideColors(setups.map((p) => p.team)), isFfa = ffa || new Set(setups.map((p) => p.team)).size > 2;
  const players = setups.map(({ team, faction, control, base, color, name, bot }, i): Player => ({
    id: i as PlayerId, team, faction, control, bot: bot === true, color: color ?? (isFfa ? i : sides[i]!), name: name ?? `Pelaaja ${i + 1}`, base,
    gold: 0, wood: 0, upgrades: { ...NO_UPGRADES }, research: [], multipliers: FACTIONS[faction], power: null!,
    king: null!, left: false, heir: null, errands: [], eliminated: false, ours: new Set(), belief: null, ids: many ? { next: i * ID_BLOCK + 1 } : shared,
  }));
  players.forEach(refreshPower);
  const N = mapSizeOf(terrain);
  const teamCount = Math.max(2, ...setups.map((p) => p.team + 1));
  const ground = Array.from({ length: teamCount }, (_, i) => (i === 0 ? terrain : terrain.slice()));
  return {
    mapSize: N,
    mapKind: info.mapKind ?? 'classic',
    regions: computeRegions(terrain),
    islands: info.islands ?? [],
    ffa: isFfa, colored: isFfa || setups.length > 2,
    tick: 0, rng, players, ground, occupied: new Int32Array(N * N),
    mines: mines.map((m) => {
      const big = Boolean(m.big || (m.size ?? MINE_SIZE) >= BIG_MINE_SIZE);
      const size = m.size ?? (big ? BIG_MINE_SIZE : MINE_SIZE);
      const maxGold = m.gold ?? (big ? BIG_MINE_GOLD : MINE_GOLD);
      const maxWorkers = m.maxWorkers ?? (big ? BIG_MINE_WORKERS : MINE_WORKERS);
      return { x: m.x, y: m.y, size, tile: idx(m.x, m.y, N), gold: maxGold, maxGold, maxWorkers, big, emptiedBy: 0 };
    }),
    whirlpools: whirlpools.map((wh) => ({ ...wh })),
    buildings: [], chopped: new Map(), changed: [], news: [], plans: 0,
    units: [], byId: new Map(), nextSeq: 1, hits: [], shots: [], trails: [], fallen: [], letters: [], corpses: [], forgeries: [], seaMines: [],
    spellAreas: [], climate: createClimate(N, climate, dayNight), dev: null,
  };
}

/** Laskee yksiköiden arvot uudestaan, kun kehitystaso muuttuu. Koskee heti myös kaukana olevia. */
export function refreshPower(p: Player): void { p.power = powerTable(p.multipliers, p.upgrades); }

/** Vastapuolen pelaajat. */
export const rivalsOf = (w: World, team: Team): Player[] => w.players.filter((p) => p.team !== team);
/** Oman puolen muut pelaajat (liittolaiset). */
export const alliesOf = (w: World, id: PlayerId): Player[] => {
  const team = w.players[id].team;
  return w.players.filter((p) => p.team === team && p.id !== id);
};
/** Elossa olevat puolet (vähintään yksi kuningas elossa). */
export function aliveTeams(w: World): Team[] {
  const seen = new Set<Team>();
  for (const p of w.players) if (!p.king.dead) seen.add(p.team);
  return [...seen];
}
/** Pelaako pelaaja yhä: oma tai liittolaisen kuningas elää, eikä hän ole lähtenyt tai pudonnut. Oman kuninkaan kuolema ei yksin lopeta peliä. */
export const isPlaying = (w: World, p: Player): boolean =>
  p.heir === null && !p.eliminated && (w.dev?.endless === true || w.players.some((o) => o.team === p.team && !o.king.dead));
/** Liittolaisten elävät kuninkaat, jotka välittävät pelaajan käskyjä oman kuninkaan kuoltua. Tyhjä, kun oma elää. */
export const lentKings = (w: World, id: PlayerId): Unit[] => {
  const p = w.players[id];
  return p.king.dead && isPlaying(w, p) ? alliesOf(w, id).filter((a) => !a.king.dead).map((a) => a.king) : [];
};
/** Onko koko ottelu ratkennut (enintään yksi puoli elossa). */
export const matchOver = (w: World): boolean => !w.dev?.endless && aliveTeams(w).length <= 1;
/** Ottelun tulos puolen kannalta. Puoli häviää, kun sen kaikki kuninkaat ovat kaatuneet. Jos viimeiset kaatuvat samalla askeleella, kumpikin voittaa. */
export function resultFor(w: World, team: Team): GameView['result'] {
  if (w.dev?.endless) return null;
  const alive = aliveTeams(w);
  if (alive.length === 0) return 'won';
  if (alive.length === 1) return alive[0] === team ? 'won' : 'lost';
  return alive.includes(team) ? null : 'lost';
}
/** Scriptin yksikkö suunnistaa suoraan totuudella, muilla on oma käsityksensä. */
export const knowsGround = (w: World, u: Unit): boolean => u.nav === w.ground[u.team];
export const maxHpOf = (w: World, u: { owner: PlayerId; kind: UnitKind; raised?: Unit['raised'] }): number => u.raised?.hp ?? w.players[u.owner].power[u.kind].hp;
/** Joukon vahinkokerroin: luurangolla omansa ja omistajan nuolet, muilla lajin ja kehitystason mukaan. */
export const damageOf = (w: World, u: Unit): number =>
  u.raised ? u.raised.damage + u.raised.arrow * w.players[u.owner].upgrades.arrows : w.players[u.owner].power[u.kind].damage;

/** Joukon varsinainen ase kehityksineen: jousimiehen, kentaurin ja luurankojousimiehen kantama kasvaa jousien mukana. */
export const weaponOf = (w: World, u: Unit): Weapon | null => w.players[u.owner].power[u.kind].weapon;
/** Aseen kantama ruutuina, 0 = aseeton. */
export const rangeOf = (w: World, u: Unit): number => weaponOf(w, u)?.range ?? 0;

export const dist = (a: Vec, b: Vec): number => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
export const tileOf = (v: Vec, size = MAP_SIZE): number => idx(Math.floor(v.x), Math.floor(v.y), size);
export const vec = (v: Vec): Vec => ({ x: v.x, y: v.y });
/** Kuljetuksen ruuman kuormat kopiona, tai undefined, kun ruuma on tyhjä (ferry.ts). */
export const holdOf = (u: Unit): { gold: number; wood: number } | undefined => (u.loads && u.loads.gold + u.loads.wood > 0 ? { gold: u.loads.gold, wood: u.loads.wood } : undefined);

export const NO_AUTOCAST: AutoCast = { mindControl: false, heal: false, raiseDead: false, repair: false };

type LateField = 'oars' | 'rowing' | 'dived' | 'iceSlow' | 'iceStuck' | 'iceDodge' | 'icePlow' | 'wade' | 'wading';
/** given = mitä yksikkö uskoo maastosta. Ilman sitä se tuntee oikean maaston. */
export function addUnit(w: World, owner: PlayerId, kind: UnitKind, at: Vec, given?: Uint8Array): Unit {
  const p = w.players[owner], seat = p.control === 'seat', ground = w.ground[p.team];
  const nav = seat ? given ?? ground.slice() : ground;
  // V8 tekee vähintään 128 kentän literaalista hitaan hajautustaulun, ja joukkojen kenttiä luetaan tuhansia kertoja askeleessa.
  // Siksi viimeiset kentät lisätään literaalin jälkeen. Järjestys säilyy, joten tallennettu kuva on sama. Uudet kentät loppuun.
  const core: Omit<Unit, LateField> = {
    id: p.ids.next++, owner, master: owner, team: p.team, thrall: null, pen: null, kind, x: at.x, y: at.y, px: at.x, py: at.y,
    hp: p.power[kind].hp, dead: false, rooted: false,
    stance: isChief(kind) && kind !== 'flagship' && seat ? 'whenAttacked' : isArmed(kind) ? 'fireAtWill' : 'dontAttack', hold: isSupport(kind), returnHome: sketches(kind) && seat, repeat: false, autocast: NO_AUTOCAST,
    orderSeq: 0, stanceSeq: 0, holdSeq: 0, homeSeq: 0, repeatSeq: 0, burrowSeq: 0, autocastSeq: { mindControl: 0, heal: 0, raiseDead: 0, repair: 0 }, shieldSeq: 0, landSeq: 0, trapSeq: 0, trapAllSeq: 0, received: new Set(),
    active: null, current: null, queue: [], stepDone: false, blocked: false, blockedAhead: null, blockedAt: '', post: vec(at),
    finished: null, followId: 0, followWork: false, followLast: null, area: null,
    nav, claimed: nav, navTile: -1, goal: null, path: [], pathI: 0, partial: false, cut: false, aim: null,
    vx: 0, vy: 0, mx: 0, my: 0, checkX: at.x, checkY: at.y, stuck: 0, stunUntil: 0, ghostUntil: 0,
    target: 0, engageFrom: null, pauseUntil: 0, cool: 0, attacker: 0, attackedAt: -1e9, foughtAt: -1e9, rejected: new Map(), repairAt: 0,
    siege: 0, shoreTarget: 0, repairOwed: new Map(), shieldWall: false, parryAt: 0, gather: null, build: null, carrying: null, worked: 0, spot: null, misses: 0, restUntil: 0, fleeUntil: 0,
    burrowed: false, wantBurrow: false, autoDig: false, turnUntil: 0, mound: null, exposedUntil: 0, trap: false, trapAll: false, fakeTree: 0, mined: null, minesGone: new Set(), landed: false, wantLand: false, diveAt: 0, roost: 0,
    mana: CASTERS[kind]?.start ?? 0, castAt: -1e9, castWait: 0, cloakUntil: 0, looks: kind === 'decoy' ? 'swordsman' : null, unmasked: false, letGo: null,
    safe: false, sparedBy: null, sketch: null, blind: [], raised: null, learned: [], courier: null, dispatches: [], meetChiefId: 0, aboard: 0, promotion: null, cargo: [], ferry: null, shuttle: null, loads: null,
  };
  const u = core as { -readonly [K in keyof Unit]: Unit[K] };
  u.oars = rowsOn(w.mapKind, kind); u.rowing = false; u.dived = false;
  u.iceSlow = 0; u.iceStuck = 0; u.iceDodge = 0; u.icePlow = -1;
  u.wade = false; u.wading = false;
  w.units.push(u);
  w.byId.set(u.id, u);
  return u;
}

/** Soutaako tämä joukko vedessä tällä karttatyypillä: Saariston lähetti ja scout. Mantereella joet ylitetään silloilla. */
export const rowsOn = (map: MapKind, kind: UnitKind): boolean => map === 'archipelago' && canRow(kind);

/** Onko yksikkö puolen vihollinen. Hallinnassa olevaa omaa ei epäillä, ennen kuin se on lyönyt. Kolmannelle puolelle se on vihollinen koko ajan. */
export const hostile = (team: Team, u: Unit): boolean => u.team !== team && (u.thrall === null || u.thrall.struck || u.thrall.shadow.team !== team);
/** Säästääkö puoli yksikön vahingolta (hallinnan jälkeen piirrosta tai käskyä perille vievä scout tai lähetti). */
export const spared = (team: Team, u: Unit): boolean => u.sparedBy === team;
/** Yksikkö sellaisena kuin sen omistaja sen luulee olevan. */
export const asOwned = (u: Unit): Unit => u.thrall?.shadow ?? u;
export const cloaked = (w: World, u: Unit): boolean => w.tick < u.cloakUntil;

export const stateOf = (u: Unit): UnitState =>
  u.target || u.siege || (u.shoreTarget && (!u.active || u.active.onsite)) || (u.active?.ground && u.active.onsite) ? 'fighting' : u.blocked ? 'blocked' : u.active || u.goal ? 'moving' : 'idle';

export const jobOf = (u: Unit): Job | null => (u.build ? (u.build.repair ? 'repair' : u.build.dismantle ? 'dismantle' : 'build') : u.gather ? u.gather.kind : null);
