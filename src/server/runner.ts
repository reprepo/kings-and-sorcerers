// Yksi käynnissä oleva ottelu: askellus kellon mukaan, käskyt, tauot, katkokset ja loppu. Ei tunne huoneita eikä verkkoa.
import { pack, ViewEncoder } from '../net/codec';
import { MarkBudget, SERVER_MARKS } from '../net/marks';
import { FRAME, type EndReason, type GameMessage, type MarkMessage, type MatchEnd, type MatchStatus, type ServerMessage, type TeamMark } from '../net/protocol';
import { DEFAULT_SPECTATOR, MAX_MAP_SIZE, TPS, type Faction, type Game, type GameView, type MatchImage, type PlayerId, type RevealView, type SpectatorMode, type SpectatorSettings, type Team } from '../sim/types';
import { isMessageEntry, type ClockState, type JournalEntry, type SavedImage } from './journal';

/** MatchHandle ja luovutus. Jos simissä ei ole luovutusta, palvelin ratkaisee tuloksen itse, mutta totuutta ei silloin saa näyttää. */
export interface MatchLike {
  step(): void;
  seat(id: PlayerId): Game;
  spectatorView?(viewer: PlayerId, mode: SpectatorMode, target?: PlayerId): GameView;
  readonly tick: number;
  readonly over: boolean;
  resign?(id: PlayerId): void;
  eliminated?(id: PlayerId): boolean;
  checksum?(): string;
  forget?(): void;
  takeImage?(extra: readonly object[]): MatchImage;
  openImage?(image: MatchImage, extra: readonly object[]): void;
}
/** Tekoälyn muisti kuvaa varten: olio, josta kaikki löytyy, ja välitulosten unohtaminen. */
export interface AiMemory { readonly memory: object; forget(): void }

export interface Timing {
  graceMs: number;       // näin kauan katkennutta yhteyttä odotetaan
  graceTotalMs: number;  // ja näin kauan yhteensä ottelussa pelaajaa kohti
  pauses: number;        // tauot pelaajaa kohti
  resumeLockMs: number;  // tämän jälkeen muutkin kuin tauon pyytäjä saavat jatkaa
}
export const TIMING: Timing = { graceMs: 60_000, graceTotalMs: 180_000, pauses: 3, resumeLockMs: 30_000 };

const CATCH_UP = 4;             // enintään näin monta askelta kerralla, loput viiveestä unohdetaan
const QUEUE_MAX = 240;          // käskyjä odottamassa, esimerkiksi tauon aikana
const BACKLOG = 512 * 1024;     // jos selain ei ehdi lukea, näkymiä jätetään väliin
const REPLAY_SLICE_MS = 100;    // uudelleentoisto antaa näin pitkien pätkien välissä vuoron viesteille
/** Näin monen askeleen välein välitulokset unohdetaan ja ottelusta otetaan kuva. Askeleet ovat samat myös toistossa. */
export const IMAGE_EVERY = 30 * TPS;
const IMAGE_SHARE = 200;        // kuvan ottaminen saa viedä enintään 1/200 ajasta: hitaalla koneella kuvia jää väliin
const REPLAY_STATUS_MS = 250;   // edistyminen kerrotaan pelaajille näin usein

export interface RunnerSeat { team: Team; human: boolean; name?: string; faction?: Faction; color?: number; think?: () => void; mind?: AiMemory }
export interface LateGiveUp { seat: number; reason: 'resign' | 'timeout' }
/** Ottelun uudelleenrakennus kirjauksesta (journal.ts). done(ok) kutsutaan, kun ottelu on kiinni kirjatussa askeleessa. */
export interface RunnerRestore { entries: readonly JournalEntry[]; tick: number; clock?: ClockState; done?: (ok: boolean) => void; sliceMs?: number;
  /** Toisto alkaa kuvasta. Jos tulos ei ole check, kutsutaan retry eikä done: ottelu on toistettava alusta uudella simulaatiolla. */
  image?: SavedImage; check?: string; retry?: (later: LateGiveUp[]) => void }
/**
 * clockChanged = tauko alkoi tai päättyi, joten kellon tila kannattaa tallentaa heti. log = jokainen simulaatioon vaikuttava syöte
 * kirjattavaksi. stepped = ottelu eteni (ei toiston aikana), joten kirjaus kannattaa tallentaa. restore = ottelu toistetaan ensin kirjauksesta.
 */
export interface RunnerMeta { ffa?: boolean; spectator?: SpectatorSettings; log?: (e: JournalEntry) => void; clockChanged?: () => void; stepped?: () => void; image?: (im: SavedImage) => void; restore?: RunnerRestore }
export interface RunnerPort {
  send(seat: number, data: string | Uint8Array): void;
  /** Lähettämättä olevat tavut. */
  buffered(seat: number): number;
  /** results = jokaisen paikan loppuviestit, jotta myöhemmin palaava saa ne vielä. */
  ended(results: (string | Uint8Array)[][]): void;
}
interface Seat extends RunnerSeat {
  id: PlayerId; game: Game; queue: GameMessage[]; encoder: ViewEncoder | null; // null = ei yhteyttä
  lostAt: number; deadline: number; graceLeft: number; pausesLeft: number; gone: boolean;
  excused: boolean; // katkos johtui luojan poissaolosta: sitä ei lasketa pelaajan odotusajaksi
  eliminated: boolean; eliminatedReason: EndReason; eliminatedBy: number | null;
  spectateMode: SpectatorMode | null; spectateTarget: PlayerId | undefined;
  marks: Record<MarkMessage['t'], MarkBudget>; // säilyy katkoksen yli, jottei uusi yhteys nollaa rajaa
}

const json = (m: ServerMessage): string => JSON.stringify(m);
function frame(kind: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 1);
  out[0] = kind;
  out.set(body, 1);
  return out;
}

export class Runner {
  private seats: Seat[];
  private stepMs: number;
  private next: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pausedBy: { seat: number; since: number } | null = null;
  private done = false;
  private readonly ffa: boolean;
  private readonly spectatorAllowed: SpectatorSettings;
  private readonly log: ((e: JournalEntry) => void) | null;
  private readonly clockChanged: (() => void) | null;
  private readonly stepped: (() => void) | null;
  /** null = ottelu kulkee. Muuten ottelua toistetaan kirjauksesta, ja luku on edistyminen 0..1. */
  private restoring: number | null = null;
  private replaying = false;        // toistoa ajetaan juuri nyt (ei muiden viestien välissä)
  private restoredAt = 0;           // milloin edistyminen kerrottiin viimeksi
  private retry: RunnerRestore['retry'] | null = null; // toisto alkoi kuvasta: epäonnistuminen ei lopeta ottelua
  private readonly image: ((im: SavedImage) => void) | null;
  private nextImage = 0;            // performance.now(), jota ennen ei oteta uutta kuvaa
  private later: LateGiveUp[] = []; // toiston aikana tulleet luovutukset tehdään sen jälkeen

  constructor(private match: MatchLike, seats: RunnerSeat[], readonly speed: number, private seed: string, readonly number: number,
    private port: RunnerPort, private timing: Timing = TIMING, meta: RunnerMeta = {}) {
    this.ffa = meta.ffa === true;
    // Katsojan tilat kuuluvat vain FFA:han. Joukkuepelissä pudonnut näkee sen, mitä elossa oleva liittolainen näkee.
    this.spectatorAllowed = !this.ffa ? { omniscient: false, own: true, follow: false } : meta.spectator ? { ...meta.spectator } : { ...DEFAULT_SPECTATOR };
    this.log = meta.log ?? null;
    this.clockChanged = meta.clockChanged ?? null;
    this.image = meta.image ?? null;
    this.stepped = meta.stepped ?? null;
    const clock = meta.restore?.clock;
    this.stepMs = 1000 / (TPS * speed);
    this.next = performance.now() + this.stepMs;
    this.seats = seats.map((s, i) => ({
      ...s, id: i as PlayerId, game: match.seat(i as PlayerId), queue: [], encoder: null, lostAt: 0, deadline: 0, graceLeft: clock?.graceLeft[i] ?? timing.graceTotalMs, pausesLeft: clock?.pausesLeft[i] ?? timing.pauses, gone: false,
      excused: false, eliminated: false, eliminatedReason: 'king', eliminatedBy: null, spectateMode: null, spectateTarget: undefined,
      marks: { teamPing: new MarkBudget(SERVER_MARKS.teamPing), teamDraw: new MarkBudget(SERVER_MARKS.teamDraw) },
    }));
    if (meta.restore) {
      // Pelaajat liittyvät vasta, kun ottelu on kiinni kirjatussa askeleessa. Siihen asti he näkevät edistymisen.
      this.restoring = 0;
      const r = meta.restore;
      setTimeout(() => this.replay(r), 0);
      return;
    }
    for (const s of this.seats) if (s.human) this.welcome(s);
    this.sendStatus();
    this.schedule();
  }

  // ---- Kello ----
  private get waiting(): Seat[] { return this.seats.filter((s) => s.human && !s.gone && !s.encoder); }
  private get halted(): boolean { return this.restoring !== null || this.pausedBy !== null || this.waiting.length > 0; }
  get tick(): number { return this.match.tick; }

  private schedule(): void {
    if (this.done || this.restoring !== null) return;
    if (this.timer) clearTimeout(this.timer);
    const now = performance.now();
    const wake = this.halted ? Math.min(250, ...this.waiting.map((s) => s.deadline - now)) : this.next - now;
    this.timer = setTimeout(() => this.wake(), Math.max(1, wake));
  }
  private wake(): void {
    const now = performance.now();
    for (const s of this.waiting) if (now >= s.deadline && !this.done) this.giveUp(s.id, 'timeout');
    if (this.done) return;
    if (this.halted) this.next = now + this.stepMs;
    else {
      let steps = 0;
      for (; steps < CATCH_UP && this.next <= now && !this.done; steps++) { this.step(); this.next += this.stepMs; }
      if (this.next <= now) this.next = now + this.stepMs; // kone ei ehdi: peli hidastuu, mutta viive ei kasaudu
      if (steps > 0 && !this.done) this.stepped?.();
    }
    this.schedule();
  }

  private step(): void {
    try {
      // Käskyt pelaajan numeron järjestyksessä, jotta ottelu on toistettavissa.
      const tick = this.match.tick, log = this.restoring === null ? this.log : null;
      if (this.log && tick > 0 && tick % IMAGE_EVERY === 0) this.settle();
      for (const s of this.seats) {
        const queue = s.queue;
        s.queue = [];
        for (const m of queue) {
          log?.([tick, s.id, JSON.stringify(m)]); // ennen käskyä: simulaatio saa muokata viestin olioita
          this.apply(s, m);
        }
        if (!s.gone) s.think?.();
      }
      this.match.step();
    } catch (e) {
      console.error('Ottelu keskeytyi virheeseen:', e);
      this.end('error', null);
      return;
    }
    if (!this.match.over) this.checkEliminations();
    for (const s of this.seats) this.sendView(s);
    if (this.match.over) this.end('king', null);
  }

  /** Unohtaa välitulokset, jotta tästä askeleesta alkava toisto kulkee samoin, ja ottaa kuvan, jos ottelu on käynnissä. */
  private settle(): void {
    const { match } = this, minds = this.minds();
    match.forget?.();
    for (const m of minds ?? []) m.forget();
    const from = performance.now();
    if (!this.image || !minds || !match.takeImage || this.restoring !== null || from < this.nextImage) return;
    try {
      this.image({
        tick: match.tick, check: this.fingerprint(), match: match.takeImage(minds.map((m) => m.memory)),
        seats: this.seats.map((s) => ({ gone: s.gone, eliminated: s.eliminated, reason: s.eliminatedReason, by: s.eliminatedBy })),
      });
    } catch (e) { console.warn('Ottelusta ei saatu kuvaa:', e); } // koko kirjaus riittää palautukseen
    const now = performance.now();
    this.nextImage = now + (now - from) * IMAGE_SHARE;
  }
  /** Tekoälyjen muistit paikkojen järjestyksessä. null = jokin tekoäly ei kerro muistiaan, joten kuvaa ei voi ottaa. */
  private minds(): AiMemory[] | null {
    const ais = this.seats.filter((s) => s.think);
    return ais.every((s) => s.mind) ? ais.map((s) => s.mind!) : null;
  }
  private open(im: SavedImage): void {
    const { match } = this, minds = this.minds();
    if (!match.openImage || !minds) throw new Error('Kuvaa ei voi avata.');
    for (const s of this.seats) s.think?.(); // tekoäly luo muistinsa oliot ensimmäisellä kerralla, ja kuva täyttää ne
    match.openImage(im.match, minds.map((m) => m.memory));
    for (const m of minds) m.forget();
    if (match.tick !== im.tick || this.fingerprint() !== im.check) throw new Error('Kuva ei täsmää.');
    this.seats.forEach((s, i) => {
      const was = im.seats[i]!;
      s.gone = was.gone; s.eliminated = was.eliminated; s.eliminatedReason = was.reason; s.eliminatedBy = was.by;
      if (was.eliminated) s.spectateMode = this.firstAllowedMode();
    });
  }

  private firstAllowedMode(): SpectatorMode | null {
    const order: readonly SpectatorMode[] = ['omniscient', 'follow', 'own'];
    return order.find((m) => this.spectatorAllowed[m]) ?? null;
  }

  private checkEliminations(): void {
    for (const s of this.seats) {
      if (s.eliminated) continue;
      if (this.match.eliminated ? this.match.eliminated(s.id) : s.game.view().eliminated) this.markEliminated(s, 'king', null);
    }
  }

  private markEliminated(s: Seat, reason: EndReason, by: number | null): void {
    if (s.eliminated) return;
    s.eliminated = true;
    s.gone = true;
    s.eliminatedReason = reason;
    s.eliminatedBy = by;
    s.spectateMode = this.firstAllowedMode();
    s.spectateTarget = undefined;
    if (s.human && s.encoder) {
      this.say(s, { t: 'eliminated', reason, by, allowed: this.spectatorAllowed });
      if (s.spectateMode) {
        s.encoder = new ViewEncoder();
        this.sendView(s, FRAME.full);
      }
    }
  }

  setSpectate(seat: number, mode: SpectatorMode, target?: number): void {
    const s = this.seats[seat];
    if (this.done || !s || !s.eliminated || !this.spectatorAllowed[mode]) return;
    s.spectateMode = mode;
    s.spectateTarget = target !== undefined && this.seats[target] ? (target as PlayerId) : undefined;
    if (s.encoder) {
      s.encoder = new ViewEncoder();
      this.sendView(s, FRAME.full);
    }
  }

  // ---- Viestit ----
  receive(seat: number, m: GameMessage): void {
    const s = this.seats[seat];
    if (this.done || s.gone || this.restoring !== null) return;
    if (m.t === 'openSketch') this.safely(() => this.sendSketch(s, m.unitId));
    else if (m.t === 'openLetter') this.safely(() => this.sendLetter(s, m.unitId));
    else if (s.queue.length < QUEUE_MAX) s.queue.push(m);
  }
  /** Pingi tai piirros saman puolen muille pelaajille heti, myös tauolla. Ei kulje simulaation eikä käskyjonon kautta.
   *  Väri on ottelun pelaajaväri; ilman erikseen annettua väriä se on simulaatiossa pelaajan numero. */
  mark(seat: number, m: MarkMessage): void {
    const s = this.seats[seat];
    if (this.done || !s || s.gone || this.restoring !== null || !s.marks[m.t].take()) return;
    this.safely(() => {
      const v = s.game.view(), size = v.mapSize ?? MAX_MAP_SIZE;
      if (v.spectating || v.eliminated) return;
      if ((m.t === 'teamPing' ? [m.at] : m.points).some((p) => p.x > size || p.y > size)) return;
      const out: TeamMark = { ...m, seat: s.id, name: s.name ?? '', color: v.playerColor ?? s.id };
      for (const o of this.seats) if (o !== s && o.team === s.team && !o.gone) this.say(o, out);
    });
  }
  /** Yhden käskyn virhe ei kaada ottelua. */
  private safely(act: () => void): void {
    try { act(); } catch (e) { console.error('Käsky hylättiin:', e); }
  }
  private apply(s: Seat, m: GameMessage): void {
    const g = s.game;
    this.safely(() => {
      switch (m.t) {
        case 'cmd': g.command(m.spec); break;
        case 'train': g.train(m.buildingId, m.kind, m.count); break;
        case 'cancelTrain': g.cancelTrain(m.buildingId, m.index); break;
        case 'cancelTrainKind': g.cancelTrainKind(m.buildingId, m.kind, m.count); break;
        case 'prodMode': g.setProdMode(m.buildingId, m.mode); break;
        case 'quota': g.setQuota(m.buildingId, m.kind, m.target); break;
        case 'cancelBuild': g.cancelBuild(m.buildingId); break;
        case 'rally': g.setRally(m.buildingId, m.rally); break;
        case 'repeat': g.setRepeat(m.buildingId, m.on); break;
        case 'towerAim': g.aimTower(m.buildingId, m.at); break;
        case 'release': g.release(m.unitId); break;
        case 'donate': g.donate(m.what, m.to); break;
        case 'forgeSketch':
          this.say(s, { t: 'forged', unitId: m.unitId, what: 'sketch', result: g.forgeSketch(m.unitId, m.edits) });
          this.sendSketch(s, m.unitId);
          break;
        case 'forgeLetter':
          this.say(s, { t: 'forged', unitId: m.unitId, what: 'letter', result: g.forgeLetter(m.unitId, m.letter) });
          this.sendLetter(s, m.unitId);
          break;
      }
    });
  }
  private sendSketch(s: Seat, unitId: number): void {
    if (this.restoring === null) this.port.send(s.id, frame(FRAME.sketch, pack({ unitId, chart: s.game.openSketch(unitId) })));
  }
  private sendLetter(s: Seat, unitId: number): void { if (this.restoring === null) this.say(s, { t: 'letter', unitId, letter: s.game.openLetter(unitId) }); }
  /** Toiston aikana pelaajille kerrotaan vain edistyminen. */
  private say(s: Seat, m: ServerMessage): void { if (s.encoder && (this.restoring === null || m.t === 'status')) this.port.send(s.id, json(m)); }

  private viewFor(s: Seat): GameView {
    if (this.ffa && s.eliminated && !this.match.over && this.match.spectatorView) {
      const mode: SpectatorMode = s.spectateMode ?? 'own';
      return this.match.spectatorView(s.id, mode, s.spectateTarget);
    }
    return s.game.view();
  }
  private sendView(s: Seat, kind: number = FRAME.delta): void {
    if (!s.encoder || this.restoring !== null || (kind === FRAME.delta && this.port.buffered(s.id) > BACKLOG)) return;
    this.port.send(s.id, frame(kind, s.encoder.encode(this.viewFor(s))));
  }
  private welcome(s: Seat): void {
    s.encoder = new ViewEncoder();
    // Ottelun paikat eroavat huoneen paikoista, kun huoneessa on suljettu tai tyhjä paikka välissä, joten nimet lähetetään aina.
    const players = this.seats.map((x) => ({ seat: x.id, name: x.name ?? '', faction: x.faction ?? 'brute', color: x.color ?? x.id }));
    this.say(s, { t: 'start', match: this.number, seat: s.id, speed: this.speed, players, ...(this.ffa ? { spectator: this.spectatorAllowed } : {}) });
    if (s.eliminated && !this.match.over) {
      this.say(s, { t: 'eliminated', reason: s.eliminatedReason, by: s.eliminatedBy, allowed: this.spectatorAllowed });
    }
    this.sendView(s, FRAME.full);
  }

  // ---- Tauko ja yhteys ----
  pause(seat: number): void {
    const s = this.seats[seat];
    if (this.done || s.gone || this.pausedBy || this.restoring !== null || s.pausesLeft <= 0) return;
    s.pausesLeft--;
    this.pausedBy = { seat, since: performance.now() };
    this.sendStatus();
    this.clockChanged?.();
  }
  resume(seat: number): void {
    const p = this.pausedBy;
    if (this.done || !p || this.seats[seat].gone || this.restoring !== null) return;
    if (p.seat !== seat && !this.seats[p.seat].gone && performance.now() - p.since < this.timing.resumeLockMs) return;
    this.pausedBy = null;
    this.restart();
    this.clockChanged?.();
  }
  disconnect(seat: number): void {
    const s = this.seats[seat];
    if (this.done || !s || !s.encoder) return;
    s.encoder = null;
    if (s.gone) return;
    if (this.restoring !== null) { this.sendStatus(); return; } // odotusaika alkaa vasta, kun ottelu kulkee
    s.excused = false;
    s.lostAt = performance.now();
    s.deadline = s.lostAt + Math.min(this.timing.graceMs, s.graceLeft);
    this.sendStatus();
    this.schedule();
  }
  reconnect(seat: number): void {
    const s = this.seats[seat];
    if (this.done || !s || (s.gone && !s.eliminated)) return;
    if (this.restoring !== null) { s.encoder = new ViewEncoder(); this.sendStatus(); return; } // näkymä tulee, kun toisto on valmis
    if (!s.encoder && !s.gone && !s.excused) s.graceLeft = Math.max(0, s.graceLeft - (performance.now() - s.lostAt));
    s.excused = false;
    this.welcome(s);
    if (!s.gone) this.restart();
    else this.sendStatus();
  }
  private restart(): void {
    this.next = performance.now() + this.stepMs;
    this.sendStatus();
    this.schedule();
  }
  private sendStatus(): void {
    const now = performance.now(), p = this.pausedBy;
    for (const s of this.seats) {
      const status: MatchStatus = {
        paused: p && { by: p.seat, othersMayResumeIn: this.seats[p.seat].gone ? 0 : Math.max(0, Math.round(p.since + this.timing.resumeLockMs - now)) },
        // Palautuksen aikana odotusaika ei ole vielä alkanut (goLive): ilman tätä ruudulla välähtäisi "Aikaa palata 0 s".
        waiting: this.restoring !== null ? [] : this.waiting.map((o) => ({ seat: o.id, left: Math.max(0, Math.round(o.deadline - now)) })),
        pausesLeft: s.pausesLeft,
        ...(this.restoring !== null ? { restoring: Math.min(1, Math.round(this.restoring * 1000) / 1000) } : {}),
      };
      this.say(s, { t: 'status', status });
    }
  }

  // ---- Uudelleentoisto ----
  /**
   * Ajaa ottelun kirjauksen mukaan askeleeseen r.tick samoilla kutsuilla kuin oikeassa ottelussa. Pätkien välissä viestit
   * ehtivät perille, joten pelaajat näkevät edistymisen. Tulos on sama ottelu, koska simulaatio ja tekoälyt ovat siemenellisiä.
   */
  private replay(r: RunnerRestore): void {
    const { entries, tick: end } = r;
    let i = 0;
    if (r.image && r.retry) {
      if (this.done) return;
      this.retry = r.retry;
      try { this.open(r.image); } catch (e) {
        console.warn('Kuvan avaaminen epäonnistui:', e);
        this.end('error', null);
        return;
      }
      while (i < entries.length && entries[i]![0] < this.match.tick) i++;
    }
    const from = this.match.tick, total = Math.max(1, end - from), usesImage = this.retry !== null;
    /** Ottelu loppui kesken toiston. Kuvasta alkanut toisto on silloin jo aloitettu alusta (end). */
    const failed = (): void => { if (!usesImage) r.done?.(false); };
    const run = (): void => {
      if (this.done) return;
      const until = performance.now() + (r.sliceMs ?? REPLAY_SLICE_MS);
      this.replaying = true;
      try {
        for (;;) {
          // Luovutus tapahtui askelten välissä, kun ottelu oli kirjatussa askeleessa.
          while (i < entries.length && entries[i]![0] === this.match.tick && !isMessageEntry(entries[i]!)) {
            const [, seat, reason] = entries[i++]!;
            this.giveUp(seat, reason === 'timeout' ? 'timeout' : 'resign');
          }
          if (this.done) { failed(); return; }
          if (this.match.tick >= end || this.match.over) break;
          const tick = this.match.tick;
          if (i < entries.length && entries[i]![0] < tick) throw new Error(`Kirjaus ei täsmää askeleeseen ${tick}.`);
          for (; i < entries.length && entries[i]![0] === tick && isMessageEntry(entries[i]!); i++) {
            const [, seat, raw] = entries[i]!, s = this.seats[seat];
            if (s) s.queue.push(JSON.parse(raw) as GameMessage);
          }
          this.step();
          if (this.done) { failed(); return; }
          if (performance.now() >= until) {
            this.restoring = (this.match.tick - from) / total;
            const now = performance.now();
            if (now - this.restoredAt >= REPLAY_STATUS_MS) { this.restoredAt = now; this.sendStatus(); }
            setTimeout(run, 0);
            return;
          }
        }
      } catch (e) {
        console.error('Ottelun palautus epäonnistui:', e);
        this.replaying = false;
        this.restoring = null;
        this.end('error', null);
        failed();
        return;
      } finally {
        this.replaying = false;
      }
      if (this.retry && (i < entries.length || (r.check && this.fingerprint() !== r.check))) { this.end('error', null); return; }
      this.retry = null;
      if (i < entries.length) console.warn(`Kirjauksesta jäi ${entries.length - i} syötettä käyttämättä.`);
      const by = r.clock?.pausedBy ?? null;
      if (by !== null && this.seats[by]) this.pausedBy = { seat: by, since: performance.now() }; // tauolla ollut ottelu palaa tauolle
      r.done?.(true); // ennen kuin toiston aikana tulleet luovutukset muuttavat ottelua
      this.goLive();
    };
    run();
  }
  /** Toisto valmis: paikalla olevat saavat näkymän, ja muita odotetaan tavalliseen tapaan, kuitenkaan lukematta luojan poissaoloa heille. */
  private goLive(): void {
    this.restoring = null;
    const now = performance.now();
    for (const s of this.seats) {
      if (!s.human) continue;
      if (s.encoder) this.welcome(s);
      else if (!s.gone) { s.lostAt = now; s.deadline = now + this.timing.graceMs; s.excused = true; }
    }
    const later = this.later;
    this.later = [];
    for (const l of later) this.giveUp(l.seat, l.reason);
    if (!this.done) this.restart();
  }
  /** Tauot ja odotusajat tallennettavaksi. Parhaillaan poissa olevan aika on kulunut tähän hetkeen asti. */
  clock(): ClockState {
    const now = performance.now();
    return {
      pausesLeft: this.seats.map((s) => s.pausesLeft),
      graceLeft: this.seats.map((s) => (s.human && !s.gone && !s.encoder && !s.excused && this.restoring === null ? Math.max(0, s.graceLeft - (now - s.lostAt)) : s.graceLeft)),
      pausedBy: this.pausedBy?.seat ?? null,
    };
  }
  /** Tarkistussumma ottelun tilasta: kirjattu ja toistettu ottelu antavat saman. '' = simulaatio ei kerro sitä. */
  fingerprint(): string { return this.match.checksum?.() ?? ''; }

  // ---- Loppu ----
  /** Pelaaja luovuttaa tai ei palannut ajoissa. Ottelu päättyy, kun enintään yksi puoli on jäljellä. */
  giveUp(seat: number, reason: 'resign' | 'timeout'): void {
    const s = this.seats[seat];
    if (this.done || !s || s.gone) return;
    if (this.restoring !== null && !this.replaying) { this.later.push({ seat, reason }); return; } // ei kesken toiston
    if (this.restoring === null) this.log?.([this.match.tick, s.id, reason]);
    s.gone = true;
    this.safely(() => {
      if (!this.match.resign) return;
      this.match.resign(s.id);
      if (!this.match.over) this.match.step();
    });
    const aliveTeams = new Set(this.seats.filter((o) => !o.gone).map((o) => o.team));
    if (this.match.over || aliveTeams.size <= 1) {
      this.end(reason, s);
      return;
    }
    this.markEliminated(s, reason, s.id);
    this.checkEliminations();
    // Tauon saa päättää vain pelaava ihminen. Kun heitä ei enää ole, peli jatkuu boteilla eikä seiso ikuisesti.
    if (!this.seats.some((o) => o.human && !o.gone)) this.pausedBy = null;
    for (const o of this.seats) if (o !== s) this.sendView(o);
    if (this.restoring === null) this.stepped?.(); // luovutus talteen heti, myös tauolla
    this.restart();
  }

  private end(reason: EndReason, loser: Seat | null): void {
    this.stop();
    // Tallennettu ottelu oli kesken, joten loppu kuvasta alkaneessa toistossa tarkoittaa, ettei kuva kelpaa.
    if (this.retry) { const again = this.retry; this.retry = null; again(this.later); return; }
    let winner: number | null | undefined;
    if (this.ffa && reason !== 'error') {
      const won = this.seats.find((o) => {
        if (this.match.over) {
          try { return o.game.view().result === 'won'; } catch { /* ignore */ }
        }
        return !o.gone && (!loser || o.team !== loser.team);
      });
      winner = won ? won.id : null;
    }
    const results = this.seats.map((s) => {
      const out: (string | Uint8Array)[] = [];
      let result: MatchEnd['result'] = reason === 'error' ? null
        : s.eliminated ? 'lost'
          : loser ? (s.team === loser.team ? 'lost' : 'won') : null;
      let reveal: RevealView | null = null;
      if (this.match.over) this.safely(() => { result = s.game.view().result ?? result; reveal = s.game.reveal(); });
      if (reveal) out.push(frame(FRAME.reveal, pack(reveal)));
      out.push(json({ t: 'over', end: { result, reason, by: loser ? loser.id : null, ...(winner !== undefined ? { winner } : {}), seed: this.seed } }));
      if (s.encoder) for (const m of out) this.port.send(s.id, m);
      return out;
    });
    this.port.ended(results);
  }
  stop(): void {
    this.done = true;
    if (this.timer) clearTimeout(this.timer);
  }
}
