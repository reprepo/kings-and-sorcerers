// Verkkopelin tekstit ja tilat. Puhdas logiikka, ei DOMia.
import {
  CLIMATE_LABELS, MAP_KIND_TEXTS, MAP_SIZE_NAMES_EN, MAP_SIZE_NAMES_FI, SPECTATOR_MODE_NAMES_EN, SPECTATOR_MODE_NAMES_FI,
  TEAM_SPAWN_NAMES_EN, TEAM_SPAWN_NAMES_FI, aiLevelLabel, getLang, localizedRecord, onOffLabel, speedLabel, tr, translateNetError,
} from '../i18n';
import type { LobbyState } from '../net/client';
import { HOST_RETURN_MS, MAX_SEATS, MAX_SIDE_SEATS, SPECTATOR_MODES, type AiLevel, type EliminatedNotice, type MatchEnd, type Mode, type RoomView, type SeatView } from '../net/protocol';
import { DEFAULT_SPECTATOR, LARGE_SPAWN_MIN, MAP_SIZES, PLAYER_COLOR_HEX, mapKindFits, sideColors, type ClimatePace, type Faction, type MapKind, type MapSizeKey, type Season, type SpectatorMode, type SpectatorSettings, type Team, type TeamSpawnMode } from '../sim/types';
import { FACTION_NAMES } from './names';

export const CODE_LENGTH = 5;
/** Koodi niin kuin palvelin sen lukee: vain isoja kirjaimia. */
export const tidyCode = (s: string): string => s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LENGTH);
export const codeProblem = (code: string): string | null =>
  (tidyCode(code).length === CODE_LENGTH
    ? null
    : tr(`The code has ${CODE_LENGTH} letters. Ask the host for it.`, `Koodissa on ${CODE_LENGTH} kirjainta. Kysy se huoneen luojalta.`));

/** Oma paikka viestien lähettäjiin verrattuna. Viestissä on huoneen paikka, joka eroaa ottelun paikasta, kun huoneessa on aukkoja. */
export const chatSeat = (s: Pick<LobbyState, 'room'>, matchSeat: number): number => s.room?.you ?? matchSeat;

// ---- Kutsuosoite ----
const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;
/** Osoite, joka avaa pelin huoneen koodi valmiina. null, jos tämä osoite toimii vain omalla koneella. */
export const inviteLink = (at: { origin: string; hostname: string }, code: string): string | null => (LOCAL.test(at.hostname) ? null : `${at.origin}/#${code}`);
export const codeFromHash = (hash: string): string => { const c = hash.replace(/^#/, ''); return /^[A-Za-z]{5}$/.test(c) ? c.toUpperCase() : ''; };

// ---- Virheet ----
/** Virheteksti pelaajalle. Yhteysvirheeseen lisätään neuvo, koska syy on usein väärä osoite. */
export const explainError = (error: string | null): string => {
  if (!error) return '';
  const localized = translateNetError(error);
  if (/saada yhteyttä|Could not connect/i.test(localized)) {
    // Neuvo palvelimen käynnistämisestä kuuluu vain omalta koneelta pelaavalle.
    const own = typeof location === 'undefined' || /^(localhost|127\.|192\.168\.|10\.|\[::1\])/.test(location.hostname);
    if (!own) return tr('The server is not responding. Check your internet connection and try again in a moment.', 'Palvelin ei vastaa. Tarkista verkkoyhteytesi ja yritä hetken päästä uudestaan.');
    return tr(
      'The server is not responding. Open the game from the server address, or start the server with npm run host.',
      'Palvelin ei vastaa. Avaa peli palvelimen osoitteesta, tai käynnistä palvelin komennolla npm run host.',
    );
  }
  return localized;
};

// ---- Huone ----
export const MODE_NAMES: Record<Mode, string> = localizedRecord(
  { duel: '1 vs. 1', teams: 'Teams', ffa: 'FFA (2–6)' },
  { duel: '1 vs. 1', teams: 'Joukkueet', ffa: 'Kaikki kaikkia vastaan (2–6)' },
);
export const LEVEL_NAMES: Record<AiLevel, string> = localizedRecord(
  { easy: 'Easy', normal: 'Normal', hard: 'Hard' },
  { easy: 'Helppo', normal: 'Tavallinen', hard: 'Vaikea' },
);
export const MAP_SIZE_NAMES: Record<MapSizeKey, string> = localizedRecord(MAP_SIZE_NAMES_EN, MAP_SIZE_NAMES_FI);
export const mapSizeName = (k: MapSizeKey): string => MAP_SIZE_NAMES[k];
export const TEAM_SPAWN_NAMES: Record<TeamSpawnMode, string> = localizedRecord(TEAM_SPAWN_NAMES_EN, TEAM_SPAWN_NAMES_FI);
export const SPECTATOR_MODE_NAMES: Record<SpectatorMode, string> = localizedRecord(SPECTATOR_MODE_NAMES_EN, SPECTATOR_MODE_NAMES_FI);
export const speedName = (v: number): string => speedLabel(v);
/** 5–6 pelaajaa vaatii suuren kartan: FFA:ssa varatut paikat, joukkueissa kaikki sulkemattomat (ne täytetään ennen alkua). */
export const isLargeMapRequired = (r: RoomView): boolean =>
  (r.mode === 'ffa' ? r.seats.filter((s) => s.kind === 'human' || s.kind === 'ai').length : r.mode === 'teams' ? r.seats.filter((s) => s.kind !== 'closed').length : 0) >= 5;
/** Huoneen karttatyyppi. Vanha palvelin ei lähetä sitä, jolloin kartta on Manner. */
export const mapKindOf = (r: RoomView): MapKind => r.mapKind ?? 'classic';
export const isMapSizeAllowed = (r: RoomView, k: MapSizeKey): boolean =>
  (!isLargeMapRequired(r) || MAP_SIZES[k] >= LARGE_SPAWN_MIN) && mapKindFits(mapKindOf(r), MAP_SIZES[k]);
/** Miksi koko ei käy: Saariston tai 5–6 pelaajan sääntö. null = käy. */
export const mapSizeProblem = (r: RoomView, k: MapSizeKey): string | null => {
  if (!mapKindFits(mapKindOf(r), MAP_SIZES[k])) return MAP_KIND_TEXTS.sizeRule;
  return isMapSizeAllowed(r, k) ? null : tr('5–6 players require at least a large map.', '5–6 pelaajaa vaatii vähintään suuren kartan.');
};
/** Selitys koon valinnan alle: mitkä säännöt rajaavat kokoa nyt. Tyhjä = ei rajoja. */
export const mapSizeNote = (r: RoomView): string => [
  mapKindOf(r) === 'archipelago' ? MAP_KIND_TEXTS.sizeRule : '',
  isLargeMapRequired(r) ? tr('5–6 players use at least a large map.', '5–6 pelaajaa käyttää vähintään suurta karttaa.') : '',
].filter(Boolean).join(' ');
export const spectatorOf = (r: RoomView): SpectatorSettings => r.spectator ?? DEFAULT_SPECTATOR;
export const spectatorSummary = (s: SpectatorSettings): string => {
  const on = SPECTATOR_MODES.filter((m) => s[m]).map((m) => SPECTATOR_MODE_NAMES[m]);
  return on.length ? on.join(', ') : tr('Disabled', 'Ei käytössä');
};
export const hasAnySpectatorMode = (s: SpectatorSettings | null | undefined): boolean => !!s && SPECTATOR_MODES.some((m) => s[m]);
export const climateOf = (r: RoomView): {
  seasons: boolean; dayNight: boolean; startSeason: Season; startNight: boolean; climatePace: ClimatePace;
} => ({
  seasons: r.seasons ?? true,
  dayNight: r.dayNight ?? true,
  startSeason: r.startSeason ?? 'summer',
  startNight: r.startNight ?? false,
  climatePace: r.climatePace ?? 'normal',
});
export const climateSummary = (seasons: boolean, dayNight: boolean): string =>
  `${CLIMATE_LABELS.seasons}: ${onOffLabel(seasons)}, ${CLIMATE_LABELS.dayNight}: ${onOffLabel(dayNight)}`;

export interface SeatRow {
  seat: number; title: string; note: string; faction: Faction;
  color: string | null;
  state: 'open' | 'closed' | 'ready' | 'notReady' | 'lost';
  own: boolean;
  host: boolean;        // huoneen luoja: kruunu nimen perään
  canTake: boolean;     // siirry tähän
  canClose: boolean;    // luoja voi sulkea vapaan paikan
  canOpen: boolean;     // luoja voi avata suljetun paikan
  canAddAi: boolean; ai: AiLevel | null; // ai: luoja saa vaihtaa tason ja poistaa
}
export interface SeatGroup { title: string | null; team: Team | null; rows: SeatRow[]; canAdd: boolean }
const isPlayerSeat = (s: SeatView): boolean => s.kind === 'human' || s.kind === 'ai';
/** Saako luoja sulkea paikan: kaksintaistelussa ei, joukkueissa puolelle jää muu paikka, FFA:ssa vähintään kaksi muuta. */
export function canCloseSeat(r: RoomView, seat: number): boolean {
  const others = r.seats.filter((s, i) => i !== seat && s.kind !== 'closed');
  if (r.mode === 'ffa') return others.length >= 2;
  return r.mode === 'teams' && others.some((s) => s.team === r.seats[seat]?.team);
}
/** Voiko joukkueottelun puolelle lisätä paikan (paikkoja enintään 6, puolella enintään 5). */
export function canAddSeat(r: RoomView, team: Team): boolean {
  if (r.mode !== 'teams' || r.seats.filter((s) => s.kind !== 'closed').length >= MAX_SEATS) return false;
  if (r.seats.some((s) => s.kind === 'closed' && s.team === team)) return true;
  return r.seats.filter((s) => s.team === team).length < MAX_SIDE_SEATS && (r.seats.length < MAX_SEATS || r.seats.some((s) => s.kind === 'closed'));
}
/** Huoneen paikat riveinä puolittain. Kaksintaistelun puolilla ei ole otsikkoa. */
export function seatGroups(r: RoomView): SeatGroup[] {
  const host = !!r.seats[r.you]?.host, lobby = r.phase !== 'match';
  if (r.mode === 'ffa') {
    return [{
      title: tr('Free-for-all (2–6 players)', 'Kaikki kaikkia vastaan (2–6 pelaajaa)'), team: null, canAdd: false,
      rows: r.seats.map((s, seat) => seatRow(r, s, seat, host, true, seat)),
    }];
  }
  const paired = r.mode === 'teams', mine = r.seats[r.you]?.team ?? 0;
  const teams = [...new Set(r.seats.map((s) => s.team))].sort((a, b) => a - b);
  // Joukkueottelun tunnusvärit samassa järjestyksessä kuin ottelussa: suljetut paikat jäävät pois.
  const playing = r.seats.flatMap((s, seat) => (s.kind === 'closed' ? [] : [seat])), sides = sideColors(playing.map((i) => r.seats[i]!.team));
  const colorOf = (seat: number): number | null => (paired && playing.length > 2 ? sides[playing.indexOf(seat)] ?? null : null);
  return teams.map((team) => ({
    title: paired ? (mine === team ? tr('Your side', 'Oma puoli') : tr('Opponents', 'Vastustajat')) : null,
    team, canAdd: paired && host && lobby && canAddSeat(r, team),
    rows: r.seats.flatMap((s, seat) => (s.team === team ? [seatRow(r, s, seat, host, paired, colorOf(seat))] : [])),
  }));
}
function seatRow(r: RoomView, s: SeatView, seat: number, host: boolean, movable: boolean, color: number | null): SeatRow {
  const own = seat === r.you, open = s.kind === 'open', closed = s.kind === 'closed';
  // Botti on huoneessa numerolla: ottelussa se saa arvotun nimen. Taso näkyy lisätietona.
  const bot = s.kind === 'ai' ? r.seats.slice(0, seat + 1).filter((x) => x.kind === 'ai').length : 0;
  const title = closed ? tr('Closed seat', 'Suljettu paikka') : open ? tr('Open seat', 'Vapaa paikka') : bot ? tr(`Bot ${bot}`, `Botti ${bot}`) : s.name;
  return {
    seat, own, host: s.host, faction: s.faction, color: color !== null && !closed ? (PLAYER_COLOR_HEX[color] ?? null) : null,
    title,
    note: closed
      ? tr('Left out of the match', 'Jää pois ottelusta')
      : open
        ? (r.mode === 'ffa' ? tr('Left out if empty', 'Jää pois, jos tyhjä') : tr('Waiting for player', 'Odottaa pelaajaa'))
        : [own ? tr('you', 'sinä') : '', s.host ? tr('host', 'huoneen luoja') : '', bot && s.level ? aiLevelLabel(s.level) : ''].filter(Boolean).join(', '),
    state: closed ? 'closed' : open ? 'open' : !s.connected ? 'lost' : s.ready ? 'ready' : 'notReady',
    canTake: open && movable, canClose: open && host && canCloseSeat(r, seat), canOpen: closed && host,
    canAddAi: open && host && r.ai, ai: host && s.kind === 'ai' ? s.level : null,
  };
}
export const SEAT_STATE: Record<SeatRow['state'], string> = localizedRecord(
  { open: '', closed: '', ready: 'Ready', notReady: 'Not ready', lost: 'Disconnected' },
  { open: '', closed: '', ready: 'Valmis', notReady: 'Ei vielä valmis', lost: 'Yhteys poikki' },
);

const listed = (names: readonly string[]): string =>
  (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${tr('and', 'ja')} ${names.at(-1)}`);
/** Puuttuuko huoneesta vielä pelaajia: kaksintaistelussa ja joukkueissa vapaat paikat täytetään ja kummallakin puolella on joku, vapaassa ottelussa riittää kaksi. */
const lacksPlayers = (r: RoomView): boolean =>
  (r.mode === 'ffa'
    ? r.seats.filter(isPlayerSeat).length < 2
    : r.seats.some((x) => x.kind === 'open') || ([0, 1] as const).some((t) => !r.seats.some((x) => x.team === t && isPlayerSeat(x))));
/** Muut ihmispelaajat, jotka eivät vielä ole valmiita. Odotushuoneessa palvelin merkitsee luojan aina valmiiksi. */
const unready = (r: RoomView): string[] =>
  r.seats.filter((s, i) => i !== r.you && s.kind === 'human' && (!s.ready || !s.connected)).map((s) => s.name);
/** Saako tämä pelaaja aloittaa ottelun: vain huoneen luoja, ja vasta kun paikat on täytetty ja muut ovat valmiita. */
export const canBegin = (r: RoomView): boolean =>
  r.phase !== 'match' && !!r.seats[r.you]?.host && !lacksPlayers(r) && unready(r).length === 0;
/** Mitä ottelun alkaminen odottaa. */
export function waitingFor(r: RoomView): string {
  const fi = getLang() === 'fi';
  if (r.phase === 'match') return fi ? 'Ottelu alkaa…' : 'Starting match…';
  const others = unready(r), me = r.seats[r.you];
  if (r.mode === 'ffa') {
    const occupied = r.seats.filter(isPlayerSeat).length;
    if (occupied < 2) return fi ? 'Odotetaan vähintään yhtä vastustajaa (2–6 pelaajaa).' : 'Waiting for at least one opponent (2–6 players).';
  } else if (r.seats.some((s) => s.kind === 'open')) {
    return r.mode === 'teams'
      ? (fi ? 'Huoneessa on vapaita paikkoja. Ottelu alkaa, kun kaikki paikat on täytetty tai suljettu.' : 'There are open seats. The match starts when all seats are filled or closed.')
      : (fi ? 'Odotetaan toista pelaajaa. Anna hänelle huoneen koodi.' : 'Waiting for another player. Share the room code.');
  }
  const waiting = fi ? `Odotetaan, että ${listed(others)} ${others.length > 1 ? 'ovat valmiita' : 'on valmis'}.` : `Waiting for ${listed(others)} to get ready.`;
  // Luoja aloittaa ottelun itse. Uusintaottelu alkaa myös, kun kaikki luoja mukaan lukien ovat pyytäneet sitä.
  if (me?.host && (r.phase === 'lobby' || !me.ready)) {
    return others.length ? waiting : (fi ? 'Kaikki ovat valmiita. Aloita peli, kun haluat.' : 'Everyone is ready. Start the game when you like.');
  }
  if (!me?.ready) {
    if (r.phase === 'lobby') return fi ? 'Paina Valmis. Huoneen luoja aloittaa pelin, kun kaikki ovat valmiita.' : 'Press Ready. The host starts the game when everyone is ready.';
    return others.length
      ? (fi ? 'Ottelu alkaa, kun kaikki ovat valmiita.' : 'The match starts when everyone is ready.')
      : (fi ? 'Muut ovat valmiita. Ottelu alkaa, kun painat Valmis.' : 'Everyone else is ready. Press Ready to start.');
  }
  if (others.length) return waiting;
  if (r.phase === 'lobby') {
    const host = r.seats.find((s) => s.host)?.name;
    return host
      ? (fi ? `Odotetaan, että ${host} aloittaa pelin.` : `Waiting for ${host} to start the game.`)
      : (fi ? 'Odotetaan, että huoneen luoja aloittaa pelin.' : 'Waiting for the host to start the game.');
  }
  return fi ? 'Ottelu alkaa…' : 'Starting match…';
}

// ---- Ottelun aikana ----
/** Tila ja hetki, jolloin se saapui. Laskurit lasketaan siitä. */
export interface NetNow { connection: LobbyState['connection']; status: LobbyState['status']; at: number; lostAt: number | null; names: readonly string[]; you: number; hostAway?: boolean; hostQuiet?: boolean }
export interface Notice { title: string; text: string; button: 'resume' | 'leave' | null; enabled: boolean }
const GRACE_MS = 60_000;
/** Luojan palautuksen edistyminen prosentteina. */
export const restoringPercent = (p: number): number => Math.max(0, Math.min(100, Math.floor(p * 100)));
const seconds = (ms: number): number => Math.max(0, Math.ceil(ms / 1000));
const nameOf = (names: readonly string[], seat: number): string => names[seat] || tr('Another player', 'Toinen pelaaja');

/** Kyltti, joka kertoo, miksi peli seisoo. null = peli kulkee. Oma katkos on tärkein, sitten toisen odotus ja tauko. */
export function matchNotice(n: NetNow, now: number): Notice | null {
  const fi = getLang() === 'fi';
  if (n.connection !== 'online' && n.hostAway) {
    // Luojan sivu sulkeutui: hän voi palata, ja ottelu jatkuu siitä, mihin se jäi.
    const left = seconds(HOST_RETURN_MS - (now - (n.lostAt ?? now)));
    return {
      title: fi ? 'Odotetaan huoneen luojaa…' : 'Waiting for the host…',
      text: left
        ? (fi ? `Huoneen luoja katosi. Peli odottaa hänen paluutaan vielä noin ${left} s.` : `The host disconnected. The match will wait for them about ${left} s.`)
        : (fi ? 'Huoneen luoja ei ole vielä palannut.' : 'The host has not returned yet.'),
      button: 'leave', enabled: true,
    };
  }
  if (n.connection !== 'online') {
    const left = seconds(GRACE_MS - (now - (n.lostAt ?? now)));
    return {
      title: fi ? 'Yhteys katkesi' : 'Connection lost',
      text: left
        ? (fi ? `Yritetään palata peliin. Peli odottaa sinua vielä noin ${left} s.` : `Trying to reconnect. The match will wait about ${left} s.`)
        : (fi ? 'Yritetään yhä palata peliin.' : 'Still trying to reconnect.'),
      button: 'leave', enabled: true,
    };
  }
  if (n.hostQuiet) {
    // Luojasta ei ole kuulunut hetkeen, vaikka ottelu on käynnissä: hänen sivunsa sulkeutui tai yhteys katkesi.
    return {
      title: fi ? 'Odotetaan huoneen luojaa…' : 'Waiting for the host…',
      text: fi ? 'Huoneen luojasta ei ole kuulunut hetkeen. Peli jatkuu, kun yhteys häneen palaa.' : 'The host has gone quiet. The match continues when they are back.',
      button: 'leave', enabled: true,
    };
  }
  const { status: s } = n, gone = now - n.at;
  if (!s) return null;
  if (s.restoring !== undefined) {
    const pct = restoringPercent(s.restoring);
    return {
      title: fi ? 'Odotetaan huoneen luojaa…' : 'Waiting for the host…', button: 'leave', enabled: true,
      text: fi ? `Huoneen luoja palasi ja palauttaa ottelua (${pct} %). Peli jatkuu siitä, mihin se jäi.` : `The host is back and restoring the match (${pct}%). It will continue where it left off.`,
    };
  }
  const missing = s.waiting.filter((w) => w.seat !== n.you);
  if (missing.length) {
    const sec = seconds(Math.min(...missing.map((w) => w.left)) - gone);
    const who = listed(missing.map((w) => nameOf(n.names, w.seat)));
    return {
      title: fi ? 'Peli odottaa' : 'Waiting for player', enabled: false, button: null,
      text: fi
        ? `${who} menetti yhteyden. Aikaa palata ${sec} s.`
        : `${who} lost connection. ${sec} s left to reconnect.`,
    };
  }
  if (!s.paused) return null;
  const mine = s.paused.by === n.you, lock = mine ? 0 : seconds(s.paused.othersMayResumeIn - gone);
  if (fi) {
    return {
      title: 'Tauko', button: 'resume', enabled: lock === 0,
      text: `${mine ? 'Pyysit taukoa.' : `${nameOf(n.names, s.paused.by)} pyysi taukoa.`} ${lock ? `Voit jatkaa peliä ${lock} s päästä.` : 'Annetut käskyt lähtevät, kun peli jatkuu.'}`,
    };
  }
  return {
    title: 'Paused', button: 'resume', enabled: lock === 0,
    text: `${mine ? 'You requested a pause.' : `${nameOf(n.names, s.paused.by)} requested a pause.`} ${lock ? `You can resume in ${lock} s.` : 'Issued orders will take effect on resume.'}`,
  };
}
export const pausesText = (left: number): string => {
  if (getLang() === 'fi') {
    return left === 0 ? 'Olet käyttänyt kaikki taukosi.' : `Voit pyytää taukoa vielä ${left} ${left === 1 ? 'kerran' : 'kertaa'}.`;
  }
  return left === 0 ? 'You have used all your pauses.' : `You can request a pause ${left} more ${left === 1 ? 'time' : 'times'}.`;
};

// ---- Loppu ----
export interface EndText { title: string; tone: 'voitto' | 'tappio' | 'kesken'; reason: string }
export function endText(end: MatchEnd, you: number, names: readonly string[]): EndText {
  const fi = getLang() === 'fi';
  const mine = end.by === you, who = end.by === null ? '' : nameOf(names, end.by);
  const winnerName = end.winner !== undefined && end.winner !== null ? nameOf(names, end.winner) : null;
  const reason = fi
    ? (end.reason === 'error' ? 'Palvelimessa tapahtui virhe, joten kukaan ei voittanut.'
      : end.reason === 'king' ? (
        end.result === 'won'
          ? (winnerName ? 'Olet viimeinen elossa oleva kuningas!' : 'Vihollisen kuningas on kuollut.')
          : (winnerName && end.winner !== you ? `${winnerName} voitti ottelun.` : 'Kuninkaasi on kuollut.')
      )
        : end.reason === 'resign' ? (mine ? 'Luovutit ottelun.' : winnerName && end.result === 'lost' ? `${winnerName} voitti ottelun.` : `${who} luovutti ottelun.`)
          : mine ? 'Yhteytesi oli poikki liian kauan.' : winnerName && end.result === 'lost' ? `${winnerName} voitti ottelun.` : `${who} menetti yhteyden eikä palannut ajoissa.`)
    : (end.reason === 'error' ? 'A server error occurred, so no one won.'
      : end.reason === 'king' ? (
        end.result === 'won'
          ? (winnerName ? 'You are the last king standing!' : 'The enemy king is dead.')
          : (winnerName && end.winner !== you ? `${winnerName} won the match.` : 'Your king is dead.')
      )
        : end.reason === 'resign' ? (mine ? 'You resigned the match.' : winnerName && end.result === 'lost' ? `${winnerName} won the match.` : `${who} resigned the match.`)
          : mine ? 'You were disconnected for too long.' : winnerName && end.result === 'lost' ? `${winnerName} won the match.` : `${who} lost connection and did not return in time.`);
  return end.result === null
    ? { title: fi ? 'Ottelu keskeytyi' : 'Match interrupted', tone: 'kesken', reason }
    : { title: end.result === 'won' ? (fi ? 'Voitto' : 'Victory') : (fi ? 'Tappio' : 'Defeat'), tone: end.result === 'won' ? 'voitto' : 'tappio', reason };
}
/** toAlly = joukkuepeli: lähteneen joukot eivät tuhoutuneet vaan siirtyivät liittolaiselle, ja puoli on yhä pelissä. */
export function eliminatedText(e: EliminatedNotice, toAlly = false): EndText {
  const fi = getLang() === 'fi';
  if (toAlly) {
    const why = e.reason === 'timeout' ? tr('You were disconnected for too long.', 'Yhteytesi oli poikki liian kauan.') : tr('You resigned the match.', 'Luovutit ottelun.');
    return { title: tr('You left the match', 'Lähdit ottelusta'), tone: 'tappio', reason: `${why} ${tr('Your units and buildings now belong to your ally.', 'Joukkosi ja rakennuksesi siirtyivät liittolaiselle.')}` };
  }
  const reason = fi
    ? (e.reason === 'resign' ? 'Luovutit ottelun. Joukkosi ja rakennuksesi tuhoutuivat.'
      : e.reason === 'timeout' ? 'Yhteytesi oli poikki liian kauan.'
        : 'Kuninkaasi on kuollut. Joukkosi ja rakennuksesi tuhoutuivat.')
    : (e.reason === 'resign' ? 'You resigned the match. Your units and buildings were destroyed.'
      : e.reason === 'timeout' ? 'You were disconnected for too long.'
        : 'Your king is dead. Your units and buildings were destroyed.');
  return { title: fi ? 'Tappio' : 'Defeat', tone: 'tappio', reason };
}
/** Uusintaottelun nappi ja sen selitys loppuruudussa. */
export function rematch(s: Pick<LobbyState, 'connection' | 'room' | 'error'>): { label: string; text: string; ready: boolean; enabled: boolean; room: boolean } {
  const fi = getLang() === 'fi';
  const r = s.room, no = { label: fi ? 'Uusintaottelu' : 'Rematch', ready: false, enabled: false };
  if (!r) return { ...no, room: false, text: s.error ? translateNetError(s.error) : (fi ? 'Huone on suljettu.' : 'The room is closed.') };
  if (s.connection !== 'online') return { ...no, room: true, text: fi ? 'Yhteys katkesi. Yritetään palata huoneeseen…' : 'Connection lost. Trying to rejoin the room…' };
  if (lacksPlayers(r)) return { ...no, room: true, text: fi ? 'Toinen pelaaja poistui. Huoneeseen voi liittyä uusi pelaaja.' : 'Another player left. A new player can join the room.' };
  const ready = !!r.seats[r.you]?.ready, keen = r.seats.filter((x, i) => i !== r.you && x.kind === 'human' && x.ready).map((x) => x.name);
  return {
    label: ready ? (fi ? 'Peru uusintaottelu' : 'Cancel rematch') : (fi ? 'Uusintaottelu' : 'Rematch'),
    ready, enabled: true, room: true,
    text: ready
      ? waitingFor(r)
      : keen.length
        ? (fi ? `${listed(keen)} ${keen.length > 1 ? 'haluavat' : 'haluaa'} pelata uudestaan.` : `${listed(keen)} ${keen.length > 1 ? 'want' : 'wants'} a rematch.`)
        : (fi ? 'Uusi ottelu samassa huoneessa ja uudella kartalla.' : 'A new match in the same room on a new map.'),
  };
}
export const factionLine = (r: RoomView | null, seat: number): string => { const s = r?.seats[seat]; return s && s.kind !== 'open' ? `${s.name}, ${FACTION_NAMES[s.faction]}` : ''; };
