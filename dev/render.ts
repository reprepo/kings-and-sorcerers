// Piirron testisivu: käsin tehty GameView, jossa on kaikki tapaukset.
// Osoitteen valinnat: ?scene=play|lie|stress|reveal|village|stages|fire|big  &x=&y=&zoom=  &art (kaikki kuvat)  &aim=move|attack|fight  &preview=move|attack|fight (&lieway)
// &all (kaukaisetkin valittuina)  &nosel  &boss (komentaja kävelee)  &still (ei liikettä)
// village: tukikohta ja työläiset (&fell puita kaatuu, &grow työmaat etenevät), stages: työmaiden vaiheet, fire: vauriot ja romahdus, big: 150 yksikköä ja 20 rakennusta
// &place=main|barracks|farm &at=x,y &result=ok|blocked|unknown: sijoitettava rakennus  &building=n (n:s rakennus valittuna)  &art=regex &k=2: vain nimetyt kuvat
// units: kaikki yksiköt ja muodot (&faction=brute|noble), burrow: M.O.L.E maan alla metsässä, vuorilla ja sillalla, walls: muurit joka asennossa, siege: piiritys tehosteineen, base: vihollisen tukikohta kartalla ja valossa
// &drag: vedetty muuri sijoitettavana  &place=scoutTower|archerTower: näkökehä  &icons: käyttöliittymän kuvat
// &stages: saman jonon joukot eri vaiheissa (ilman muita)
// &queue: käskyjono lähetettynä, &shift: vielä lähettämättömät vaiheet (molemmat käyvät yhdessä)
// magic: huijausvaiheen joukot, tilat ja mana fountain (&aimspell[=bad] loitsun tähtäys), sketch: toisen piirros (&hover=forest|mountain|water|bridge|grass|erase|mark|building, &edit ruutuja muuttuu),
// letter: lähetin käsky (&kind=move|attack|stop, &drag)
// Hiiri: raahaus siirtää, rulla zoomaa.
import { artNames, paint } from '../src/render/art';
import { loadArt } from '../src/render/atlas';
import { Renderer, type Overlay } from '../src/render/renderer';
import {
  ATTACK_AREA_RADIUS, COMMAND_RADIUS, MAP_SIZE, MARK_FADE_TICKS, T, TPS,
  type BuildingKind, type BuildingView, type EnemyView, type Faction, type GameView, type HitView, type LieHouse, type LieUnit, type Mark, type OwnView, type PlaceResult, type RevealLie, type RevealView, type RouteView, type ShotView, type UnitKind, type Vec,
} from '../src/sim/types';
import { NO_UPGRADES, BUILDINGS, FIREBALL, MINI_RADIUS } from '../src/sim/data';
import { checkYard } from '../src/sim/yard';
import { CANNON_SPEED, STONE_SPEED, heightAt } from '../src/sim/units';
import { buildingIcon, magicIcon, unitIcon } from '../src/render/icons';
import { ROWS } from './render-map';
import { newScene, NEW_SCENES as SCENES_2B } from './render-2b';
import { magicScene, MAGIC_SCENES } from './render-3';

const N = MAP_SIZE, q = new URLSearchParams(location.search), scene = q.get('scene') ?? 'play';
const NEW_SCENES = [...SCENES_2B, ...MAGIC_SCENES];
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d);
const win = window as never as Record<string, unknown>;
const truth = Uint8Array.from(ROWS.join(''), (c) => '.t^~=hK'.indexOf(c));
for (let y = 78; y < 81; y++) truth.fill(T.GRASS, y * N + 77, y * N + 80); // oma päärakennus tulee rakennuslistasta
for (const [x, y] of [[82, 71], [63, 70], [27, 25], [45, 60]]) for (const i of [y * N + x, (y + 1) * N + x]) truth.fill(T.MINE, i, i + 2);
const eco = ['village', 'stages', 'fire', 'big', ...NEW_SCENES].includes(scene);
const VISION: Record<UnitKind, number> = { commander: 9, worker: 6, swordsman: 7, archer: 8, scout: 9, messenger: 7, minicommander: 8, spearman: 7, cavalry: 8, catapult: 8, giant: 7, flyingWagon: 9, spy: 8, mole: 7, sorcerer: 8, decoy: 3, fighter: 9, bomber: 8, airTransport: 8, transportShip: 7, fighterShip: 8, antiAirShip: 8, battleship: 8, flagship: 9, fireShip: 6, submarine: 9, shieldBearer: 7, centaur: 8, powderCart: 6, minelayer: 9, pigeon: 5, scoutPlane: 10, scoutShip: 10, griffinRider: 9, weatherMage: 8, necromancer: 8, apprentice: 8, skeleton: 7, skeletonArcher: 8, skeletonRider: 8 };
const faction = (q.get('faction') ?? 'noble') as Faction;

const view: GameView = {
  tick: 4 * MARK_FADE_TICKS, result: null, base: { x: 78.5, y: 79.5 }, commander: { x: 78.5, y: 76.5 },
  chart: { terrain: new Uint8Array(N * N).fill(T.UNKNOWN), seenAt: new Int32Array(N * N).fill(-1), marks: new Map(), buildings: new Map(), mines: [], seaMines: new Map() },
  faction, enemyFaction: faction === 'brute' ? 'noble' : 'brute', upgrades: { ...NO_UPGRADES }, commandAreas: [], enemyBuildings: [], trails: [],
  resources: { gold: 550, wood: 200, foodUsed: 3, foodCap: 10 }, buildings: [],
  chartVersion: 1, lights: [], liveTerrain: new Uint8Array(N * N).fill(T.UNKNOWN), liveTerrainVersion: 1,
  own: [], enemies: [], pending: [], routes: [], log: [], hits: [], mines: [], allyUnits: [], allyBuildings: [],
};

// ---- Pelaajan kartta: tunnetut alueet, valesilta ja valejoukot ----
const fakeBridge: number[] = [];
for (let y = 27; y <= 29; y++) for (let x = 60; x < 74; x++) if (truth[y * N + x] === T.WATER) fakeBridge.push(y * N + x);

function chart(path: Vec[], r: number): void {
  for (let i = 0; i < N * N; i++) {
    const x = i % N + 0.5, y = ((i / N) | 0) + 0.5;
    const near = path.some((a, k) => {
      const b = path[Math.min(k + 1, path.length - 1)], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l));
      return Math.hypot(x - a.x - dx * t, y - a.y - dy * t) < r;
    });
    if (near) view.chart.terrain[i] = fakeBridge.includes(i) ? T.BRIDGE : truth[i];
  }
  view.chartVersion++;
}
const all = scene === 'stress';
if (all) chart([{ x: 48, y: 48 }], 200);
chart([view.base], 13);
chart([{ x: 78, y: 70 }, { x: 68, y: 60 }, { x: 45, y: 49 }, { x: 30, y: 60 }, { x: 27, y: 71 }], 9);
if (!q.has('late')) chart([{ x: 80, y: 66 }, { x: 78, y: 48 }, { x: 67, y: 28 }], 9);
// Virheellinen metsä tukikohdan vieressä: valo paljastaa, ettei sitä ole.
for (let y = 70; y < 74; y++) for (let x = 78; x < 83; x++) view.chart.terrain[y * N + x] = T.FOREST;

let id = 100;
const mark = (kind: UnitKind, x: number, y: number, age: number): Mark => {
  const m = { id: id++, kind, x, y, tick: view.tick - age * MARK_FADE_TICKS };
  view.chart.marks.set(m.id, m);
  return m;
};
const fakeMarks: Mark[] = [];
for (let i = 0; i < 12; i++) fakeMarks.push(mark(i % 4 === 3 ? 'archer' : 'swordsman', 47 + (i % 4) * 1.15 + (i >> 2) * 0.4, 47.5 + (i >> 2) * 1.2, 0.1));
for (let i = 0; i < 9; i++) mark((['swordsman', 'archer', 'scout', 'messenger', 'commander'] as const)[i % 5], 60 + i * 1.6, 25.5 + (i % 2) * 5.5, i / 8);
for (let i = 0; i < 6; i++) mark(i % 2 ? 'archer' : 'swordsman', 31 + (i % 3) * 1.1, 62 + (i >> 1) * 1.1, 0.5 + i * 0.1);
mark('swordsman', 76, 72.5, 0); // valossa: ei saa näkyä

// ---- Yksiköt ----
type Mover = { u: OwnView | EnemyView; path: (t: number) => Vec };
const movers: Mover[] = [];
const own = (kind: UnitKind, x: number, y: number, o: Partial<OwnView> = {}): OwnView => {
  const maxHp = kind === 'commander' ? 500 : 120;
  const u: OwnView = {
    id: id++, kind, x, y, px: x, py: y, hp: maxHp, maxHp, state: 'idle', stance: 'whenAttacked', returnHome: false, job: null, carrying: null, queue: [],
    live: true, seenAt: view.tick, missing: false, awaiting: false, burrowed: false, mana: kind === 'sorcerer' ? 50 : null, hidden: null, looks: kind === 'decoy' ? 'swordsman' : null, thrall: null, ...o,
  };
  view.own.push(u);
  return u;
};
const foe = (kind: UnitKind, x: number, y: number, hp = 1): EnemyView => {
  const u: EnemyView = { id: id++, kind, x, y, px: x, py: y, hp: 120 * hp, maxHp: 120, state: 'fighting' };
  view.enemies.push(u);
  return u;
};
const build = (kind: BuildingKind, x: number, y: number, progress = 1, hp = 0.1 + 0.9 * progress, builders = 0): BuildingView => {
  const info = BUILDINGS[kind];
  const b: BuildingView = { id: id++, kind, x, y, size: info.size, hp: info.hp * hp, maxHp: info.hp, progress, builders, queue: [] };
  if (kind === 'shipyard') { const c = checkYard((i) => truth[i] ?? T.UNKNOWN, N, x, y, info.size); if (c.wet) b.wet = c.wet; } // osin vedessä
  view.buildings.push(b);
  for (let j = y; j < y + info.size; j++) truth.fill(T.BUILDING, j * N + x, j * N + x + info.size);
  return b;
};
build('main', 77, 78);
const selected = new Set<number>();
const boss = own('commander', 78.5, 76.5, { state: 'moving' });
if (!q.has('boss')) boss.state = 'idle';
else movers.push({ u: boss, path: (t) => ({ x: 74 + Math.cos(t * 0.3) * 4, y: 74 + Math.sin(t * 0.3) * 3 }) }); // ?boss: komentaja kävelee
for (let i = 0; i < 5; i++) selected.add(own('swordsman', 72.4 + i * 1.15, 78.5 + (i % 2) * 0.5, { hp: 120 - i * 22 }).id);
for (let i = 0; i < 3; i++) own('archer', 82.5 + i * 1.15, 77.6);
own('swordsman', 85, 82.5, { state: 'blocked' });
own('swordsman', 82.2, 83, { awaiting: true });
for (let i = 0; i < 4; i++) {
  const u = own('swordsman', 70, 70, { state: 'moving' });
  movers.push({ u, path: (t) => ({ x: 76 + Math.cos(t * 0.28 + i * 0.5) * 6.5, y: 78.5 + Math.sin(t * 0.28 + i * 0.5) * 7.2 }) });
}
const rider = own('scout', 80, 70, { state: 'moving' });
movers.push({ u: rider, path: (t) => ({ x: 78.5 + Math.cos(-t * 0.42) * 9, y: 78 + Math.sin(-t * 0.42) * 7 }) });
const runner = own('messenger', 74, 74, { state: 'moving' });
movers.push({ u: runner, path: (t) => ({ x: 77 - ((t * 2) % 9), y: 75 - ((t * 1.3) % 6) }) });
// Taistelu valon alla
const fighters = [own('swordsman', 69.5, 82, { state: 'fighting', hp: 66 }), own('swordsman', 70.1, 83.3, { state: 'fighting', hp: 30 })];
const shooter = own('archer', 73.6, 82.6, { state: 'fighting' });
const foes = [foe('swordsman', 68.4, 82, 0.6), foe('swordsman', 69, 83.4, 0.25), foe('archer', 66.3, 80.8)];
foe('scout', 69, 86.5);
// Haamut: vanhenevat tiedot
selected.add(own('swordsman', 62, 62, { live: false, seenAt: view.tick - 0.1 * MARK_FADE_TICKS, awaiting: true, hp: 80 }).id);
own('swordsman', 63.2, 62.4, { live: false, seenAt: view.tick - 0.1 * MARK_FADE_TICKS, awaiting: true });
own('archer', 57, 58, { live: false, seenAt: view.tick - 0.5 * MARK_FADE_TICKS });
own('archer', 58.2, 58.3, { live: false, seenAt: view.tick - 0.5 * MARK_FADE_TICKS });
own('swordsman', 52, 54, { live: false, seenAt: view.tick - 2 * MARK_FADE_TICKS, missing: true });
own('scout', 83, 50, { live: false, seenAt: view.tick - 0.3 * MARK_FADE_TICKS });
own('swordsman', 66, 66, { live: false, seenAt: view.tick - 0.2 * MARK_FADE_TICKS, state: 'blocked' });
own('messenger', 70, 64, { live: false, seenAt: view.tick });
// Kaukaisten joukkojen reitit: vahvistamattomat näkyvät aina, vahvistettu vain valittuna.
const ghosts = view.own.filter((u) => !u.live);
const route = (kind: RouteView['kind'], confirmed: boolean, units: OwnView[], path: [number, number][]): RouteView => {
  const r: RouteView = { kind, confirmed, unitIds: units.map((u) => u.id), path: path.map(([x, y]) => ({ x, y })), stops: [] };
  if (r.path.length) r.stops.push({ at: r.path[r.path.length - 1], kind });
  view.routes.push(r);
  return r;
};
route('move', false, ghosts.slice(0, 2), [[62, 62], [61.5, 59], [57, 57], [56, 51], [47, 49.5], [38, 49.5], [33.5, 56.5]]);  // oikean sillan yli
route('attack', false, ghosts.slice(2, 4), [[57, 58], [54, 55.5], [49, 49]]);
route('move', false, [ghosts[5]], [[83, 50], [78, 44.5], [75, 35], [71.5, 30.8], [63.5, 25.8], [60.5, 29.5]]);                  // valesillan yli
route('attack', true, [ghosts[6]], [[66, 66], [68.5, 70], [67, 78]]); // vahvistettu: näkyy vain, jos valittu
if (q.has('all')) for (const g of ghosts) selected.add(g.id);
// Elävä ryhmä kulkee reittiään: viiva lyhenee joukon päästä.
const squad = [own('swordsman', 88, 74), own('swordsman', 88, 75), own('archer', 89, 74.5)];
for (const u of squad) { u.state = 'moving'; if (!q.has('nosel')) selected.add(u.id); }
const WALK: Vec[] = [{ x: 88, y: 74 }, { x: 86.5, y: 70 }, { x: 80, y: 69 }, { x: 77.5, y: 72.5 }, { x: 72, y: 71.5 }, { x: 70.5, y: 75 }];
const squadRoute = route('move', true, squad, []);
let walked = 0;
/** Siirtää ryhmää reitillä ja antaa jäljellä olevan reitin, kuten peli. */
function walk(d: number): void {
  let left = d, i = 0;
  while (i < WALK.length - 2 && left > Math.hypot(WALK[i + 1].x - WALK[i].x, WALK[i + 1].y - WALK[i].y)) { left -= Math.hypot(WALK[i + 1].x - WALK[i].x, WALK[i + 1].y - WALK[i].y); i++; }
  const a = WALK[i], b = WALK[i + 1], t = Math.min(1, left / Math.hypot(b.x - a.x, b.y - a.y));
  const at = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  squadRoute.path = [at, ...WALK.slice(i + 1)]; squadRoute.stops = [{ at: WALK[WALK.length - 1], kind: 'move' }];
  squad.forEach((u, k) => { u.px = u.x; u.py = u.y; u.x = at.x + [0, -0.5, 0.7][k]; u.y = at.y + [-0.5, 0.5, 0.3][k]; if (Math.hypot(u.x - u.px, u.y - u.py) > 2) { u.px = u.x; u.py = u.y; } });
}
if (scene === 'lie') { // valo osuu valesillan puolikkaaseen
  const u = own('scout', 72, 30.5, { state: 'moving' });
  movers.push({ u, path: (t) => ({ x: 74.6 + Math.sin(t * 0.3) * 0.4, y: 31.5 }) });
}
if (all) {
  while (view.own.length < 45) {
    const i = view.own.length, u = own(i % 3 ? 'swordsman' : 'archer', 78, 78, { state: 'moving' });
    movers.push({ u, path: (t) => ({ x: 78 + Math.cos(t * 0.3 + i) * (4 + (i % 6)), y: 78 + Math.sin(t * 0.3 + i) * (4 + (i % 7)) }) });
  }
  while (view.enemies.length < 25) { const i = view.enemies.length; movers.push({ u: foe('swordsman', 70, 70), path: (t) => ({ x: 70 + Math.cos(t * 0.5 + i) * 5, y: 72 + Math.sin(t * 0.4 + i) * 4 }) }); }
}

// ---- Tukikohta ja työläiset ----
const growing: BuildingView[] = [], burning: BuildingView[] = [];
if (eco && !NEW_SCENES.includes(scene)) {
  view.own.length = view.enemies.length = view.routes.length = movers.length = 0;
  selected.clear();
  if (scene !== 'big') for (const i of [70, 71, 72, 73].flatMap((y) => [78, 79, 80, 81, 82].map((x) => y * N + x))) view.chart.terrain[i] = truth[i];
  view.own.push(boss);
  /** Kulkee edestakaisin ja kantaa paluumatkalla. */
  const hauler = (what: 'gold' | 'wood', a: Vec, b: Vec, phase: number): void => {
    const u = own('worker', a.x, a.y, { state: 'moving', job: what }), l = Math.hypot(a.x - b.x, a.y - b.y);
    movers.push({ u, path: (t) => {
      const s = (t * 2.2 + phase * 2 * l) % (2 * l), back = s > l, k = (back ? 2 * l - s : s) / l;
      u.carrying = back ? null : what;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    } });
  };
  const busy = (job: OwnView['job'], x: number, y: number): OwnView => own('worker', x, y, { job });
  if (scene === 'village' || scene === 'fire') {
    const hurt = scene === 'fire' ? num('hp', 0) : 1, h = (d: number): number => (hurt === 1 ? 1 : hurt || d);
    const list = [build('barracks', 70, 72, 1, h(0.3)), build('farm', 83, 80, 1, h(0.45)), build('farm', 86, 80, 1, h(0.6)),
      build('barracks', 71, 79, 0.72, 0.1 + 0.9 * 0.72, 2), build('farm', 78, 84, 0.4, 0.46, 1), build('farm', 82, 84, 0.1, 0.19, 1)];
    if (hurt !== 1) { view.buildings[0].hp = 1500 * h(0.17); burning.push(view.buildings[0]); }
    view.buildings[0].queue.push({ kind: 'worker', progress: 0.4 }); list[0].queue.push({ kind: 'archer', progress: 0.4 });
    growing.push(list[3], list[4], list[5]);
    boss.x = boss.px = 75; boss.y = boss.py = 80.4; boss.job = 'build';
    busy('build', 72.4, 82.5); busy('build', 70.6, 80.7); busy('build', 77.6, 85.2); busy('build', 84.5, 84.8);
    busy('gold', 81.6, 72.3); busy('gold', 82.6, 73.4); busy('gold', 83.8, 73.5); busy('gold', 84.4, 72); busy('gold', 83, 70.7);
    busy('wood', 85.6, 70.4); busy('wood', 85.7, 71.6); busy('wood', 88.2, 74.3); busy('wood', 90.4, 76.4);
    for (let i = 0; i < 4; i++) hauler('gold', { x: 82.8, y: 73.6 }, { x: 80.2, y: 77.7 }, i * 0.25 + 0.1);
    for (let i = 0; i < 4; i++) hauler('wood', { x: 88, y: 74.8 }, { x: 80.6, y: 78.4 }, i * 0.25);
    for (let i = 0; i < 3; i++) own('swordsman', 74.2 + i, 76, {});
    own('archer', 78.2, 77.3); own('swordsman', 78.8, 81.6); own('worker', 80.3, 82.2);
    own('worker', 64, 73.5, { live: false, carrying: 'gold', job: 'gold', seenAt: view.tick - 0.2 * MARK_FADE_TICKS });
    own('worker', 66, 76, { live: false, carrying: 'wood', job: 'wood', seenAt: view.tick - 0.6 * MARK_FADE_TICKS });
    own('worker', 62, 74, { live: false, seenAt: view.tick });
    mark('worker', 60, 68, 0.1);
    build('farm', 61, 75, 0.4); // kaukainen työmaa ilman valoa näkyy musteella
    if (scene === 'fire') { const e = foe('swordsman', 76.6, 80.8); foe('worker', 75, 83); movers.push({ u: e, path: () => ({ x: 76.4, y: 80 }) }); }
  } else if (scene === 'stages') {
    view.buildings.length = 0; boss.x = boss.px = 68; boss.y = boss.py = 72;
    for (let y = 70; y < 84; y++) for (let x = 64; x < 90; x++) truth[y * N + x] = T.GRASS;
    (['main', 'barracks', 'farm'] as const).forEach((k, i) => [0.05, 0.4, 0.8, 1].forEach((p, j) => build(k, 68 + j * 5, 69 + i * 5, p)));
    for (let j = 0; j < 4; j++) { own('swordsman', 67.6 + j * 5, 72.6); own('worker', 69.5 + j * 5, 68.8); }
  } else { // big
    for (let i = 0; i < 19; i++) build(i % 5 === 0 ? 'barracks' : 'farm', 62 + (i % 7) * 4, 64 + Math.floor(i / 7) * 5 + (i >= 14 ? 10 : 0), i % 6 === 5 ? 0.4 : 1, i % 6 === 2 ? 0.3 : undefined);
    while (view.own.length < 150) {
      const i = view.own.length, u = own(i % 3 ? 'worker' : i % 2 ? 'swordsman' : 'archer', 78, 78, { state: 'moving', carrying: i % 3 === 1 ? 'gold' : i % 6 === 2 ? 'wood' : null, hp: i % 4 ? 120 : 70 });
      movers.push({ u, path: (t) => ({ x: 76 + Math.cos(t * 0.2 + i) * (3 + (i % 12)), y: 77 + Math.sin(t * 0.2 + i) * (3 + (i % 11)) }) });
    }
    while (view.enemies.length < 25) { const i = view.enemies.length; movers.push({ u: foe('swordsman', 70, 70), path: (t) => ({ x: 70 + Math.cos(t * 0.5 + i) * 5, y: 72 + Math.sin(t * 0.4 + i) * 4 }) }); }
  }
}

// ---- Osan 2B näkymät omassa tiedostossaan ----
let after: ((t: number) => void) | null = null, extraHits: ((tick: number) => HitView[]) | null = null, control: ((r: Renderer, t: number) => void) | null = null;
if (NEW_SCENES.includes(scene)) {
  view.own.length = view.enemies.length = view.routes.length = movers.length = view.buildings.length = 0;
  view.chart.marks.clear(); selected.clear();
  view.own.push(boss);
  const kit = { view, truth, own, foe, mark, build, movers, boss, nextId: () => id++, q, selected };
  if (MAGIC_SCENES.includes(scene)) ({ after, hits: extraHits, control } = magicScene(scene, kit));
  else ({ after, hits: extraHits } = newScene(scene, kit));
}

// Työläiset hakkaavat metsän reunaa: ruutu kerrallaan ruohoksi sekä todellisuudessa että kartalla.
const FOREST_EDGE: number[] = [];
for (let y = 62; y < 76; y++) for (let x = 84; x < 94; x++) if (truth[y * N + x] === T.FOREST) FOREST_EDGE.push(y * N + x);
FOREST_EDGE.sort((a, b) => Math.hypot(a % N - 86, ((a / N) | 0) - 71) - Math.hypot(b % N - 86, ((b / N) | 0) - 71));
function fellTree(): void {
  const i = FOREST_EDGE.shift();
  if (i === undefined) return;
  truth[i] = T.GRASS; view.chart.terrain[i] = T.GRASS; view.liveTerrain[i] = T.GRASS;
  view.chartVersion++; view.liveTerrainVersion++;
}

// ---- Lentävät ammukset ---- Näkymien hits-listan räjähtävä laukaus lentää ensin ShotView'na ja osuu vasta perillä, kuten pelissä.
const flies = (h: HitView & { instant?: true }): boolean => !h.instant && (h.kind === 'cannon' || h.kind === 'stone' || h.kind === 'bomb' || h.kind === 'fireball'); // laivan tykki osuu heti
const flights: { s: ShotView; to: Vec; splash: number; step: number; steps: number }[] = [];
let landed: HitView[] = [];
function flyShots(fired: HitView[]): void {
  landed = [];
  for (const f of flights.slice()) {
    const { s, to } = f, from = s.from!, q = ++f.step / f.steps, len = Math.hypot(to.x - from.x, to.y - from.y);
    s.px = s.x; s.py = s.y; s.pz = s.z;
    s.x = from.x + (to.x - from.x) * q; s.y = from.y + (to.y - from.y) * q; s.z = heightAt(s.kind, len, q);
    if (f.step < f.steps) continue;
    flights.splice(flights.indexOf(f), 1);
    landed.push({ kind: s.kind, from: { x: s.px, y: s.py }, to, splash: f.splash, z: s.pz });
  }
  for (const h of fired) {
    const kind = h.kind as ShotView['kind'], len = Math.hypot(h.to.x - h.from.x, h.to.y - h.from.y), z = heightAt(kind, len, 0);
    const steps = kind === 'bomb' ? 10 : Math.max(1, Math.round((len / { cannon: CANNON_SPEED, stone: STONE_SPEED, fireball: FIREBALL.speed }[kind]) * TPS));
    flights.push({ s: { id: id++, kind, x: h.from.x, y: h.from.y, px: h.from.x, py: h.from.y, z, pz: z, angle: Math.atan2(h.to.y - h.from.y, h.to.x - h.from.x), from: h.from }, to: h.to, splash: h.splash, step: 0, steps });
  }
  view.shots = flights.map((f) => ({ ...f.s }));
}

// ---- Askellus ----
function step(): void {
  view.tick++;
  const t = view.tick / TPS;
  walked = (walked + 2.2 / TPS) % 26;
  walk(Number(q.get('walked') ?? walked));
  for (const m of movers) { m.u.px = m.u.x; m.u.py = m.u.y; const p = m.path(t); m.u.x = p.x; m.u.y = p.y; if (Math.hypot(p.x - m.u.px, p.y - m.u.py) > 2) { m.u.px = p.x; m.u.py = p.y; } }
  for (const u of view.own) if (u.live) u.seenAt = view.tick;
  view.lights = view.own.filter((u) => u.live).map((u) => ({ x: u.x, y: u.y, px: u.px, py: u.py, r: VISION[u.kind] }));
  // Linna valaisee aina. Valojen järjestys vaihtuu tahallaan: piirto ei saa luottaa siihen.
  for (const b of view.buildings) {
    if (b.progress < 1) continue;
    const x = b.x + b.size / 2, y = b.y + b.size / 2;
    view.lights.splice(view.tick % (view.lights.length + 1), 0, { x, y, px: x, py: y, r: BUILDINGS[b.kind].light });
  }
  if (q.has('grow')) for (const b of growing) { b.progress = Math.min(1, b.progress + 0.004); b.hp = b.maxHp * (0.1 + 0.9 * b.progress); if (b.progress === 1) b.builders = 0; }
  if (q.has('fell') && view.tick % num('fell', 30) === 0) fellTree();
  view.commander = { x: boss.x, y: boss.y };
  view.commandAreas = view.own.filter((u) => u.live && (u.kind === 'commander' || u.kind === 'minicommander')).map((u) => ({ x: u.x, y: u.y, px: u.px, py: u.py, r: u.kind === 'commander' ? COMMAND_RADIUS : MINI_RADIUS }));
  after?.(t);
  let grew = false;
  for (const l of view.lights) {
    for (let y = Math.max(0, Math.floor(l.y - l.r)); y <= Math.min(N - 1, l.y + l.r); y++) for (let x = Math.max(0, Math.floor(l.x - l.r)); x <= Math.min(N - 1, l.x + l.r); x++) {
      const i = y * N + x;
      if (view.liveTerrain[i] !== truth[i] && Math.hypot(x + 0.5 - l.x, y + 0.5 - l.y) <= l.r) { view.liveTerrain[i] = truth[i]; grew = true; }
    }
  }
  if (grew) view.liveTerrainVersion++;
  const hits: HitView[] = [];
  if (scene === 'fire') { if (view.tick % 26 === 0) hits.push({ kind: 'melee', from: { x: 76.4, y: 80 }, to: { x: 77.2, y: 80 }, splash: 0 }); }
  else if (eco) { /* ei taistelua */ } else if (view.tick % 26 === 0) hits.push({ kind: 'melee', from: fighters[0], to: foes[0], splash: 0 }, { kind: 'melee', from: foes[1], to: fighters[1], splash: 0 });
  if (!eco && view.tick % 26 === 13) hits.push({ kind: 'melee', from: fighters[1], to: foes[1], splash: 0 }, { kind: 'melee', from: foes[0], to: fighters[0], splash: 0 });
  if (!eco && view.tick % 30 === 5) hits.push({ kind: 'arrow', from: shooter, to: foes[0], splash: 0 });
  if (!eco && view.tick % 30 === 20) hits.push({ kind: 'arrow', from: foes[2], to: fighters[0], splash: 0 });
  const extra = extraHits?.(view.tick) ?? [];
  flyShots(extra.filter(flies));
  view.hits = [...hits, ...extra.filter((h) => !flies(h)), ...landed];
}

// Esikatselu valitusta joukosta valesillan (?lieway) tai oikean sillan yli.
const PREVIEW: Vec[] = (q.has('lieway') ? [[75, 78], [74, 62], [77, 45], [71.5, 30.8], [63.5, 25.8], [61, 31]] : [[75, 78], [70, 73.5], [69, 63.5], [61, 66], [53, 58], [47, 49.5], [38, 49.5], [34, 45]]).map(([x, y]) => ({ x, y }));

/** Lopun totuudessa näkyvä vihollisen linna kartan toisessa kulmassa. */
function enemyHome(): RevealView['buildings'] {
  const at: [BuildingKind, number, number][] = [['main', 17, 20], ['barracks', 23, 20], ['farm', 13, 22], ['archerTower', 22, 25], ['wall', 21, 25], ['wall', 20, 25], ['gate', 19, 25], ['wall', 18, 25], ['wall', 17, 25]];
  return at.map(([kind, x, y], i) => ({ id: 9000 + i, kind, x, y, size: BUILDINGS[kind].size, hp: 1, maxHp: 1, progress: 1, builders: 0, queue: [], team: 1 }));
}
/** Kohtaus reveal: jokaista lajia yksi väärennös. &lies=n lisää n satunnaista ympäri karttaa. */
function testLies(): RevealLie[] {
  const area = (x: number, y: number, w: number, h: number, now: number): number[] => Array.from({ length: w * h }, (_, i) => [(y + Math.floor(i / w)) * N + x + (i % w), now]).flat();
  const man = (kind: UnitKind, x: number, y: number): LieUnit => ({ kind, x, y, faction: 'brute' });
  const house = (kind: BuildingKind, x: number, y: number): LieHouse => ({ kind, x, y, size: BUILDINGS[kind].size, faction: 'brute' });
  const out: RevealLie[] = [
    { delivered: true, tiles: fakeBridge.flatMap((t) => [t, T.BRIDGE]) },
    { delivered: true, units: fakeMarks.map((m) => man(m.kind, m.x, m.y)) },
    { by: 0, delivered: true, tiles: [...area(52, 8, 7, 5, T.FOREST), ...area(59, 8, 4, 5, T.MOUNTAIN)], units: [man('catapult', 56, 17), man('giant', 59, 17)] },
    { by: 1, delivered: true, tiles: [...area(28, 76, 3, 14, T.WATER), ...area(34, 80, 6, 5, T.GRASS), ...area(42, 80, 5, 5, T.UNKNOWN)] },
    { by: 1, delivered: true, houses: [house('main', 82, 40), house('archerTower', 87, 41), house('wall', 80, 45), house('wall', 81, 45), house('gate', 82, 45)], goneHouses: [house('barracks', 23, 20)], goneUnits: [man('commander', 18.5, 21.5), man('archer', 15, 26)] },
    { by: 0, delivered: false, units: [man('battleship', 10, 60), man('bomber', 13, 61)], tiles: area(8, 63, 6, 3, T.FOREST) },
    { by: 1, delivered: true, order: { kind: 'attack', from: { x: 66, y: 80 }, to: { x: 88, y: 60 }, was: { x: 58, y: 62 } } },
    { by: 0, delivered: false, order: { kind: 'stop', from: { x: 14, y: 36 }, to: null, was: { x: 26, y: 44 } } },
  ];
  const kinds: UnitKind[] = ['swordsman', 'archer', 'catapult', 'griffinRider', 'worker', 'fighterShip'];
  for (let i = 0; i < Number(q.get('lies') ?? 0); i++) {
    const x = 4 + (i * 37) % (N - 14), y = 4 + (i * 53) % (N - 14), by = (i % 2) as 0 | 1, delivered = i % 5 !== 0;
    out.push(i % 4 === 0 ? { by, delivered, tiles: area(x, y, 6, 4, [T.FOREST, T.WATER, T.MOUNTAIN, T.GRASS][(i >> 2) % 4]!) }
      : i % 4 === 1 ? { by, delivered, order: { kind: 'move', from: { x, y }, to: { x: x + 9, y: y + 5 }, was: { x: x + 2, y: y + 9 } } }
        : { by, delivered, [i % 4 === 2 ? 'units' : 'goneUnits']: Array.from({ length: 4 }, (_, k) => man(kinds[(i + k) % 6]!, x + k * 1.3, y + (k % 2))) });
  }
  return out;
}
const reveal: RevealView = {
  terrain: truth, buildings: [...view.buildings.map((b) => ({ ...b, team: 0 as const })), ...enemyHome()], mines: [[82, 71], [63, 70], [27, 25], [45, 60]].map(([x, y]) => ({ x: x!, y: y!, gold: 900 })), lies: ['Testivalhe'], fakes: testLies(),
  units: [
    ...view.own.map((u) => ({ team: 0 as const, kind: u.kind, x: u.x, y: u.y })),
    ...view.enemies.map((u) => ({ team: 1 as const, kind: u.kind, x: u.x, y: u.y })),
    { team: 1, kind: 'commander', x: 18.5, y: 21.5 },
    ...Array.from({ length: 8 }, (_, i) => ({ team: 1 as const, kind: i % 3 ? 'swordsman' as const : 'archer' as const, x: 15 + i * 1.3, y: 24 + (i % 2) })),
  ],
};

async function main(): Promise<void> {
  if (q.has('icons')) {
    document.body.style.cssText = 'overflow:auto;height:auto;background:#3a2a1c';
    const t = performance.now();
    for (const f of ['brute', 'noble'] as const) {
      for (const k of Object.keys(VISION) as UnitKind[]) document.body.append(Object.assign(new Image(64, 64), { src: unitIcon(k, f), title: k }));
      for (const k of Object.keys(BUILDINGS) as BuildingKind[]) document.body.append(Object.assign(new Image(64, 64), { src: buildingIcon(k, f), title: k }));
      document.body.append(document.createElement('hr'));
    }
    for (const k of ['mana', 'mindControl', 'cloak', 'heal', 'fireball', 'quill', 'hammer'] as const) for (const px of [64, 32, 20]) document.body.append(Object.assign(new Image(px, px), { src: magicIcon(k), title: k }));
    win.iconMs = performance.now() - t; win.ready = true;
    return;
  }
  if (q.has('art')) {
    document.body.style.cssText = `overflow:auto;height:auto;background:${q.has('paper') ? '#e3cf9f' : '#b9c48a'}`;
    if (!q.get('art')) { // atlakset kokonaan ja niiden tekemiseen kulunut aika
      const t = performance.now(), art = await loadArt();
      await art.paintRest();
      win.artMs = performance.now() - t;
      for (const a of art.atlases) {
        const el = document.createElement('canvas');
        el.width = a.pixelWidth; el.height = a.pixelHeight;
        el.getContext('2d')!.drawImage(a.resource as CanvasImageSource, 0, 0);
        document.body.append(el);
      }
    } else for (const name of artNames().filter((n) => new RegExp(q.get('art')!).test(n))) { // ?art=worker näyttää vain nimetyt
      const el = paint(name, num('k', 1));
      el.title = name; document.body.append(el);
    }
    win.ready = true;
    return;
  }
  const host = document.getElementById('host')!;
  const renderer = await Renderer.create(host);
  renderer.reset();
  if (scene === 'reveal') renderer.showReveal(reveal);
  renderer.zoomAt(host.clientWidth / 2, host.clientHeight / 2, num('zoom', 32) / 32);
  renderer.centerOn({ x: num('x', 76), y: num('y', 76) });
  if (scene === 'reveal') { // &ground=ink|ghost, &lie=n (vain yksi) tai &all (koko kartta), &cover=pikseleitä
    if (q.get('ground') === 'ink') renderer.setLieGround('ink');
    if (q.has('lie') || q.has('all')) renderer.showLie(q.has('lie') ? num('lie', 0) : null, { left: num('cover', 0), top: 0, right: 0 });
  }

  const overlay: Overlay = { selected, dragBox: null, queued: [], hover: null, aim: (q.get('aim') as Overlay['aim']) ?? null, preview: null, flashes: [], selectedBuildings: [], placing: null };
  if (q.has('building')) overlay.selectedBuildings = [view.buildings[num('building', 0)].id];
  const place = q.get('place') as BuildingKind | null;
  if (place) {
    const [x, y] = (q.get('at') ?? '74,74').split(',').map(Number);
    const result = (q.get('result') ?? 'ok') as PlaceResult, n = q.has('drag') ? 9 : 1;
    // Vedetty muuri kääntyy kulmassa, ja yksi kohta on varattu.
    overlay.placing = { kind: place, tiles: Array.from({ length: n }, (_, i) => ({ at: { x: x + Math.min(i, 5), y: y + Math.max(0, i - 5) }, result: n > 1 && i === 3 ? 'blocked' : result })) };
  }
  const pre = q.get('preview') as 'move' | 'attack' | 'fight' | null;
  if (pre) overlay.preview = { kind: pre, path: PREVIEW };
  if (overlay.aim) overlay.hover = { x: num('x', 76), y: num('y', 76) - ATTACK_AREA_RADIUS / 2 };
  if (q.has('queue')) { // valittu ryhmä kulkee koko jonon läpi, lisäksi vahvistamaton ja toinen samaan kohtaan päättyvä jono
    const stops: RouteView['stops'] = [{ at: { x: 74, y: 70.5 }, kind: 'move' }, { at: { x: 68, y: 74 }, kind: 'attack' }, { at: { x: 73, y: 76 }, kind: 'build' }, { at: { x: 82.2, y: 73.4 }, kind: 'gather' }];
    route('move', true, [boss], [[boss.x, boss.y], ...stops.map((s): [number, number] => [s.at.x, s.at.y])]).stops = stops;
    selected.clear(); selected.add(boss.id);
    route('attack', false, [own('worker', 79, 85)], [[79, 85], [74, 84], [68, 74]]).stops = [{ at: { x: 74, y: 84 }, kind: 'assist' }, { at: { x: 68, y: 74 }, kind: 'attack' }];
  }
  if (q.has('stages')) { // saman jonon joukot eri vaiheissa: yksi numerosarja ja yksi viiva
    const A = { x: 73, y: 70 }, B = { x: 83, y: 84 }, C = { x: 73.4, y: 70.6 }, D = { x: 88, y: 77 };
    const go = (us: OwnView[], confirmed: boolean, stops: RouteView['stops']): void => {
      const c = { x: us.reduce((a, u) => a + u.x, 0) / us.length, y: us.reduce((a, u) => a + u.y, 0) / us.length };
      route('move', confirmed, us, [[c.x, c.y], ...stops.flatMap((s, i): [number, number][] => (s.kind === 'attack' && i ? [[79.4, 76.2], [s.at.x, s.at.y]] : [[s.at.x, s.at.y]]))]).stops = stops;
      for (const u of us) selected.add(u.id);
    };
    selected.clear();
    const near = (p: Vec, d: number): Vec => ({ x: p.x + d, y: p.y - d * 0.6 });
    const all4 = (d: number): RouteView['stops'] => [{ at: near(A, d), kind: 'move' }, { at: near(B, d), kind: 'move', fight: true }, { at: near(C, d), kind: 'attack' }, { at: near(D, d), kind: 'move' }];
    go([own('swordsman', 63, 78, { live: false, missing: true })], false, all4(0));
    go([own('swordsman', 72, 72.5)], true, all4(0.4));
    go([own('archer', 74.5, 71.2), own('swordsman', 75, 72)], true, all4(-0.4).slice(1));
    go([own('archer', 82, 82.4)], true, all4(0.3).slice(1));
    go([own('scout', 80.5, 73)], true, all4(0.2).slice(3));
  }
  if (q.has('shift')) {
    const last = q.has('queue') ? { x: 82.2, y: 73.4 } : { x: boss.x, y: boss.y };
    overlay.queued = [{ at: { x: 86, y: 78 }, kind: 'move' }, { at: { x: 84.5, y: 83 }, kind: 'attack' }, { at: { x: 76, y: 83.5 }, kind: 'build' }, { at: { x: 86.4, y: 74.6 }, kind: 'gather' }];
    selected.add(boss.id);
    overlay.preview = { kind: 'move', path: [last, ...overlay.queued.map((s) => s.at), ...(q.has('hover') ? [{ x: 81, y: 69 }] : [])] };
  }
  if (q.has('box')) overlay.dragBox = { x0: 300, y0: 250, x1: 640, y1: 480 };

  let drag: { x: number; y: number } | null = null;
  host.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY }; });
  window.addEventListener('mouseup', () => { drag = null; });
  window.addEventListener('mousemove', (e) => {
    overlay.hover = renderer.screenToTile(e.clientX, e.clientY);
    if (drag) { renderer.panBy(drag.x - e.clientX, drag.y - e.clientY); drag = { x: e.clientX, y: e.clientY }; }
  });
  host.addEventListener('wheel', (e) => { e.preventDefault(); renderer.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });

  const cpu: number[] = [], gap: number[] = [];
  let last = performance.now(), acc = 0, shown = 0;
  step();
  const loop = (now: number): void => {
    gap.push(now - last);
    acc += Math.min(0.25, (now - last) / 1000) * TPS;
    last = now;
    // Hidas kuva (ohjelmistopiirto) ottaa monta askelta kerralla: kaikkien askelten osumat ja jäänmurrot näytetään.
    const seen: HitView[] = [], broke: NonNullable<GameView['iceBreaks']> = [];
    while (acc >= 1) { if (!q.has('still')) { step(); seen.push(...view.hits); broke.push(...(view.iceBreaks ?? [])); } acc--; }
    if (seen.length) view.hits = seen;
    if (broke.length) view.iceBreaks = broke;
    if (q.has('flash')) overlay.flashes = (['move', 'attack', 'fight', 'gather', 'build'] as const).map((tone, i) => ({ at: { x: 70 + i * 3, y: 73 }, tone, born: now - 180 }));
    const t0 = performance.now();
    control?.(renderer, now / 1000);
    renderer.frame(view, acc, overlay);
    cpu.push(performance.now() - t0);
    shown++;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  Object.assign(win, {
    dev: { renderer, view, overlay, reveal, chart, step, fellTree, burning },
    stats: () => {
      const s = (a: number[]): object => { const b = a.slice(-200).sort((x, y) => x - y); return { p50: b[b.length >> 1], p95: b[Math.floor(b.length * 0.95)], max: b[b.length - 1] }; };
      return { frames: shown, cpu: s(cpu), gap: s(gap) };
    },
  });
  setTimeout(() => { win.ready = true; }, num('wait', 2800));
}
void main();
