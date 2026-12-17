// Saariston piirron testisivu: oikea saaristo seedistä, koko kartta tunnettuna joko musteena tai väreinä.
// Osoitteen valinnat: ?size=large|huge|massive &seed= &season=summer|autumn|winter|spring &night (yö) &ink (vain mustekartta)
// &x=&y=&zoom= (pikseleitä ruutua kohti; oletus koko kartta) &classic (Klassinen kartta vertailuun) &half (vain puolet kartasta tunnettuna)
// &minimap: pikkukartta oikeassa yläkulmassa (värinäkymässä koko kartta elävänä)
// Hiiri: raahaus siirtää, rulla zoomaa. window.stats() kertoo piirron keston ja kuvien välit.
import { Renderer, type Overlay } from '../src/render/renderer';
import { buildView } from '../src/sim/view';
import { createScenario } from '../src/sim/scenario';
import { MAP_SIZES, T, TPS, type MapSizeKey, type Season } from '../src/sim/types';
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
const view = buildView(w, me.belief!);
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
renderer.setCamera(num('x', N / 2), num('y', N / 2), num('zoom', 1));
const overlay: Overlay = { selected: new Set(), dragBox: null, queued: [], hover: null, aim: null, preview: null, flashes: [], selectedBuilding: null, placing: null };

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
