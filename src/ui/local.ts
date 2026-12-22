// Yksinpelin istunto: ottelu, botit, chat ja devmoden tila. Elää koko ottelun ajan, vaikka näkymä (Match) rakennetaan
// uudestaan paikan vaihtuessa tai tallennukseen palatessa.
import type { Ai, Level } from '../ai/index';
import { shownName, tr } from '../i18n';
import type { ChatLine } from '../net/client';
import type { DevHandle, DevPlayer, DevRules, DevSave, Game, MatchHandle, PlayerId } from '../sim/types';
import { FACTION_NAMES } from './names';

/** name = kartallakin näkyvä nimi (free-for-all). */
export interface LocalBot { seat: PlayerId; level: Level; ai: Ai; name?: string | undefined }
export interface SavedState { id: number; tick: number; seat: PlayerId; save: DevSave }
export type DevToggle = 'contact' | 'free' | 'fastBuild' | 'fastTrain' | 'god' | 'mana' | 'endless' | 'botsOff' | 'reveal' | 'lies' | 'debug';
export type DevTab = 'sight' | 'units' | 'economy' | 'world' | 'players' | 'saves';
/** Paneelin paikka ja valinnat. Säilyvät, kun paneeli suljetaan. */
export interface PanelState { open: boolean; folded: boolean; x: number | null; y: number | null; tab: DevTab; owner: PlayerId | null; unit: string; count: number; building: string; gold: number; wood: number; target: 'click' | 'selected' }

export const DEV_SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16] as const;
export const CHAT_MAX = 200, SAVES_MAX = 12;
const OFF: Record<DevToggle, boolean> = { contact: false, free: false, fastBuild: false, fastTrain: false, god: false, mana: false, endless: false, botsOff: false, reveal: false, lies: false, debug: false };

export class LocalSession {
  readonly chat: ChatLine[] = [];
  readonly toggles: Record<DevToggle, boolean> = { ...OFF };
  readonly panel: PanelState = { open: false, folded: false, x: null, y: null, tab: 'sight', owner: null, unit: 'swordsman', count: 10, building: 'barracks', gold: 1000, wood: 1000, target: 'click' };
  saves: SavedState[] = [];
  on = false;               // devmode päällä
  used = false;             // devmode on ollut päällä tässä ottelussa
  seat: PlayerId;           // paikka, jota pelaaja ohjaa nyt
  speed: number | null = null; // devmoden nopeus, null = tavallinen
  thoughts: PlayerId | null = null; // botti, jonka ajatukset näytetään
  private nextLine = 1;
  private nextSave = 1;

  constructor(readonly match: MatchHandle, readonly dev: DevHandle, readonly bots: readonly LocalBot[], readonly home: PlayerId, private ownName: string) { this.seat = home; }

  /** Ohjattava paikka. Sen oma botti odottaa, ja pelaajan alkuperäinen puoli jää paikoilleen. */
  game(): Game {
    return { ...this.match.seat(this.seat), step: () => this.step() };
  }
  step(): void {
    if (!this.toggles.botsOff) for (const b of this.bots) if (b.seat !== this.seat) b.ai.step(this.match.seat(b.seat));
    this.match.step();
  }

  // ---- Chat ----
  /** name '' = pelin oma viesti. */
  line(text: string, own = false): void {
    this.chat.push({ id: this.nextLine++, seat: own ? 0 : -1, name: own ? this.ownName || tr('You', 'Sinä') : '', text });
    if (this.chat.length > CHAT_MAX) this.chat.shift();
  }

  // ---- Devmode ----
  /** Kytkee devmoden. Pois kytkettäessä säännöt palaavat tavallisiksi, mutta maailmaan tehdyt muutokset jäävät. */
  toggleDev(): boolean {
    this.on = !this.on;
    if (this.on) this.used = this.panel.open = true;
    else {
      Object.assign(this.toggles, OFF);
      this.speed = this.thoughts = null;
      this.panel.open = false;
      this.seat = this.home;
      this.dev.setClimate(null);
    }
    this.applyRules();
    return this.on;
  }
  set(toggle: DevToggle, on: boolean): void {
    this.toggles[toggle] = on;
    this.applyRules();
  }
  /** Pelaajaa koskevat säännöt seuraavat ohjattavaa paikkaa. */
  private applyRules(): void {
    const t = this.toggles;
    const rules: DevRules | null = this.on ? {
      who: this.seat, contact: t.contact, free: t.free, fastBuild: t.fastBuild, fastTrain: t.fastTrain, god: t.god, mana: t.mana, endless: t.endless, scriptOff: t.botsOff,
    } : null;
    this.dev.setRules(rules);
  }
  switchSeat(to: PlayerId): boolean {
    const p = this.dev.players().find((o) => o.id === to);
    if (!p?.seat || !p.playing || to === this.seat) return false;
    this.seat = to;
    if (this.thoughts === to) this.thoughts = null;
    this.applyRules();
    return true;
  }
  finish(won: boolean): void {
    this.toggles.endless = false;
    this.dev.finish(this.seat, won);
    this.step();
  }
  resign(): void {
    if (this.toggles.endless) this.set('endless', false);
    this.match.resign(this.seat);
  }
  save(): SavedState {
    this.forget();
    const s = { id: this.nextSave++, tick: this.match.tick, seat: this.seat, save: this.dev.save(this.bots.map((b) => b.ai.memory)) };
    this.saves.push(s);
    if (this.saves.length > SAVES_MAX) this.saves.shift();
    return s;
  }
  load(id: number): SavedState | null {
    const s = this.saves.find((o) => o.id === id);
    if (!s) return null;
    s.save.restore();
    this.forget();
    this.seat = s.seat;
    this.applyRules();
    return s;
  }
  removeSave(id: number): void { this.saves = this.saves.filter((s) => s.id !== id); }
  private forget(): void { for (const b of this.bots) b.ai.forget(); }

  player(id: PlayerId): DevPlayer { return this.dev.players().find((p) => p.id === id)!; }
  /** Pelaajan nimi paneelissa ja viesteissä. */
  label(id: PlayerId): string {
    const p = this.player(id), bot = this.bots.find((b) => b.seat === id);
    const who = id === this.home ? tr('You', 'Sinä') : bot ? shownName(bot.name) ?? (this.bots.length > 1 ? `${tr('Bot', 'Botti')} ${id}` : tr('Bot', 'Botti')) : tr('Practice enemy', 'Harjoitusvihollinen');
    return `${who} (${FACTION_NAMES[p.faction]})`;
  }
}
