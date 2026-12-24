// Verkkopeli samalla Game-rajapinnalla kuin paikallinen ottelu. Näkymät tulevat palvelimelta ja odottavat hetken puskurissa,
// jotta liike on sulavaa. Käskyt lähtevät viesteinä, ja niiden vaikutus näkyy seuraavissa näkymissä.
import { LIMITS, type GameMessage, type MatchEnd, type TeamMark } from './protocol';
import { JitterBuffer } from './jitter';
import { forgeable, localRules, type Local } from './local';
import {
  DONATE_AMOUNT, TPS, type BuildingKind, type Chart, type CommandSpec, type ForgeResult, type Game, type GameView, type Letter, type LetterView, type MapEdit,
  type PlaceResult, type PlayerId, type ProdMode, type ProductKind, type RallyPoint, type RevealView, type TrainResult, type UnitKind, type Vec,
} from '../sim/types';

const WAIT_MS = 200;        // puskurin loputtua odotetaan enintään näin kauan, että se täyttyy
const QUEUE_MAX = 60;       // taustalla oleva välilehti ei piirrä: vanhat näkymät jäävät pois
const JUMP = 20;            // näin monta askelta jälkeen jäänyt hyppää kiinni eikä kiri
const REFRESH_MS = 250;     // avoin piirros tai käsky haetaan uudestaan näin usein
const FORGET_MS = 1500;     // vanhempaa vastausta ei enää näytetä

interface Opened<V> { value: V | null; at: number; asked: number }
/** Lähetetty, mutta palvelimen näkymässä vielä näkymätön arvo. after = uusin palvelimen askel lähetyshetkellä. */
interface Sent<V> { value: V; after: number }
/** Rakennuksen tuotantotilan ja kiintiöiden muutokset, joita palvelin ei ole vielä vahvistanut. */
interface PendingProd { mode?: Sent<ProdMode>; quota: Partial<Record<UnitKind, Sent<number>>> }
/** Näin monen askeleen jälkeen vahvistamaton muutos unohdetaan (palvelin hylkäsi sen). */
const PENDING_STEPS = 3 * TPS;

/** Miten monta näkymää piirtohetkellä vaihtui ja missä kohdassa askelta ollaan (0..1). */
export interface FrameStep { steps: number; alpha: number }

/** Koordinaatti sadasosan tarkkuudella. Ruutu ei vaihdu pyöristyksessä. */
const compact = (v: number): number => { const r = Math.round(v * 100) / 100; return Math.floor(r) === Math.floor(v) ? r : Math.floor(v * 100) / 100; };
const compactAll = (ps: readonly Vec[]): Vec[] => ps.map((p) => ({ x: compact(p.x), y: compact(p.y) }));
const compactStep = <S extends Pick<CommandSpec, 'points' | 'line'>>(s: S): S => ({ ...s, points: compactAll(s.points), ...(s.line ? { line: compactAll(s.line) } : {}) });
/** Käsky lyhyemmin koordinaatein: pitkä jono mutkikkaita linjoja ylittäisi muuten viestin rajan (LIMITS.message), ja palvelin katkaisisi yhteyden. */
export const compactSpec = (s: CommandSpec): CommandSpec => ({ ...compactStep(s), ...(s.then ? { then: s.then.map(compactStep) } : {}) });

export class RemoteGame implements Game {
  /** Väärennöksen lopullinen vastaus palvelimelta. */
  onForged: ((unitId: number, what: 'sketch' | 'letter', result: ForgeResult) => void) | null = null;
  /** Liittolaisen pingi tai piirros. */
  onMark: ((m: TeamMark) => void) | null = null;
  private current: GameView;
  private queue: GameView[] = [];
  private end: MatchEnd | null = null;
  private truth: RevealView | null = null;
  private alpha = 1;
  private lastFrame: number | null = null;
  private dryAt: number | null = null; // puskuri loppui: odotetaan, että se täyttyy
  private jitter: JitterBuffer;
  private rules: Local | null = null;
  private sketches = new Map<number, Opened<Chart>>();
  private letters = new Map<number, Opened<LetterView>>();
  private editing = new Map<number, 'sketch' | 'order'>(); // avatut, joita ei ole vielä väärennetty
  // Nopeat peräkkäiset klikkaukset laskevat uuden arvon edellisen lähetetyn päältä, eivät vanhasta näkymästä.
  private pendingProd = new Map<number, PendingProd>();
  private shown: { from: GameView; view: GameView } | null = null;

  constructor(first: GameView, readonly seat: number, readonly speed: number, private send: (m: GameMessage) => void) {
    this.current = first;
    this.jitter = new JitterBuffer(1000 / (TPS * speed));
  }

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
    this.jitter.reset();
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
    const waiting = this.queue.length + 1 - this.alpha, target = this.jitter.target(this.queue, now);
    if (this.dryAt !== null) {
      if (this.queue.length === 0) this.dryAt = now;
      if (!this.end && waiting < target && now - this.dryAt < WAIT_MS) return { steps: 0, alpha: this.alpha };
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
  view(): GameView {
    if (this.pendingProd.size === 0) return this.current;
    if (this.shown?.from !== this.current) this.shown = { from: this.current, view: this.withPending(this.current) };
    return this.shown.view;
  }
  /** Uusin palvelimelta saapunut askel, myös puskurissa odottava. */
  private get newest(): number { return Math.max(this.current.tick, this.queue.at(-1)?.tick ?? 0); }
  /** Poistaa muutokset, jotka näkymä jo näyttää tai jotka vanhenivat, ja näyttää loput rakennuksissa. */
  private withPending(v: GameView): GameView {
    const settled = <V>(x: Sent<V>, now: V): boolean => v.tick > x.after && (now === x.value || v.tick > x.after + PENDING_STEPS);
    for (const [id, p] of this.pendingProd) {
      const b = v.buildings.find((o) => o.id === id);
      if (!b) { this.pendingProd.delete(id); continue; }
      if (p.mode && settled(p.mode, b.prodMode ?? 'queue')) delete p.mode;
      for (const k of Object.keys(p.quota) as UnitKind[]) if (settled(p.quota[k]!, b.quota?.[k] ?? 0)) delete p.quota[k];
      if (!p.mode && Object.keys(p.quota).length === 0) this.pendingProd.delete(id);
    }
    if (this.pendingProd.size === 0) return v;
    return {
      ...v,
      buildings: v.buildings.map((b) => {
        const p = this.pendingProd.get(b.id);
        if (!p) return b;
        const out = { ...b };
        if (p.mode) { if (p.mode.value === 'quota') out.prodMode = 'quota'; else delete out.prodMode; }
        const ks = Object.keys(p.quota) as UnitKind[];
        if (ks.length > 0) {
          const quota = { ...b.quota };
          for (const k of ks) { const n = p.quota[k]!.value; if (n > 0) quota[k] = n; else delete quota[k]; }
          if (Object.keys(quota).length > 0) out.quota = quota; else delete out.quota;
        }
        return out;
      }),
    };
  }
  private remember(buildingId: number, set: (p: PendingProd, sent: number) => void): void {
    let p = this.pendingProd.get(buildingId);
    if (!p) this.pendingProd.set(buildingId, (p = { quota: {} }));
    set(p, this.newest);
    this.shown = null;
  }
  private get local(): Local { return (this.rules ??= localRules(this.current)); }
  planRoute(unitIds: number[], points: Vec[], from?: Vec): Vec[] { return this.local.planRoute(unitIds, points, from); }
  planFormation(unitIds: number[], line: Vec[], from?: Vec): Vec[] { return this.local.planFormation(unitIds, line, from); }
  canPlace(kind: BuildingKind, at: Vec): PlaceResult { return this.local.canPlace(kind, at); }
  missingFor(kind: BuildingKind): BuildingKind | null { return this.local.missingFor(kind); }
  canTrain(buildingId: number, kind: ProductKind): TrainResult { return this.local.canTrain(buildingId, kind); }

  // ---- Käskyt ----
  private get over(): boolean { return this.end !== null || this.current.result !== null; }
  command(spec: CommandSpec): void { if (!this.over) this.send({ t: 'cmd', spec: compactSpec(spec) }); }
  train(buildingId: number, kind: ProductKind, count?: number): TrainResult {
    const answer = this.over ? 'notPossible' : this.canTrain(buildingId, kind);
    const queued = answer === 'ok' || answer === 'gold' || answer === 'wood' || answer === 'food';
    const n = count === undefined ? 1 : Math.max(1, Math.min(99, Math.floor(count) || 1));
    if (queued) this.send(n > 1 ? { t: 'train', buildingId, kind, count: n } : { t: 'train', buildingId, kind });
    return queued ? 'ok' : answer;
  }
  /** Arvio näkymän mukaan: onko jonossa tätä lajia. Palvelin tekee varsinaisen perumisen. */
  cancelTrainKind(buildingId: number, kind: ProductKind, count?: number): boolean {
    if (this.over || this.current.spectating) return false;
    const b = this.current.buildings.find((o) => o.id === buildingId);
    if (!b?.queue.some((q) => q.kind === kind)) return false;
    const n = count === undefined ? 1 : Math.max(1, Math.min(99, Math.floor(count) || 1));
    this.send(n > 1 ? { t: 'cancelTrainKind', buildingId, kind, count: n } : { t: 'cancelTrainKind', buildingId, kind });
    return true;
  }
  setProdMode(buildingId: number, mode: ProdMode): boolean {
    if (this.over || this.current.spectating || (mode !== 'queue' && mode !== 'quota') || !this.current.buildings.some((o) => o.id === buildingId)) return false;
    this.send({ t: 'prodMode', buildingId, mode });
    this.remember(buildingId, (p, after) => { p.mode = { value: mode, after }; });
    return true;
  }
  setQuota(buildingId: number, kind: UnitKind, target: number): boolean {
    if (this.over || this.current.spectating || !Number.isFinite(target) || !this.current.buildings.some((o) => o.id === buildingId)) return false;
    const value = Math.max(0, Math.min(99, Math.round(target)));
    this.send({ t: 'quota', buildingId, kind, target: value });
    this.remember(buildingId, (p, after) => { p.quota[kind] = { value, after }; });
    return true;
  }
  cancelTrain(buildingId: number, index: number): void { if (!this.over) this.send({ t: 'cancelTrain', buildingId, index }); }
  cancelBuild(buildingId: number): void { if (!this.over) this.send({ t: 'cancelBuild', buildingId }); }
  setRally(buildingId: number, rally: RallyPoint | null): void {
    if (!this.over && !this.current.spectating) this.send({ t: 'rally', buildingId, rally });
  }
  setRepeat(buildingId: number, on: boolean): void {
    if (!this.over && !this.current.spectating) this.send({ t: 'repeat', buildingId, on });
  }
  aimTower(buildingId: number, at: Vec | null): void {
    if (!this.over && !this.current.spectating) this.send({ t: 'towerAim', buildingId, at });
  }
  release(unitId: number): void { if (!this.over && !this.current.spectating) { this.editing.delete(unitId); this.send({ t: 'release', unitId }); } }
  donate(what: 'gold' | 'wood', to?: PlayerId): boolean {
    const v = this.current, mate = to === undefined ? v.ally : v.allies?.find((a) => a.id === to);
    if (this.over || v.spectating || !mate?.linked || v.resources[what] < DONATE_AMOUNT) return false;
    this.send({ t: 'donate', what, ...(to !== undefined ? { to } : {}) });
    return true;
  }

  // ---- Väärentäminen ----
  openSketch(unitId: number): Chart | null { return this.open(this.sketches, unitId, 'sketch', 'openSketch'); }
  openLetter(unitId: number): LetterView | null { return this.open(this.letters, unitId, 'order', 'openLetter'); }
  /** Viimeisin vastaus tai null, kunnes sellainen on tullut. Avoinna olevaa päivitetään hiljaa. */
  private open<V>(cache: Map<number, Opened<V>>, unitId: number, what: 'sketch' | 'order', t: 'openSketch' | 'openLetter'): V | null {
    if (this.over || forgeable(this.current, unitId, what) !== 'ok') { cache.delete(unitId); return null; }
    this.editing.set(unitId, what);
    const now = performance.now();
    let entry = cache.get(unitId);
    if (!entry) cache.set(unitId, (entry = { value: null, at: -Infinity, asked: -Infinity }));
    if (now - entry.asked >= REFRESH_MS) { entry.asked = now; this.send({ t, unitId }); }
    return now - entry.at < FORGET_MS ? entry.value : null;
  }
  /** Keskeytynyt muokkaus lähtee vielä kerran, vaikka hallinta tai kantama loppui. Palvelin ratkaisee, ehtikö se (FORGE.graceSeconds). */
  private canFinish(unitId: number, what: 'sketch' | 'order'): ForgeResult {
    const answer = forgeable(this.current, unitId, what), open = this.editing.get(unitId) === what;
    if (answer === 'ok' || open) { this.editing.delete(unitId); return 'ok'; }
    return answer;
  }
  /** Vastaus on arvio oman näkymän mukaan. Palvelimen vastaus tulee onForged-kutsuna. */
  forgeSketch(unitId: number, edits: MapEdit[]): ForgeResult {
    const answer = this.over ? 'notPossible' : edits.length > LIMITS.edits ? 'limit' : this.canFinish(unitId, 'sketch');
    if (answer === 'ok') this.send({ t: 'forgeSketch', unitId, edits });
    return answer;
  }
  forgeLetter(unitId: number, letter: Letter): ForgeResult {
    const answer = this.over ? 'notPossible' : this.canFinish(unitId, 'order');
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
