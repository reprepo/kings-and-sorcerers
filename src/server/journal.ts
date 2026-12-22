// Ottelun kirjanpito luojan paluuta varten. Kun luojan sivu sulkeutuu vahingossa, sama ottelu rakennetaan uudestaan:
// alkuasetelmasta luodaan sama simulaatio ja tekoälyt, ja jokainen simulaatioon vaikuttanut syöte annetaan samalla
// askeleella samassa järjestyksessä. Simulaatio ja tekoälyt ovat siemenellisiä, joten tulos on sama ottelu.
import type { AiLevel, EndReason, Mode } from '../net/protocol';
import type { ClimatePace, Faction, MapKind, MapSizeKey, MatchImage, MatchSetup, Season, SpectatorSettings, Team, TeamSpawnMode } from '../sim/types';

/**
 * Yksi syöte: [askel, pelaajan numero, mitä]. mitä = pelaajan viesti JSON-muodossa (alkaa '{'), tai luovutus
 * 'resign' / 'timeout'. Viesti kirjataan askeleelle, jonka alussa se annettiin simulaatiolle. Luovutus tapahtuu askelten
 * välissä: kirjattu askel on se, jolla ottelu oli luovutuksen hetkellä.
 */
export type JournalEntry = [tick: number, seat: number, what: string];
export const isMessageEntry = (e: JournalEntry): boolean => e[2].charCodeAt(0) === 123; // '{'

/** Odotushuoneen paikka tallennettuna: ihmisestä myös tunnus, jolla hän palaa. */
export type SavedOccupant =
  | { kind: 'human'; token: string; name: string; faction: Faction }
  | { kind: 'ai'; level: AiLevel; faction: Faction }
  | { kind: 'closed' }
  | null;

export interface RoomRecord {
  code: string;
  mode: Mode;
  teams: Team[];
  seats: SavedOccupant[];
  host: number;              // luojan paikka odotushuoneessa
  speed: number;
  mapKind: MapKind; mapSize: MapSizeKey; teamSpawn: TeamSpawnMode;
  seasons: boolean; dayNight: boolean; startSeason: Season; startNight: boolean; climatePace: ClimatePace;
  spectator: SpectatorSettings;
  customSeed: boolean;
}

/** Kaikki, mitä ottelun uudelleenrakentaminen tarvitsee syötteiden lisäksi. Pelkkää dataa, jotta sen voi tallentaa. */
export interface MatchRecord {
  room: RoomRecord;
  number: number;            // monesko ottelu huoneessa (asiakas tunnistaa siitä saman ottelun)
  seed: string;
  setup: MatchSetup;         // täsmälleen se, millä createMatch kutsuttiin
  /** Ottelun paikat pelaajan numeron mukaan. */
  players: { team: Team; human: boolean; name: string; faction: Faction; color: number }[];
  playing: number[];         // pelaajan numero -> ihmisen paikka odotushuoneessa, -1 = tekoäly
  ais: ({ level: AiLevel; seed: string; shift: number } | null)[];
  ffa: boolean;
  spectator: SpectatorSettings;
}

/** Kellon tila, joka ei ole simulaatiossa: tauot ja odotusaika jäljellä paikoittain, ja kuka on pysäyttänyt pelin (null = peli kulkee). */
export interface ClockState { pausesLeft: number[]; graceLeft: number[]; pausedBy: number | null }
/**
 * Ottelun koko tila yhdellä askeleella, ennen sen askeleen syötteitä. Palautus avaa kuvan ja toistaa vain sen jälkeiset
 * syötteet. Jos tulos ei täsmää, ottelu toistetaan alusta, joten koko kirjaus säilyy aina kuvan rinnalla.
 */
export interface SavedImage {
  tick: number;
  check: string;             // tilan tunniste kuvan askeleella
  match: MatchImage;
  seats: { gone: boolean; eliminated: boolean; reason: EndReason; by: number | null }[];
}
/** Tallennettu ottelu: alkuasetelma, syötteet ja askel, johon asti ne on kirjattu. check = tilan tunniste tuolla askeleella. */
export interface SavedMatch { record: MatchRecord; entries: JournalEntry[]; tick: number; check: string; clock?: ClockState; image?: SavedImage }

/** Ottelun tila tallennushetkellä. */
export interface JournalState { tick: number; check: string; clock?: ClockState }

/** Kirjanpito. Hub kutsuu tätä; tallennuspaikka (selaimen IndexedDB, testeissä muisti) on toteutuksen asia. */
export interface Journal {
  /** Uusi ottelu alkoi: aiempi tallennus korvataan. state kertoo tallennushetken askeleen. */
  begin(record: MatchRecord, state: () => JournalState): void;
  /** Palautettu ottelu jatkuu: kirjaus jatkuu entisen perään. */
  resume(state: () => JournalState): void;
  add(e: JournalEntry): void;
  /** Uusi kuva korvaa edellisen. Se tallentuu yhdessä siihen asti kirjattujen syötteiden kanssa. */
  image?(im: SavedImage): void;
  /** Tallentaa heti, esimerkiksi sivun sulkeutuessa. */
  flush(): void;
  /**
   * Palvelin sammuu, mutta kukaan ei lähtenyt tarkoituksella (luojan yhteys katkesi): viimeiset syötteet kirjoitetaan,
   * ja tallennus jää, jotta luoja voi palata siihen. Tämän jälkeen siihen ei kirjoiteta.
   */
  keep(): void;
  /** Ottelu päättyi tai huone suljettiin tarkoituksella: tallennus poistetaan. */
  end(): void;
  /** Tallennus on käynnissä ja ehjä, joten luoja voi palata. */
  readonly live: boolean;
}
