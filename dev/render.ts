// Piirron testisivu: käsin tehty GameView, jossa on kaikki tapaukset.
// Osoitteen valinnat: ?scene=play|lie|stress|reveal  &x=&y=&zoom=  &art (kaikki kuvat)  &aim=move|attack|fight  &preview=move|attack|fight (&lieway)
// &all (kaukaisetkin valittuina)  &nosel  &boss (komentaja kävelee)  &still (ei liikettä)
// Hiiri: raahaus siirtää, rulla zoomaa.
import { loadArt } from '../src/render/art';
import { Renderer, type Overlay } from '../src/render/renderer';
import {
  ATTACK_AREA_RADIUS, MAP_SIZE, MARK_FADE_TICKS, T, TPS,
  type EnemyView, type GameView, type HitView, type Mark, type OwnView, type RevealView, type RouteView, type UnitKind, type Vec,
} from '../src/sim/types';
import { ROWS } from './render-map';

const N = MAP_SIZE, q = new URLSearchParams(location.search), scene = q.get('scene') ?? 'play';
const win = window as never as Record<string, unknown>;
const truth = Uint8Array.from(ROWS.join(''), (c) => '.t^~=hK'.indexOf(c));
const VISION: Record<UnitKind, number> = { commander: 9, swordsman: 7, archer: 8, scout: 9, messenger: 7 };

const view: GameView = {
  tick: 4 * MARK_FADE_TICKS, result: null, base: { x: 78.5, y: 79.5 }, commander: { x: 78.5, y: 76.5 },
  chart: { terrain: new Uint8Array(N * N).fill(T.UNKNOWN), seenAt: new Int32Array(N * N).fill(-1), marks: new Map() },
  chartVersion: 1, lights: [], liveTerrain: new Uint8Array(N * N).fill(T.UNKNOWN), liveTerrainVersion: 1,
  own: [], enemies: [], pending: [], routes: [], log: [], hits: [],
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
const fakeMarks: Vec[] = [];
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
    id: id++, kind, x, y, px: x, py: y, hp: maxHp, maxHp, state: 'idle', stance: 'whenAttacked', fight: false,
    live: true, seenAt: view.tick, missing: false, awaiting: false, ...o,
  };
  view.own.push(u);
  return u;
};
const foe = (kind: UnitKind, x: number, y: number, hp = 1): EnemyView => {
  const u: EnemyView = { id: id++, kind, x, y, px: x, py: y, hp: 120 * hp, maxHp: 120, state: 'fighting' };
  view.enemies.push(u);
  return u;
};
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
  const r: RouteView = { kind, confirmed, unitIds: units.map((u) => u.id), path: path.map(([x, y]) => ({ x, y })) };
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
  squadRoute.path = [at, ...WALK.slice(i + 1)];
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
  view.lights.splice(view.tick % (view.lights.length + 1), 0, { x: view.base.x, y: view.base.y, px: view.base.x, py: view.base.y, r: 9 });
  view.commander = { x: boss.x, y: boss.y };
  let grew = false;
  for (const l of view.lights) {
    for (let y = Math.max(0, Math.floor(l.y - l.r)); y <= Math.min(N - 1, l.y + l.r); y++) for (let x = Math.max(0, Math.floor(l.x - l.r)); x <= Math.min(N - 1, l.x + l.r); x++) {
      const i = y * N + x;
      if (view.liveTerrain[i] !== truth[i] && Math.hypot(x + 0.5 - l.x, y + 0.5 - l.y) <= l.r) { view.liveTerrain[i] = truth[i]; grew = true; }
    }
  }
  if (grew) view.liveTerrainVersion++;
  const hits: HitView[] = [];
  if (view.tick % 26 === 0) hits.push({ kind: 'melee', from: fighters[0], to: foes[0] }, { kind: 'melee', from: foes[1], to: fighters[1] });
  if (view.tick % 26 === 13) hits.push({ kind: 'melee', from: fighters[1], to: foes[1] }, { kind: 'melee', from: foes[0], to: fighters[0] });
  if (view.tick % 30 === 5) hits.push({ kind: 'arrow', from: shooter, to: foes[0] });
  if (view.tick % 30 === 20) hits.push({ kind: 'arrow', from: foes[2], to: fighters[0] });
  view.hits = hits;
}

// Esikatselu valitusta joukosta valesillan (?lieway) tai oikean sillan yli.
const PREVIEW: Vec[] = (q.has('lieway') ? [[75, 78], [74, 62], [77, 45], [71.5, 30.8], [63.5, 25.8], [61, 31]] : [[75, 78], [70, 73.5], [69, 63.5], [61, 66], [53, 58], [47, 49.5], [38, 49.5], [34, 45]]).map(([x, y]) => ({ x, y }));

const reveal: RevealView = {
  terrain: truth, fakeBridgeTiles: fakeBridge, fakeMarks, lies: ['Testivalhe'],
  units: [
    ...view.own.map((u) => ({ team: 0 as const, kind: u.kind, x: u.x, y: u.y })),
    ...view.enemies.map((u) => ({ team: 1 as const, kind: u.kind, x: u.x, y: u.y })),
    { team: 1, kind: 'commander', x: 18.5, y: 21.5 },
    ...Array.from({ length: 8 }, (_, i) => ({ team: 1 as const, kind: i % 3 ? 'swordsman' as const : 'archer' as const, x: 15 + i * 1.3, y: 24 + (i % 2) })),
  ],
};

async function main(): Promise<void> {
  if (q.has('art')) {
    const el = (await loadArt()).atlas.resource as HTMLCanvasElement;
    document.body.style.cssText = 'overflow:auto;background:#b9c48a';
    document.body.append(el);
    win.ready = true;
    return;
  }
  const host = document.getElementById('host')!;
  const renderer = await Renderer.create(host);
  renderer.reset();
  if (scene === 'reveal') renderer.showReveal(reveal);
  const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d);
  renderer.zoomAt(host.clientWidth / 2, host.clientHeight / 2, num('zoom', 32) / 32);
  renderer.centerOn({ x: num('x', 76), y: num('y', 76) });

  const overlay: Overlay = { selected, dragBox: null, draftPoints: [], hover: null, aim: (q.get('aim') as Overlay['aim']) ?? null, preview: null, flashes: [] };
  const pre = q.get('preview') as 'move' | 'attack' | 'fight' | null;
  if (pre) overlay.preview = { kind: pre, path: PREVIEW };
  if (overlay.aim) overlay.hover = { x: num('x', 76), y: num('y', 76) - ATTACK_AREA_RADIUS / 2 };
  if (q.has('draft')) overlay.draftPoints = [{ x: 70, y: 74 }, { x: 72, y: 70 }, { x: 77, y: 69 }];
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
    while (acc >= 1) { if (!q.has('still')) step(); acc--; }
    if (q.has('flash')) overlay.flashes = (['move', 'attack', 'fight'] as const).map((tone, i) => ({ at: { x: 72 + i * 3, y: 73 }, tone, born: now - 180 }));
    const t0 = performance.now();
    renderer.frame(view, acc, overlay);
    cpu.push(performance.now() - t0);
    shown++;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  Object.assign(win, {
    dev: { renderer, view, overlay, reveal, chart, step },
    stats: () => {
      const s = (a: number[]): object => { const b = a.slice(-200).sort((x, y) => x - y); return { p50: b[b.length >> 1], p95: b[Math.floor(b.length * 0.95)], max: b[b.length - 1] }; };
      return { frames: shown, cpu: s(cpu), gap: s(gap) };
    },
  });
  setTimeout(() => { win.ready = true; }, num('wait', 2800));
}
void main();
