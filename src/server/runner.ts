// Yksi käynnissä oleva ottelu: askellus kellon mukaan, käskyt, tauot, katkokset ja loppu. Ei tunne huoneita eikä verkkoa.
import { pack, ViewEncoder } from '../net/codec';
import { FRAME, type EndReason, type GameMessage, type MatchEnd, type MatchStatus, type ServerMessage } from '../net/protocol';
import { TPS, type Game, type PlayerId, type RevealView, type Team } from '../sim/types';

/** MatchHandle ja luovutus. Jos simissä ei ole luovutusta, palvelin ratkaisee tuloksen itse, mutta totuutta ei silloin saa näyttää. */
export interface MatchLike {
  step(): void;
  seat(id: PlayerId): Game;
  readonly tick: number;
  readonly over: boolean;
  resign?(id: PlayerId): void;
}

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

export interface RunnerSeat { team: Team; human: boolean; think?: () => void }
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

  constructor(private match: MatchLike, seats: RunnerSeat[], readonly speed: number, private seed: string, readonly number: number,
    private port: RunnerPort, private timing: Timing = TIMING) {
    this.stepMs = 1000 / (TPS * speed);
    this.next = performance.now() + this.stepMs;
    this.seats = seats.map((s, i) => ({
      ...s, id: i as PlayerId, game: match.seat(i as PlayerId), queue: [], encoder: null, lostAt: 0, deadline: 0, graceLeft: timing.graceTotalMs, pausesLeft: timing.pauses, gone: false,
    }));
    for (const s of this.seats) if (s.human) this.welcome(s);
    this.sendStatus();
    this.schedule();
  }

  // ---- Kello ----
  private get waiting(): Seat[] { return this.seats.filter((s) => s.human && !s.gone && !s.encoder); }
  private get halted(): boolean { return this.pausedBy !== null || this.waiting.length > 0; }

  private schedule(): void {
    if (this.done) return;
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
      for (let n = 0; n < CATCH_UP && this.next <= now && !this.done; n++) { this.step(); this.next += this.stepMs; }
      if (this.next <= now) this.next = now + this.stepMs; // kone ei ehdi: peli hidastuu, mutta viive ei kasaudu
    }
    this.schedule();
  }

  private step(): void {
    try {
      // Käskyt pelaajan numeron järjestyksessä, jotta ottelu on toistettavissa.
      for (const s of this.seats) {
        const queue = s.queue;
        s.queue = [];
        for (const m of queue) this.apply(s, m);
        if (!s.gone) s.think?.();
      }
      this.match.step();
    } catch (e) {
      console.error('Ottelu keskeytyi virheeseen:', e);
      this.end('error', null);
      return;
    }
    for (const s of this.seats) this.sendView(s);
    if (this.match.over) this.end('king', null);
  }

  // ---- Viestit ----
  receive(seat: number, m: GameMessage): void {
    const s = this.seats[seat];
    if (this.done || s.gone) return;
    if (m.t === 'openSketch') this.safely(() => this.sendSketch(s, m.unitId));
    else if (m.t === 'openLetter') this.safely(() => this.sendLetter(s, m.unitId));
    else if (s.queue.length < QUEUE_MAX) s.queue.push(m);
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
        case 'train': g.train(m.buildingId, m.kind); break;
        case 'cancelTrain': g.cancelTrain(m.buildingId, m.index); break;
        case 'release': g.release(m.unitId); break;
        case 'donate': g.donate(m.what); break;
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
  private sendSketch(s: Seat, unitId: number): void { this.port.send(s.id, frame(FRAME.sketch, pack({ unitId, chart: s.game.openSketch(unitId) }))); }
  private sendLetter(s: Seat, unitId: number): void { this.say(s, { t: 'letter', unitId, letter: s.game.openLetter(unitId) }); }
  private say(s: Seat, m: ServerMessage): void { if (s.encoder) this.port.send(s.id, json(m)); }

  private sendView(s: Seat, kind: number = FRAME.delta): void {
    if (!s.encoder || (kind === FRAME.delta && this.port.buffered(s.id) > BACKLOG)) return;
    this.port.send(s.id, frame(kind, s.encoder.encode(s.game.view())));
  }
  private welcome(s: Seat): void {
    s.encoder = new ViewEncoder();
    this.say(s, { t: 'start', match: this.number, seat: s.id, speed: this.speed });
    this.sendView(s, FRAME.full);
  }

  // ---- Tauko ja yhteys ----
  pause(seat: number): void {
    const s = this.seats[seat];
    if (this.done || s.gone || this.pausedBy || s.pausesLeft <= 0) return;
    s.pausesLeft--;
    this.pausedBy = { seat, since: performance.now() };
    this.sendStatus();
  }
  resume(seat: number): void {
    const p = this.pausedBy;
    if (this.done || !p || this.seats[seat].gone) return;
    if (p.seat !== seat && !this.seats[p.seat].gone && performance.now() - p.since < this.timing.resumeLockMs) return;
    this.pausedBy = null;
    this.restart();
  }
  disconnect(seat: number): void {
    const s = this.seats[seat];
    if (this.done || s.gone || !s.encoder) return;
    s.encoder = null;
    s.lostAt = performance.now();
    s.deadline = s.lostAt + Math.min(this.timing.graceMs, s.graceLeft);
    this.sendStatus();
    this.schedule();
  }
  reconnect(seat: number): void {
    const s = this.seats[seat];
    if (this.done || s.gone) return;
    if (!s.encoder) s.graceLeft = Math.max(0, s.graceLeft - (performance.now() - s.lostAt));
    this.welcome(s);
    this.restart();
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
        paused: p && { by: p.seat, othersMayResumeIn: Math.max(0, Math.round(p.since + this.timing.resumeLockMs - now)) },
        waiting: this.waiting.map((o) => ({ seat: o.id, left: Math.max(0, Math.round(o.deadline - now)) })),
        pausesLeft: s.pausesLeft,
      };
      this.say(s, { t: 'status', status });
    }
  }

  // ---- Loppu ----
  /** Pelaaja luovuttaa tai ei palannut ajoissa. Ottelu päättyy, kun koko puoli on poissa. */
  giveUp(seat: number, reason: 'resign' | 'timeout'): void {
    const s = this.seats[seat];
    if (this.done || s.gone) return;
    s.gone = true;
    this.safely(() => {
      if (!this.match.resign) return;
      this.match.resign(s.id);
      if (!this.match.over) this.match.step();
    });
    if (this.match.over || this.seats.every((o) => o.team !== s.team || o.gone)) this.end(reason, s);
    else this.restart();
  }

  private end(reason: EndReason, loser: Seat | null): void {
    this.stop();
    const results = this.seats.map((s) => {
      const out: (string | Uint8Array)[] = [];
      let result: MatchEnd['result'] = loser ? (s.team === loser.team ? 'lost' : 'won') : null, reveal: RevealView | null = null;
      if (this.match.over) this.safely(() => { result = s.game.view().result ?? result; reveal = s.game.reveal(); });
      if (reveal) out.push(frame(FRAME.reveal, pack(reveal)));
      out.push(json({ t: 'over', end: { result, reason, by: loser ? loser.id : null, seed: this.seed } }));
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
