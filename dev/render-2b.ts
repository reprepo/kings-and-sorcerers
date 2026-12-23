// Testisivun näkymät vaiheen 2 osalle 2: yksikköruudukko, muurit, piiritys, vihollisen tukikohta ja kuormitus.
import { BUILDINGS, GEAR_RESEARCH, gearOf, NO_UPGRADES } from '../src/sim/data';
import { FALLEN_KINDS } from '../src/render/art';
import { fleetScene } from './render-fleet';
import { navyScene } from './render-navy';
import { MAP_SIZE, MARK_FADE_TICKS, T, type BuildingKind, type BuildingView, type ClimateView, type EnemyView, type GameView, type HitView, type Mark, type OwnView, type UnitKind, type Vec } from '../src/sim/types';

const N = MAP_SIZE;
export const NEW_SCENES = ['units', 'recruits', 'fallen', 'burrow', 'walls', 'life', 'siege', 'base', 'crowd', 'air', 'sea', 'fleet', 'navy'];
export interface Kit {
  view: GameView; truth: Uint8Array; boss: OwnView; q: URLSearchParams; nextId: () => number;
  own: (kind: UnitKind, x: number, y: number, o?: Partial<OwnView>) => OwnView;
  foe: (kind: UnitKind, x: number, y: number, hp?: number) => EnemyView;
  mark: (kind: UnitKind, x: number, y: number, age: number) => Mark;
  build: (kind: BuildingKind, x: number, y: number, progress?: number, hp?: number, builders?: number) => BuildingView;
  movers: { u: OwnView | EnemyView; path: (t: number) => Vec }[];
  selected?: Set<number>;
}
export interface Extra { after: ((t: number) => void) | null; hits: ((tick: number) => HitView[]) | null }
const KINDS: UnitKind[] = ['commander', 'minicommander', 'worker', 'scout', 'messenger', 'swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'giant', 'flyingWagon', 'spy', 'mole', 'fighter', 'bomber', 'airTransport'];

/** Muurikuvio merkkeinä: # muuri, G portti, S scout tower, A archer tower, C cannon tower (vasen yläruutu). */
const PATTERN = [
  '#..###..#.#.....#####..',
  '....#...###..#..#...#..',
  '.#..#...#.#..#..#...G..',
  '.......#####.#..#...#..',
  '.##......#......##G##..',
  '.#...................#.',
  '....A.##G###C.##S##.##.',
  '....................#..',
  '..#..#......#.......G..',
  '..#..G......#.......#..',
];
const KEY: Record<string, BuildingKind> = { '#': 'wall', G: 'gate', S: 'scoutTower', A: 'archerTower', C: 'cannonTower' };

export function newScene(scene: string, k: Kit): Extra {
  const { view, truth, own, foe, build, movers, boss } = k;
  const grass = (x0: number, y0: number, x1: number, y1: number): void => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { truth[y * N + x] = T.GRASS; if (view.chart.terrain[y * N + x] !== T.UNKNOWN) view.chart.terrain[y * N + x] = T.GRASS; }
  };
  const known = (x0: number, y0: number, x1: number, y1: number): void => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) view.chart.terrain[y * N + x] = truth[y * N + x]; };
  /** Vihollisen rakennus: live = näkyy nyt, chart = piirretty kartalle. */
  const enemy = (kind: BuildingKind, x: number, y: number, live: boolean, chart: boolean, hp = 1): void => {
    const size = BUILDINGS[kind].size, id = k.nextId();
    if (live) view.enemyBuildings.push({ id, kind, x, y, size, hp: BUILDINGS[kind].hp * hp, maxHp: BUILDINGS[kind].hp, progress: 1 });
    if (chart) view.chart.buildings.set(id, { id, kind, x, y, size, tick: view.tick });
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) truth[(y + j) * N + x + i] = kind === 'gate' ? T.GATE : T.BUILDING;
  };
  const place = (u: { x: number; y: number; px: number; py: number }, x: number, y: number): void => { u.x = u.px = x; u.y = u.py = y; };

  if (scene === 'fleet') return fleetScene(k);
  if (scene === 'navy') return navyScene(k, k.selected ?? new Set());
  if (scene === 'units') { // rivit: oma, vihollinen, haamu, merkintä; viimeisessä M.O.L.E maan alla
    grass(50, 60, N, 92); known(50, 60, N, 92);
    place(boss, 58, 63);
    KINDS.forEach((kind, i) => {
      const x = i < 14 ? 58 + i * 2.6 + (i > 8 ? (i - 8) * 0.9 : 0) : 60 + (i - 14) * 5; // ilmajoukot omalla rivillään
      if (i >= 14) { own(kind, x, 89); foe(kind, x + 17, 89); return; }
      if (kind !== 'commander') own(kind, x, 63, { hp: i % 3 ? 120 : 80 });
      foe(kind, x, 67.2, i % 3 ? 1 : 0.5);
      own(kind, x, 77.5, { live: false, seenAt: view.tick - (i % 3) * 0.3 * MARK_FADE_TICKS });
      k.mark(kind, x, 82, (i % 4) * 0.3);
    });
    own('mole', 60, 70.5, { burrowed: true, state: 'moving' }); own('mole', 60, 85, { burrowed: true, live: false });
    return { after: null, hits: null };
  }
  if (scene === 'recruits') { // uudet joukot samoilla riveillä kuin units, lentävät ja miinalaiva alimpana
    grass(50, 60, N, 92); known(50, 60, N, 92);
    place(boss, 56, 63);
    const faction = (kind: UnitKind): boolean => !(view.faction === 'brute' ? ['griffinRider', 'weatherMage'] : ['powderCart', 'necromancer']).includes(kind);
    (['swordsman', 'shieldBearer', 'cavalry', 'centaur', 'powderCart', 'sorcerer', 'weatherMage', 'necromancer', 'apprentice', 'skeleton', 'skeletonArcher', 'skeletonRider'] as UnitKind[]).forEach((kind, i) => {
      const x = 59 + i * 2.7;
      if (faction(kind)) own(kind, x, 63, { hp: i % 3 ? 120 : 80 });
      foe(kind, x, 67.2, i % 3 ? 1 : 0.5); own(kind, x, 71.5, { live: false, seenAt: view.tick }); k.mark(kind, x, 75.5, 0);
    });
    (['pigeon', 'griffinRider', 'fighter', 'minelayer', 'fighterShip'] as UnitKind[]).forEach((kind, i) => { own(kind, 60 + i * 3.4, 82); foe(kind, 78 + i * 3.4, 82); });
    return { after: null, hits: null };
  }
  if (scene === 'fallen') { // kaatuneet: omat ja viholliset riveittäin, ylimpänä elävät vertailuksi, alimpana kasa taistelun jälkeen
    grass(50, 56, N, 92); known(50, 56, N, 92);
    place(boss, 56, 63);
    const mine = view.faction === 'brute' ? 'brute' : 'noble', other = mine === 'brute' ? 'noble' : 'brute', only = { brute: ['giant', 'necromancer'], noble: ['spy', 'weatherMage', 'griffinRider'] };
    const fall = (kind: UnitKind, x: number, y: number, team: 0 | 1, until = 9999): void => { view.corpses!.push({ id: k.nextId(), kind, x, y, tick: view.tick - 900, until: view.tick + until, team }); };
    view.corpses = [];
    FALLEN_KINDS.forEach((kind, i) => {
      const x = 60 + (i % 9) * 3.2, y = 62 + Math.floor(i / 9) * 7;
      if (!only[other].includes(kind)) { own(kind, x, y, { hp: 120 }); fall(kind, x, y + 1.9, 0); }
      if (!only[mine].includes(kind)) fall(kind, x, y + 4, 1);
    });
    own('scout', 59, 82); own('scout', 88, 82); // valo kasalle
    for (let i = 0; i < 22; i++) { const kind = FALLEN_KINDS[[1, 1, 2, 3, 4, 5, 6][i % 7]!]!; fall(kind, 62 + (i * 7.3) % 24, 79 + (i * 2.9) % 7, i % 2 ? 1 : 0); }
    if (k.q.has('winter')) view.climate = {
      seasons: true, dayNight: false, season: 'winter', seasonTick: 100, seasonLeft: 9999, weather: 'clear', isNight: false, dayTick: 0, dayPhase: 0.2,
      nightFactor: 0, thawWarning: false, thawLeft: 0, sightMul: 1, lightMul: 1, commandMul: 1,
    } as ClimateView;
    return { after: null, hits: null };
  }
  if (scene === 'burrow') { // M.O.L.E ja kohouma metsän, vuorten ja rakennuksen alla, mutta sillan kannella (&faction=noble)
    grass(60, 64, 92, 88);
    const paint = (t: number, x0: number, y0: number, x1: number, y1: number): void => { for (let y = y0; y < y1; y++) truth.fill(t, y * N + x0, y * N + x1); };
    paint(T.FOREST, 66, 68, 74, 73); paint(T.MOUNTAIN, 77, 66, 84, 69); paint(T.WATER, 72, 76, 75, 88); paint(T.BRIDGE, 72, 80, 75, 82);
    known(60, 64, 92, 88);
    place(boss, 70, 76); own('swordsman', 78, 78); own('swordsman', 66, 78); build('barracks', 78, 83);
    const dig = (x0: number, x1: number, y: number): void => { for (let x = x0, i = 0; x <= x1; x += 0.5, i++) view.trails.push({ x, y: y + Math.sin(x) * 0.15, tick: view.tick - Math.round((x1 - x) * 12), team: 0 }); };
    dig(63, 70, 70.5); own('mole', 70, 70.5, { burrowed: true, state: 'moving', hp: 60 });
    dig(76, 82, 69.2); own('mole', 82, 69.2, { burrowed: true, state: 'moving' });
    dig(67, 73.5, 81); own('mole', 73.5, 81, { burrowed: true, state: 'moving' });
    dig(76, 79, 84); own('mole', 79.2, 84, { burrowed: true, state: 'moving', hp: 60 });
    return { after: null, hits: null };
  }
  if (scene === 'life') { // jokainen rakennus kaikkine kehityksineen: omat, &foe viholliset tai &ally liittolaisen (&gear=0 ilman kehityksiä, &busy koulutus käynnissä, &winter)
    grass(40, 50, 100, 96); known(40, 50, 100, 96); view.buildings.length = 0;
    const kinds: BuildingKind[] = ['main', 'fortress', 'castle', 'barracks', 'stable', 'workshop', 'airComplex', 'shipyard', 'futuristicTech', 'blacksmith', 'lumberMill', 'farm', 'manaFountain', 'knowledgeTower', 'archerTower', 'cannonTower', 'rocketTower', 'scoutTower', 'gate', 'wall'];
    const tier = k.q.has('gear') ? Number(k.q.get('gear')) : 3, all = { ...NO_UPGRADES, weapons: tier, armor: tier, siege: tier, bows: tier, arrows: tier };
    kinds.forEach((kind, i) => {
      const x = 50 + (i % 7) * 5, y = 56 + Math.floor(i / 7) * 6, gear = tier ? gearOf(kind, all, GEAR_RESEARCH) : 0;
      if (k.q.has('foe')) { enemy(kind, x, y, true, false); view.enemyBuildings.at(-1)!.gear = gear; }
      else if (k.q.has('ally')) view.allyBuildings.push({ id: k.nextId(), kind, x, y, size: BUILDINGS[kind].size, hp: 100, maxHp: 100, progress: 1, faction: view.faction, gear, ...(kind === 'shipyard' ? { dock: 'e' as const } : {}) });
      else { const b = build(kind, x, y); b.gear = gear; if (k.q.has('busy')) b.queue.push({ kind: 'worker', progress: 0.4 }); }
    });
    place(boss, 48, 62); own('cavalry', 49, 63); own('archer', 65, 78);
    if (k.q.has('winter')) view.climate = {
      seasons: true, dayNight: false, season: 'winter', seasonTick: 100, seasonLeft: 9999, weather: 'clear', isNight: false, dayTick: 0, dayPhase: 0.2,
      nightFactor: 0, thawWarning: false, thawLeft: 0, sightMul: 1, lightMul: 1, commandMul: 1,
    } as ClimateView;
    return { after: null, hits: null };
    return { after: null, hits: null };
  }
  if (scene === 'walls') { // oma valossa, vihollinen valossa, vihollinen kartalla, oma musteella
    grass(40, 50, 96, 92); known(40, 50, 96, 92);
    const drawn = (dx: number, dy: number, put: (kind: BuildingKind, x: number, y: number, i: number) => void): void =>
      PATTERN.forEach((row, y) => [...row].forEach((c, x) => { if (KEY[c]) put(KEY[c], dx + x, dy + y, y * 31 + x); }));
    const low = k.q.has('low');
    drawn(46, 56, (kind, x, y, i) => build(kind, x, y, low ? (i % 3 ? 0.5 : 0.1) : 1));
    drawn(72, 56, (kind, x, y) => enemy(kind, x, y, true, true));
    drawn(72, 72, (kind, x, y) => enemy(kind, x, y, false, true));
    drawn(46, 72, (kind, x, y) => build(kind, x, y, kind.endsWith('Tower') ? 0.5 : 1));
    place(boss, 58, 60);
    for (const x of [50, 66, 75, 90]) own('swordsman', x, 61);
    return { after: null, hits: null };
  }
  if (scene === 'base') { // sama tukikohta: itäpuoli valossa, länsipuoli vain kartalla
    grass(44, 54, 90, 90); known(44, 54, 90, 90);
    const list: [BuildingKind, number, number][] = [['main', 62, 64], ['barracks', 67, 66], ['barracks', 56, 66], ['farm', 60, 69], ['farm', 63, 70], ['farm', 53, 70], ['workshop', 71, 61], ['blacksmith', 58, 61], ['lumberMill', 66, 62], ['archerTower', 73, 74], ['cannonTower', 66, 74], ['scoutTower', 70, 73], ['archerTower', 56, 74]];
    for (let x = 52; x < 79; x++) if (![56, 57, 66, 67, 73, 74].includes(x)) list.push([x === 62 || x === 76 ? 'gate' : 'wall', x, 75]);
    for (let y = 62; y < 75; y++) list.push([y === 68 ? 'gate' : 'wall', 78, y]);
    list.forEach(([kind, x, y], i) => enemy(kind, x, y, x > 63, true, i === 6 || i === 9 ? 0.4 : 1));
    place(boss, 84, 72); own('cavalry', 76, 78); own('spy', 74, 70.5); own('swordsman', 70, 79); own('archer', 71.5, 79.5);
    foe('commander', 69, 71.5); foe('swordsman', 71, 71); foe('spearman', 72.5, 70.8); foe('giant', 75.5, 72);
    k.mark('archer', 55, 73, 0.1); k.mark('commander', 62, 73.2, 0.4);
    return { after: null, hits: null };
  }

  if (scene === 'air') { // air complex, rocket towerit ja ilmataistelu: luotivanat, ilotulitteet ja pommit
    grass(50, 56, N, 92); known(50, 56, N, 92);
    place(boss, 60, 80);
    build('airComplex', 56, 70); build('airComplex', 62, 70, 0.5); build('rocketTower', 70, 76); build('archerTower', 74, 76, 1).queue.push({ kind: 'rocketTower', progress: 0.5 });
    enemy('rocketTower', 86, 76, true, true); enemy('airComplex', 84, 68, true, true);
    const fighter = own('fighter', 74, 72, { state: 'moving' }), bomber = own('bomber', 70, 84), ship = own('airTransport', 62, 86);
    const foes = [foe('fighter', 80, 72), foe('bomber', 81, 79, 0.6), foe('airTransport', 78, 85)];
    movers.push({ u: fighter, path: (t) => ({ x: 76 + Math.cos(t * 0.6) * 2.4, y: 72 + Math.sin(t * 0.6) * 1.4 }) });
    movers.push({ u: foes[0], path: (t) => ({ x: 80 + Math.cos(t * 0.5 + 2) * 1.8, y: 71.5 + Math.sin(t * 0.5 + 2) * 1.2 }) });
    void bomber; void ship;
    const at = (u: { x: number; y: number }): Vec => ({ x: u.x, y: u.y });
    return {
      after: null,
      hits: (tick) => {
        const out: HitView[] = [];
        if (tick % 9 === 0) out.push({ kind: 'gun', from: at(fighter), to: at(foes[0]), splash: 0 });
        if (tick % 13 === 4) out.push({ kind: 'gun', from: at(foes[0]), to: at(fighter), splash: 0 });
        if (tick % 44 === 6) out.push({ kind: 'rocket', from: { x: 71, y: 77 }, to: at(foes[1 + ((tick / 44) | 0) % 2]), splash: 1.8 });
        if (tick % 52 === 30) out.push({ kind: 'rocket', from: { x: 87, y: 77 }, to: at(fighter), splash: 1.8 });
        if (tick % 60 === 20) out.push({ kind: 'bomb', from: at(bomber), to: { x: 71, y: 86 }, splash: 1.4 });
        return out;
      },
    };
  }

  if (scene === 'sea') { // telakat neljään suuntaan ja rakenteilla, kuljetuslaivat, soutajat ja merkinnät vedessä
    view.mapKind = 'archipelago';
    grass(48, 54, N, 94);
    const water = (x0: number, y0: number, x1: number, y1: number): void => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) truth[y * N + x] = T.WATER; };
    water(64, 66, 80, 80); water(48, 87, N, 94);
    known(48, 54, N, 94);
    place(boss, 58, 76);
    build('shipyard', 61, 70); build('shipyard', 80, 70); build('shipyard', 70, 63); build('shipyard', 70, 80);
    build('shipyard', 52, 84, 0.05); build('shipyard', 57, 84, 0.3); build('shipyard', 62, 84, 0.7);
    build('shipyard', 63, 73); build('shipyard', 66, 78, 0.5); // osin vedessä: laituri paaluineen
    enemy('shipyard', 82, 84, true, true); enemy('shipyard', 88, 84, false, true);
    const cargo = [1, 2, 3, 4, 5, 6, 7];
    const ship = own('transportShip', 70, 72, { state: 'moving', cargo });
    own('transportShip', 76, 77, { cargo: [1] }); own('transportShip', 67, 77.5, { live: false });
    const rower = own('messenger', 66, 68, { state: 'moving', rowing: true }), scout = own('scout', 77, 68, { rowing: true });
    const enemyShip = foe('transportShip', 70, 90.5), enemyRower = foe('scout', 80, 90);
    enemyRower.rowing = true; void scout;
    k.mark('scout', 88, 91, 0.2); k.mark('transportShip', 92, 90, 0.4); k.mark('messenger', 90, 86, 0.1);
    movers.push({ u: ship, path: (t) => ({ x: 72 + Math.cos(t * 0.25) * 4.5, y: 73 + Math.sin(t * 0.25) * 2.6 }) });
    movers.push({ u: rower, path: (t) => ({ x: 66 + ((t * 0.6) % 8), y: 68 + Math.sin(t * 0.3) * 0.4 }) });
    movers.push({ u: enemyShip, path: (t) => ({ x: 60 + ((t * 1.2) % 30), y: 90.5 }) });
    movers.push({ u: enemyRower, path: (t) => ({ x: 92 - ((t * 0.8) % 20), y: 90 + Math.sin(t) * 0.3 }) });
    return { after: null, hits: null };
  }

  // ---- Piiritys ja kuormitus ----
  grass(52, 56, 94, 92); known(52, 56, 94, 92);
  place(boss, 78.5, 76.5);
  build('main', 77, 78); build('barracks', 82, 76); build('workshop', 82, 81); build('blacksmith', 74, 82); build('farm', 78, 84); build('lumberMill', 86, 72).queue.push({ kind: 'archer', progress: 0.4 });
  const cannon = build('cannonTower', 70, 72), archer = build('archerTower', 70, 79, 1, 0.4); build('scoutTower', 70, 76); build('archerTower', 76, 71).queue.push({ kind: 'cannonTower', progress: 0.6 });
  for (let y = 70; y < 84; y++) if (![72, 73, 76, 79, 80].includes(y)) build(y === 77 ? 'gate' : 'wall', 70, y, 1, y === 75 ? 0.3 : 1);
  for (let x = 71; x < 80; x++) if (x !== 76 && x !== 77) build(x === 74 ? 'gate' : 'wall', x, 70);
  own('minicommander', 73.5, 78.4); for (let i = 0; i < 3; i++) own('archer', 72.6, 74.4 + i * 1.1); for (let i = 0; i < 3; i++) own('spearman', 68.6, 76 + i * 1.2);
  own('swordsman', 72, 81.8); own('swordsman', 73.2, 82.4); own('catapult', 74.6, 75.4);
  const diver = own(view.faction === 'noble' ? 'mole' : 'giant', 66, 85, { state: 'moving', burrowed: view.faction === 'noble' });
  if (view.faction === 'noble') own('spy', 63, 74); else own('flyingWagon', 73.5, 72.5);
  const wagon = foe(view.enemyFaction === 'brute' ? 'flyingWagon' : 'cavalry', 72.2, 80.4, 0.7), giant = foe(view.enemyFaction === 'brute' ? 'giant' : 'cavalry', 68.4, 74.6, 0.8);
  const cats = [foe('catapult', 61.5, 73), foe('catapult', 62, 80)], men = [foe('swordsman', 67.4, 76.4, 0.6), foe('spearman', 67.2, 78), foe('cavalry', 65.6, 79.6, 0.5), foe('archer', 64.4, 75.6), foe('archer', 64.2, 77.8), foe('minicommander', 62.6, 76.6)];
  if (view.enemyFaction === 'brute') movers.push({ u: wagon, path: (t) => ({ x: 72.5 + Math.sin(t * 0.4) * 1.4, y: 80.4 + Math.cos(t * 0.3) * 0.6 }) });
  movers.push({ u: diver, path: (t) => ({ x: 63 + ((t * 1.5) % 14) * 0.8, y: 86 + Math.sin(t * 0.7) * 1.6 }) });
  const dive = { x: 60, y: 70 };
  if (scene === 'crowd') { // 220 yksikköä, 60 muuria, 30 rakennusta
    for (let i = 0; i < 46; i++) build('wall', 53 + (i % 23), 58 + Math.floor(i / 23) * 32);
    for (let i = 0; i < 18; i++) build((['farm', 'barracks', 'archerTower', 'blacksmith', 'lumberMill', 'workshop'] as const)[i % 6], 53 + (i % 9) * 4, 60 + Math.floor(i / 9) * 4);
    const kinds: UnitKind[] = ['swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'worker'];
    while (view.own.length < 130) { const i = view.own.length, u = own(kinds[i % 6], 78, 78, { state: 'moving', hp: i % 4 ? 120 : 70 }); movers.push({ u, path: (t) => ({ x: 76 + Math.cos(t * 0.2 + i) * (3 + (i % 12)), y: 77 + Math.sin(t * 0.2 + i) * (3 + (i % 11)) }) }); }
    while (view.enemies.length < 95) { const i = view.enemies.length; movers.push({ u: foe(kinds[i % 5], 62, 74, i % 3 ? 1 : 0.5), path: (t) => ({ x: 63 + Math.cos(t * 0.3 + i) * (2 + i % 6), y: 76 + Math.sin(t * 0.25 + i) * (2 + i % 9) }) }); }
  }
  const at = (u: { x: number; y: number }): Vec => ({ x: u.x, y: u.y });
  return {
    after: (t) => {
      if (view.tick % 5 === 0) { // kohoumat omasta ja vihollisen M.O.L.E:sta
        if (diver.burrowed) view.trails.push({ ...at(diver), tick: view.tick, team: 0 });
        dive.x = 60 + ((t * 1.5) % 16) * 0.6; dive.y = 70 - ((t * 1.5) % 16) * 0.35;
        if (view.enemyFaction === 'noble') view.trails.push({ ...dive, tick: view.tick, team: 1 });
      }
      view.trails = view.trails.filter((x) => view.tick - x.tick < 400);
    },
    hits: (tick) => {
      const out: HitView[] = [], c = (b: BuildingView): Vec => ({ x: b.x + 1, y: b.y + 1 });
      const hit = (kind: HitView['kind'], from: Vec, to: Vec, splash = 0): void => { out.push({ kind, from, to, splash }); };
      const f = scene === 'crowd' ? 2 : 1;
      if (tick % (52 / f) === 5) hit('cannon', c(cannon), at(men[0]), 1.2);
      if (tick % 24 === 3) hit('arrow', c(archer), at(view.enemyFaction === 'brute' ? wagon : men[1]));
      if (tick % 90 === 10) hit('stone', at(cats[0]), { x: 70.5, y: 75.5 }, 1.3);
      if (tick % 90 === 50) hit('stone', at(cats[1]), { x: 71, y: 80 }, 1.3);
      if (tick % 90 === 30) hit('stone', { x: 74.6, y: 75.4 }, at(cats[0]), 1.3);
      if (tick % 56 === 20 && view.enemyFaction === 'brute') hit('bomb', at(wagon), { x: 73, y: 82 }, 1.8);
      if (tick % 44 === 12) hit('melee', at(giant), { x: 69.6, y: 75.4 }, view.enemyFaction === 'brute' ? 1.6 : 0);
      if (tick % 26 === 0) { hit('melee', { x: 68.6, y: 76 }, at(men[0])); hit('melee', at(men[1]), { x: 68.6, y: 77.2 }); }
      if (tick % 30 === 8) { hit('arrow', at(men[3]), { x: 68.6, y: 76 }); hit('arrow', { x: 72.6, y: 75.5 }, at(giant)); }
      if (scene === 'crowd') for (let i = 0; i < 4; i++) { const a = view.own[(tick * 7 + i * 13) % view.own.length], b = view.enemies[(tick * 5 + i * 11) % view.enemies.length]; hit(i % 2 ? 'arrow' : 'melee', at(a), i % 2 ? at(b) : { x: a.x + 1, y: a.y }); }
      return out;
    },
  };
}
