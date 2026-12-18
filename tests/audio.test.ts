import { describe, expect, it } from 'vitest';
import { MUSIC_TRACKS, nextShuffleQueue } from '../src/audio/music';
import type { PlayOptions, SfxName } from '../src/audio/sfx';
import { SoundLimiter, spatialize, type CameraView } from '../src/audio/spatial';
import { WorldAudioTracker, type WorldSoundSink } from '../src/audio/world-tracker';
import type { BuildingView, EnemyView, GameView, OwnView, Vec } from '../src/sim/types';

const CAM: CameraView = { x: 40, y: 40, halfW: 16, halfH: 10, zoom: 32 };

function makeView(overrides: Partial<GameView> = {}): GameView {
  return {
    tick: 0,
    result: null,
    base: { x: 40, y: 40 },
    faction: 'brute',
    enemyFaction: 'noble',
    resources: { gold: 200, wood: 200, foodUsed: 2, foodCap: 10 },
    upgrades: { weapons: 0, armor: 0 },
    buildings: [],
    mines: [],
    commander: { x: 40, y: 40 },
    commandAreas: [],
    chart: { terrain: new Uint8Array(1), seenAt: new Int32Array(1), marks: new Map(), buildings: new Map(), mines: [] },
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
    state: 'idle', stance: 'whenAttacked', hold: false, fight: false, returnHome: false, repeat: false,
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
    expect(MUSIC_TRACKS).toHaveLength(5);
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
      upgrades: { weapons: 1, armor: 0 },
      own: [
        ownUnit(1, { kind: 'mole', burrowed: true }),
        ownUnit(2, { hidden: 'cloak' }),
        ownUnit(3, { kind: 'archer' }),
        ownUnit(99, { kind: 'scout', thrall: { until: 500, edit: null } }),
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
});
