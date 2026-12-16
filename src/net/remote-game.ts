// Verkkopeli samalla Game-rajapinnalla kuin paikallinen ottelu. Näkymät tulevat palvelimelta ja odottavat hetken puskurissa,
// jotta liike on sulavaa. Käskyt lähtevät viesteinä, ja niiden vaikutus näkyy seuraavissa näkymissä.
import { LIMITS, type GameMessage, type MatchEnd } from './protocol';
import { forgeable, localRules, type Local } from './local';
import {
  DONATE_AMOUNT, TPS, type BuildingKind, type Chart, type CommandSpec, type ForgeResult, type Game, type GameView, type Letter, type LetterView, type MapEdit,
  type PlaceResult, type ProductKind, type RallyPoint, type RevealView, type TrainResult, type Vec,
} from '../sim/types';

const BUFFER_MS = 100;
const QUEUE_MAX = 60;       // taustalla oleva välilehti ei piirrä: vanhat näkymät jäävät pois
const JUMP = 20;            // näin monta askelta jälkeen jäänyt hyppää kiinni eikä kiri
const REFRESH_MS = 250;     // avoin piirros tai käsky haetaan uudestaan näin usein
const FORGET_MS = 1500;     // vanhempaa vastausta ei enää näytetä

interface Opened<V> { value: V | null; at: number; asked: number }

/** Miten monta näkymää piirtohetkellä vaihtui ja missä kohdassa askelta ollaan (0..1). */
export interface FrameStep { steps: number; alpha: number }

export class RemoteGame implements Game {
  /** Väärennöksen lopullinen vastaus palvelimelta. */
  onForged: ((unitId: number, what: 'sketch' | 'letter', result: ForgeResult) => void) | null = null;
  private current: GameView;
  private queue: GameView[] = [];
  private end: MatchEnd | null = null;
  private truth: RevealView | null = null;
  private alpha = 1;
  private lastFrame: number | null = null;
  private dryAt: number | null = null; // puskuri loppui: odotetaan, että se täyttyy
  private rules: Local | null = null;
  private sketches = new Map<number, Opened<Chart>>();
  private letters = new Map<number, Opened<LetterView>>();

  constructor(first: GameView, readonly seat: number, readonly speed: number, private send: (m: GameMessage) => void) { this.current = first; }

  // ---- LobbyClient kutsuu näitä ----
  push(v: GameView): void {
    this.queue.push(v);
    if (this.queue.length > QUEUE_MAX) this.queue.splice(0, this.queue.length - QUEUE_MAX);
  }
  /** Vaihtaa näkymän heti (esim. uudelleenyhdistys tai katsojatilan vaihto). */
  replace(v: GameView): void {
    this.queue = [v];
    this.alpha = 1;
    this.dryAt = null;
  }
  finish(end: MatchEnd): void { this.end = end; }
  setReveal(r: RevealView): void { this.truth = r; }
  setSketch(unitId: number, chart: Chart | null): void { this.sketches.set(unitId, { value: chart, at: performance.now(), asked: performance.now() }); }
  setLetter(unitId: number, letter: LetterView | null): void { this.letters.set(unitId, { value: letter, at: performance.now(), asked: performance.now() }); }

  // ---- Aika ----
  /** Kutsutaan joka piirrolla oman askellaskurin sijaan. Näkymän vaihtuessa steps > 0. */
  frame(now: number): FrameStep {
    const dt = this.lastFrame === null ? 0 : Math.max(0, now - this.lastFrame), perMs = (TPS * this.speed) / 1000;
    this.lastFrame = now;
    const waiting = this.queue.length + 1 - this.alpha, target = BUFFER_MS * perMs;
    if (this.dryAt !== null) {
      if (this.queue.length === 0) this.dryAt = now;
      if (!this.end && waiting < target && now - this.dryAt < 2 * BUFFER_MS) return { steps: 0, alpha: this.alpha };
      this.dryAt = null;
    }
    const hits: GameView['hits'] = [];
    const iceBreaks: NonNullable<GameView['iceBreaks']> = [];
    let steps = 0;
    const take = (): boolean => {
      if (!this.advance()) return false;
      hits.push(...this.current.hits);
      if (this.current.iceBreaks?.length) iceBreaks.push(...this.current.iceBreaks);
      steps++;
      return true;
    };
    if (waiting > target + JUMP) { while (this.queue.length > target && take()); this.alpha = 0; }
    else {
      // Toisto kulkee vähän hitaammin tai nopeammin, kunnes puskurissa on sopivasti.
      const rate = 1 + Math.max(-0.5, Math.min(1, (waiting - target) * 0.1));
      this.alpha += dt * perMs * rate;
      while (this.alpha > 1) { if (!take()) { this.alpha = 1; this.dryAt = now; break; } this.alpha--; }
    }
    if (steps > 1) {
      this.current = { ...this.current, hits, ...(this.current.iceBreaks !== undefined || iceBreaks.length > 0 ? { iceBreaks } : {}) };
      this.rules = null;
    }
    return { steps, alpha: this.alpha };
  }
  /** Ottaa seuraavan puskuroidun näkymän heti. Palvelin vastaa ottelun etenemisestä. */
  step(): void { this.advance(); }

  private advance(): boolean {
    const next = this.queue[0];
    if (next) {
      if (next.result && !next.eliminated && !this.end) return false; // viimeinen näkymä odottaa, kunnes totuuskin on saapunut
      this.queue.shift();
      this.current = next;
    } else if (this.end?.result && !this.current.result) this.current = { ...this.current, result: this.end.result, hits: [], ...(this.current.iceBreaks ? { iceBreaks: [] } : {}) }; // luovutus tai katkos
    else return false;
    this.rules = null;
    return true;
  }
  /** Piirtämättä olevat askeleet. */
  get buffered(): number { return this.queue.length; }

  // ---- Näkymä ja paikalliset kyselyt ----
  /** Kartan siemen paljastuu vasta ottelun päätyttyä, sitä ennen tyhjä. */
  get seed(): string { return this.end?.seed ?? ''; }
  view(): GameView { return this.current; }
  private get local(): Local { return (this.rules ??= localRules(this.current)); }
  planRoute(unitIds: number[], points: Vec[]): Vec[] { return this.local.planRoute(unitIds, points); }
  planFormation(unitIds: number[], line: Vec[], from?: Vec): Vec[] { return this.local.planFormation(unitIds, line, from); }
  canPlace(kind: BuildingKind, at: Vec): PlaceResult { return this.local.canPlace(kind, at); }
  missingFor(kind: BuildingKind): BuildingKind | null { return this.local.missingFor(kind); }
  canTrain(buildingId: number, kind: ProductKind): TrainResult { return this.local.canTrain(buildingId, kind); }

  // ---- Käskyt ----
  private get over(): boolean { return this.end !== null || this.current.result !== null; }
  command(spec: CommandSpec): void { if (!this.over) this.send({ t: 'cmd', spec }); }
  train(buildingId: number, kind: ProductKind): TrainResult {
    const answer = this.over ? 'notPossible' : this.canTrain(buildingId, kind);
    const queued = answer === 'ok' || answer === 'gold' || answer === 'wood' || answer === 'food';
    if (queued) this.send({ t: 'train', buildingId, kind });
    return queued ? 'ok' : answer;
  }
  cancelTrain(buildingId: number, index: number): void { if (!this.over) this.send({ t: 'cancelTrain', buildingId, index }); }
  cancelBuild(buildingId: number): void { if (!this.over) this.send({ t: 'cancelBuild', buildingId }); }
  setRally(buildingId: number, rally: RallyPoint | null): void {
    if (!this.over && !this.current.spectating) this.send({ t: 'rally', buildingId, rally });
  }
  setRepeat(buildingId: number, on: boolean): void {
    if (!this.over && !this.current.spectating) this.send({ t: 'repeat', buildingId, on });
  }
  release(unitId: number): void { if (!this.over && !this.current.spectating) this.send({ t: 'release', unitId }); }
  donate(what: 'gold' | 'wood'): boolean {
    if (this.over || this.current.spectating || !this.current.ally?.linked || this.current.resources[what] < DONATE_AMOUNT) return false;
    this.send({ t: 'donate', what });
    return true;
  }

  // ---- Väärentäminen ----
  openSketch(unitId: number): Chart | null { return this.open(this.sketches, unitId, 'sketch', 'openSketch'); }
  openLetter(unitId: number): LetterView | null { return this.open(this.letters, unitId, 'order', 'openLetter'); }
  /** Viimeisin vastaus tai null, kunnes sellainen on tullut. Avoinna olevaa päivitetään hiljaa. */
  private open<V>(cache: Map<number, Opened<V>>, unitId: number, what: 'sketch' | 'order', t: 'openSketch' | 'openLetter'): V | null {
    if (this.over || forgeable(this.current, unitId, what) !== 'ok') { cache.delete(unitId); return null; }
    const now = performance.now();
    let entry = cache.get(unitId);
    if (!entry) cache.set(unitId, (entry = { value: null, at: -Infinity, asked: -Infinity }));
    if (now - entry.asked >= REFRESH_MS) { entry.asked = now; this.send({ t, unitId }); }
    return now - entry.at < FORGET_MS ? entry.value : null;
  }
  /** Vastaus on arvio oman näkymän mukaan. Palvelimen vastaus tulee onForged-kutsuna. */
  forgeSketch(unitId: number, edits: MapEdit[]): ForgeResult {
    const answer = this.over ? 'notPossible' : edits.length > LIMITS.edits ? 'limit' : forgeable(this.current, unitId, 'sketch');
    if (answer === 'ok') this.send({ t: 'forgeSketch', unitId, edits });
    return answer;
  }
  forgeLetter(unitId: number, letter: Letter): ForgeResult {
    const answer = this.over ? 'notPossible' : forgeable(this.current, unitId, 'order');
    if (answer === 'ok') this.send({ t: 'forgeLetter', unitId, letter });
    return answer;
  }

  // ---- Loppu ----
  get canReveal(): boolean { return this.truth !== null; }
  reveal(): RevealView {
    if (!this.end) throw new Error('Totuuden saa nähdä vasta ottelun päätyttyä.');
    if (!this.truth) throw new Error('Palvelin ei lähettänyt totuutta tästä ottelusta.');
    return this.truth;
  }
}
