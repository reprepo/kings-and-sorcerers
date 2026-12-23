// Saariston piirron testisivu: oikea saaristo seedistä, koko kartta tunnettuna joko musteena tai väreinä.
// Osoitteen valinnat: ?size=large|huge|massive &seed= &season=summer|autumn|winter|spring &night (yö) &ink (vain mustekartta)
// &x=&y=&zoom= (pikseleitä ruutua kohti; oletus koko kartta) &classic (Manner vertailuun) &half (vain puolet kartasta tunnettuna)
// &wading: kahlaavia joukkoja kotirannassa ja samat joukot maalla
// &minimap: pikkukartta oikeassa yläkulmassa (värinäkymässä koko kartta elävänä)
// Hiiri: raahaus siirtää, rulla zoomaa. window.stats() kertoo piirron keston ja kuvien välit.
import { Renderer, type Overlay } from '../src/render/renderer';
import { addGhost } from '../src/sim/belief';
import { shallow, slotsAround } from '../src/sim/path';
import { buildView } from '../src/sim/view';
import { addUnit } from '../src/sim/world';
import { createScenario } from '../src/sim/scenario';
import { MAP_SIZES, T, TPS, type MapSizeKey, type Season, type UnitKind, type Vec } from '../src/sim/types';
import { Minimap } from '../src/ui/minimap';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d);
const win = window as never as Record<string, unknown>;
const season = (q.get('season') ?? 'summer') as Season;
const size = MAP_SIZES[(q.get('size') ?? 'large') as MapSizeKey];

const s = createScenario({
  seed: q.get('seed') ?? 'saaristo', mapSize: size, ...(q.has('classic') ? {} : { mapKind: 'archipelago' as const }),
  forgedStart: false, seasons: true, dayNight: true, startSeason: season, startNight: q.has('night'),
  players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }],
});
const w = s.world, me = w.players[0]!, N = w.mapSize;
let shore: { x: number; y: number } | null = null;
if (q.has('wading')) { // kahlaavat joukot kotirannassa, sama joukko maalla vieressä ja kuljetuslaiva edustalla
  const near = (t: number): number => Math.hypot((t % N) + 0.5 - me.base.x, Math.floor(t / N) + 0.5 - me.base.y);
  const wet = [...w.ground[0]!.keys()].filter((t) => shallow(w.ground[0]!, t, N)).sort((a, b) => near(a) - near(b)), used: Vec[] = [];
  const put = (kind: UnitKind, x: number, y: number): void => addGhost(me.belief!, addUnit(w, 0, kind, { x, y }, w.ground[0]!.slice()), true, w.tick);
  for (const kind of ['swordsman', 'spearman', 'cavalry', 'giant', 'shieldBearer', 'commander', 'mole', 'worker'] as UnitKind[]) {
    const t = wet.find((i) => used.every((o) => Math.hypot((i % N) + 0.5 - o.x, Math.floor(i / N) + 0.5 - o.y) >= 1.8));
    if (t === undefined) break;
    const at = { x: (t % N) + 0.5, y: Math.floor(t / N) + 0.5 }, dry = slotsAround(w.ground[0]!, at, 1)[0]!;
    used.push(at); put(kind, at.x, at.y); put(kind, dry.x, dry.y);
  }
  shore = used[0]!;
  const sea = slotsAround(w.ground[0]!, shore, 12, undefined, false, 'sail').at(-1)!;
  put('transportShip', sea.x, sea.y);
}
const view = buildView(w, me.belief!);
if (shore) for (const u of view.own) u.live = true;
// Koko totuus pelaajan kartaksi. &half: vain vasen puoli, jotta tuntemattoman rajan näkee.
const truth = w.ground[0]!.slice();
if (q.has('half')) for (let i = 0; i < truth.length; i++) if (i % N > N / 2) truth[i] = T.UNKNOWN;
view.chart = { ...view.chart, terrain: truth };
view.chartVersion++;
if (!q.has('ink')) { view.liveTerrain = truth; view.liveTerrainVersion++; }
view.lights = [];
if (!q.has('ink')) view.omniscient = true; // pikkukartta näyttää koko elävän kartan

const host = document.getElementById('host')!;
const renderer = await Renderer.create(host);
renderer.reset(N);
if (!q.has('ink')) renderer.setFullLight(true);
renderer.setCamera(num('x', shore?.x ?? N / 2), num('y', shore?.y ?? N / 2), num('zoom', shore ? 48 : 1));
const overlay: Overlay = { selected: new Set(), dragBox: null, queued: [], hover: null, aim: null, preview: null, flashes: [], selectedBuildings: [], placing: null };

let drag: { x: number; y: number } | null = null;
host.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY }; });
window.addEventListener('mouseup', () => { drag = null; });
window.addEventListener('mousemove', (e) => { if (drag) { renderer.panBy(drag.x - e.clientX, drag.y - e.clientY); drag = { x: e.clientX, y: e.clientY }; } });
host.addEventListener('wheel', (e) => { e.preventDefault(); renderer.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });

const minimap = q.has('minimap') ? new Minimap({ centerOn: (at) => renderer.centerOn(at), rightClick: () => { /* ei käskyjä */ } }) : null;
if (minimap) {
  minimap.el.setAttribute('style', 'position: absolute; right: 12px; top: 12px; width: 260px; height: 260px; padding: 6px; background: #e9dcb6;');
  minimap.el.firstElementChild!.setAttribute('style', 'width: 260px; height: 260px; display: block;');
  document.body.append(minimap.el);
}

const cpu: number[] = [], gap: number[] = [];
let last = performance.now(), acc = 0;
const loop = (now: number): void => {
  gap.push(now - last);
  acc = (acc + Math.min(0.25, (now - last) / 1000) * TPS) % 1;
  last = now;
  const t0 = performance.now();
  renderer.frame(view, acc, overlay);
  minimap?.update(view, renderer.camera(), overlay.selected);
  cpu.push(performance.now() - t0);
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
Object.assign(win, {
  dev: { renderer, view, world: w },
  ready: true,
  stats: () => {
    const st = (a: number[]): object => { const b = a.slice(-200).sort((x, y) => x - y); return { p50: b[b.length >> 1], p95: b[Math.floor(b.length * 0.95)], max: b[b.length - 1] }; };
    return { cpu: st(cpu), gap: st(gap) };
  },
});
