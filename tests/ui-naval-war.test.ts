// Merisodan käyttöliittymä: telakan valikoima factionin mukaan, lippulaivan raja, pikanäppäimet, ohjeet, kursorin selitykset,
// lippulaivan vahvistuksen merkit, railot pikkukartalla ja äänet (vihollisen sukeltanut sukellusvene ei kuulu).
import { afterEach, describe, expect, it } from 'vitest';
import { hitSound, shooterShip, WorldAudioTracker, type WorldSoundSink } from '../src/audio/world-tracker';
import type { PlayOptions, SfxName } from '../src/audio/sfx';
import type { CameraView } from '../src/audio/spatial';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { artNames, type ArtName } from '../src/render/art';
import { auraTargets } from '../src/render/orders';
import { LEAD_DEPTH, leadMask, seaDepth, winterIce } from '../src/render/sea';
import { NO_UPGRADES, BUILDINGS, FLAGSHIP, isShip } from '../src/sim/data';
import { T, type BuildingView, type EnemyView, type GameView, type HitView, type OwnView, type Season, type UnitKind, type Vec } from '../src/sim/types';
import { productProblem, productsOf } from '../src/ui/economy';
import { BUILDING_ACTION_KEYS, PRODUCT_KEYS } from '../src/ui/hotkeys';
import { canAttackGround, canHit, canHitBuildings, isArmed, isLeader, recipients, routeMisses, shoreReach } from '../src/ui/logic';
import { LEAD_RGB, seaTerrainColor } from '../src/ui/minimap';
import { homeKind } from '../src/ui/panel';
import { beyondWading, cannotHitReason } from '../src/ui/sea';

afterEach(() => setLang(DEFAULT_LANG));

const WARSHIPS: UnitKind[] = ['fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'submarine'];

let id = 0;
const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false, returnHome: false, repeat: false,
  job: null, carrying: null, followId: null, queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: null, hidden: null, looks: null, thrall: null, ...o,
});

describe('merisodan kuvat', () => {
  const names = new Set<ArtName>(artNames());
  it('sukeltaneella sukellusveneellä ja tehosteilla on kuvat', () => {
    for (const n of ['unit.submarine.dived', 'splash.0', 'splash.1', 'foam', 'wreck.0', 'wreck.1', 'badge.king', 'aura.mark'] as ArtName[]) expect(names.has(n), n).toBe(true);
  });
});

describe('telakan valikoima', () => {
  it('Noble saa sukellusveneen, Brute tulilaivan; muut laivat molemmille', () => {
    const noble = productsOf('shipyard', 'noble'), brute = productsOf('shipyard', 'brute');
    expect(noble).toContain('submarine'); expect(noble).not.toContain('fireShip');
    expect(brute).toContain('fireShip'); expect(brute).not.toContain('submarine');
    for (const k of ['transportShip', 'fighterShip', 'antiAirShip', 'battleship', 'flagship'] as const) { expect(noble).toContain(k); expect(brute).toContain(k); }
    expect(new Set([...noble, ...brute])).toEqual(new Set(BUILDINGS.shipyard.makes));
  });

  it('jokaisella laivalla on oma näppäin, eivätkä ne törmää telakan toimintoihin', () => {
    const keys = PRODUCT_KEYS.shipyard!;
    for (const k of BUILDINGS.shipyard.makes) expect(keys[k], k).toBeTruthy();
    const all = [...Object.values(keys), ...Object.values(BUILDING_ACTION_KEYS)];
    expect(new Set(all).size).toBe(all.length);
  });

  it('lippulaivan raja kerrotaan sanoin', () => {
    const yard: BuildingView = { id: 1, kind: 'shipyard', x: 5, y: 5, size: 3, hp: 900, maxHp: 900, progress: 1, builders: 0, queue: [] };
    const town = { resources: { gold: 9999, wood: 9999, foodUsed: 0, foodCap: 200 }, buildings: [yard], upgrades: { ...NO_UPGRADES }, faction: 'noble' as const } as unknown as Parameters<typeof productProblem>[0];
    expect(productProblem(town, yard, 'flagship', 'limit')?.text).toMatch(/One per player/);
    setLang('fi');
    expect(productProblem(town, yard, 'flagship', 'limit')?.text).toMatch(/Yksi pelaajaa kohti/);
  });
});

describe('aseet ja kohteet käyttöliittymässä', () => {
  it('sotalaivat ovat aseistettuja (paitsi sukellusvene) ja lippulaiva on johtaja', () => {
    for (const k of WARSHIPS) expect(isArmed(k), k).toBe(k !== 'submarine');
    expect(isLeader('flagship')).toBe(true);
    expect(isLeader('battleship')).toBe(false);
  });

  it('osumasäännöt vastaavat simulaatiota', () => {
    expect(canHit('fighterShip', 'transportShip')).toBe(true);
    expect(canHit('fighterShip', 'swordsman')).toBe(true); // lyhyt maatykki
    expect(canHit('transportShip', 'swordsman')).toBe(true);
    expect(canHit('transportShip', 'fighterShip')).toBe(false);
    expect(canHit('fighterShip', 'messenger', true)).toBe(true); // soutava vene on merellä
    expect(canHit('antiAirShip', 'fighter')).toBe(true);
    expect(canHit('battleship', 'swordsman')).toBe(true);
    expect(canHit('battleship', 'fighter')).toBe(false);
    expect(canHit('swordsman', 'battleship')).toBe(true); // rannassa (tests/wading.test.ts)
    expect(canHit('fighter', 'battleship')).toBe(false);
    expect(canHit('archer', 'battleship')).toBe(true);
    expect(canHitBuildings('battleship')).toBe(true);
    expect(canHitBuildings('flagship')).toBe(true);
    expect(canHit('flagship', 'swordsman')).toBe(true);
    expect(canHit('flagship', 'fighterShip')).toBe(true);
    expect(canHit('flagship', 'fighter')).toBe(false);
    expect(canAttackGround('flagship')).toBe(true);
    expect(canAttackGround('fighterShip')).toBe(false);
    expect(canHitBuildings('fireShip')).toBe(true);
    expect(canHitBuildings('submarine')).toBe(false);
  });

  it('kursori kertoo, miksi valitut eivät osu', () => {
    for (const k of ['fighterShip', 'antiAirShip', 'fireShip', 'transportShip'] as const) {
      expect(cannotHitReason([k], { unit: 'swordsman' }), k).toBeNull();
      expect(cannotHitReason([k], { building: true }), k).toBeNull();
    }
    expect(cannotHitReason(['transportShip'], { unit: 'fighterShip' })).toMatch(/only at land/);
    expect(cannotHitReason(['flagship'], { building: true })).toBeNull();
    expect(cannotHitReason(['flagship'], { unit: 'swordsman' })).toBeNull();
    expect(cannotHitReason(['fighterShip'], { unit: 'fighter' })).toMatch(/anti-air/i);
    expect(cannotHitReason(['swordsman'], { unit: 'transportShip' })).toBeNull();
    expect(cannotHitReason(['swordsman', 'cavalry'], { unit: 'transportShip', offshore: true })).toMatch(/too far from the shore/i);
    expect(cannotHitReason(['swordsman', 'archer'], { unit: 'transportShip', offshore: true })).toBeNull();
    expect(cannotHitReason(['fighter'], { unit: 'transportShip' })).toBeTruthy();
    // Joku valituista osuu: ei selitystä.
    expect(cannotHitReason(['fighterShip', 'battleship'], { unit: 'swordsman' })).toBeNull();
    expect(cannotHitReason(['battleship'], { building: true })).toBeNull();
    expect(cannotHitReason(['antiAirShip'], { unit: 'bomber' })).toBeNull();
    // Aseettomat eivät saa selitystä.
    expect(cannotHitReason(['submarine'], { unit: 'swordsman' })).toBeNull();
    setLang('fi');
    expect(cannotHitReason(['transportShip'], { unit: 'fighterShip' })).toMatch(/vain maalle/);
  });

  it('kursori tietää, yltävätkö lyövät joukot laivaan rannasta', () => {
    const N = 96, map = new Uint8Array(N * N).fill(T.WATER);
    for (let y = 0; y < N; y++) for (let x = 0; x < 20; x++) map[y * N + x] = T.GRASS;
    const far = (kinds: UnitKind[], x: number, unit: UnitKind = 'transportShip'): boolean => beyondWading(map, kinds, { unit, at: { x, y: 40.5 } });
    expect(far(['swordsman'], 21.5)).toBe(false);
    expect(far(['swordsman'], 27.5)).toBe(true);
    expect(far(['swordsman'], 10.5, 'archer')).toBe(false); // maalla oleva kohde
  });

  it('lippulaivan hyökkäysreitti kelpaa, kun maatykki yltää merestä kohteeseen', () => {
    const path = [{ x: 10, y: 10 }, { x: 20, y: 10 }], to = { x: 34, y: 10 };
    expect(shoreReach([unit('flagship')])).toBe(16);
    expect(shoreReach([unit('battleship')])).toBe(0);
    expect(routeMisses(path, to, 'attack', 16)).toBe(false);
    expect(routeMisses(path, to, 'attack')).toBe(true);
    expect(routeMisses(path, to, 'move', 16)).toBe(true);
  });

  it('kyytiin käsketään vain ne, jotka eivät jo ole kyydissä', () => {
    const on = unit('swordsman', { aboard: 99 }), off = unit('swordsman');
    expect(recipients([on, off], 'board').map((u) => u.id)).toEqual([off.id]);
  });

  it('kotiinpaluun nappi: maajoukot kotiin, laivat ja sukellusvene telakalle', () => {
    expect(homeKind([unit('swordsman'), unit('fighterShip')])).toBe('land');
    expect(homeKind([unit('fighterShip'), unit('battleship')])).toBe('ships');
    expect(homeKind([unit('submarine')])).toBe('mapShips');
    expect(homeKind([unit('scoutShip')])).toBe('mapShips');
  });
});

describe('lippulaivan vahvistus', () => {
  it('merkki tulee omille laivoille säteen sisällä, ei lippulaivalle, maajoukoille eikä kyydissä oleville', () => {
    const flag = unit('flagship', { x: 50, y: 50 });
    const near = unit('fighterShip', { x: 50 + FLAGSHIP.aura - 0.5, y: 50 });
    const far = unit('battleship', { x: 50 + FLAGSHIP.aura + 1, y: 50 });
    const land = unit('archer', { x: 51, y: 50 });
    const aboard = unit('fighterShip', { x: 51, y: 50, aboard: 7 });
    expect([...auraTargets([flag, near, far, land, aboard], [flag])]).toEqual([near.id]);
  });
});

describe('railot', () => {
  const N = 24;
  /** Saari keskellä, sen ympärillä jääreunus ja yksi railo; reunus ulottuu ICE_RIM ruudun päähän. */
  function sea(): Uint8Array {
    const t = new Uint8Array(N * N).fill(T.WATER);
    for (let y = 10; y < 14; y++) for (let x = 10; x < 14; x++) t[y * N + x] = T.GRASS;
    const d = seaDepth(t, N);
    for (let i = 0; i < N * N; i++) if (t[i] === T.WATER && d[i]! <= LEAD_DEPTH) t[i] = T.ICE;
    return t;
  }

  it('reunuksen avovesi on railoa vain, kun jäätä on', () => {
    const t = sea(), lead = 12 * N + 15; // saaren itärannan vieressä
    expect(t[lead]).toBe(T.ICE);
    t[lead] = T.WATER;
    const m = leadMask(t, N);
    expect(m[lead]).toBe(1);
    expect(m[0]).toBe(0); // avomeri reunuksen ulkopuolella
    expect(m.reduce((a, b) => a + b, 0)).toBe(1);
    const thawed = t.map((x) => (x === T.ICE ? T.WATER : x));
    expect(leadMask(thawed, N).every((x) => x === 0)).toBe(true);
  });

  it('säävelhon jääsilta kesällä ei tee rannoista railoja', () => {
    const has = (season: Season, thawWarning = false): boolean => winterIce({ season, thawWarning });
    expect([has('summer'), has('autumn'), has('spring'), winterIce(null)]).toEqual([false, false, false, false]);
    expect([has('winter'), has('spring', true)]).toEqual([true, true]); // keväällä jää on vielä hetken rannoilla
  });

  it('pikkukartalla railo on tumma ja erottuu jäästä ja tavallisesta vedestä', () => {
    for (const mode of ['ink', 'live'] as const) {
      const lead = seaTerrainColor(T.WATER, mode, 'winter', 1, false, false, true);
      expect(lead).toEqual([...LEAD_RGB[mode]]);
      const ice = seaTerrainColor(T.ICE, mode, 'winter', 1, false);
      const water = seaTerrainColor(T.WATER, mode, 'winter', 1, false);
      const sum = (c: readonly number[]): number => c[0]! + c[1]! + c[2]!;
      expect(sum(lead)).toBeLessThan(sum(ice));
      expect(lead).not.toEqual(water);
    }
  });
});

// ---- Äänet ----
const CAM: CameraView = { x: 40, y: 40, halfW: 16, halfH: 10, zoom: 32 };
class SpySink implements WorldSoundSink {
  events: { name: SfxName; pos?: Vec }[] = [];
  play(name: SfxName, _o?: PlayOptions): void { this.events.push({ name }); }
  playWorld(name: SfxName, pos: Vec, _c: CameraView, _o?: PlayOptions): void { this.events.push({ name, pos }); }
  names(): SfxName[] { return this.events.map((e) => e.name); }
  clear(): void { this.events = []; }
}
const view = (o: Partial<GameView> = {}): GameView => ({
  tick: 0, result: null, base: { x: 40, y: 40 }, faction: 'noble', enemyFaction: 'brute',
  resources: { gold: 200, wood: 200, foodUsed: 2, foodCap: 10 }, upgrades: { ...NO_UPGRADES }, buildings: [], mines: [],
  commander: { x: 40, y: 40 }, commandAreas: [],
  chart: { terrain: new Uint8Array(80 * 80).fill(T.WATER), seenAt: new Int32Array(1), marks: new Map(), buildings: new Map(), mines: [], seaMines: new Map() },
  chartVersion: 0, lights: [{ x: 40, y: 40, px: 40, py: 40, r: 16 }], liveTerrain: new Uint8Array(1), liveTerrainVersion: 0,
  own: [], ally: null, allyUnits: [], allyBuildings: [], spectating: false, enemies: [], enemyBuildings: [], trails: [], pending: [], routes: [], log: [], hits: [],
  ...o,
} as GameView);
const enemy = (eid: number, o: Partial<EnemyView> = {}): EnemyView => ({ id: eid, kind: 'swordsman', x: 42, y: 40, px: 42, py: 40, hp: 100, maxHp: 100, state: 'idle', ...o });
const hit = (o: Partial<HitView>): HitView => ({ kind: 'cannon', from: { x: 40, y: 40 }, to: { x: 44, y: 40 }, splash: 0, ...o } as HitView);

describe('merisodan äänet', () => {
  it('laivan tykki, ilmatorjunta, tulilaiva ja vesipatsas erotetaan', () => {
    expect(hitSound(hit({}), 'fighterShip', false, true)).toBe('shipGun');
    expect(hitSound(hit({}), 'flagship', false, true)).toBe('broadside');
    expect(hitSound(hit({}), 'antiAirShip', true, false)).toBe('flak');
    expect(hitSound(hit({ kind: 'fireball', to: { x: 40, y: 40 }, splash: 2 }), 'fireShip', false, true)).toBe('fireShipBlast');
    expect(hitSound(hit({ z: 0, splash: 1.2 }), 'battleship', false, true)).toBe('waterSplash');
    expect(hitSound(hit({ z: 0, splash: 1.2 }), 'battleship', false, false)).toBe('cannon');
    expect(hitSound(hit({}), null, false, false)).toBe('cannon'); // tykkitorni
  });

  it('lippulaivan nopea kanuuna kuuluu ampujan kohdalta kerran laukausta kohti, ja pieni räjähdys hiljempaa perillä', () => {
    const sink = new SpySink(), tr = new WorldAudioTracker(sink);
    const own = [unit('flagship', { x: 40, y: 40 })], to = { x: 52, y: 40 };
    const ball = { id: 7, kind: 'cannon' as const, x: 40, y: 40, px: 40, py: 40, z: 1.6, pz: 1.6, angle: 0, from: { x: 40, y: 40 } };
    tr.update(view({ tick: 1, own }), CAM);
    tr.update(view({ tick: 2, own, shots: [ball] }), CAM);
    tr.update(view({ tick: 3, own, shots: [{ ...ball, x: 41, px: 40 }] }), CAM);
    tr.update(view({ tick: 4, own, hits: [hit({ from: { x: 51, y: 40 }, to, z: 0.3, splash: 0.75 })] }), CAM);
    const guns = sink.events.filter((e) => e.name === 'quickCannon' || e.name === 'cannon' || e.name === 'waterSplash');
    expect(guns.map((e) => [e.name, e.pos])).toEqual([['quickCannon', { x: 40, y: 40 }], ['waterSplash', to]]); // kartta on kokonaan vettä
  });

  it('ampuja tunnistetaan laivaksi vain, jos laiva on lähtöpisteessä', () => {
    const v = view({ own: [unit('fighterShip', { x: 40, y: 40 })], enemies: [enemy(9, { kind: 'battleship', x: 60, y: 60 })] });
    expect(shooterShip(v, { x: 40.3, y: 40 })).toBe('fighterShip');
    expect(shooterShip(v, { x: 60, y: 60.2 })).toBe('battleship');
    expect(shooterShip(v, { x: 50, y: 50 })).toBeNull();
  });

  it('oma sukellusvene kuuluu sukeltaessa ja noustessa, vihollisen sukeltaminen ei kuulu lainkaan', () => {
    const sink = new SpySink(), tr = new WorldAudioTracker(sink);
    const sub = (submerged: boolean): OwnView => unit('submarine', { id: 3, x: 40, y: 40, px: 40, py: 40, submerged: submerged || undefined });
    tr.update(view({ tick: 1, own: [sub(false)] }), CAM);
    tr.update(view({ tick: 2, own: [sub(true)] }), CAM);
    tr.update(view({ tick: 3, own: [sub(false)] }), CAM);
    expect(sink.names()).toEqual(['subDive', 'subSurface']);

    const foe = new SpySink(), t2 = new WorldAudioTracker(foe);
    t2.update(view({ tick: 1, enemies: [enemy(8, { kind: 'submarine', hp: 60, maxHp: 120 })] }), CAM);
    t2.update(view({ tick: 2, enemies: [] }), CAM); // sukelsi: katoaa näkyvistä
    expect(foe.names()).toEqual([]);
  });

  it('lippulaivan vesillelasku soittaa torven, railo rouskuu harvakseltaan', () => {
    const sink = new SpySink(), tr = new WorldAudioTracker(sink);
    tr.update(view({ tick: 1 }), CAM);
    tr.update(view({ tick: 2, own: [unit('flagship', { id: 4, x: 40, y: 40, px: 40, py: 40 })] }), CAM);
    expect(sink.names()).toContain('flagshipHorn');
    expect(sink.names()).not.toContain('shipLaunch');
    sink.clear();
    for (let t = 3; t < 3 + 16; t++) tr.update(view({ tick: t, iceBreaks: [{ x: 41.5, y: 40.5, drowned: 0, lead: true }, { x: 42.5, y: 40.5, drowned: 0, lead: true }] }), CAM);
    const cracks = sink.names().filter((n) => n === 'iceCrack').length;
    expect(cracks).toBeGreaterThan(0);
    expect(cracks).toBeLessThanOrEqual(2);
    expect(sink.names()).not.toContain('iceBreak');
  });

  it('isShip kattaa kaikki sotalaivat', () => { for (const k of WARSHIPS) expect(isShip(k)).toBe(true); });
});
