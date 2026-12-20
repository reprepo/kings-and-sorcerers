// Testisivun näkymät vaiheelle 3: huijausvaiheen joukot ja tilat, toisen piirroksen muokkaus ja lähetin käsky.
import type { Renderer } from '../src/render/renderer';
import type { SketchHover } from '../src/render/sketch';
import { BUILDINGS } from '../src/sim/data';
import { MAP_SIZE, MARK_FADE_TICKS, T, TPS, type BuildingKind, type Chart, type HitView, type UnitKind, type Vec } from '../src/sim/types';
import type { Extra, Kit } from './render-2b';

const N = MAP_SIZE;
export const MAGIC_SCENES = ['magic', 'sketch', 'letter'];
interface MagicExtra extends Extra { control: ((r: Renderer, t: number) => void) | null }

export function magicScene(scene: string, k: Kit): MagicExtra {
  const { view, truth, own, foe, build, boss, q } = k;
  const grass = (x0: number, y0: number, x1: number, y1: number): void => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { truth[y * N + x] = T.GRASS; view.chart.terrain[y * N + x] = T.GRASS; }
  };
  const put = (u: { x: number; y: number; px: number; py: number }, x: number, y: number): void => { u.x = u.px = x; u.y = u.py = y; };
  if (scene === 'magic') return magic();
  return scene === 'sketch' ? sketch() : letter();

  function magic(): MagicExtra {
    grass(50, 56, 96, 92);
    const { tick } = view, thrall = (seconds: number): { until: number; edit: null } => ({ until: tick + seconds * TPS, edit: null });
    put(boss, 70, 64.5);
    const caster = own('sorcerer', 57, 64.5, { mana: 80 });
    own('decoy', 62.2, 64.5, { looks: 'swordsman' }); own('decoy', 64.8, 64.5, { looks: 'cavalry', hp: 60 });
    own('decoy', 67.4, 64.5, { looks: view.faction === 'brute' ? 'giant' : 'spearman' }); own('spy', 72.6, 64.5); own('messenger', 75, 64.5); own('scout', 77.6, 64.5); own('swordsman', 80, 64.5);
    (['sorcerer', 'decoy', 'swordsman', 'commander', 'spy', 'messenger', 'scout', 'archer'] as const).forEach((kind, i) => foe(kind, 57 + i * 2.6, 68, i % 3 ? 1 : 0.6));
    // Näkymättömyys: tavallinen ja näkymätön
    (['swordsman', 'cavalry', 'sorcerer', 'worker'] as const).forEach((kind, i) => ([null, 'cloak'] as const).forEach((hidden, j) => own(kind, 57 + i * 7 + j * 2.1, 71.8, { hidden })));
    // Hallitut viholliset
    own('scout', 57, 75.6, { thrall: thrall(58) }); own('messenger', 59.8, 75.6, { thrall: thrall(30) }); own('swordsman', 62.4, 75.6, { thrall: thrall(20) });
    own('cavalry', 65.4, 75.6, { thrall: thrall(12), hp: 60 }); own(view.faction === 'brute' ? 'mole' : 'giant', 69, 75.6, { thrall: thrall(4) }); own('archer', 72.6, 75.6, { thrall: thrall(18), hidden: 'cloak' });
    // Korjaaminen
    build('farm', 77, 74, 1, 0.55, 2);
    own('worker', 76.5, 75.4, { job: 'repair' }); own('worker', 79.5, 75.3, { job: 'repair' }); own('worker', 78.4, 76.6, { job: 'repair', thrall: thrall(22) });
    // Mana fountain: koulutus käynnissä, vaurioita ja työmaat
    build('manaFountain', 84, 63).queue.push({ kind: 'sorcerer', progress: 0.5 }); build('manaFountain', 88, 63, 1, 0.4); build('manaFountain', 92, 63, 0.8, undefined, 1);
    build('manaFountain', 84, 67, 0.4, undefined, 1); build('manaFountain', 88, 67, 0.1); const size = BUILDINGS.manaFountain.size;
    const enemy = (x: number, y: number, live: boolean, hp: number, progress = 1): void => {
      const id = k.nextId(), kind = 'manaFountain' as const;
      if (live) view.enemyBuildings.push({ id, kind, x, y, size, hp: 500 * hp, maxHp: 500, progress });
      view.chart.buildings.set(id, { id, kind, x, y, size, tick });
    };
    enemy(84, 71, true, 1); enemy(88, 71, true, 0.6); enemy(84, 86, false, 1);
    (['sorcerer', 'decoy', 'commander', 'spy', 'messenger'] as const).forEach((kind, i) => {
      if (kind !== 'commander') own(kind, 57 + i * 2.6, 86.4, { live: false, seenAt: tick - (i % 3) * 0.3 * MARK_FADE_TICKS });
      k.mark(kind, 57 + i * 2.6, 89.4, (i % 3) * 0.3);
    });
    own('swordsman', 74, 86.4, { live: false }); own('swordsman', 76, 86.4, { live: false, hidden: 'cloak' });
    const targets: Vec[] = [{ x: 62.2, y: 68 }, { x: 59.6, y: 68 }, { x: 59.1, y: 71.8 }];
    return {
      after: () => undefined,
      hits: (now): HitView[] => (now % 14 === 0 ? [{ kind: ((now / 14) % 3 | 0) === 2 ? 'heal' : 'magic', from: caster, to: targets[(now / 14) % 3 | 0], splash: 0 }]
        : now % 14 === 7 ? [{ kind: 'bolt', from: caster, to: targets[0], splash: 0 }] : []),
      control: (r) => r.aimSpell(q.has('aimspell') ? { from: caster, range: 6, target: q.get('aimspell') === 'bad' ? { x: 67.4, y: 68 } : { x: 64.8, y: 68 }, ok: q.get('aimspell') !== 'bad' } : null),
    };
  }

  /** Vihollisen scoutin piirros pelaajan tukikohdasta. */
  function sketch(): MagicExtra {
    const chart: Chart = { terrain: new Uint8Array(N * N).fill(T.UNKNOWN), seenAt: new Int32Array(N * N).fill(-1), marks: new Map(), buildings: new Map(), mines: [], seaMines: new Map() };
    for (let i = 0; i < N * N; i++) { const x = i % N, y = (i / N) | 0; if (Math.hypot(x - 76, y - 74) < 15 || Math.hypot(x - 64, y - 62) < 9) chart.terrain[i] = truth[i]; }
    const add = (kind: UnitKind, x: number, y: number, age = 0): void => { const id = k.nextId(); chart.marks.set(id, { id, kind, x, y, tick: view.tick - age * MARK_FADE_TICKS }); };
    const house = (kind: BuildingKind, x: number, y: number): void => { const id = k.nextId(); chart.buildings.set(id, { id, kind, x, y, size: BUILDINGS[kind].size, tick: view.tick }); };
    house('main', 77, 78); house('barracks', 71, 73); house('farm', 82, 80); house('manaFountain', 73, 79); house('archerTower', 68, 78); for (let x = 70; x < 73; x++) house('wall', x, 78);
    for (let i = 0; i < 6; i++) add(i % 3 ? 'swordsman' : 'archer', 76 + (i % 3) * 1.3, 73 + (i > 2 ? 1.2 : 0), i * 0.1);
    add('commander', 80, 76); add('sorcerer', 75, 81.5); add('decoy', 82, 74);
    const values: Record<string, number> = { forest: T.FOREST, mountain: T.MOUNTAIN, water: T.WATER, bridge: T.BRIDGE, grass: T.GRASS, erase: T.UNKNOWN }, what = q.get('hover') ?? 'mark';
    const hover: SketchHover | null = what in values ? { tile: 76 * N + 72, value: values[what] } : what === 'mark' ? { mark: 'cavalry', x: 85, y: 74 } : what === 'building' ? { building: 'farm', x: 84, y: 73 } : null;
    let step = 0, last = 0;
    Object.assign(window, { sketchChart: chart });
    return {
      after: null, hits: null,
      control: (r, t) => {
        if (q.has('edit') && t - last > 0.25 && step < 60) { // maalaa järveä, metsää ja vuorta ruutu kerrallaan
          const x = 78 + (step % 10), y = 67 + ((step / 10) | 0);
          chart.terrain[y * N + x] = [T.WATER, T.WATER, T.WATER, T.FOREST, T.MOUNTAIN, T.UNKNOWN][(step / 10) | 0];
          if (step % 9 === 0) add('spearman', 66 + step / 9, 84);
          step++; last = t;
        }
        r.showSketch(q.has('off') && t % 6 > 3 ? null : chart, hover);
      },
    };
  }

  function letter(): MagicExtra {
    grass(60, 66, 92, 88);
    const kind = (q.get('kind') ?? 'move') as 'move' | 'attack' | 'stop', from = { x: 66, y: 81 };
    put(boss, 72, 79); own('sorcerer', 70.4, 80.4, { mana: 60 }); own('swordsman', 73.6, 80); own('archer', 75, 79.6);
    own('messenger', 70, 78.4, { thrall: { until: view.tick + 45 * TPS, edit: { what: 'order' } } });
    return {
      after: null, hits: null,
      control: (r, t) => r.showLetter({ from, kind, dragging: q.has('drag'), to: kind === 'stop' ? null : q.has('drag') ? { x: 80 + Math.cos(t) * 5, y: 73 + Math.sin(t) * 4 } : { x: 83, y: 71 } }),
    };
  }
}
