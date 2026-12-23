// Proseduraalinen Web Audio API -äänisyntetisaattori keskiaikaisille peliäänille.

export type SfxName =
  // Taistelu
  | 'melee'
  | 'arrow'
  | 'cannon'
  | 'stone'
  | 'bomb'
  | 'magic'
  | 'fireball'
  | 'energyBolt'
  | 'gun'
  | 'rocket'
  | 'unitDeath'
  | 'buildingDestroy'
  | 'shieldParry'    // kilpimies torjuu iskun
  | 'stun'           // lyöjä jää tainnuksiin
  | 'powderBlast'    // ruutikärry räjähtää
  | 'griffinDive'    // griipin syöksy
  | 'griffinLand'    // griippi laskeutuu
  // Viestikyyhky
  | 'pigeonWings'
  | 'pigeonFall'
  // Valinta, käskyt ja liikkuminen
  | 'selectUnit'
  | 'selectBuilding'
  | 'orderMove'
  | 'orderAttack'
  | 'orderStop'
  | 'orderGather'
  | 'orderBuild'
  | 'courierSend'
  | 'marchStep'
  | 'hoofStep'
  | 'giantStep'
  | 'airHum'
  | 'board'
  | 'unload'
  // Merellä
  | 'shipLaunch'
  | 'shipSail'
  | 'rowing'
  | 'shipSink'
  | 'harbourBell'
  | 'shipGun'        // hävittäjälaivan ja ilmatorjuntalaivan tykki
  | 'broadside'      // lippulaivan kaksoislaukaus ja taistelulaivan raskas tykki
  | 'quickCannon'    // lippulaivan nopea kanuuna maalle
  | 'flak'           // ilmatorjuntakuula räjähtää ilmassa
  | 'waterSplash'    // kuula tai räjähdys nostaa vesipatsaan
  | 'fireShipBlast'  // tulilaiva räjähtää
  | 'mineDrop'       // miinalaiva laskee miinan
  | 'mineBlast'      // merimiina räjähtää veden alla
  | 'iceCrack'       // laiva rikkoo jäätä railoksi
  | 'subDive'        // oma sukellusvene sukeltaa
  | 'subSurface'     // oma sukellusvene nousee pintaan
  | 'flagshipHorn'   // lippulaiva lasketaan vesille tai saa käskyn
  // Talous ja rakentaminen
  | 'buildStart'
  | 'buildComplete'
  | 'trainStart'
  | 'trainComplete'
  | 'upgradeComplete'
  | 'chopWood'
  | 'mineGold'
  | 'hammerBuild'
  // Taikuus ja huijaaminen
  | 'spellMindControl'
  | 'spellCloak'
  | 'spellHeal'
  | 'thunder'        // salama
  | 'windGust'       // vastatuuli
  | 'mudSplash'
  | 'fogHiss'
  | 'raiseDead'
  | 'corpseBlast'
  | 'autocastCatch'  // automaattihallinta kaappasi viestintuojan
  | 'burrow'
  | 'forgeOpen'
  | 'forgeStroke'
  | 'forgeCommit'
  // Käyttöliittymä ja ilmoitukset
  | 'uiClick'
  | 'uiError'
  | 'noticeInfo'
  | 'noticeGood'
  | 'noticeBad'
  | 'chatMsg'
  | 'teamPing'       // oma tai liittolaisen pingi kartalla
  | 'victory'
  | 'defeat'
  // Vuodenajat, päivä–yö ja varoitukset
  | 'iceBreak'
  | 'iceThaw'
  | 'dawn'
  | 'dusk'
  | 'underAttack'    // omaa joukkoa lyödään muualla kuin omien rakennusten lähellä
  | 'baseAttacked'   // omaa rakennusta tai joukkoa sen lähellä lyödään
  | 'kingAttacked'   // kuningasta lyödään
  | 'enemySpotted'   // vihollisia näkyvissä lähellä
  | 'buildingLost';  // oma rakennus tuhoutui

/** Varoitukset ja niiden kesto sekunteina. Ne soivat omaa reittiään, ja muut äänet vaimenevat niiden ajaksi. */
export const ALERTS: Partial<Record<SfxName, number>> = { underAttack: 0.8, baseAttacked: 1.4, kingAttacked: 1.5, enemySpotted: 0.7, buildingLost: 1.1 };
/** Muiden äänten voimakkuus varoituksen aikana. */
const ALERT_DUCK = 0.4;

export interface PlayOptions {
  gain?: number;  // 0..1.5 kerroin
  pan?: number;   // -1..1 stereo-panorointi
  pitch?: number; // perustaajuuden kerroin
}

const jitter = (amount: number): number => 1 + (Math.random() * 2 - 1) * amount;

export class SfxSynth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private world: GainNode | null = null; // kaikki muut äänet kuin varoitukset
  private alert: { name: SfxName; until: number } | null = null; // viimeksi soitettu varoitus ja sen loppu
  private noiseBuf: AudioBuffer | null = null;
  private pinkBuf: AudioBuffer | null = null;
  private volume = 0.75;
  private muted = false;

  unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => { /* selain estää vielä */ });
  }

  setVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    this.applyMaster();
  }

  /** Tehosteet on mykistetty tai säädetty nollaan. */
  get silent(): boolean { return this.muted || this.volume <= 0.001; }

  /** Montako sekuntia varoitus odottaa edellisen loppua. Matala sotatorvi ei soi muiden varoitusten kanssa päällekkäin; vain kuninkaan varoitus alkaa aina heti. */
  alertDelay(name: SfxName): number {
    const last = this.alert;
    if (!this.ctx || !last || name === 'kingAttacked' || (name !== 'underAttack' && last.name !== 'underAttack')) return 0;
    return Math.max(0, last.until - this.ctx.currentTime);
  }

  play(name: SfxName, opts: PlayOptions = {}): void {
    if (this.silent) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.master || !this.world) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => { /* ei voi vielä soittaa */ });
      return;
    }

    const gainMul = opts.gain ?? 1;
    if (gainMul <= 0.005) return;

    const now = ctx.currentTime;
    const alert = ALERTS[name], out = alert ? this.master : this.world;
    const start = alert ? now + this.alertDelay(name) : now;
    if (alert) {
      this.alert = { name, until: start + alert };
      this.world.gain.cancelScheduledValues(now);
      this.world.gain.setTargetAtTime(ALERT_DUCK, now, 0.03);
      this.world.gain.setTargetAtTime(1, start + alert, 0.25);
    }
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(Math.min(1.4, gainMul), now);

    if (opts.pan && Math.abs(opts.pan) > 0.01 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.9, Math.min(0.9, opts.pan)), now);
      bus.connect(panner);
      panner.connect(out);
    } else {
      bus.connect(out);
    }

    const p = opts.pitch ?? 1;
    this.render(ctx, bus, name, start, p);
  }

  destroy(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => { /* jo suljettu */ });
      this.ctx = null;
      this.master = null;
      this.world = null;
      this.alert = null;
      this.noiseBuf = null;
      this.pinkBuf = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -5;
      comp.knee.value = 10;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;
      master.connect(comp);
      comp.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
      this.world = ctx.createGain();
      this.world.connect(master);
      this.noiseBuf = this.makeNoise(ctx, 1.5, false);
      this.pinkBuf = this.makeNoise(ctx, 1.5, true);
      this.applyMaster();
      return ctx;
    } catch {
      return null;
    }
  }

  private applyMaster(): void {
    if (!this.ctx || !this.master) return;
    const target = this.muted ? 0 : this.volume * 1.55;
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
  }

  private makeNoise(ctx: AudioContext, sec: number, pink: boolean): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    if (!pink) {
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    } else {
      // Paul Kelletin pehmeä vaaleanpunainen kohina puulle, maalle ja tuulelle.
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.24));
        b6 = w * 0.115926;
      }
    }
    return buf;
  }

  private osc(
    ctx: AudioContext, dest: AudioNode, type: OscillatorType,
    f0: number, f1: number, t: number, dur: number, peak: number, attack = 0.005,
  ): void {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(attack, dur * 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(
    ctx: AudioContext, dest: AudioNode, pink: boolean,
    filterType: BiquadFilterType, f0: number, f1: number, q: number,
    t: number, dur: number, peak: number, attack = 0.004,
  ): void {
    const buf = pink ? this.pinkBuf : this.noiseBuf;
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const maxOffset = Math.max(0, buf.duration - dur - 0.05);
    const offset = Math.random() * maxOffset;
    const flt = ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(Math.max(40, f0), t);
    if (f1 !== f0) flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    flt.Q.setValueAtTime(q, t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(attack, dur * 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(flt);
    flt.connect(g);
    g.connect(dest);
    src.start(t, offset, dur + 0.02);
  }

  /** Pehmeä keskiaikainen kieli-/harppusävel. */
  private harpNote(ctx: AudioContext, dest: AudioNode, freq: number, t: number, dur: number, peak: number): void {
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(freq * 4.5, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(300, freq * 1.4), t + dur);
    flt.connect(dest);
    this.osc(ctx, flt, 'triangle', freq, freq, t, dur, peak, 0.008);
    this.osc(ctx, flt, 'sine', freq * 2, freq * 2, t, dur * 0.65, peak * 0.32, 0.005);
  }

  /** Lämmin keskiaikainen torvisävel. */
  private hornNote(ctx: AudioContext, dest: AudioNode, freq: number, t: number, dur: number, peak: number): void {
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(freq * 2.2, t);
    flt.frequency.linearRampToValueAtTime(freq * 3.4, t + Math.min(0.12, dur * 0.35));
    flt.frequency.exponentialRampToValueAtTime(freq * 1.6, t + dur);
    flt.Q.value = 1.2;
    flt.connect(dest);
    this.osc(ctx, flt, 'sawtooth', freq * 0.996, freq, t, dur, peak * 0.42, 0.04);
    this.osc(ctx, flt, 'triangle', freq, freq, t, dur, peak * 0.65, 0.03);
  }

  /** Kirkas sotatorvi: enemmän yläsäveliä kuin hornNotessa, joten se kuuluu iskujen ja räjähdysten läpi. */
  private brassNote(ctx: AudioContext, dest: AudioNode, freq: number, t: number, dur: number, peak: number): void {
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(freq * 3, t);
    flt.frequency.linearRampToValueAtTime(freq * 7, t + Math.min(0.06, dur * 0.3));
    flt.frequency.exponentialRampToValueAtTime(freq * 3, t + dur);
    flt.Q.value = 0.9;
    flt.connect(dest);
    this.osc(ctx, flt, 'sawtooth', freq * 0.985, freq, t, dur, peak * 0.5, 0.018);
    this.osc(ctx, flt, 'sawtooth', freq * 1.005, freq * 1.005, t, dur, peak * 0.3, 0.022);
    this.osc(ctx, flt, 'triangle', freq, freq, t, dur, peak * 0.5, 0.015);
  }

  /** Hätäkellon lyönti: epäharmoniset osasävelet, ylimmät vaimenevat ensin. */
  private bellStroke(ctx: AudioContext, dest: AudioNode, freq: number, t: number, peak: number): void {
    for (const [ratio, level, dur] of [[0.5, 0.35, 0.8], [1, 1, 0.65], [1.19, 0.5, 0.5], [1.5, 0.35, 0.4], [2, 0.6, 0.32], [2.74, 0.35, 0.18], [3.76, 0.2, 0.1]] as const) {
      this.osc(ctx, dest, 'sine', freq * ratio, freq * ratio, t, dur, peak * level * 0.45, 0.002);
    }
    this.noise(ctx, dest, false, 'bandpass', freq * 4, freq * 3, 1.5, t, 0.03, peak * 0.4, 0.001);
  }

  private render(ctx: AudioContext, dest: AudioNode, name: SfxName, t: number, pitch: number): void {
    switch (name) {
      // ---- Taistelu ----
      case 'melee': {
        const j = pitch * jitter(0.1);
        // Teräksen kilahdus (epäharmoniset osasävelet) + iskun tömähdys
        this.noise(ctx, dest, false, 'bandpass', 2400 * j, 1500 * j, 2.6, t, 0.095, 0.38, 0.002);
        this.osc(ctx, dest, 'triangle', 1380 * j, 1120 * j, t, 0.095, 0.2, 0.002);
        this.osc(ctx, dest, 'sine', 2160 * j, 1840 * j, t, 0.12, 0.13, 0.002);
        this.osc(ctx, dest, 'sine', 165 * j, 68 * j, t, 0.085, 0.3, 0.002);
        break;
      }
      case 'arrow': {
        const j = pitch * jitter(0.08);
        // Jousen jänteen napsahdus + nuolen viuhahdus
        this.osc(ctx, dest, 'triangle', 320 * j, 115 * j, t, 0.075, 0.24, 0.002);
        this.noise(ctx, dest, false, 'bandpass', 3400 * j, 1200 * j, 1.9, t + 0.01, 0.14, 0.32, 0.012);
        break;
      }
      case 'cannon': {
        const j = pitch * jitter(0.06);
        // Syvä tykin jysäys + ruutipamauksen humina
        this.osc(ctx, dest, 'sine', 128 * j, 30 * j, t, 0.42, 0.58, 0.003);
        this.noise(ctx, dest, true, 'lowpass', 950 * j, 140 * j, 0.8, t, 0.48, 0.55, 0.004);
        this.noise(ctx, dest, false, 'bandpass', 1600 * j, 420 * j, 1.2, t, 0.12, 0.28, 0.002);
        break;
      }
      case 'stone': {
        const j = pitch * jitter(0.08);
        // Katapultin kiven raskas mäjäys + kivimurska
        this.osc(ctx, dest, 'sine', 110 * j, 40 * j, t, 0.28, 0.45, 0.003);
        this.noise(ctx, dest, true, 'lowpass', 620 * j, 130 * j, 1.1, t, 0.32, 0.42, 0.005);
        this.noise(ctx, dest, false, 'bandpass', 1200 * j, 550 * j, 2.5, t + 0.02, 0.18, 0.2, 0.008);
        break;
      }
      case 'bomb': {
        const j = pitch * jitter(0.07);
        // Lentävän vaunun pommi: terävä leimahdus + raskas jyrinä
        this.osc(ctx, dest, 'sine', 145 * j, 28 * j, t, 0.46, 0.55, 0.003);
        this.noise(ctx, dest, true, 'lowpass', 1400 * j, 160 * j, 0.9, t, 0.52, 0.52, 0.005);
        this.noise(ctx, dest, false, 'highpass', 2200 * j, 900 * j, 0.8, t + 0.02, 0.22, 0.2, 0.01);
        break;
      }
      case 'magic': {
        const j = pitch * jitter(0.05);
        // Taika-isku: kimmeltävä sointu + ilmava humahdus
        this.osc(ctx, dest, 'sine', 587 * j, 880 * j, t, 0.26, 0.16, 0.015);
        this.osc(ctx, dest, 'triangle', 880 * j, 1175 * j, t + 0.02, 0.24, 0.12, 0.02);
        this.noise(ctx, dest, false, 'bandpass', 2800 * j, 4600 * j, 4.5, t, 0.22, 0.14, 0.02);
        break;
      }
      case 'energyBolt': {
        const j = pitch * jitter(0.08);
        // Velhon energiaisku: lyhyt, vaimea sähköinen napsahdus
        this.osc(ctx, dest, 'triangle', 980 * j, 420 * j, t, 0.1, 0.12, 0.003);
        this.noise(ctx, dest, false, 'bandpass', 3600 * j, 1900 * j, 3.5, t, 0.08, 0.1, 0.003);
        break;
      }
      case 'fireball': {
        const j = pitch * jitter(0.06);
        // Tulipallo: tulinen humahdus, syvä räjähdys ja liekkien rätinä
        this.noise(ctx, dest, true, 'bandpass', 1100 * j, 320 * j, 1.1, t, 0.48, 0.56, 0.012);
        this.osc(ctx, dest, 'sine', 155 * j, 34 * j, t + 0.02, 0.44, 0.52, 0.005);
        this.noise(ctx, dest, false, 'bandpass', 2600 * j, 1100 * j, 2.2, t + 0.03, 0.3, 0.24, 0.015);
        this.osc(ctx, dest, 'triangle', 440 * j, 220 * j, t, 0.22, 0.16, 0.01);
        break;
      }
      case 'shieldParry': {
        const j = pitch * jitter(0.08);
        // Torjunta: kumea kilven jysähdys ja pitkään soiva metalli
        this.osc(ctx, dest, 'sine', 210 * j, 84 * j, t, 0.16, 0.46, 0.002);
        this.noise(ctx, dest, true, 'bandpass', 820 * j, 420 * j, 1.6, t, 0.09, 0.36, 0.002);
        for (const [f, d, g] of [[620, 0.5, 0.17], [1013, 0.4, 0.13], [1687, 0.28, 0.09]] as const) this.osc(ctx, dest, 'sine', f * j, f * 0.985 * j, t, d, g, 0.002);
        break;
      }
      case 'stun': {
        const j = pitch * jitter(0.05);
        // Tainnutus: pyörryttävä vaappuva sävel ja pieni lintujen tirskutus
        for (let i = 0; i < 4; i++) this.osc(ctx, dest, 'sine', (i % 2 ? 494 : 622) * j, (i % 2 ? 622 : 494) * j, t + i * 0.11, 0.13, 0.13 - i * 0.02, 0.02);
        for (let i = 0; i < 2; i++) this.osc(ctx, dest, 'sine', 2300 * j, 3000 * j, t + 0.16 + i * 0.16, 0.06, 0.06, 0.008);
        break;
      }
      case 'powderBlast': {
        const j = pitch * jitter(0.05);
        // Ruutikärry: suhahtava lanka, valtava pamaus, jyrinä ja putoilevat laudat
        this.noise(ctx, dest, false, 'highpass', 5200 * j, 4200 * j, 0.8, t, 0.07, 0.18, 0.01);
        this.noise(ctx, dest, false, 'bandpass', 1500 * j, 320 * j, 0.7, t + 0.05, 0.22, 0.56, 0.001);
        this.osc(ctx, dest, 'sine', 112 * j, 22 * j, t + 0.05, 1.0, 0.7, 0.003);
        this.noise(ctx, dest, true, 'lowpass', 1500 * j, 90 * j, 0.7, t + 0.05, 1.1, 0.68, 0.003);
        this.noise(ctx, dest, true, 'lowpass', 340 * j, 70 * j, 0.8, t + 0.4, 0.9, 0.34, 0.08);
        for (let i = 0; i < 5; i++) this.osc(ctx, dest, 'triangle', (260 + Math.random() * 240) * j, 150 * j, t + 0.5 + i * 0.1 + Math.random() * 0.05, 0.06, 0.13, 0.002);
        break;
      }
      case 'griffinDive': {
        const j = pitch * jitter(0.05);
        // Syöksy: kotkan kirkaisu ja kiihtyvä ilmavirta
        this.osc(ctx, dest, 'sawtooth', 1750 * j, 1180 * j, t, 0.34, 0.1, 0.015);
        this.osc(ctx, dest, 'triangle', 2350 * j, 1500 * j, t + 0.02, 0.3, 0.11, 0.015);
        this.noise(ctx, dest, true, 'bandpass', 520 * j, 2300 * j, 1.5, t + 0.05, 0.5, 0.36, 0.3);
        break;
      }
      case 'griffinLand': {
        const j = pitch * jitter(0.07);
        // Laskeutuminen: kaksi raskasta siiveniskua ja tassujen tömähdys
        for (let i = 0; i < 2; i++) this.noise(ctx, dest, true, 'lowpass', 780 * j, 260 * j, 1.1, t + i * 0.2, 0.18, 0.34, 0.06);
        this.osc(ctx, dest, 'sine', 120 * j, 46 * j, t + 0.42, 0.2, 0.4, 0.004);
        this.noise(ctx, dest, true, 'lowpass', 520 * j, 180 * j, 1, t + 0.42, 0.2, 0.24, 0.006);
        break;
      }
      case 'pigeonWings': {
        const j = pitch * jitter(0.08);
        // Kyyhky: nopeasti harvenevat siiveniskut
        for (let i = 0; i < 6; i++) this.noise(ctx, dest, true, 'bandpass', (1500 - i * 90) * j, 700 * j, 1.4, t + i * 0.062, 0.05, 0.42 - i * 0.045, 0.012);
        break;
      }
      case 'pigeonFall': {
        const j = pitch * jitter(0.06);
        // Alas ammuttu kyyhky: säikähtänyt kujerrus, putoava vihellys ja kevyt tupsahdus
        this.osc(ctx, dest, 'triangle', 620 * j, 480 * j, t, 0.12, 0.16, 0.01);
        this.osc(ctx, dest, 'sine', 1150 * j, 340 * j, t + 0.1, 0.42, 0.1, 0.03);
        for (let i = 0; i < 3; i++) this.noise(ctx, dest, true, 'bandpass', 1300 * j, 800 * j, 1.4, t + 0.06 + i * 0.09, 0.05, 0.14, 0.01);
        this.noise(ctx, dest, true, 'lowpass', 500 * j, 200 * j, 1, t + 0.5, 0.12, 0.22, 0.004);
        break;
      }
      case 'gun': {
        const j = pitch * jitter(0.08);
        // Hävittäjän pienet tykit: kolmen laukauksen nopea räiske
        for (let i = 0; i < 3; i++) {
          const dt = i * 0.07, k = j * (1 - i * 0.04);
          this.noise(ctx, dest, false, 'bandpass', 2100 * k, 700 * k, 1.4, t + dt, 0.06, 0.3 - i * 0.05, 0.002);
          this.osc(ctx, dest, 'square', 190 * k, 70 * k, t + dt, 0.045, 0.1, 0.002);
        }
        break;
      }
      case 'rocket': {
        const j = pitch * jitter(0.1);
        // Ilotulite: sihisevä nousu, kirkas pamahdus ja rätisevä kipinäsade
        this.noise(ctx, dest, false, 'bandpass', 1800 * j, 5200 * j, 2.2, t, 0.42, 0.22, 0.03);
        this.osc(ctx, dest, 'sine', 900 * j, 2600 * j, t, 0.4, 0.06, 0.05);
        const pop = t + 0.42;
        this.osc(ctx, dest, 'sine', 170 * j, 42 * j, pop, 0.32, 0.46, 0.002);
        this.noise(ctx, dest, true, 'lowpass', 2400 * j, 300 * j, 0.9, pop, 0.36, 0.42, 0.002);
        for (let i = 0; i < 7; i++) {
          const dt = 0.06 + i * 0.045 + Math.random() * 0.03;
          this.noise(ctx, dest, false, 'highpass', 4200 * j, 3000 * j, 1.2, pop + dt, 0.025, 0.16 * (1 - i * 0.1), 0.001);
        }
        break;
      }
      case 'unitDeath': {
        const j = pitch * jitter(0.1);
        // Hiljainen kaatuminen: matala tömähdys + varusteiden kahina
        this.osc(ctx, dest, 'sine', 135 * j, 52 * j, t, 0.18, 0.2, 0.006);
        this.noise(ctx, dest, true, 'lowpass', 540 * j, 180 * j, 1.0, t + 0.02, 0.2, 0.18, 0.01);
        break;
      }
      case 'buildingDestroy': {
        const j = pitch * jitter(0.06);
        // Rakennuksen sortuminen: puun ja kiven murtuminen
        this.osc(ctx, dest, 'sine', 95 * j, 28 * j, t, 0.58, 0.5, 0.005);
        this.noise(ctx, dest, true, 'lowpass', 820 * j, 110 * j, 0.9, t, 0.65, 0.52, 0.008);
        this.noise(ctx, dest, false, 'bandpass', 1100 * j, 360 * j, 1.8, t + 0.09, 0.34, 0.24, 0.01);
        this.noise(ctx, dest, true, 'lowpass', 480 * j, 120 * j, 1.0, t + 0.22, 0.42, 0.28, 0.015);
        break;
      }

      // ---- Valinta, käskyt ja liikkuminen ----
      case 'selectUnit': {
        const j = pitch * jitter(0.06);
        // Pergamentin ja nahan kevyt kosketus
        this.noise(ctx, dest, true, 'bandpass', 1500 * j, 1100 * j, 1.8, t, 0.05, 0.14, 0.003);
        this.osc(ctx, dest, 'triangle', 420 * j, 520 * j, t, 0.055, 0.09, 0.003);
        break;
      }
      case 'selectBuilding': {
        const j = pitch * jitter(0.05);
        // Lämmin puinen/kivinen kopahdus
        this.osc(ctx, dest, 'triangle', 220 * j, 165 * j, t, 0.08, 0.16, 0.003);
        this.noise(ctx, dest, true, 'lowpass', 650 * j, 320 * j, 1.2, t, 0.05, 0.12, 0.002);
        break;
      }
      case 'orderMove': {
        const j = pitch * jitter(0.06);
        // Terävä pieni askel-/pergamenttikuittaus (kaksi pehmeää napautusta)
        this.osc(ctx, dest, 'triangle', 294 * j, 220 * j, t, 0.06, 0.15, 0.003);
        this.noise(ctx, dest, true, 'bandpass', 950 * j, 600 * j, 1.4, t, 0.05, 0.14, 0.003);
        this.osc(ctx, dest, 'triangle', 370 * j, 310 * j, t + 0.055, 0.055, 0.11, 0.003);
        break;
      }
      case 'orderAttack': {
        const j = pitch * jitter(0.04);
        // Napakka taistelutorven kvintti + pieni teräksen välähdys
        this.hornNote(ctx, dest, 293.66 * j, t, 0.17, 0.22); // D4
        this.hornNote(ctx, dest, 440.0 * j, t + 0.055, 0.2, 0.2); // A4
        this.noise(ctx, dest, false, 'bandpass', 2600 * j, 1800 * j, 3.0, t, 0.06, 0.1, 0.002);
        break;
      }
      case 'orderStop': {
        const j = pitch * jitter(0.05);
        // Varma pysähdys: matala puun/kilven lasku
        this.osc(ctx, dest, 'triangle', 210 * j, 120 * j, t, 0.11, 0.18, 0.003);
        this.noise(ctx, dest, true, 'lowpass', 520 * j, 200 * j, 1.1, t, 0.08, 0.13, 0.003);
        break;
      }
      case 'orderGather': {
        const j = pitch * jitter(0.06);
        // Työkalun kevyt kilahdus
        this.osc(ctx, dest, 'triangle', 520 * j, 660 * j, t, 0.07, 0.12, 0.003);
        this.noise(ctx, dest, true, 'bandpass', 1400 * j, 900 * j, 2.0, t, 0.05, 0.11, 0.003);
        break;
      }
      case 'orderBuild': {
        const j = pitch * jitter(0.06);
        // Hirren asetus + vasaran napautus
        this.osc(ctx, dest, 'sine', 165 * j, 92 * j, t, 0.11, 0.22, 0.003);
        this.noise(ctx, dest, true, 'bandpass', 720 * j, 380 * j, 1.6, t + 0.05, 0.07, 0.18, 0.002);
        break;
      }
      case 'courierSend': {
        const j = pitch * jitter(0.07);
        // Lähetin hevosen kaviot lähtevät liikkeelle (kolme pehmeää kopsetta)
        for (let i = 0; i < 3; i++) {
          const dt = i * 0.085;
          const vol = 0.16 * (1 - i * 0.22);
          this.noise(ctx, dest, true, 'bandpass', (680 + i * 70) * j, 360 * j, 2.6, t + dt, 0.045, vol, 0.002);
          this.osc(ctx, dest, 'triangle', (195 + (i % 2) * 35) * j, 110 * j, t + dt, 0.04, vol * 0.8, 0.002);
        }
        break;
      }
      case 'marchStep': {
        const j = pitch * jitter(0.14);
        // Selkeä mutta pehmeä marssivien joukkojen askel
        this.noise(ctx, dest, true, 'bandpass', 520 * j, 260 * j, 1.1, t, 0.08, 0.24, 0.01);
        this.osc(ctx, dest, 'sine', 96 * j, 58 * j, t, 0.07, 0.16, 0.006);
        break;
      }
      case 'hoofStep': {
        const j = pitch * jitter(0.12);
        // Selkeä ratsun/scoutin kaviokopse (kaksi askelta)
        this.noise(ctx, dest, true, 'bandpass', 680 * j, 340 * j, 2.0, t, 0.045, 0.24, 0.002);
        this.osc(ctx, dest, 'triangle', 180 * j, 105 * j, t, 0.038, 0.14, 0.002);
        this.noise(ctx, dest, true, 'bandpass', 760 * j, 380 * j, 2.0, t + 0.09, 0.045, 0.2, 0.002);
        this.osc(ctx, dest, 'triangle', 210 * j, 120 * j, t + 0.09, 0.038, 0.12, 0.002);
        break;
      }
      case 'giantStep': {
        const j = pitch * jitter(0.08);
        // Jätin syvä maan tärähdys
        this.osc(ctx, dest, 'sine', 82 * j, 34 * j, t, 0.22, 0.36, 0.006);
        this.noise(ctx, dest, true, 'lowpass', 280 * j, 95 * j, 1.0, t, 0.18, 0.24, 0.008);
        break;
      }

      case 'airHum': {
        const j = pitch * jitter(0.08);
        // Lentävien siipien ja potkurin pehmeä surina, joka häipyy
        const flt = ctx.createBiquadFilter();
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(520 * j, t);
        flt.Q.value = 1.6;
        flt.connect(dest);
        this.osc(ctx, flt, 'sawtooth', 96 * j, 104 * j, t, 0.42, 0.1, 0.12);
        this.osc(ctx, flt, 'triangle', 48 * j, 52 * j, t, 0.42, 0.08, 0.12);
        this.noise(ctx, dest, true, 'bandpass', 700 * j, 900 * j, 1.4, t, 0.4, 0.08, 0.14);
        break;
      }
      case 'board': {
        const j = pitch * jitter(0.06);
        // Kyytiin: köysitikkaiden narahdus ja kaksi nousevaa askelta laudalle
        this.noise(ctx, dest, true, 'bandpass', 900 * j, 1300 * j, 3.2, t, 0.1, 0.12, 0.01);
        this.osc(ctx, dest, 'triangle', 220 * j, 262 * j, t + 0.02, 0.06, 0.13, 0.003);
        this.osc(ctx, dest, 'triangle', 294 * j, 349 * j, t + 0.09, 0.07, 0.13, 0.003);
        this.noise(ctx, dest, true, 'lowpass', 600 * j, 300 * j, 1.2, t + 0.09, 0.06, 0.1, 0.003);
        break;
      }
      case 'unload': {
        const j = pitch * jitter(0.06);
        // Purku: luukun kolahdus ja laskeva köysi
        this.osc(ctx, dest, 'triangle', 349 * j, 294 * j, t, 0.07, 0.13, 0.003);
        this.osc(ctx, dest, 'triangle', 262 * j, 196 * j, t + 0.07, 0.08, 0.13, 0.003);
        this.osc(ctx, dest, 'sine', 140 * j, 70 * j, t + 0.12, 0.1, 0.18, 0.003);
        this.noise(ctx, dest, true, 'bandpass', 1300 * j, 700 * j, 2.6, t, 0.14, 0.1, 0.01);
        break;
      }

      // ---- Merellä ----
      case 'shipLaunch': {
        const j = pitch * jitter(0.05);
        // Vesillelasku: rungon narahdus luiskalla, iso loiskahdus ja laivan torvi
        this.osc(ctx, dest, 'sawtooth', 92 * j, 70 * j, t, 0.3, 0.05, 0.06);
        this.noise(ctx, dest, true, 'bandpass', 700 * j, 420 * j, 4, t, 0.28, 0.08, 0.05);
        this.noise(ctx, dest, true, 'lowpass', 1800 * j, 260 * j, 0.7, t + 0.26, 0.6, 0.34, 0.01);
        this.noise(ctx, dest, false, 'highpass', 2600 * j, 1500 * j, 0.7, t + 0.3, 0.35, 0.1, 0.01);
        this.hornNote(ctx, dest, 196 * j, t + 0.5, 0.5, 0.15); // G3
        this.hornNote(ctx, dest, 293.66 * j, t + 0.66, 0.6, 0.16); // D4
        break;
      }
      case 'shipSail': {
        const j = pitch * jitter(0.1);
        // Purjehdus: aallon liplatus keulaa vasten ja köyden narahdus
        this.noise(ctx, dest, true, 'lowpass', 520 * j, 900 * j, 0.8, t, 0.5, 0.11, 0.16);
        this.noise(ctx, dest, true, 'bandpass', 1100 * j, 700 * j, 1.2, t + 0.12, 0.36, 0.06, 0.12);
        this.osc(ctx, dest, 'sawtooth', 130 * j, 118 * j, t + 0.2, 0.12, 0.025, 0.03);
        break;
      }
      case 'rowing': {
        const j = pitch * jitter(0.1);
        // Airon veto: pieni loiskahdus ja hankain kolahdus
        this.noise(ctx, dest, true, 'bandpass', 1500 * j, 600 * j, 1.5, t, 0.16, 0.13, 0.01);
        this.osc(ctx, dest, 'triangle', 240 * j, 200 * j, t + 0.12, 0.05, 0.06, 0.002);
        this.noise(ctx, dest, true, 'lowpass', 800 * j, 300 * j, 1, t + 0.04, 0.2, 0.06, 0.02);
        break;
      }
      case 'shipSink': {
        const j = pitch * jitter(0.06);
        // Uppoaminen: rungon ratina, pitkä kurlutus ja kupliva vesi
        this.osc(ctx, dest, 'sawtooth', 110 * j, 45 * j, t, 0.7, 0.07, 0.05);
        this.noise(ctx, dest, true, 'lowpass', 1200 * j, 140 * j, 0.8, t + 0.05, 1.1, 0.34, 0.02);
        for (let i = 0; i < 6; i++) {
          const dt = 0.25 + i * 0.13 + Math.random() * 0.05;
          this.osc(ctx, dest, 'sine', (300 + Math.random() * 260) * j, (520 + Math.random() * 300) * j, t + dt, 0.06, 0.07 * (1 - i * 0.12), 0.004);
        }
        break;
      }
      case 'harbourBell': {
        // Satamakello: kaksi kirkasta lyöntiä
        for (const [dt, f] of [[0, 523.25], [0.32, 523.25]] as const) {
          this.osc(ctx, dest, 'sine', f, f, t + dt, 1.1, 0.12, 0.002);
          this.osc(ctx, dest, 'sine', f * 2.76, f * 2.76, t + dt, 0.5, 0.05, 0.002);
          this.osc(ctx, dest, 'sine', f * 5.4, f * 5.4, t + dt, 0.22, 0.025, 0.002);
        }
        this.harpNote(ctx, dest, 392.0, t + 0.05, 0.5, 0.1);
        break;
      }

      case 'shipGun': {
        const j = pitch * jitter(0.07);
        // Kevyt laivatykki: terävä pamaus, laidan kumahdus ja lyhyt savun suhahdus
        this.osc(ctx, dest, 'sine', 170 * j, 48 * j, t, 0.26, 0.42, 0.002);
        this.noise(ctx, dest, true, 'lowpass', 1400 * j, 220 * j, 0.8, t, 0.3, 0.4, 0.002);
        this.noise(ctx, dest, false, 'bandpass', 2400 * j, 900 * j, 1.4, t, 0.09, 0.24, 0.001);
        this.osc(ctx, dest, 'triangle', 92 * j, 70 * j, t + 0.03, 0.2, 0.08, 0.01);
        break;
      }
      case 'broadside': {
        const j = pitch * jitter(0.05);
        // Raskas laivatykki: kaksi peräkkäistä jyrähdystä ja pitkä kaiku veden yllä
        for (const [dt, k] of [[0, 1], [0.11, 0.8]] as const) {
          this.osc(ctx, dest, 'sine', 118 * j * (2 - k), 26 * j, t + dt, 0.55, 0.55 * k, 0.003);
          this.noise(ctx, dest, true, 'lowpass', 900 * j, 110 * j, 0.8, t + dt, 0.62, 0.5 * k, 0.004);
        }
        this.noise(ctx, dest, true, 'lowpass', 420 * j, 120 * j, 0.6, t + 0.2, 1.1, 0.18, 0.12);
        break;
      }
      case 'quickCannon': {
        const j = pitch * jitter(0.06);
        // Nopea kanuuna: napakka jysäys, joka vaimenee ennen seuraavaa laukausta (0,5 s), joten tiheä tuli ei puuroudu
        this.osc(ctx, dest, 'sine', 148 * j, 40 * j, t, 0.24, 0.46, 0.002);
        this.noise(ctx, dest, true, 'lowpass', 1150 * j, 180 * j, 0.8, t, 0.26, 0.4, 0.003);
        this.noise(ctx, dest, false, 'bandpass', 2000 * j, 700 * j, 1.3, t, 0.07, 0.22, 0.001);
        break;
      }
      case 'flak': {
        const j = pitch * jitter(0.1);
        // Ilmassa räjähtävä kuula: kuiva, korkealla kuuluva poksahdus ilman maan jyrinää
        this.noise(ctx, dest, false, 'bandpass', 1900 * j, 700 * j, 1.1, t, 0.16, 0.36, 0.001);
        this.osc(ctx, dest, 'sine', 260 * j, 120 * j, t, 0.14, 0.22, 0.002);
        this.noise(ctx, dest, true, 'highpass', 3200 * j, 2200 * j, 0.7, t + 0.04, 0.22, 0.08, 0.01);
        break;
      }
      case 'waterSplash': {
        const j = pitch * jitter(0.1);
        // Vesipatsas: syvä molskahdus ja putoavan veden kohina
        this.osc(ctx, dest, 'sine', 200 * j, 60 * j, t, 0.24, 0.32, 0.004);
        this.noise(ctx, dest, true, 'lowpass', 1800 * j, 500 * j, 0.9, t, 0.32, 0.3, 0.008);
        this.noise(ctx, dest, false, 'highpass', 2400 * j, 1600 * j, 0.6, t + 0.18, 0.55, 0.12, 0.05);
        break;
      }
      case 'fireShipBlast': {
        const j = pitch * jitter(0.05);
        // Tulilaiva: tervatynnyrien leimahdus, raskas räjähdys, rätisevä tuli ja höyryn sihinä
        this.noise(ctx, dest, false, 'bandpass', 900 * j, 300 * j, 0.7, t, 0.18, 0.4, 0.001);
        this.osc(ctx, dest, 'sine', 96 * j, 22 * j, t + 0.02, 0.9, 0.62, 0.003);
        this.noise(ctx, dest, true, 'lowpass', 1100 * j, 80 * j, 0.7, t + 0.02, 1.0, 0.62, 0.003);
        for (let i = 0; i < 7; i++) this.noise(ctx, dest, false, 'bandpass', (2400 + Math.random() * 1800) * j, 1500 * j, 4, t + 0.35 + i * 0.11 + Math.random() * 0.05, 0.04, 0.12, 0.002);
        this.noise(ctx, dest, false, 'highpass', 4200 * j, 3000 * j, 0.6, t + 0.3, 1.2, 0.1, 0.2);
        break;
      }
      case 'mineDrop': {
        const j = pitch * jitter(0.08);
        // Miina vierii rampilta: ketjun kalahdus, molskahdus ja kuplia
        for (let i = 0; i < 3; i++) this.osc(ctx, dest, 'triangle', (1250 - i * 140) * j, 900 * j, t + i * 0.06, 0.045, 0.14, 0.001);
        this.osc(ctx, dest, 'sine', 210 * j, 64 * j, t + 0.2, 0.26, 0.34, 0.005);
        this.noise(ctx, dest, true, 'lowpass', 1500 * j, 380 * j, 1, t + 0.2, 0.36, 0.3, 0.01);
        for (let i = 0; i < 3; i++) this.osc(ctx, dest, 'sine', 300 * j, 520 * j, t + 0.42 + i * 0.09, 0.05, 0.07, 0.004);
        break;
      }
      case 'mineBlast': {
        const j = pitch * jitter(0.05);
        // Vedenalainen räjähdys: vaimea syvä jysäys, sitten vesipatsas nousee ja putoaa
        this.osc(ctx, dest, 'sine', 84 * j, 24 * j, t, 0.8, 0.66, 0.006);
        this.noise(ctx, dest, true, 'lowpass', 420 * j, 70 * j, 0.9, t, 0.6, 0.6, 0.008);
        this.noise(ctx, dest, true, 'bandpass', 700 * j, 2200 * j, 0.8, t + 0.1, 0.4, 0.36, 0.08);
        this.noise(ctx, dest, false, 'highpass', 2600 * j, 1500 * j, 0.6, t + 0.42, 0.95, 0.17, 0.12);
        break;
      }
      case 'iceCrack': {
        const j = pitch * jitter(0.12);
        // Keula murskaa jäätä: matala narahdus ja rouskuvat lohkareet, ei suurta molskahdusta
        this.osc(ctx, dest, 'sawtooth', 140 * j, 90 * j, t, 0.18, 0.06, 0.02);
        this.noise(ctx, dest, false, 'bandpass', 2800 * j, 1500 * j, 2.6, t, 0.05, 0.24, 0.002);
        this.noise(ctx, dest, false, 'bandpass', 2000 * j, 1100 * j, 2.2, t + 0.07, 0.07, 0.2, 0.002);
        this.noise(ctx, dest, true, 'lowpass', 700 * j, 260 * j, 1.2, t + 0.05, 0.3, 0.16, 0.02);
        break;
      }
      case 'subDive': {
        const j = pitch * jitter(0.04);
        // Sukellus: painolastin kohina, laskeva kurlutus ja kuplat
        this.noise(ctx, dest, true, 'lowpass', 1600 * j, 220 * j, 1.2, t, 0.8, 0.22, 0.05);
        this.osc(ctx, dest, 'sine', 330 * j, 120 * j, t + 0.1, 0.6, 0.1, 0.05);
        for (let i = 0; i < 5; i++) this.osc(ctx, dest, 'sine', (420 + Math.random() * 300) * j, (700 + Math.random() * 300) * j, t + 0.25 + i * 0.1, 0.05, 0.06, 0.004);
        break;
      }
      case 'subSurface': {
        const j = pitch * jitter(0.04);
        // Pintaan nousu: nouseva puhallus, vesi valuu kannelta ja pieni loiskahdus
        this.noise(ctx, dest, true, 'bandpass', 500 * j, 1400 * j, 1.4, t, 0.55, 0.2, 0.08);
        this.osc(ctx, dest, 'sine', 140 * j, 300 * j, t, 0.4, 0.08, 0.06);
        this.noise(ctx, dest, false, 'highpass', 2600 * j, 1800 * j, 0.6, t + 0.4, 0.6, 0.1, 0.05);
        break;
      }
      case 'flagshipHorn': {
        const j = pitch * jitter(0.02);
        // Lippulaivan torvi ja laivakello: matala kvintti ja kaksi kellon lyöntiä
        this.hornNote(ctx, dest, 146.83 * j, t, 0.9, 0.2);        // D3
        this.hornNote(ctx, dest, 220.0 * j, t + 0.02, 0.9, 0.16);  // A3
        for (const dt of [0.55, 0.85]) {
          this.osc(ctx, dest, 'sine', 659.25, 659.25, t + dt, 0.9, 0.09, 0.002);
          this.osc(ctx, dest, 'sine', 659.25 * 2.76, 659.25 * 2.76, t + dt, 0.35, 0.03, 0.002);
        }
        break;
      }

      // ---- Talous ja rakentaminen ----
      case 'buildStart': {
        const j = pitch * jitter(0.06);
        this.osc(ctx, dest, 'sine', 150 * j, 78 * j, t, 0.14, 0.22, 0.004);
        this.noise(ctx, dest, true, 'lowpass', 580 * j, 240 * j, 1.2, t, 0.12, 0.2, 0.004);
        break;
      }
      case 'buildComplete': {
        // Kaksi vasaraniskua + lämmin harppukvintti (D4-A4-D5)
        this.noise(ctx, dest, true, 'bandpass', 880, 420, 2.0, t, 0.055, 0.18, 0.002);
        this.harpNote(ctx, dest, 293.66, t + 0.04, 0.42, 0.18);
        this.harpNote(ctx, dest, 440.0, t + 0.11, 0.45, 0.19);
        this.harpNote(ctx, dest, 587.33, t + 0.19, 0.55, 0.17);
        break;
      }
      case 'trainStart': {
        const j = pitch * jitter(0.05);
        // Kolikon kilahdus + sulkakynän vahvistus
        this.osc(ctx, dest, 'sine', 1680 * j, 1650 * j, t, 0.09, 0.1, 0.002);
        this.osc(ctx, dest, 'sine', 2520 * j, 2480 * j, t + 0.015, 0.08, 0.06, 0.002);
        break;
      }
      case 'trainComplete': {
        // Selkeä, miellyttävä valmistumiskutsu (pehmeä torvi + kello)
        this.hornNote(ctx, dest, 329.63, t, 0.22, 0.17); // E4
        this.hornNote(ctx, dest, 440.0, t + 0.12, 0.34, 0.19); // A4
        this.harpNote(ctx, dest, 880.0, t + 0.13, 0.38, 0.09);
        break;
      }
      case 'upgradeComplete': {
        // Sepän alasimen kirkas kilahdus + nouseva sointu
        this.osc(ctx, dest, 'triangle', 1240, 1220, t, 0.28, 0.16, 0.002);
        this.osc(ctx, dest, 'sine', 2490, 2460, t, 0.24, 0.1, 0.002);
        this.harpNote(ctx, dest, 440.0, t + 0.1, 0.4, 0.16);
        this.harpNote(ctx, dest, 554.37, t + 0.19, 0.42, 0.15);
        this.harpNote(ctx, dest, 659.25, t + 0.28, 0.58, 0.17);
        break;
      }
      case 'chopWood': {
        const j = pitch * jitter(0.12);
        // Kirveen isku puuhun
        this.osc(ctx, dest, 'triangle', 195 * j, 85 * j, t, 0.08, 0.24, 0.002);
        this.noise(ctx, dest, true, 'bandpass', 780 * j, 340 * j, 1.5, t, 0.07, 0.24, 0.002);
        break;
      }
      case 'mineGold': {
        const j = pitch * jitter(0.12);
        // Hakun kilahdus kallioon/malmiin
        this.osc(ctx, dest, 'sine', 1950 * j, 1780 * j, t, 0.12, 0.16, 0.002);
        this.osc(ctx, dest, 'triangle', 1120 * j, 960 * j, t, 0.08, 0.15, 0.002);
        this.noise(ctx, dest, false, 'bandpass', 2400 * j, 1200 * j, 2.2, t, 0.05, 0.14, 0.002);
        break;
      }
      case 'hammerBuild': {
        const j = pitch * jitter(0.1);
        // Rakentajan vasaran napautus
        this.osc(ctx, dest, 'triangle', 280 * j, 140 * j, t, 0.06, 0.2, 0.002);
        this.noise(ctx, dest, true, 'bandpass', 1050 * j, 520 * j, 1.8, t, 0.05, 0.22, 0.002);
        break;
      }

      // ---- Taikuus ja huijaaminen ----
      case 'spellMindControl': {
        // Hypnoottinen, salaperäinen aaltoileva loitsu
        this.osc(ctx, dest, 'sine', 440, 311.13, t, 0.45, 0.18, 0.04); // A4 -> Eb4
        this.osc(ctx, dest, 'sine', 659.25, 466.16, t + 0.05, 0.45, 0.14, 0.05); // E5 -> Bb4
        this.osc(ctx, dest, 'triangle', 220, 233.08, t, 0.5, 0.12, 0.06);
        this.noise(ctx, dest, false, 'bandpass', 1800, 900, 5.0, t, 0.42, 0.1, 0.05);
        break;
      }
      case 'spellCloak': {
        // Syvä näkymättömyysviitta: pehmeä laskeva humina + kuulas sointu
        this.noise(ctx, dest, true, 'bandpass', 2400, 620, 2.2, t, 0.48, 0.22, 0.06);
        this.osc(ctx, dest, 'sine', 523.25, 392.0, t, 0.46, 0.14, 0.05);
        this.osc(ctx, dest, 'sine', 783.99, 587.33, t + 0.05, 0.42, 0.1, 0.06);
        break;
      }
      case 'spellHeal': {
        const j = pitch * jitter(0.04);
        // Lämmin, kohottava parannussointu: heleä harmoninen kilinä + pehmeä hohtava kimmellys
        this.harpNote(ctx, dest, 523.25 * j, t, 0.36, 0.14);        // C5
        this.harpNote(ctx, dest, 659.25 * j, t + 0.045, 0.38, 0.13); // E5
        this.harpNote(ctx, dest, 783.99 * j, t + 0.09, 0.44, 0.13);  // G5
        this.osc(ctx, dest, 'sine', 1046.5 * j, 1318.5 * j, t + 0.06, 0.38, 0.08, 0.04); // C6 -> E6
        this.noise(ctx, dest, true, 'bandpass', 1800 * j, 3600 * j, 3.2, t, 0.32, 0.11, 0.04);
        break;
      }
      case 'thunder': {
        const j = pitch * jitter(0.06);
        // Salama: repivä räsähdys heti, sitten pitkä kumiseva jyrinä
        this.noise(ctx, dest, false, 'highpass', 5200 * j, 1600 * j, 0.7, t, 0.1, 0.44, 0.001);
        this.noise(ctx, dest, false, 'bandpass', 2400 * j, 500 * j, 1.0, t + 0.03, 0.2, 0.4, 0.002);
        this.osc(ctx, dest, 'sine', 120 * j, 30 * j, t + 0.04, 0.6, 0.5, 0.004);
        for (let i = 0; i < 4; i++) this.noise(ctx, dest, true, 'lowpass', (420 - i * 60) * j, 90 * j, 0.8, t + 0.12 + i * 0.22 + Math.random() * 0.06, 0.5, 0.4 - i * 0.08, 0.04);
        break;
      }
      case 'windGust': {
        const j = pitch * jitter(0.06);
        // Vastatuuli: kaksi ulvovaa puuskaa
        this.noise(ctx, dest, true, 'bandpass', 380 * j, 1150 * j, 2.6, t, 0.7, 0.62, 0.3);
        this.noise(ctx, dest, true, 'bandpass', 1250 * j, 420 * j, 3.2, t + 0.4, 0.85, 0.54, 0.25);
        this.osc(ctx, dest, 'sine', 420 * j, 610 * j, t + 0.1, 0.6, 0.035, 0.25);
        break;
      }
      case 'mudSplash': {
        const j = pitch * jitter(0.12);
        // Muta: raskas läiskähdys ja kolme maiskahtavaa kuplaa
        this.osc(ctx, dest, 'sine', 150 * j, 58 * j, t, 0.2, 0.4, 0.004);
        this.noise(ctx, dest, true, 'lowpass', 900 * j, 220 * j, 2.2, t, 0.34, 0.42, 0.008);
        for (let i = 0; i < 3; i++) this.osc(ctx, dest, 'sine', (150 + i * 35) * j, (330 + i * 50) * j, t + 0.2 + i * 0.11, 0.07, 0.14, 0.006);
        break;
      }
      case 'fogHiss': {
        const j = pitch * jitter(0.05);
        // Sumu ja tihku: hidas pehmeä suhina ja muutama pisara
        this.noise(ctx, dest, false, 'highpass', 4600 * j, 2600 * j, 0.6, t, 1.2, 0.12, 0.4);
        this.noise(ctx, dest, true, 'bandpass', 700 * j, 380 * j, 1.0, t, 1.1, 0.22, 0.35);
        for (let i = 0; i < 4; i++) this.osc(ctx, dest, 'sine', (1500 + Math.random() * 900) * j, 1100 * j, t + 0.25 + i * 0.17, 0.035, 0.05, 0.002);
        break;
      }
      case 'raiseDead': {
        const j = pitch * jitter(0.05);
        // Kaatunut nousee: multa väistyy, luut kalahtelevat ja kolkko sointu nousee
        this.noise(ctx, dest, true, 'lowpass', 300 * j, 760 * j, 1.4, t, 0.5, 0.34, 0.12);
        this.osc(ctx, dest, 'sawtooth', 73.42 * j, 110 * j, t, 0.8, 0.1, 0.2);
        this.osc(ctx, dest, 'triangle', 220 * j, 311.13 * j, t + 0.1, 0.75, 0.13, 0.18);
        for (let i = 0; i < 6; i++) this.osc(ctx, dest, 'triangle', (760 + Math.random() * 620) * j, 520 * j, t + 0.3 + i * 0.065 + Math.random() * 0.02, 0.04, 0.17, 0.001);
        break;
      }
      case 'corpseBlast': {
        const j = pitch * jitter(0.06);
        // Ruumiin räjäytys: imaisu, märkä kumea pamaus ja putoilevat luut
        this.noise(ctx, dest, true, 'bandpass', 300 * j, 1300 * j, 2.4, t, 0.12, 0.26, 0.09);
        this.osc(ctx, dest, 'sine', 170 * j, 36 * j, t + 0.1, 0.42, 0.56, 0.003);
        this.noise(ctx, dest, true, 'lowpass', 1200 * j, 150 * j, 1.3, t + 0.1, 0.46, 0.54, 0.004);
        for (let i = 0; i < 5; i++) this.osc(ctx, dest, 'triangle', (900 + Math.random() * 700) * j, 600 * j, t + 0.34 + i * 0.07 + Math.random() * 0.03, 0.035, 0.12, 0.001);
        break;
      }
      case 'autocastCatch': {
        // Viestintuoja kaapattu itsestään: nopea nouseva kimmellys ja hypnoottinen loppusointu
        for (const [i, f] of [659.25, 830.61, 987.77].entries()) this.harpNote(ctx, dest, f * pitch, t + i * 0.07, 0.4, 0.14);
        this.osc(ctx, dest, 'sine', 493.88 * pitch, 415.3 * pitch, t + 0.22, 0.5, 0.13, 0.05);
        this.osc(ctx, dest, 'sine', 1975.5 * pitch, 2349.3 * pitch, t + 0.2, 0.3, 0.05, 0.03);
        break;
      }
      case 'burrow': {
        const j = pitch * jitter(0.08);
        // M.O.L.E:n kaivautuminen: maan mureneminen ja jyrinä
        this.osc(ctx, dest, 'sine', 120 * j, 42 * j, t, 0.36, 0.26, 0.02);
        this.noise(ctx, dest, true, 'lowpass', 560 * j, 160 * j, 1.3, t, 0.4, 0.28, 0.03);
        this.noise(ctx, dest, false, 'bandpass', 900 * j, 450 * j, 2.0, t + 0.08, 0.25, 0.12, 0.02);
        break;
      }
      case 'forgeOpen': {
        // Pergamentin avaaminen
        this.noise(ctx, dest, true, 'bandpass', 1200, 2100, 1.4, t, 0.18, 0.2, 0.02);
        this.noise(ctx, dest, false, 'highpass', 2800, 1800, 0.9, t + 0.04, 0.12, 0.07, 0.015);
        break;
      }
      case 'forgeStroke': {
        const j = pitch * jitter(0.14);
        // Sulkakynän rahina pergamentilla
        this.noise(ctx, dest, false, 'bandpass', 3200 * j, 2200 * j, 3.0, t, 0.075, 0.11, 0.008);
        this.noise(ctx, dest, true, 'bandpass', 1300 * j, 1600 * j, 2.0, t, 0.06, 0.09, 0.006);
        break;
      }
      case 'forgeCommit': {
        // Vahasinetin painallus + salaperäinen vahvistussointu
        this.osc(ctx, dest, 'sine', 150, 75, t, 0.12, 0.22, 0.004);
        this.noise(ctx, dest, true, 'lowpass', 620, 260, 1.3, t, 0.09, 0.16, 0.004);
        this.harpNote(ctx, dest, 392.0, t + 0.06, 0.35, 0.13);
        this.harpNote(ctx, dest, 587.33, t + 0.14, 0.44, 0.14);
        break;
      }

      // ---- Käyttöliittymä ja ilmoitukset ----
      case 'uiClick': {
        const j = pitch * jitter(0.04);
        this.osc(ctx, dest, 'triangle', 480 * j, 360 * j, t, 0.036, 0.14, 0.002);
        break;
      }
      case 'uiError': {
        // Pehmeä puinen kaksoiskopahdus (varat eivät riitä / ei kelpaa)
        this.osc(ctx, dest, 'triangle', 195, 145, t, 0.08, 0.17, 0.003);
        this.osc(ctx, dest, 'triangle', 165, 118, t + 0.085, 0.1, 0.16, 0.003);
        break;
      }
      case 'noticeInfo': {
        this.harpNote(ctx, dest, 440.0, t, 0.32, 0.13);
        break;
      }
      case 'noticeGood': {
        this.harpNote(ctx, dest, 440.0, t, 0.32, 0.15);
        this.harpNote(ctx, dest, 659.25, t + 0.1, 0.42, 0.16);
        break;
      }
      case 'noticeBad': {
        // Matala varoitustorvi
        this.hornNote(ctx, dest, 220.0, t, 0.26, 0.2); // A3
        this.hornNote(ctx, dest, 185.0, t + 0.17, 0.34, 0.2); // F#3/Gb3
        break;
      }
      case 'chatMsg': {
        this.harpNote(ctx, dest, 587.33, t, 0.24, 0.11);
        break;
      }
      case 'teamPing': {
        // Kirkas kaksoiskello, joka erottuu taistelusta ja viestin harpusta
        for (const [f, dt, peak] of [[987.77, 0, 0.2], [1479.98, 0.11, 0.22], [1479.98, 0.36, 0.1]] as const) {
          this.osc(ctx, dest, 'sine', f, f, t + dt, 0.5, peak, 0.004);
          this.osc(ctx, dest, 'sine', f * 2.76, f * 2.76, t + dt, 0.16, peak * 0.3, 0.002);
        }
        break;
      }
      case 'victory': {
        // Keskiaikainen voittofanfaari (D-duuri / avoin kvintti)
        const notes: [number, number, number][] = [
          [293.66, 0.0, 0.35],  // D4
          [440.0, 0.22, 0.35],  // A4
          [523.25, 0.44, 0.28], // C5
          [587.33, 0.66, 1.35], // D5
        ];
        for (const [f, dt, d] of notes) this.hornNote(ctx, dest, f, t + dt, d, 0.22);
        this.hornNote(ctx, dest, 293.66, t + 0.66, 1.35, 0.18);
        this.hornNote(ctx, dest, 440.0, t + 0.66, 1.35, 0.16);
        this.harpNote(ctx, dest, 587.33, t + 0.68, 1.1, 0.16);
        this.harpNote(ctx, dest, 739.99, t + 0.76, 1.05, 0.13); // F#5
        this.harpNote(ctx, dest, 880.0, t + 0.84, 1.1, 0.15);   // A5
        break;
      }
      case 'defeat': {
        // Haikea tappiofanfaari (A-fryyginen / molli, sointuu musiikkien tunnelmaan)
        const notes: [number, number, number][] = [
          [329.63, 0.0, 0.45],  // E4
          [293.66, 0.36, 0.45], // D4
          [261.63, 0.72, 0.45], // C4
          [233.08, 1.08, 0.45], // Bb3
          [220.0, 1.44, 1.4],   // A3
        ];
        for (const [f, dt, d] of notes) this.hornNote(ctx, dest, f, t + dt, d, 0.19);
        this.hornNote(ctx, dest, 110.0, t + 1.44, 1.45, 0.2);
        this.harpNote(ctx, dest, 220.0, t + 1.46, 1.2, 0.13);
        break;
      }

      // ---- Vuodenajat, päivä–yö ja varoitukset ----
      case 'iceBreak': {
        const j = pitch * jitter(0.08);
        // Terävä kiteinen jään rasahdus ja murtuminen
        this.noise(ctx, dest, false, 'bandpass', 4200 * j, 2600 * j, 3.2, t, 0.06, 0.42, 0.002);
        this.noise(ctx, dest, false, 'bandpass', 3400 * j, 1800 * j, 2.8, t + 0.045, 0.085, 0.36, 0.002);
        this.osc(ctx, dest, 'triangle', 2650 * j, 1920 * j, t, 0.055, 0.22, 0.001);
        this.osc(ctx, dest, 'sine', 3850 * j, 2900 * j, t + 0.022, 0.065, 0.16, 0.001);
        this.osc(ctx, dest, 'triangle', 2180 * j, 1460 * j, t + 0.052, 0.07, 0.15, 0.002);
        // Syvä kylmän veden molskahdus heti murtumisen perään
        this.osc(ctx, dest, 'sine', 160 * j, 48 * j, t + 0.08, 0.34, 0.48, 0.008);
        this.osc(ctx, dest, 'sine', 240 * j, 340 * j, t + 0.14, 0.14, 0.14, 0.02);
        this.noise(ctx, dest, true, 'lowpass', 1150 * j, 260 * j, 1.4, t + 0.085, 0.52, 0.48, 0.015);
        this.noise(ctx, dest, false, 'bandpass', 2200 * j, 780 * j, 1.3, t + 0.11, 0.36, 0.26, 0.02);
        break;
      }
      case 'iceThaw': {
        const j = pitch * jitter(0.04);
        // Matala uhkaava jään narina ja jännityksen jyrinä
        const flt = ctx.createBiquadFilter();
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(280 * j, t);
        flt.frequency.linearRampToValueAtTime(420 * j, t + 0.28);
        flt.frequency.exponentialRampToValueAtTime(150 * j, t + 0.98);
        flt.Q.value = 2.4;
        flt.connect(dest);
        this.osc(ctx, flt, 'sawtooth', 78 * j, 58 * j, t, 0.95, 0.24, 0.14);
        this.osc(ctx, flt, 'triangle', 112 * j, 82 * j, t + 0.08, 0.85, 0.26, 0.12);
        this.osc(ctx, dest, 'sine', 64 * j, 46 * j, t + 0.04, 0.9, 0.28, 0.12);
        this.noise(ctx, dest, true, 'bandpass', 420 * j, 220 * j, 2.8, t + 0.06, 0.72, 0.18, 0.1);
        // Hienovaraiset korkeat jään naksahdukset sulamisen alkaessa
        this.osc(ctx, dest, 'triangle', 1950 * j, 1420 * j, t + 0.18, 0.045, 0.11, 0.002);
        this.noise(ctx, dest, false, 'bandpass', 3100 * j, 2200 * j, 3.8, t + 0.18, 0.04, 0.14, 0.002);
        this.osc(ctx, dest, 'sine', 2480 * j, 1860 * j, t + 0.44, 0.04, 0.09, 0.002);
        this.noise(ctx, dest, false, 'bandpass', 3600 * j, 2400 * j, 4.0, t + 0.44, 0.035, 0.12, 0.002);
        this.osc(ctx, dest, 'triangle', 1680 * j, 1280 * j, t + 0.68, 0.05, 0.08, 0.002);
        break;
      }
      case 'dawn': {
        // Hillitty, lämmin aamunkoiton merkkiääni: nouseva keskiaikainen harppukvintti + ilmava kajastus
        this.harpNote(ctx, dest, 293.66 * pitch, t, 0.75, 0.13);        // D4
        this.harpNote(ctx, dest, 440.0 * pitch, t + 0.16, 0.85, 0.14);  // A4
        this.harpNote(ctx, dest, 587.33 * pitch, t + 0.34, 1.05, 0.12); // D5
        this.osc(ctx, dest, 'sine', 880.0 * pitch, 1174.66 * pitch, t + 0.22, 0.85, 0.045, 0.22);
        this.noise(ctx, dest, true, 'bandpass', 1100 * pitch, 2400 * pitch, 2.2, t + 0.04, 0.78, 0.07, 0.2);
        break;
      }
      case 'dusk': {
        // Hillitty, rauhallinen iltahämärän merkkiääni: laskeva lämmin harppu + pehmeä iltatorvi
        this.harpNote(ctx, dest, 440.0 * pitch, t, 0.78, 0.13);         // A4
        this.harpNote(ctx, dest, 329.63 * pitch, t + 0.19, 0.88, 0.12); // E4
        this.harpNote(ctx, dest, 293.66 * pitch, t + 0.38, 1.05, 0.11); // D4
        this.hornNote(ctx, dest, 220.0 * pitch, t + 0.18, 0.95, 0.1);   // A3
        this.noise(ctx, dest, true, 'bandpass', 1600 * pitch, 650 * pitch, 2.0, t + 0.06, 0.82, 0.06, 0.22);
        break;
      }
      case 'underAttack': {
        // Vakava, selvästi erottuva hyökkäysvaroitus: matala sotatorven kvintti/mollikutsu + syvä sotarumpu
        this.osc(ctx, dest, 'sine', 112 * pitch, 44 * pitch, t, 0.24, 0.42, 0.004);
        this.noise(ctx, dest, true, 'lowpass', 380 * pitch, 110 * pitch, 1.0, t, 0.2, 0.26, 0.004);
        this.osc(ctx, dest, 'sine', 102 * pitch, 40 * pitch, t + 0.22, 0.34, 0.46, 0.004);
        this.noise(ctx, dest, true, 'lowpass', 360 * pitch, 95 * pitch, 1.0, t + 0.22, 0.28, 0.28, 0.004);
        this.hornNote(ctx, dest, 220.0 * pitch, t + 0.02, 0.24, 0.26);   // A3
        this.hornNote(ctx, dest, 146.83 * pitch, t + 0.02, 0.26, 0.22);  // D3
        this.hornNote(ctx, dest, 174.61 * pitch, t + 0.24, 0.48, 0.28);  // F3
        this.hornNote(ctx, dest, 146.83 * pitch, t + 0.24, 0.52, 0.24);  // D3
        break;
      }
      case 'baseAttacked': {
        // Tukikohdan hätäkello: nopeita lyöntejä vuorotellen kahdella korkeudella
        for (let i = 0; i < 5; i++) this.bellStroke(ctx, dest, (i % 2 ? 622.25 : 739.99) * pitch, t + i * 0.2, 0.34);
        break;
      }
      case 'kingAttacked': {
        // Kiireellisin varoitus: korkea torvi toistaa kutsun kahdesti, ja hätäkello lyö alle
        for (const at of [0, 0.62]) {
          for (const [f, dt, d] of [[659.25, 0, 0.11], [659.25, 0.14, 0.11], [880, 0.28, 0.3]] as const) this.brassNote(ctx, dest, f * pitch, t + at + dt, d, 0.32);
          this.bellStroke(ctx, dest, 587.33 * pitch, t + at, 0.24);
          this.osc(ctx, dest, 'sine', 118 * pitch, 42 * pitch, t + at, 0.28, 0.4, 0.004);
        }
        break;
      }
      case 'enemySpotted': {
        // Vartijan kutsu: kaksi nousevaa torven ääntä, hillitympi kuin hyökkäys
        this.brassNote(ctx, dest, 329.63 * pitch, t, 0.17, 0.22);
        this.brassNote(ctx, dest, 493.88 * pitch, t + 0.2, 0.36, 0.24);
        break;
      }
      case 'buildingLost': {
        // Laskeva torvi ja kumea romahdus
        for (const [f, dt, d] of [[440, 0, 0.22], [349.23, 0.24, 0.22], [261.63, 0.48, 0.6]] as const) this.brassNote(ctx, dest, f * pitch, t + dt, d, 0.24);
        this.osc(ctx, dest, 'sine', 96 * pitch, 34 * pitch, t + 0.48, 0.5, 0.36, 0.006);
        break;
      }
    }
  }
}
