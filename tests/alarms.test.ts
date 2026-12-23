// Hyökkäysvaroitukset: tärkeä erottuu, suunta kuuluu, eikä sama taistelu toista varoitusta tiheään.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALARM_AGAIN, ALARM_GAP, Alarms, type Threat } from '../src/audio/alarms';
import { AudioEngine } from '../src/audio/engine';
import { MusicPlayer } from '../src/audio/music';
import { ALERTS, SfxSynth, type PlayOptions, type SfxName } from '../src/audio/sfx';
import { SoundLimiter, type CameraView } from '../src/audio/spatial';
import { WorldAudioTracker } from '../src/audio/world-tracker';
import { arena } from './arena';

const CAM: CameraView = { x: 40, y: 40, halfW: 16, halfH: 10, zoom: 32 };
const unit = (x: number, y = 40): Threat => ({ alarm: 'underAttack', at: { x, y } });
const farm = (x: number, y = 40): Threat => ({ alarm: 'baseAttacked', at: { x, y } });
const king = (x: number, y = 40): Threat => ({ alarm: 'kingAttacked', at: { x, y } });

describe('varoituksen valinta', () => {
  it('minuutin yhtäjaksoinen taistelu samassa paikassa varoittaa vain kahdesti', () => {
    const a = new Alarms();
    let n = 0;
    for (let t = 0; t < 1200; t++) if (a.pick([unit(41 + (t % 5))], t, CAM)) n++;
    expect(n).toBe(2);
  });

  it('toinen paikka varoittaa pian, ja tärkeämpi kohde heti', () => {
    const a = new Alarms();
    expect(a.pick([unit(41)], 0, CAM)?.alarm).toBe('underAttack');
    expect(a.pick([unit(80)], ALARM_GAP - 1, CAM)).toBeNull();
    expect(a.pick([unit(80)], ALARM_GAP, CAM)?.alarm).toBe('underAttack');
    expect(a.pick([farm(41)], ALARM_GAP + 1, CAM)?.alarm).toBe('baseAttacked');
    expect(a.pick([king(41)], ALARM_GAP + 2, CAM)?.alarm).toBe('kingAttacked');
    // Kuninkaan jälkeen saman paikan vähäisemmät varoitukset ovat hiljaa, kuningas toistuu useimmin.
    expect(a.pick([unit(42), farm(42)], ALARM_GAP * 2 + 2, CAM)).toBeNull();
    expect(a.pick([king(41)], ALARM_GAP + 2 + ALARM_AGAIN.kingAttacked, CAM)?.alarm).toBe('kingAttacked');
  });

  it('ruudulla näkyvä kello kuuluu hillitysti, ja muualta tuleva täysillä oikeasta suunnasta', () => {
    const seen = new Alarms().pick([farm(42)], 0, CAM)!, left = new Alarms().pick([farm(42), farm(5)], 0, CAM)!, right = new Alarms().pick([farm(90)], 0, CAM)!;
    expect(seen.opts.gain).toBe(0.75);
    expect(left.opts).toEqual({ gain: 1, pan: -0.7 }); // näkymätön kohde menee näkyvän edelle
    expect(right.opts).toEqual({ gain: 1, pan: 0.7 });
    expect(new Alarms().pick([king(42)], 0, CAM)!.opts.gain).toBe(1);
  });

  it('varoitus soi, vaikka taistelun äänet täyttäisivät rajoittimen', () => {
    const l = new SoundLimiter();
    for (let i = 0; i < 40; i++) l.allow(`x${i}`, 0, 0, 'high');
    expect(l.allow('trainComplete', 1, 0, 'high')).toBe(false);
    expect(l.allow('underAttack', 1, 2000, 'alert')).toBe(true);
    expect(l.allow('underAttack', 1000, 2000, 'alert')).toBe(false);
  });
});

describe('ottelussa', () => {
  const listen = () => {
    const heard: { name: SfxName; opts?: PlayOptions }[] = [], a = arena();
    const t = new WorldAudioTracker({ play: (name, opts) => { heard.push({ name, opts }); }, playWorld: () => {} });
    const tick = (): SfxName[] => { heard.length = 0; a.run(1); t.update(a.view(), CAM); return heard.map((h) => h.name).filter((n) => n in ALERTS || n === 'noticeBad'); };
    tick();
    return { a, tick };
  };

  it('kuninkaalla, rakennuksella ja joukolla on oma varoituksensa', () => {
    const one = listen();
    one.a.me.king.hp -= 5;
    expect(one.tick()).toEqual(['kingAttacked']);
    const two = listen(), barn = two.a.raise('farm', 24, 15);
    two.tick();
    barn.hp -= 5;
    expect(two.tick()).toEqual(['baseAttacked']);
    const three = listen(), king3 = three.a.me.king;
    king3.x = king3.post.x = 58; king3.y = king3.post.y = 60; // kaukana omista rakennuksista, kuninkaan yhteydessä
    const man = three.a.put(0, 'swordsman', 60.5, 60.5);
    three.tick();
    man.hp -= 5;
    expect(three.tick()).toEqual(['underAttack']);
  });

  it('tukikohdan hätäkello soi jo, kun oman rakennuksen lähellä lyödään työläistä', () => {
    const near = listen(), farmhand = near.a.put(0, 'worker', 26.5, 17.5);
    near.a.raise('farm', 24, 15);
    near.tick();
    farmhand.hp -= 5;
    expect(near.tick()).toEqual(['baseAttacked']);
    // Sama taistelu ei hälytä heti uudestaan, vaikka rakennuskin saa osuman.
    farmhand.hp -= 5;
    expect(near.tick()).toEqual([]);
    // Muuri kaukana kotoa ei ole tukikohta, eikä keskeneräinen rakennus.
    const far = listen(), lord = far.a.me.king;
    lord.x = lord.post.x = 64; lord.y = lord.post.y = 61;
    const guard = far.a.put(0, 'swordsman', 62.5, 60.5);
    far.a.raise('wall', 60, 60);
    far.tick();
    guard.hp -= 5;
    expect(far.tick()).toEqual(['underAttack']);
  });

  it('lähelle tuleva vihollinen kuuluu vartijan kutsuna', () => {
    const { a, tick } = listen(), foe = a.put(1, 'swordsman', 21.5, 21.5);
    foe.stance = 'dontAttack'; foe.rooted = true;
    const names = [...tick(), ...tick()];
    expect(names).toContain('enemySpotted');
    expect(names).not.toContain('noticeBad');
  });

  it('kaukana soinut varoitus ei vaienna kuninkaan luo tulevaa vihollista', () => {
    const { a, tick } = listen(), man = a.put(0, 'giant', 12, 12), k = a.me.king;
    k.x = k.post.x = 40; k.y = k.post.y = 40;
    tick(); man.hp -= 5;
    expect(tick()).toEqual(['baseAttacked']); // oman päärakennuksen vieressä
    const foe = a.put(1, 'swordsman', 45, 43);
    foe.stance = 'dontAttack'; foe.rooted = true;
    expect([1, 2, 3, 4].flatMap(tick)).toContain('enemySpotted');
  });

  it('kuninkaan kaatuminen kuuluu, vaikka vihollinen huomataan samalla askeleella', () => {
    const heard: SfxName[] = [], a = arena(), t = new WorldAudioTracker({ play: (n) => { heard.push(n); }, playWorld: () => {} });
    t.update(a.view(), CAM);
    a.run(1);
    const v = a.view(), at = { x: 20, y: 20 };
    t.update({ ...v, log: [...v.log, { id: 9998, tick: v.tick, text: '', tone: 'bad', at, msg: { k: 'enemiesNearBase' } }, { id: 9999, tick: v.tick, text: '', tone: 'bad', at, msg: { k: 'kingFellPlayOn' } }] }, CAM);
    expect(heard).toEqual(['noticeBad']);
  });

  it('oman rakennuksen tuhoutuminen kuuluu omana äänenään', () => {
    const heard: SfxName[] = [], a = arena(), t = new WorldAudioTracker({ play: (n) => { heard.push(n); }, playWorld: () => {} });
    t.update(a.view(), CAM);
    a.run(1);
    const v = a.view();
    t.update({ ...v, log: [...v.log, { id: 9999, tick: v.tick, text: 'Maatila tuhoutui', tone: 'bad', at: { x: 80, y: 40 }, msg: { k: 'buildingDestroyed', what: 'farm' } }] }, CAM);
    expect(heard).toEqual(['buildingLost']);
  });
});

describe('joukkojen sotatorvi', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  /** Soittaa varoitukset annetuilla hetkillä ja palauttaa jokaisen alkaneet oskillaattorit: hetki ja alkutaajuus. */
  const ring = (...calls: [SfxName, number][]): { at: number; hz: number }[][] => {
    const clock = { now: 0 };
    let notes: { at: number; hz: number }[] = [];
    const param = (): Record<string, unknown> => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
    const node = (): Record<string, unknown> => {
      let hz = 0;
      const n: Record<string, unknown> = { connect() {}, stop() {}, start(at: number) { if (hz) notes.push({ at, hz }); } };
      for (const k of ['gain', 'Q', 'pan', 'threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = param();
      n.frequency = { ...param(), setValueAtTime(v: number) { hz ||= v; } };
      return n;
    };
    vi.stubGlobal('window', { AudioContext: class {
      sampleRate = 100; state = 'running'; destination = {};
      get currentTime(): number { return clock.now; }
      createGain = node; createOscillator = node; createBiquadFilter = node; createDynamicsCompressor = node; createStereoPanner = node;
      createBufferSource = (): object => ({ ...node(), start() {} });
      createBuffer(_c: number, n: number): object { return { duration: 1.5, getChannelData: () => new Float32Array(n) }; }
    } });
    const synth = new SfxSynth();
    return calls.map(([name, at]) => { clock.now = at; notes = []; synth.play(name); return notes; });
  };
  const first = (n: { at: number }[]): number => Math.min(...n.map((x) => x.at));

  it('on matala: mikään sävel ei nouse yli 230 hertsin', () => {
    const [horn] = ring(['underAttack', 0]);
    expect(horn!.length).toBeGreaterThan(8);
    expect(Math.max(...horn!.map((n) => n.hz))).toBeLessThan(230);
  });

  it('ei soi päällekkäin kellon kanssa: kello odottaa torven loppuun ja torvi kellon loppuun', () => {
    const [, bell] = ring(['underAttack', 10], ['baseAttacked', 10.1]);
    expect(first(bell!)).toBeCloseTo(10.8);
    const [, horn] = ring(['baseAttacked', 10], ['underAttack', 11]);
    expect(first(horn!)).toBeCloseTo(11.4);
  });

  it('ei viivytä kuninkaan varoitusta eikä myöhempää kelloa', () => {
    const [, king] = ring(['underAttack', 10], ['kingAttacked', 10.1]);
    expect(first(king!)).toBeCloseTo(10.1);
    const [, bell] = ring(['underAttack', 10], ['baseAttacked', 12]);
    expect(first(bell!)).toBeCloseTo(12);
  });

  it('soi täydellä voimalla myös, kun taistelu näkyy ruudulla', () => {
    expect(new Alarms().pick([unit(41)], 0, CAM)?.opts.gain).toBe(1);
  });
});

describe('musiikki varoituksen aikana', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('vaimenee vain, kun varoitus kuuluu: ei, kun tehosteet on säädetty nollaan', () => {
    vi.stubGlobal('Audio', class { addEventListener(): void {} });
    vi.stubGlobal('addEventListener', () => {});
    vi.stubGlobal('window', {}); // ei AudioContextia: itse ääntä ei tarvita
    const duck = vi.spyOn(MusicPlayer.prototype, 'duckForFanfare').mockImplementation(() => {});
    const warn = (sfxVolume: number): number => {
      duck.mockClear();
      new AudioEngine({ musicVolume: 0.5, sfxVolume, muted: false }).play('underAttack');
      return duck.mock.calls.length;
    };
    expect(warn(0)).toBe(0);
    expect(warn(0.7)).toBe(1);
  });
});
