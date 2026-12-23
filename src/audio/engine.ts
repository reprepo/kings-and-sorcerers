// Pelin keskitetty äänimoottori: yhdistää musiikkisoittimen, äänisyntetisaattorin,
// spatiaalisen vaimennuksen ja päällekkäisyyksien rajoituksen.
import type { Vec } from '../sim/types';
import { MusicPlayer } from './music';
import { ALERTS, SfxSynth, type PlayOptions, type SfxName } from './sfx';
import { SoundLimiter, spatialize, type CameraView, type SoundPriority } from './spatial';

export interface AudioSettings {
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
}

const SFX_RULE: Record<SfxName, { cooldown: number; priority: SoundPriority }> = {
  // Taistelu
  melee: { cooldown: 60, priority: 'normal' },
  arrow: { cooldown: 65, priority: 'normal' },
  energyBolt: { cooldown: 65, priority: 'normal' },
  cannon: { cooldown: 110, priority: 'normal' },
  stone: { cooldown: 110, priority: 'normal' },
  bomb: { cooldown: 120, priority: 'normal' },
  magic: { cooldown: 100, priority: 'normal' },
  fireball: { cooldown: 110, priority: 'high' },
  gun: { cooldown: 90, priority: 'normal' },
  rocket: { cooldown: 160, priority: 'normal' },
  unitDeath: { cooldown: 95, priority: 'normal' },
  buildingDestroy: { cooldown: 140, priority: 'high' },
  shieldParry: { cooldown: 90, priority: 'high' },
  stun: { cooldown: 160, priority: 'normal' },
  powderBlast: { cooldown: 160, priority: 'high' },
  griffinDive: { cooldown: 220, priority: 'high' },
  griffinLand: { cooldown: 220, priority: 'normal' },
  pigeonWings: { cooldown: 340, priority: 'low' },
  pigeonFall: { cooldown: 200, priority: 'high' },
  // Valinta, käskyt ja liikkuminen
  selectUnit: { cooldown: 50, priority: 'high' },
  selectBuilding: { cooldown: 50, priority: 'high' },
  orderMove: { cooldown: 65, priority: 'high' },
  orderAttack: { cooldown: 75, priority: 'high' },
  orderStop: { cooldown: 70, priority: 'high' },
  orderGather: { cooldown: 70, priority: 'high' },
  orderBuild: { cooldown: 75, priority: 'high' },
  courierSend: { cooldown: 120, priority: 'high' },
  marchStep: { cooldown: 320, priority: 'low' },
  hoofStep: { cooldown: 320, priority: 'low' },
  giantStep: { cooldown: 420, priority: 'low' },
  airHum: { cooldown: 380, priority: 'low' },
  board: { cooldown: 80, priority: 'high' },
  unload: { cooldown: 80, priority: 'high' },
  shipLaunch: { cooldown: 400, priority: 'high' },
  shipSail: { cooldown: 520, priority: 'low' },
  rowing: { cooldown: 360, priority: 'low' },
  shipSink: { cooldown: 300, priority: 'high' },
  harbourBell: { cooldown: 600, priority: 'high' },
  shipGun: { cooldown: 100, priority: 'normal' },
  broadside: { cooldown: 160, priority: 'normal' },
  quickCannon: { cooldown: 220, priority: 'normal' }, // laukaus on 500 ms välein: yksi ääni laukausta kohti kaksinkertaisellakin nopeudella
  flak: { cooldown: 90, priority: 'normal' },
  waterSplash: { cooldown: 140, priority: 'low' },
  fireShipBlast: { cooldown: 200, priority: 'high' },
  mineDrop: { cooldown: 140, priority: 'high' },
  mineBlast: { cooldown: 160, priority: 'high' },
  iceCrack: { cooldown: 260, priority: 'low' },
  subDive: { cooldown: 300, priority: 'high' },
  subSurface: { cooldown: 300, priority: 'high' },
  flagshipHorn: { cooldown: 1200, priority: 'high' },
  // Talous ja rakentaminen
  buildStart: { cooldown: 110, priority: 'normal' },
  buildComplete: { cooldown: 180, priority: 'high' },
  trainStart: { cooldown: 55, priority: 'high' },
  trainComplete: { cooldown: 200, priority: 'high' },
  upgradeComplete: { cooldown: 250, priority: 'high' },
  chopWood: { cooldown: 420, priority: 'low' },
  mineGold: { cooldown: 460, priority: 'low' },
  hammerBuild: { cooldown: 380, priority: 'low' },
  // Taikuus ja huijaaminen
  spellMindControl: { cooldown: 160, priority: 'high' },
  spellCloak: { cooldown: 150, priority: 'high' },
  spellHeal: { cooldown: 120, priority: 'high' },
  thunder: { cooldown: 200, priority: 'high' },
  windGust: { cooldown: 400, priority: 'high' },
  mudSplash: { cooldown: 300, priority: 'high' },
  fogHiss: { cooldown: 500, priority: 'high' },
  raiseDead: { cooldown: 160, priority: 'high' },
  corpseBlast: { cooldown: 130, priority: 'high' },
  autocastCatch: { cooldown: 400, priority: 'high' },
  burrow: { cooldown: 180, priority: 'normal' },
  forgeOpen: { cooldown: 120, priority: 'high' },
  forgeStroke: { cooldown: 90, priority: 'normal' },
  forgeCommit: { cooldown: 180, priority: 'high' },
  // Käyttöliittymä ja ilmoitukset
  uiClick: { cooldown: 35, priority: 'high' },
  uiError: { cooldown: 110, priority: 'high' },
  noticeInfo: { cooldown: 260, priority: 'high' },
  noticeGood: { cooldown: 260, priority: 'high' },
  noticeBad: { cooldown: 300, priority: 'high' },
  chatMsg: { cooldown: 220, priority: 'high' },
  teamPing: { cooldown: 250, priority: 'high' },
  victory: { cooldown: 500, priority: 'high' },
  defeat: { cooldown: 500, priority: 'high' },
  // Vuodenajat, päivä–yö ja varoitukset
  iceBreak: { cooldown: 150, priority: 'high' },
  iceThaw: { cooldown: 500, priority: 'high' },
  dawn: { cooldown: 500, priority: 'high' },
  dusk: { cooldown: 500, priority: 'high' },
  underAttack: { cooldown: 2000, priority: 'alert' },
  baseAttacked: { cooldown: 2000, priority: 'alert' },
  kingAttacked: { cooldown: 2000, priority: 'alert' },
  enemySpotted: { cooldown: 2000, priority: 'alert' },
  buildingLost: { cooldown: 900, priority: 'alert' },
};

export class AudioEngine {
  private music = new MusicPlayer();
  private sfx = new SfxSynth();
  private limiter = new SoundLimiter();
  private off = new AbortController();

  constructor(initial: AudioSettings) {
    this.applySettings(initial);
    // Selaimet vaativat käyttäjän toiminnon ennen äänen käynnistämistä.
    const wake = (): void => this.unlock();
    const o = { signal: this.off.signal, capture: true, passive: true };
    addEventListener('pointerdown', wake, o);
    addEventListener('keydown', wake, o);
  }

  unlock(): void {
    this.sfx.unlock();
    this.music.unlock();
  }

  applySettings(s: AudioSettings): void {
    this.music.setVolume(s.musicVolume, s.muted);
    this.sfx.setVolume(s.sfxVolume, s.muted);
  }

  setPaused(paused: boolean): void {
    this.music.setPaused(paused);
  }

  play(name: SfxName, opts: PlayOptions = {}): void {
    const rule = SFX_RULE[name];
    if (!this.limiter.allow(name, performance.now(), rule.cooldown, rule.priority)) return;
    if (ALERTS[name] && !this.sfx.silent) this.music.duckForFanfare((this.sfx.alertDelay(name) + ALERTS[name]!) * 1000);
    this.sfx.play(name, opts);
  }

  playWorld(name: SfxName, pos: Vec, cam: CameraView, opts: PlayOptions = {}): void {
    const mix = spatialize(pos, cam);
    if (mix.gain <= 0) return;
    const rule = SFX_RULE[name];
    if (!this.limiter.allow(name, performance.now(), rule.cooldown, rule.priority)) return;
    this.sfx.play(name, {
      ...opts,
      gain: (opts.gain ?? 1) * mix.gain,
      pan: mix.pan,
    });
  }

  playFanfare(kind: 'victory' | 'defeat'): void {
    this.music.duckForFanfare(kind === 'victory' ? 4200 : 4800);
    this.play(kind);
  }

  destroy(): void {
    this.off.abort();
    this.music.destroy();
    this.sfx.destroy();
  }
}
