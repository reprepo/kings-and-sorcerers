import { NO_UPGRADES } from '../src/sim/data';
import { describe, expect, it, vi } from 'vitest';
import { MUSIC_TRACKS, nextShuffleQueue } from '../src/audio/music';
import { SfxSynth, type PlayOptions, type SfxName } from '../src/audio/sfx';
import { SoundLimiter, spatialize, type CameraView } from '../src/audio/spatial';
import { WorldAudioTracker, type WorldSoundSink } from '../src/audio/world-tracker';
import { T, type BuildingView, type EnemyView, type GameView, type OwnView, type SpellAreaView, type Vec } from '../src/sim/types';

const CAM: CameraView = { x: 40, y: 40, halfW: 16, halfH: 10, zoom: 32 };

function makeView(overrides: Partial<GameView> = {}): GameView {
  return {
    tick: 0,
    result: null,
    base: { x: 40, y: 40 },
    faction: 'brute',
    enemyFaction: 'noble',
    resources: { gold: 200, wood: 200, foodUsed: 2, foodCap: 10 },
    upgrades: { ...NO_UPGRADES },
    buildings: [],
    mines: [],
    commander: { x: 40, y: 40 },
    commandAreas: [],
    chart: { terrain: new Uint8Array(1), seenAt: new Int32Array(1), marks: new Map(), buildings: new Map(), mines: [], seaMines: new Map() },
    chartVersion: 0,
    lights: [{ x: 40, y: 40, px: 40, py: 40, r: 16 }],
    liveTerrain: new Uint8Array(1),
    liveTerrainVersion: 0,
    own: [],
    ally: null,
    allyUnits: [],
    allyBuildings: [],
    spectating: false,
    enemies: [],
    enemyBuildings: [],
    trails: [],
    pending: [],
    routes: [],
    log: [],
    hits: [],
    ...overrides,
  };
}

function ownUnit(id: number, o: Partial<OwnView> = {}): OwnView {
  return {
    id, kind: 'swordsman', x: 40, y: 40, px: 40, py: 40, hp: 100, maxHp: 100,
    state: 'idle', stance: 'whenAttacked', hold: false, returnHome: false, repeat: false,
    job: null, carrying: null, followId: null, queue: [], burrowed: false, mana: null,
    hidden: null, looks: null, thrall: null, live: true, seenAt: 0,
    missing: false, awaiting: false, ...o,
  };
}

function enemyUnit(id: number, o: Partial<EnemyView> = {}): EnemyView {
  return {
    id, kind: 'swordsman', x: 42, y: 40, px: 42, py: 40, hp: 100, maxHp: 100, state: 'idle', ...o,
  };
}

function building(id: number, o: Partial<BuildingView> = {}): BuildingView {
  return { id, kind: 'barracks', x: 38, y: 38, size: 2, hp: 300, maxHp: 300, progress: 1, builders: 0, queue: [], ...o };
}

class SpySink implements WorldSoundSink {
  events: { kind: 'ui' | 'world'; name: SfxName; pos?: Vec; opts?: PlayOptions }[] = [];
  play(name: SfxName, opts?: PlayOptions): void { this.events.push({ kind: 'ui', name, opts }); }
  playWorld(name: SfxName, pos: Vec, _cam: CameraView, opts?: PlayOptions): void { this.events.push({ kind: 'world', name, pos, opts }); }
  names(): SfxName[] { return this.events.map((e) => e.name); }
  clear(): void { this.events = []; }
}

describe('spatiaalinen vaimennus ja rajoitin', () => {
  it('keskellä ääni kuuluu täysillä keskeltä, sivuilla panoroi ja kaukana vaimenee nollaan', () => {
    const mid = spatialize({ x: 40, y: 40 }, CAM);
    expect(mid.gain).toBeGreaterThan(0.8);
    expect(mid.pan).toBeCloseTo(0, 5);

    const left = spatialize({ x: 26, y: 40 }, CAM);
    const right = spatialize({ x: 54, y: 40 }, CAM);
    expect(left.pan).toBeLessThan(-0.5);
    expect(right.pan).toBeGreaterThan(0.5);
    expect(left.gain).toBeGreaterThan(0.5);

    const nearOut = spatialize({ x: 60, y: 40 }, CAM);
    expect(nearOut.gain).toBeGreaterThan(0);
    expect(nearOut.gain).toBeLessThan(mid.gain);

    const far = spatialize({ x: 95, y: 95 }, CAM);
    expect(far.gain).toBe(0);
  });

  it('rajoitin estää saman äänen toiston liian tiheästi ja suojaa tärkeät äänet', () => {
    const lim = new SoundLimiter(200, 6);
    expect(lim.allow('melee', 100, 50)).toBe(true);
    expect(lim.allow('melee', 120, 50)).toBe(false);
    expect(lim.allow('melee', 160, 50)).toBe(true);

    // Täytetään ikkuna matalan prioriteetin rajaan (4) asti
    expect(lim.allow('arrow', 170, 10, 'normal')).toBe(true);
    expect(lim.allow('cannon', 175, 10, 'normal')).toBe(true);
    expect(lim.allow('marchStep', 180, 10, 'low')).toBe(false);
    expect(lim.allow('buildComplete', 185, 10, 'high')).toBe(true); // korkea prioriteetti pääsee läpi

    // Ikkunan vanhennuttua äänet soivat taas
    expect(lim.allow('marchStep', 500, 10, 'low')).toBe(true);
  });
});

describe('musiikin soittolista', () => {
  it('sisältää kaikki 5 kappaletta eikä toista edellistä heti kierroksen alussa', () => {
    expect(MUSIC_TRACKS).toHaveLength(8);
    for (const last of MUSIC_TRACKS) {
      // Testataan deterministisellä satunnaisuudella, joka muuten jättäisi viimeisen alkuun
      for (let seed = 0; seed < 10; seed++) {
        let s = seed + 1;
        const rng = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
        const q = nextShuffleQueue(MUSIC_TRACKS, last.id, rng);
        expect(q.map((t) => t.id).sort()).toEqual(MUSIC_TRACKS.map((t) => t.id).sort());
        expect(q[0]!.id).not.toBe(last.id);
      }
    }
  });
});

describe('maailman ääniseuraaja', () => {
  it('ensimmäinen päivitys alustaa tilan äänettömästi', () => {
    const sink = new SpySink();
    const tracker = new WorldAudioTracker(sink);
    tracker.update(makeView({
      own: [ownUnit(1)],
      buildings: [building(10)],
      hits: [{ kind: 'melee', from: { x: 40, y: 40 }, to: { x: 41, y: 40 }, splash: 0 }],
    }), CAM);
    expect(sink.events).toHaveLength(0);
  });

  it('laukaisee taisteluäänet ja yksiköiden kaatumiset, muttei lähetin paluusta', () => {
    const sink = new SpySink();
    const tracker = new WorldAudioTracker(sink);
    tracker.update(makeView({
      tick: 1,
      own: [ownUnit(1), ownUnit(2, { kind: 'messenger', busy: true })],
      enemies: [enemyUnit(50, { hp: 20, maxHp: 100 })],
    }), CAM);

    // Askel 2: miekka + nuoli + tykki, oma sotilas ja vahingoittunut vihollinen kaatuvat, lähetti palaa kotiin
    tracker.update(makeView({
      tick: 2,
      own: [],
      enemies: [],
      hits: [
        { kind: 'melee', from: { x: 40, y: 40 }, to: { x: 41, y: 40 }, splash: 0 },
        { kind: 'arrow', from: { x: 38, y: 40 }, to: { x: 42, y: 40 }, splash: 0 },
        { kind: 'cannon', from: { x: 36, y: 40 }, to: { x: 43, y: 40 }, splash: 2 },
        { kind: 'fireball', from: { x: 37, y: 40 }, to: { x: 42, y: 40 }, splash: 3 },
      ],
    }), CAM);

    expect(sink.names()).toContain('melee');
    expect(sink.names()).toContain('arrow');
    expect(sink.names()).toContain('cannon');
    expect(sink.names()).toContain('fireball');
    // Yksi kuolema omalle sotilaalle (ei lähetille) ja yksi viholliselle
    expect(sink.names().filter((n) => n === 'unitDeath')).toHaveLength(2);
  });

  it('tykki jysähtää kerran laukaistessa, mutta pimeästä ammuttu kuula kuuluu vasta osumasta', () => {
    const sink = new SpySink(), tracker = new WorldAudioTracker(sink);
    const shot = { id: 7, kind: 'cannon' as const, x: 40, y: 40, px: 40, py: 40, z: 1.6, pz: 1.6, angle: 0, from: { x: 40, y: 40 } };
    tracker.update(makeView({ tick: 1 }), CAM);
    tracker.update(makeView({ tick: 2, shots: [shot, { ...shot, id: 8, from: null }] }), CAM);
    tracker.update(makeView({ tick: 3, shots: [{ ...shot, x: 41 }] }), CAM);
    expect(sink.names()).toEqual(['cannon']);
  });

  it('ilmasota: hävittäjän tykit, raketti, kyytiin nousu, purku ja lentävien surina', () => {
    const sink = new SpySink(), tracker = new WorldAudioTracker(sink);
    const plane = (o: Partial<OwnView> = {}) => ownUnit(5, { kind: 'airTransport', ...o });
    tracker.update(makeView({ tick: 1, own: [plane({ cargo: [] }), ownUnit(6)] }), CAM);
    tracker.update(makeView({
      tick: 2,
      own: [plane({ cargo: [6] }), ownUnit(6, { aboard: 5 })],
      hits: [
        { kind: 'gun', from: { x: 38, y: 40 }, to: { x: 42, y: 40 }, splash: 0 },
        { kind: 'rocket', from: { x: 36, y: 40 }, to: { x: 43, y: 40 }, splash: 1.8 },
      ],
    }), CAM);
    expect(sink.names()).toEqual(expect.arrayContaining(['gun', 'rocket', 'board']));
    tracker.update(makeView({ tick: 3, own: [plane({ cargo: [] }), ownUnit(6)] }), CAM);
    expect(sink.names()).toContain('unload');
    // Liikkuva lentokone surisee, ei marssi.
    const hum = new SpySink(), t2 = new WorldAudioTracker(hum);
    t2.update(makeView({ tick: 0 }), CAM);
    t2.update(makeView({ tick: 20, own: [ownUnit(7, { kind: 'fighter', x: 40.2, px: 40 })] }), CAM);
    expect(hum.names()).toContain('airHum');
    expect(hum.names()).not.toContain('marchStep');
  });

  it('merellä: vesillelasku, purjehdus, soutu, loiskahdus, uppoaminen ja telakan kello', () => {
    const sink = new SpySink(), tracker = new WorldAudioTracker(sink);
    const ship = (o: Partial<OwnView> = {}) => ownUnit(5, { kind: 'transportShip', ...o });
    tracker.update(makeView({ tick: 1, own: [ownUnit(6, { kind: 'scout' })], buildings: [building(9, { kind: 'shipyard', size: 3, progress: 0.9 })] }), CAM);
    tracker.update(makeView({ tick: 2, own: [ship(), ownUnit(6, { kind: 'scout', rowing: true })], buildings: [building(9, { kind: 'shipyard', size: 3, progress: 1 })] }), CAM);
    expect(sink.names()).toEqual(expect.arrayContaining(['shipLaunch', 'rowing', 'harbourBell']));
    expect(sink.names()).not.toContain('trainComplete');
    expect(sink.names()).not.toContain('buildComplete');
    sink.clear();
    tracker.update(makeView({ tick: 3, own: [ownUnit(6, { kind: 'scout', rowing: true })] }), CAM);
    expect(sink.names()).toContain('shipSink');
    expect(sink.names()).not.toContain('unitDeath');
    // Liikkuva laiva liplattaa ja soutaja soutaa, kumpikaan ei marssi.
    const sea = new SpySink(), t2 = new WorldAudioTracker(sea);
    t2.update(makeView({ tick: 0 }), CAM);
    t2.update(makeView({ tick: 20, own: [ship({ x: 40.2, px: 40 })] }), CAM);
    t2.update(makeView({ tick: 40, own: [ship(), ownUnit(8, { kind: 'messenger', rowing: true, x: 40.2, px: 40 })] }), CAM);
    expect(sea.names()).toEqual(expect.arrayContaining(['shipSail', 'rowing']));
    expect(sea.names()).not.toContain('marchStep');
    expect(sea.names()).not.toContain('hoofStep');
  });

  it('laukaisee rakentamisen, koulutuksen, päivitykset, loitsut ja kaivautumisen', () => {
    const sink = new SpySink();
    const tracker = new WorldAudioTracker(sink);
    tracker.update(makeView({
      tick: 10,
      own: [ownUnit(1, { kind: 'mole', burrowed: false }), ownUnit(2, { hidden: null })],
      buildings: [building(10, { progress: 0.5 })],
    }), CAM);

    // Rakennus valmistuu, uusi työmaa alkaa, uusi yksikkö koulutetaan, päivitys valmistuu, mole kaivautuu, cloak + mind control
    tracker.update(makeView({
      tick: 11,
      upgrades: { ...NO_UPGRADES, weapons: 1 },
      own: [
        ownUnit(1, { kind: 'mole', burrowed: true }),
        ownUnit(2, { hidden: 'cloak' }),
        ownUnit(3, { kind: 'archer' }),
        ownUnit(99, { kind: 'scout', thrall: { until: 500, total: 1200, edit: null } }),
      ],
      buildings: [
        building(10, { progress: 1 }),
        building(11, { kind: 'farm', progress: 0.1, x: 44, y: 40 }),
      ],
    }), CAM);

    const names = sink.names();
    expect(names).toContain('buildComplete');
    expect(names).toContain('buildStart');
    expect(names).toContain('trainComplete');
    expect(names).toContain('upgradeComplete');
    expect(names).toContain('burrow');
    expect(names).toContain('spellCloak');
    expect(names).toContain('spellMindControl');
  });

  it('laukaisee marssi-, kavio- ja työläisäänet kameran lähellä', () => {
    const sink = new SpySink();
    const tracker = new WorldAudioTracker(sink);
    tracker.update(makeView({ tick: 0 }), CAM);

    tracker.update(makeView({
      tick: 20,
      own: [
        ownUnit(1, { kind: 'cavalry', x: 40.3, y: 40, px: 40, py: 40, state: 'moving' }),
        ownUnit(2, { kind: 'worker', x: 41, y: 40, px: 41, py: 40, job: 'wood' }),
      ],
    }), CAM);

    expect(sink.names()).toContain('hoofStep');
    expect(sink.names()).toContain('chopWood');
  });

  it('soittaa loki-ilmoitukset muttei päällekkäin lopputuloksen fanfaarin kanssa', () => {
    const sink = new SpySink();
    const tracker = new WorldAudioTracker(sink);
    tracker.update(makeView({ tick: 1 }), CAM);

    tracker.update(makeView({
      tick: 2,
      log: [{ id: 1, tick: 2, text: 'Lähetti palasi', tone: 'good' }],
    }), CAM);
    expect(sink.names()).toEqual(['noticeGood']);

    sink.clear();
    tracker.update(makeView({
      tick: 3,
      result: 'won',
      log: [
        { id: 1, tick: 2, text: 'Lähetti palasi', tone: 'good' },
        { id: 2, tick: 3, text: 'Voitto!', tone: 'good' },
      ],
    }), CAM);
    expect(sink.names()).not.toContain('noticeGood');
  });

  it('kentauri ja luurankoratsastaja kavioivat, kyyhky ja griippi räpyttävät', () => {
    const step = (kind: OwnView['kind']): SpySink => {
      const sink = new SpySink(), tracker = new WorldAudioTracker(sink);
      tracker.update(makeView({ own: [ownUnit(1, { kind })] }), CAM);
      tracker.update(makeView({ tick: 20, own: [ownUnit(1, { kind, x: 40.3, state: 'moving' })] }), CAM);
      return sink;
    };
    for (const kind of ['centaur', 'skeletonRider'] as const) expect(step(kind).names(), kind).toEqual(['hoofStep']);
    expect(step('pigeon').names()).toEqual(['pigeonWings']);
    const griffin = step('griffinRider');
    expect(griffin.names()).toEqual(['pigeonWings']);
    expect(griffin.events[0]!.opts!.pitch).toBeLessThan(1);
  });

  it('nostettu luuranko nousee omalla äänellään eikä koulutuksen fanfaarilla', () => {
    const sink = new SpySink(), tracker = new WorldAudioTracker(sink);
    tracker.update(makeView(), CAM);
    tracker.update(makeView({ tick: 1, own: [ownUnit(5, { kind: 'skeletonArcher' })] }), CAM);
    expect(sink.names()).toEqual(['raiseDead']);
  });

  it('kyyhkyn putoaminen kuuluu vain näkyvästä osumasta, ei perille pääsystä eikä kaukaa', () => {
    const gone = (own: boolean, hits: GameView['hits']): SfxName[] => {
      const sink = new SpySink(), tracker = new WorldAudioTracker(sink);
      tracker.update(makeView(own ? { own: [ownUnit(1, { kind: 'pigeon' })] } : { enemies: [enemyUnit(9, { kind: 'pigeon', hp: 5, maxHp: 15 })] }), CAM);
      tracker.update(makeView({ tick: 1, hits }), CAM);
      return sink.names();
    };
    const arrow: GameView['hits'] = [{ kind: 'arrow', from: { x: 45, y: 40 }, to: { x: 41, y: 40 }, splash: 0 }];
    for (const own of [true, false]) {
      expect(gone(own, [])).toEqual([]);
      expect(gone(own, arrow)).toEqual(['arrow', 'pigeonFall']);
    }
  });

  /** Äänet, jotka kuuluvat siirtymästä näkymästä toiseen. */
  const between = (before: Partial<GameView>, after: Partial<GameView>): SpySink => {
    const sink = new SpySink(), tracker = new WorldAudioTracker(sink);
    tracker.update(makeView({ tick: 1, ...before }), CAM);
    tracker.update(makeView({ tick: 2, ...after }), CAM);
    return sink;
  };
  const at: Vec = { x: 41, y: 40 };
  const here = (o: Partial<GameView['hits'][number]>): GameView['hits'][number] => ({ kind: 'fireball', from: at, to: at, splash: 1.5, ...o });

  it('torjunta ja syöksy soivat omina ääninään tavallisen iskun sijasta, ja torjuttu syöksy on torjunta', () => {
    const blow = here({ kind: 'melee', from: { x: 40, y: 40 }, splash: 0 });
    expect(between({}, { hits: [blow] }).names()).toEqual(['melee']);
    expect(between({}, { hits: [{ ...blow, blocked: true }] }).names()).toEqual(['shieldParry']);
    expect(between({}, { hits: [{ ...blow, dive: true }] }).names()).toEqual(['griffinDive']);
    expect(between({}, { hits: [{ ...blow, dive: true, blocked: true }] }).names()).toEqual(['shieldParry']);
  });

  it('tainnutus ja laskeutuminen kuuluvat alkaessaan, kerran askeleella ja vain jos joukon näki jo ennestään', () => {
    const foes = (o: Partial<EnemyView>, n = 5): EnemyView[] => Array.from({ length: n }, (_, i) => enemyUnit(50 + i, { kind: 'griffinRider', ...o }));
    expect(between({ enemies: foes({}) }, { enemies: foes({ stunned: true }) }).names()).toEqual(['stun']);
    expect(between({ enemies: foes({}) }, { enemies: foes({ landed: true }) }).names()).toEqual(['griffinLand']);
    expect(between({ enemies: foes({ stunned: true, landed: true }) }, { enemies: foes({ stunned: true, landed: true }) }).names()).toEqual([]);
    expect(between({ enemies: foes({ landed: true }) }, { enemies: foes({}) }).names()).toEqual([]); // nousu on hiljainen
    expect(between({}, { enemies: foes({ stunned: true, landed: true }) }).names()).toEqual([]); // tuli näkyviin valmiiksi maassa
  });

  it('viestinviejän kertoma laskeutuminen ei kuulu: kaukana olevaa ei näe', () => {
    const far = (o: Partial<OwnView>): OwnView[] => [ownUnit(1, { kind: 'griffinRider', live: false, ...o })];
    expect(between({ own: far({}) }, { own: far({ landed: true }) }).names()).toEqual([]);
    expect(between({ own: far({}) }, { own: far({ landed: true, live: true }) }).names()).toEqual([]);
    expect(between({ own: far({ live: true }) }, { own: far({ landed: true, live: true }) }).names()).toEqual(['griffinLand']);
  });

  it('ruutikärry, merimiina ja tulilaiva räjähtävät kukin omalla äänellään ilman toista kuolinääntä', () => {
    const sea = { terrain: new Uint8Array(64 * 64).fill(T.WATER), seenAt: new Int32Array(64 * 64), marks: new Map(), buildings: new Map(), mines: [], seaMines: new Map() };
    const cart = (o: Partial<EnemyView> = {}): EnemyView => enemyUnit(7, { kind: 'powderCart', ...at, hp: 50, ...o });
    const ship = ownUnit(8, { kind: 'fireShip', ...at });
    expect(between({ enemies: [cart()] }, { hits: [here({})] }).names()).toEqual(['powderBlast']);
    expect(between({ own: [ownUnit(7, { kind: 'powderCart', ...at })] }, { hits: [here({})] }).names()).toEqual(['powderBlast']); // oma räjähdys ei ole hyökkäys
    expect(between({ chart: sea }, { chart: sea, hits: [here({})] }).names()).toEqual(['mineBlast']);
    expect(between({ chart: sea, own: [ship] }, { chart: sea, hits: [here({ splash: 2 })] }).names()).toEqual(['fireShipBlast']);
    // Ammuttu kärry vain hajoaa, ja velhon lentänyt tulipallo on yhä tulipallo.
    expect(between({ enemies: [cart()] }, { hits: [here({ kind: 'arrow', from: { x: 45, y: 40 }, splash: 0 })] }).names()).toEqual(['arrow', 'unitDeath']);
    expect(between({}, { hits: [here({ z: 0.4 })] }).names()).toEqual(['fireball']);
  });

  it('räjähdys ja torjunta kuuluvat suurenkin taistelun läpi', () => {
    const crowd = Array.from({ length: 30 }, () => here({ kind: 'melee', from: { x: 40, y: 40 }, to: { x: 40, y: 40.5 }, splash: 0 }));
    const far: Vec = { x: 50, y: 44 };
    const names = between({}, { hits: [...crowd, here({ from: far, to: far }), here({ kind: 'melee', to: far, splash: 0, blocked: true })] }).names();
    expect(names).toHaveLength(6);
    expect(names).toEqual(expect.arrayContaining(['powderBlast', 'shieldParry', 'melee']));
  });

  it('miinan laskeminen kuuluu omalta puolelta, vihollisen miinan huomaaminen ei', () => {
    const mine = (id: number, own = true) => ({ id, x: 41, y: 40 + id, own });
    expect(between({ seaMines: [mine(1)] }, { seaMines: [mine(1), mine(2), mine(3, false)] }).names()).toEqual(['mineDrop']);
    expect(between({ seaMines: [mine(1)] }, { seaMines: [mine(1)] }).names()).toEqual([]);
    const chart = makeView().chart;
    expect(between({}, { chart: { ...chart, seaMines: new Map([[9, { id: 9, x: 41, y: 40 }]]) } }).names()).toEqual([]);
  });

  it('salama jyrähtää, ja ruumiin räjäytys erottuu tulipallosta ilman taian yleistä ääntä', () => {
    const magic = here({ kind: 'magic', from: { x: 40, y: 40 }, splash: 0 });
    expect(between({}, { hits: [here({ kind: 'lightning', splash: 0 })] }).names()).toEqual(['thunder']);
    expect(between({}, { hits: [magic, here({ z: 0, splash: 1.25 })] }).names()).toEqual(['corpseBlast']);
    expect(between({}, { hits: [here({ z: 0, splash: 1.25, from: { x: 40.2, y: 40 } })] }).names()).toEqual(['fireball']);
    const bones = ownUnit(5, { kind: 'skeleton', ...at, raised: { until: 900, by: 1 } });
    expect(between({}, { own: [bones], hits: [magic] }).names().filter((n) => n !== 'marchStep')).toEqual(['raiseDead']);
  });

  it('säävelhon alue kuuluu alkaessaan lajinsa äänellä, kerran ja vain jos paikka oli jo näkyvissä', () => {
    const area = (kind: SpellAreaView['kind'], o: Partial<SpellAreaView> = {}): SpellAreaView => ({ id: 3, kind, ...at, r: 3, tiles: [], cracking: false, ...o });
    for (const [kind, name] of [['fog', 'fogHiss'], ['mud', 'mudSplash'], ['headwind', 'windGust'], ['iceBridge', 'iceCrack']] as const) {
      expect(between({}, { spellAreas: [area(kind)] }).names(), kind).toEqual([name]);
      expect(between({ spellAreas: [area(kind)] }, { spellAreas: [area(kind)] }).names(), kind).toEqual([]);
      expect(between({ lights: [{ x: 10, y: 10, px: 10, py: 10, r: 5 }] }, { spellAreas: [area(kind)] }).names(), kind).toEqual([]);
    }
    expect(between({}, { spellAreas: [area('fog'), area('fog', { id: 4 })] }).names()).toEqual(['fogHiss']);
  });

  it('jääsilta halkeaa ja sulaa yhdellä rouskahduksella, hukkuminen kuuluu täytenä murtumisena', () => {
    const bridge = (cracking: boolean): SpellAreaView[] => [{ id: 3, kind: 'iceBridge', ...at, r: 2.5, tiles: [1, 2, 3], cracking }];
    const sink = new SpySink(), tracker = new WorldAudioTracker(sink);
    tracker.update(makeView({ tick: 1, spellAreas: bridge(false) }), CAM);
    for (let tick = 2; tick < 102; tick++) tracker.update(makeView({ tick, spellAreas: bridge(true) }), CAM);
    expect(sink.names()).toEqual(['iceCrack']);
    const tiles = (drowned: number) => Array.from({ length: 10 }, (_, i) => ({ x: 38 + i, y: 40, drowned }));
    tracker.update(makeView({ tick: 102, iceBreaks: tiles(0) }), CAM);
    expect(sink.names()).toEqual(['iceCrack', 'iceCrack']);
    expect(between({}, { iceBreaks: [...tiles(0), { x: 41, y: 41, drowned: 1 }] }).names()).toEqual(['iceCrack', 'iceBreak']);
  });

  it('automaattikaappaus soi kerran: ei loitsun, hallinnan eikä ilmoituksen ääntä päälle', () => {
    const log: GameView['log'] = [{ id: 1, tick: 2, text: 'Velho kaappasi', msg: { k: 'preyCaught', kind: 'scout' }, at, unitId: 9, tone: 'good' }];
    const prey = ownUnit(9, { kind: 'scout', ...at, px: at.x, thrall: { until: 500, total: 1200, edit: null } });
    const magic = here({ kind: 'magic', from: { x: 40, y: 40 }, splash: 0 });
    expect(between({}, { own: [prey], hits: [magic], log }).names()).toEqual(['autocastCatch']);
    // Itse loitsittu hallinta soi ennallaan, ja muu samaan aikaan tullut ilmoitus kuuluu.
    expect(between({}, { own: [prey], hits: [magic] }).names()).toEqual(['magic', 'spellMindControl']);
    expect(between({}, { own: [prey], log: [...log, { id: 2, tick: 2, text: 'Joukko menetetty', tone: 'bad' }] }).names()).toEqual(['autocastCatch', 'noticeBad']);
  });
});

describe('äänisyntetisaattori', () => {
  it('jokaisella uusien joukkojen äänellä on oma syntetisoitu äänensä', () => {
    let sources = 0;
    const param = (): object => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime(v: number) { expect(v).toBeGreaterThan(0); }, setTargetAtTime() {}, cancelScheduledValues() {} });
    const node = (): object => ({
      gain: param(), frequency: param(), Q: param(), pan: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(),
      connect() {}, start() { sources++; }, stop() {},
    });
    class FakeAudio {
      currentTime = 0; sampleRate = 100; state = 'running'; destination = {};
      createGain = node; createOscillator = node; createBiquadFilter = node; createBufferSource = node; createDynamicsCompressor = node; createStereoPanner = node;
      createBuffer(_c: number, n: number): object { const data = new Float32Array(n); return { duration: 1.5, getChannelData: () => data }; }
    }
    vi.stubGlobal('window', { AudioContext: FakeAudio });
    try {
      const synth = new SfxSynth();
      const names: SfxName[] = ['shieldParry', 'stun', 'powderBlast', 'pigeonWings', 'pigeonFall', 'griffinDive', 'griffinLand', 'mineDrop', 'mineBlast',
        'iceCrack', 'thunder', 'windGust', 'mudSplash', 'fogHiss', 'raiseDead', 'corpseBlast', 'autocastCatch', 'underAttack', 'baseAttacked', 'kingAttacked', 'enemySpotted', 'buildingLost'];
      for (const name of names) { sources = 0; synth.play(name); expect(sources, name).toBeGreaterThan(2); }
    } finally { vi.unstubAllGlobals(); }
  });
});
