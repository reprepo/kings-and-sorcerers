// Verkkopelin tekstit ja tilat. Puhdas logiikka, ei DOMia.
import type { LobbyState } from '../net/client';
import { LAYOUTS, type AiLevel, type MatchEnd, type Mode, type RoomView, type SeatView } from '../net/protocol';
import type { Faction, MapSizeKey, TeamSpawnMode } from '../sim/types';
import { FACTION_NAMES } from './names';
import { SPEEDS } from './settings';

export const CODE_LENGTH = 5;
/** Koodi niin kuin palvelin sen lukee: vain isoja kirjaimia. */
export const tidyCode = (s: string): string => s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LENGTH);
export const codeProblem = (code: string): string | null => (tidyCode(code).length === CODE_LENGTH ? null : `Koodissa on ${CODE_LENGTH} kirjainta. Kysy se huoneen luojalta.`);

// ---- Kutsuosoite ----
const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;
/** Osoite, joka avaa pelin huoneen koodi valmiina. null, jos tämä osoite toimii vain omalla koneella. */
export const inviteLink = (at: { origin: string; hostname: string }, code: string): string | null => (LOCAL.test(at.hostname) ? null : `${at.origin}/#${code}`);
export const codeFromHash = (hash: string): string => { const c = hash.replace(/^#/, ''); return /^[A-Za-z]{5}$/.test(c) ? c.toUpperCase() : ''; };

// ---- Virheet ----
const SERVER_HELP = 'Avaa peli palvelimen osoitteesta, tai käynnistä palvelin komennolla npm run host.';
/** Virheteksti pelaajalle. Yhteysvirheeseen lisätään neuvo, koska syy on usein väärä osoite. */
export const explainError = (error: string | null): string => (!error ? '' : /saada yhteyttä/.test(error) ? `Palvelin ei vastaa. ${SERVER_HELP}` : error);

// ---- Huone ----
export const MODE_NAMES: Record<Mode, string> = { duel: '1 vs. 1', teams: '2 vs. 2' };
export const LEVEL_NAMES: Record<AiLevel, string> = { easy: 'Helppo', normal: 'Tavallinen', hard: 'Vaikea' };
export const MAP_SIZE_NAMES: Record<MapSizeKey, string> = { small: 'Pieni', medium: 'Keskikoko', large: 'Suuri', huge: 'Hyvin suuri', massive: 'Massiivinen' };
export const mapSizeName = (k: MapSizeKey): string => MAP_SIZE_NAMES[k];
export const TEAM_SPAWN_NAMES: Record<TeamSpawnMode, string> = { sides: 'Tiimit omilla puolillaan', random: 'Satunnaiset paikat' };
export const speedName = (v: number): string => SPEEDS.find((s) => s.value === v)?.label ?? `${v}×`;

export interface SeatRow {
  seat: number; title: string; note: string; faction: Faction;
  state: 'open' | 'ready' | 'notReady' | 'lost';
  own: boolean;
  canTake: boolean;     // siirry tähän
  canAddAi: boolean; ai: AiLevel | null; // ai: luoja saa vaihtaa tason ja poistaa
}
/** Huoneen paikat riveinä puolittain. Yhden pelaajan puolilla ei ole otsikkoa. */
export function seatGroups(r: RoomView): { title: string | null; rows: SeatRow[] }[] {
  const host = !!r.seats[r.you]?.host, teams = [...new Set(r.seats.map((s) => s.team))], paired = LAYOUTS[r.mode].length > 2;
  return teams.map((team) => ({
    title: paired ? (r.seats[r.you]?.team === team ? 'Oma puoli' : 'Vastustajat') : null,
    rows: r.seats.flatMap((s, seat) => (s.team === team ? [seatRow(r, s, seat, host, paired)] : [])),
  }));
}
function seatRow(r: RoomView, s: SeatView, seat: number, host: boolean, paired: boolean): SeatRow {
  const own = seat === r.you, open = s.kind === 'open';
  return {
    seat, own, faction: s.faction, title: open ? 'Vapaa paikka' : s.name,
    note: open ? 'Odottaa pelaajaa' : [own ? 'sinä' : '', s.host ? 'huoneen luoja' : ''].filter(Boolean).join(', '),
    state: open ? 'open' : !s.connected ? 'lost' : s.ready ? 'ready' : 'notReady',
    canTake: open && paired, canAddAi: open && host && r.ai, ai: host && s.kind === 'ai' ? s.level : null,
  };
}
export const SEAT_STATE: Record<SeatRow['state'], string> = { open: '', ready: 'Valmis', notReady: 'Ei vielä valmis', lost: 'Yhteys poikki' };

const listed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ja ${names.at(-1)}`);
/** Mitä ottelun alkaminen odottaa. */
export function waitingFor(r: RoomView): string {
  if (r.phase === 'match') return 'Ottelu alkaa…';
  const others = r.seats.filter((s, i) => i !== r.you && s.kind === 'human' && (!s.ready || !s.connected)).map((s) => s.name);
  if (r.seats.some((s) => s.kind === 'open')) return r.seats.length > 2 ? 'Huoneessa on vapaita paikkoja. Ottelu alkaa, kun kaikki paikat on täytetty.' : 'Odotetaan toista pelaajaa. Anna hänelle huoneen koodi.';
  if (!r.seats[r.you]?.ready) return others.length ? 'Ottelu alkaa, kun kaikki ovat valmiita.' : 'Muut ovat valmiita. Ottelu alkaa, kun painat Valmis.';
  return others.length ? `Odotetaan, että ${listed(others)} on valmis.` : 'Ottelu alkaa…';
}

// ---- Ottelun aikana ----
/** Tila ja hetki, jolloin se saapui. Laskurit lasketaan siitä. */
export interface NetNow { connection: LobbyState['connection']; status: LobbyState['status']; at: number; lostAt: number | null; names: readonly string[]; you: number }
export interface Notice { title: string; text: string; button: 'resume' | 'leave' | null; enabled: boolean }
const GRACE_MS = 60_000;
const seconds = (ms: number): number => Math.max(0, Math.ceil(ms / 1000));
const nameOf = (names: readonly string[], seat: number): string => names[seat] || 'Toinen pelaaja';

/** Kyltti, joka kertoo, miksi peli seisoo. null = peli kulkee. Oma katkos on tärkein, sitten toisen odotus ja tauko. */
export function matchNotice(n: NetNow, now: number): Notice | null {
  if (n.connection !== 'online') {
    const left = seconds(GRACE_MS - (now - (n.lostAt ?? now)));
    return { title: 'Yhteys katkesi', text: left ? `Yritetään palata peliin. Peli odottaa sinua vielä noin ${left} s.` : 'Yritetään yhä palata peliin.', button: 'leave', enabled: true };
  }
  const { status: s } = n, gone = now - n.at;
  if (!s) return null;
  const missing = s.waiting.filter((w) => w.seat !== n.you);
  if (missing.length) {
    return {
      title: 'Peli odottaa', enabled: false, button: null,
      text: `${listed(missing.map((w) => nameOf(n.names, w.seat)))} menetti yhteyden. Aikaa palata ${seconds(Math.min(...missing.map((w) => w.left)) - gone)} s.`,
    };
  }
  if (!s.paused) return null;
  const mine = s.paused.by === n.you, lock = mine ? 0 : seconds(s.paused.othersMayResumeIn - gone);
  return {
    title: 'Tauko', button: 'resume', enabled: lock === 0,
    text: `${mine ? 'Pyysit taukoa.' : `${nameOf(n.names, s.paused.by)} pyysi taukoa.`} ${lock ? `Voit jatkaa peliä ${lock} s päästä.` : 'Annetut käskyt lähtevät, kun peli jatkuu.'}`,
  };
}
export const pausesText = (left: number): string => (left === 0 ? 'Olet käyttänyt kaikki taukosi.' : `Voit pyytää taukoa vielä ${left} ${left === 1 ? 'kerran' : 'kertaa'}.`);

// ---- Loppu ----
export interface EndText { title: string; tone: 'voitto' | 'tappio' | 'kesken'; reason: string }
export function endText(end: MatchEnd, you: number, names: readonly string[]): EndText {
  const mine = end.by === you, who = end.by === null ? '' : nameOf(names, end.by);
  const reason = end.reason === 'error' ? 'Palvelimessa tapahtui virhe, joten kukaan ei voittanut.'
    : end.reason === 'king' ? (end.result === 'won' ? 'Vihollisen kuningas on kuollut.' : 'Kuninkaasi on kuollut.')
      : end.reason === 'resign' ? (mine ? 'Luovutit ottelun.' : `${who} luovutti ottelun.`)
        : mine ? 'Yhteytesi oli poikki liian kauan.' : `${who} menetti yhteyden eikä palannut ajoissa.`;
  return end.result === null ? { title: 'Ottelu keskeytyi', tone: 'kesken', reason } : { title: end.result === 'won' ? 'Voitto' : 'Tappio', tone: end.result === 'won' ? 'voitto' : 'tappio', reason };
}
/** Uusintaottelun nappi ja sen selitys loppuruudussa. */
export function rematch(s: Pick<LobbyState, 'connection' | 'room' | 'error'>): { label: string; text: string; ready: boolean; enabled: boolean; room: boolean } {
  const r = s.room, no = { label: 'Uusintaottelu', ready: false, enabled: false };
  if (!r) return { ...no, room: false, text: s.error ?? 'Huone on suljettu.' };
  if (s.connection !== 'online') return { ...no, room: true, text: 'Yhteys katkesi. Yritetään palata huoneeseen…' };
  if (r.seats.some((x) => x.kind === 'open')) return { ...no, room: true, text: 'Toinen pelaaja poistui. Huoneeseen voi liittyä uusi pelaaja.' };
  const ready = !!r.seats[r.you]?.ready, keen = r.seats.filter((x, i) => i !== r.you && x.kind === 'human' && x.ready).map((x) => x.name);
  return {
    label: ready ? 'Peru uusintaottelu' : 'Uusintaottelu', ready, enabled: true, room: true,
    text: ready ? waitingFor(r) : keen.length ? `${listed(keen)} haluaa pelata uudestaan.` : 'Uusi ottelu samassa huoneessa ja uudella kartalla.',
  };
}
export const factionLine = (r: RoomView | null, seat: number): string => { const s = r?.seats[seat]; return s && s.kind !== 'open' ? `${s.name}, ${FACTION_NAMES[s.faction]}` : ''; };
