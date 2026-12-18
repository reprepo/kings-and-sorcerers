// Taustamusiikin soittaja: satunnainen soittolista, pehmeät ristiinhäivytykset ja taukovaimennus.

export interface MusicTrack {
  readonly id: string;
  readonly title: string;
  readonly src: string;
}

export const MUSIC_TRACKS: readonly MusicTrack[] = [
  { id: 'haikea_balladi', title: 'Haikea balladi', src: '/music/haikea_balladi.mp3' },
  { id: 'kuihtuva_ruusu', title: 'Kuihtuva ruusu', src: '/music/kuihtuva_ruusu.mp3' },
  { id: 'luostarin_hamara', title: 'Luostarin hämärä', src: '/music/luostarin_hamara.mp3' },
  { id: 'pyhiinvaeltajan_tie', title: 'Pyhiinvaeltajan tie', src: '/music/pyhiinvaeltajan_tie.mp3' },
  { id: 'hamaran_harjanne', title: 'Hämärän harjanne', src: '/music/hamaran_harjanne.mp3' },
  { id: 'hiipuva_hiillos', title: 'Hiipuva hiillos', src: '/music/hiipuva_hiillos.mp3' },
  { id: 'kylan_karkelot', title: 'Kylän karkelot', src: '/music/kylan_karkelot.mp3' },
  { id: 'kuninkaiden_kutsu', title: 'Kuninkaiden kutsu', src: '/music/kuninkaiden_kutsu.mp3' },
];

/**
 * Sekoittaa kappaleet uuteen soittolistakierrokseen.
 * Varmistaa, ettei uusi kierros ala samalla kappaleella kuin edellinen päättyi.
 */
export function nextShuffleQueue<T extends { id: string }>(
  tracks: readonly T[],
  lastId: string | null,
  random: () => number = Math.random,
): T[] {
  const list = [...tracks];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  if (list.length > 1 && lastId !== null && list[0]!.id === lastId) {
    const swap = 1 + Math.floor(random() * (list.length - 1));
    [list[0], list[swap]] = [list[swap]!, list[0]!];
  }
  return list;
}

const CROSSFADE_SEC = 3.5;
const INITIAL_FADE_SEC = 1.6;
const PAUSE_DUCK = 0.35;
const FANFARE_DUCK = 0.22;
const VOLUME_SCALE = 0.56; // pitää musiikin miellyttävästi ääniefektien alla

interface Deck {
  audio: HTMLAudioElement;
  track: MusicTrack | null;
  fade: number; // 0..1 ristiinhäivytyskerroin
}

export class MusicPlayer {
  private decks: [Deck, Deck];
  private active = 0;
  private queue: MusicTrack[] = [];
  private lastId: string | null = null;
  private unlocked = false;
  private started = false;
  private destroyed = false;
  private volume = 0.45;
  private muted = false;
  private paused = false;
  private duckFactor = 1;
  private duckTarget = 1;
  private fanfareUntil = 0;
  private crossfading = false;
  private failedCount = 0;
  private timer: number | null = null;
  private lastTick = 0;

  constructor(private readonly tracks: readonly MusicTrack[] = MUSIC_TRACKS) {
    this.decks = [this.makeDeck(0), this.makeDeck(1)];
  }

  private makeDeck(index: number): Deck {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.loop = false;
    audio.volume = 0;
    audio.addEventListener('ended', () => {
      if (this.destroyed) return;
      if (index === this.active && !this.crossfading) this.advance(true);
    });
    audio.addEventListener('error', () => {
      if (this.destroyed || !this.unlocked) return;
      this.failedCount++;
      // Jos kaikki kappaleet puuttuvat tai epäonnistuvat, lopetetaan yrittäminen.
      if (this.failedCount >= this.tracks.length) return;
      if (index === this.active) {
        this.crossfading = false;
        setTimeout(() => { if (!this.destroyed) this.advance(true); }, 300);
      }
    });
    return { audio, track: null, fade: 0 };
  }

  /** Sallii toiston selaimen ensimmäisen käyttäjätoiminnon jälkeen. */
  unlock(): void {
    if (this.destroyed || this.unlocked) return;
    this.unlocked = true;
    this.ensureLoop();
    if (!this.started && !this.muted && this.volume > 0) this.startFirst();
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    if (this.unlocked && !this.started && !this.muted && this.volume > 0) this.startFirst();
    this.applyGain();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.updateDuckTarget();
  }

  /** Vaimentaa musiikkia hetkeksi voitto- tai tappiofanfaarin tieltä. */
  duckForFanfare(durationMs = 4200): void {
    this.fanfareUntil = performance.now() + durationMs;
    this.updateDuckTarget();
  }

  destroy(): void {
    this.destroyed = true;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const d of this.decks) {
      d.audio.pause();
      d.audio.removeAttribute('src');
      d.audio.load();
    }
  }

  private updateDuckTarget(): void {
    const now = performance.now();
    if (now < this.fanfareUntil) this.duckTarget = FANFARE_DUCK;
    else if (this.paused) this.duckTarget = PAUSE_DUCK;
    else this.duckTarget = 1;
  }

  private nextTrack(): MusicTrack | null {
    if (!this.tracks.length) return null;
    if (!this.queue.length) this.queue = nextShuffleQueue(this.tracks, this.lastId);
    const next = this.queue.shift() ?? null;
    if (next) this.lastId = next.id;
    return next;
  }

  private startFirst(): void {
    const track = this.nextTrack();
    if (!track) return;
    this.started = true;
    this.crossfading = false;
    const deck = this.decks[this.active]!;
    deck.track = track;
    deck.fade = 0;
    deck.audio.src = track.src;
    deck.audio.currentTime = 0;
    deck.audio.volume = 0;
    void deck.audio.play().then(() => { this.failedCount = 0; }).catch(() => {
      // Selain saattoi yhä estää toiston: kokeillaan uudestaan seuraavalla klikkauksella.
      this.started = false;
      this.unlocked = false;
    });
  }

  private advance(immediate = false): void {
    const track = this.nextTrack();
    if (!track) return;
    const nextIdx = 1 - this.active;
    const incoming = this.decks[nextIdx]!;
    const outgoing = this.decks[this.active]!;

    incoming.track = track;
    incoming.fade = immediate ? 0.01 : 0;
    incoming.audio.src = track.src;
    incoming.audio.currentTime = 0;
    incoming.audio.volume = 0;

    if (immediate) {
      outgoing.audio.pause();
      outgoing.fade = 0;
      this.active = nextIdx;
      this.crossfading = false;
    } else {
      this.active = nextIdx;
      this.crossfading = true;
    }

    void incoming.audio.play().then(() => { this.failedCount = 0; }).catch(() => { /* käsitellään error/unlock-polussa */ });
  }

  private ensureLoop(): void {
    if (this.timer !== null) return;
    this.lastTick = performance.now();
    this.timer = window.setInterval(() => this.tick(), 60);
  }

  private tick(): void {
    if (this.destroyed) return;
    const now = performance.now();
    const dt = Math.min(0.25, Math.max(0.01, (now - this.lastTick) / 1000));
    this.lastTick = now;

    this.updateDuckTarget();
    const duckSpeed = this.duckTarget < this.duckFactor ? 3.5 : 1.4;
    if (Math.abs(this.duckFactor - this.duckTarget) < 0.005) this.duckFactor = this.duckTarget;
    else this.duckFactor += (this.duckTarget - this.duckFactor) * Math.min(1, dt * duckSpeed);

    const activeDeck = this.decks[this.active]!;
    const otherDeck = this.decks[1 - this.active]!;

    if (this.started && !activeDeck.audio.paused) {
      // Aloitushäivytys tai ristiinhäivytys sisään.
      const fadeInRate = this.crossfading ? 1 / CROSSFADE_SEC : 1 / INITIAL_FADE_SEC;
      if (activeDeck.fade < 1) activeDeck.fade = Math.min(1, activeDeck.fade + dt * fadeInRate);

      // Edellisen kappaleen häivytys ulos.
      if (this.crossfading) {
        otherDeck.fade = Math.max(0, otherDeck.fade - dt / CROSSFADE_SEC);
        if (otherDeck.fade <= 0) {
          otherDeck.audio.pause();
          this.crossfading = false;
        }
      }

      // Aloitetaan ristiinhäivytys hieman ennen kappaleen loppua.
      const dur = activeDeck.audio.duration;
      if (!this.crossfading && Number.isFinite(dur) && dur > CROSSFADE_SEC * 2.5) {
        const remaining = dur - activeDeck.audio.currentTime;
        if (remaining <= CROSSFADE_SEC && remaining > 0.1) {
          this.advance(false);
        }
      }
    }

    this.applyGain();
  }

  private applyGain(): void {
    const base = this.muted ? 0 : this.volume * VOLUME_SCALE * this.duckFactor;
    for (const d of this.decks) {
      const target = Math.max(0, Math.min(1, base * d.fade));
      d.audio.volume = target;
    }
  }
}
