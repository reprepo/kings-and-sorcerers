// BAR-tyylisten aluekäskyjen käyttöliittymälogiikka: kohteiden laskenta, vihjeet ja käskyjen luonti. Puhdas logiikka, ei DOMia.
import { getLang, tr } from '../i18n';
import { ATTACK_AREA_RADIUS, MAP_SIZE, T, idx, mapSizeOf, type GameView, type Vec } from '../sim/types';
import { footprintCenter, isDamaged, isDamagedMachine } from './economy';
import type { StepIntent } from './logic';

export type AreaAction = 'repair' | 'assist' | 'gatherWood' | 'gatherGold' | 'attack' | 'fight';

export const AREA_MIN_DRAG_RADIUS = 1.2;
export const AREA_MAX_DRAG_RADIUS = 48;

export function areaDefaultRadius(action: AreaAction): number {
  return action === 'attack' || action === 'fight' ? ATTACK_AREA_RADIUS : 5;
}

export function clampUiAreaRadius(r: number, mapSize = MAP_SIZE): number {
  const max = Math.min(AREA_MAX_DRAG_RADIUS, Math.max(8, Math.floor(mapSize / 2)));
  return Math.max(AREA_MIN_DRAG_RADIUS, Math.min(max, r));
}

export function areaIntentType(action: AreaAction): 'repair' | 'assist' | 'gather' | 'attack' | 'fight' {
  switch (action) {
    case 'repair': return 'repair';
    case 'assist': return 'assist';
    case 'gatherWood':
    case 'gatherGold': return 'gather';
    case 'attack': return 'attack';
    case 'fight': return 'fight';
  }
}

export function areaStepIntent(action: AreaAction, center: Vec, radius: number, groundTree = false): StepIntent {
  const at = { x: center.x, y: center.y };
  const areaRadius = Math.round(radius * 10) / 10;
  switch (action) {
    case 'repair': return { type: 'repair', at, areaRadius };
    case 'assist': return { type: 'assist', at, areaRadius };
    case 'gatherWood': return { type: 'gather', at, what: 'wood', areaRadius };
    case 'gatherGold': return { type: 'gather', at, what: 'gold', areaRadius };
    case 'attack': return { type: 'attack', at, areaRadius, ...(groundTree ? { ground: true } : {}) };
    case 'fight': return { type: 'fight', at, areaRadius };
  }
}

export interface AreaHighlight { at: Vec; r: number }

export interface AreaScan {
  highlights: AreaHighlight[];
  count: number;
  machines?: number;
  forestCount: number;
  enemyCount: number;
  enemyBldCount: number;
}

const rectDist = (p: Vec, b: { x: number; y: number; size: number }): number => {
  const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.size));
  const dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.size));
  return Math.hypot(dx, dy);
};

/** Skannaa pelaajan näkymästä ympyräalueen sisällä olevat kohteet korostusta ja vihjetekstiä varten. */
export function scanAreaTargets(view: GameView, action: AreaAction, center: Vec, radius: number): AreaScan {
  const highlights: AreaHighlight[] = [];
  let forestCount = 0;
  let enemyCount = 0;
  let enemyBldCount = 0;
  const r2 = radius * radius;

  if (action === 'repair') {
    for (const b of view.buildings) {
      if (b.progress < 1 || !isDamaged(b)) continue;
      if (rectDist(center, b) <= radius) {
        highlights.push({ at: footprintCenter(b), r: b.size * 0.62 });
      }
    }
    let machines = 0;
    for (const u of view.own) {
      if (u.thrall || !isDamagedMachine(u)) continue;
      const dx = u.x - center.x, dy = u.y - center.y;
      if (dx * dx + dy * dy <= r2) {
        machines++;
        highlights.push({ at: { x: u.x, y: u.y }, r: 0.7 });
      }
    }
    for (const a of view.allyUnits) {
      if (!isDamagedMachine(a)) continue;
      const dx = a.x - center.x, dy = a.y - center.y;
      if (dx * dx + dy * dy <= r2) {
        machines++;
        highlights.push({ at: { x: a.x, y: a.y }, r: 0.7 });
      }
    }
    return { highlights, count: highlights.length, machines, forestCount, enemyCount, enemyBldCount };
  }

  if (action === 'assist') {
    for (const b of view.buildings) {
      if (b.progress >= 1) continue;
      if (rectDist(center, b) <= radius) {
        highlights.push({ at: footprintCenter(b), r: b.size * 0.62 });
      }
    }
    return { highlights, count: highlights.length, forestCount, enemyCount, enemyBldCount };
  }

  if (action === 'gatherGold') {
    for (const m of view.mines) {
      if (m.gold <= 0) continue;
      const size = m.size ?? 2;
      if (rectDist(center, { x: m.x, y: m.y, size }) <= radius) {
        highlights.push({ at: { x: m.x + size / 2, y: m.y + size / 2 }, r: size * 0.62 });
      }
    }
    return { highlights, count: highlights.length, forestCount, enemyCount, enemyBldCount };
  }

  const countForest = (): number => {
    const terrain = view.chart.terrain, live = view.liveTerrain;
    const N = view.mapSize ?? (mapSizeOf(terrain) || MAP_SIZE);
    const x0 = Math.max(0, Math.floor(center.x - radius));
    const x1 = Math.min(N - 1, Math.floor(center.x + radius));
    const y0 = Math.max(0, Math.floor(center.y - radius));
    const y1 = Math.min(N - 1, Math.floor(center.y + radius));
    let n = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - center.x, dy = y + 0.5 - center.y;
        if (dx * dx + dy * dy > r2) continue;
        const i = idx(x, y, N);
        const t = live[i] !== T.UNKNOWN ? live[i] : terrain[i];
        if (t === T.FOREST) n++;
      }
    }
    return n;
  };

  if (action === 'gatherWood') {
    forestCount = countForest();
    return { highlights, count: forestCount, forestCount, enemyCount, enemyBldCount };
  }

  // attack & fight
  const seenUnits = new Set<number>();
  for (const e of view.enemies) {
    seenUnits.add(e.id);
    const dx = e.x - center.x, dy = e.y - center.y;
    if (dx * dx + dy * dy <= r2) {
      enemyCount++;
      highlights.push({ at: { x: e.x, y: e.y }, r: 0.65 });
    }
  }
  for (const m of view.chart.marks.values()) {
    if (seenUnits.has(m.id)) continue;
    const dx = m.x - center.x, dy = m.y - center.y;
    if (dx * dx + dy * dy <= r2) {
      enemyCount++;
      highlights.push({ at: { x: m.x, y: m.y }, r: 0.65 });
    }
  }
  if (action === 'attack') {
    const seenBlds = new Set<number>();
    for (const b of view.enemyBuildings) {
      seenBlds.add(b.id);
      if (rectDist(center, b) <= radius) {
        enemyBldCount++;
        highlights.push({ at: footprintCenter(b), r: b.size * 0.62 });
      }
    }
    for (const b of view.chart.buildings.values()) {
      if (seenBlds.has(b.id)) continue;
      if (rectDist(center, b) <= radius) {
        enemyBldCount++;
        highlights.push({ at: footprintCenter(b), r: b.size * 0.62 });
      }
    }
    if (enemyCount === 0 && enemyBldCount === 0) forestCount = countForest();
  }
  return { highlights, count: enemyCount + enemyBldCount, forestCount, enemyCount, enemyBldCount };
}

export function areaGuideText(action: AreaAction): { title: string; detail: string } {
  const detail = tr('Hold left mouse button and drag a circle. Shift queues orders.', 'Pidä hiiren vasen pohjassa ja vedä ympyrä. Shift lisää käskyn jonoon.');
  switch (action) {
    case 'repair': return { title: tr('Area repair: drag a circle over damaged buildings or machines', 'Aluekorjaus: vedä ympyrä vaurioituneiden rakennusten tai koneiden yli'), detail };
    case 'assist': return { title: tr('Area help build: drag a circle over construction sites', 'Aluerakennus: vedä ympyrä työmaiden yli'), detail };
    case 'gatherWood': return { title: tr('Area gather wood: drag a circle over trees to chop', 'Hae puuta alueelta: vedä ympyrä kaadettavien puiden yli'), detail };
    case 'gatherGold': return { title: tr('Area gather gold: drag a circle over gold mines', 'Hae kultaa alueelta: vedä ympyrä kultakaivosten yli'), detail };
    case 'attack': return { title: tr('Area attack: drag a circle over enemies or buildings', 'Aluehyökkäys: vedä ympyrä vihollisten tai rakennusten yli'), detail };
    case 'fight': return { title: tr('Area fight: drag a circle to sweep and engage enemies', 'Aluetaistelu: vedä ympyrä, jonka joukot puhdistavat vihollisista'), detail };
  }
}

export function areaCursorText(action: AreaAction, scan: AreaScan | null, radius: number, dragging: boolean, catapultTrees = false): string {
  const fi = getLang() === 'fi';
  if (!dragging || !scan) {
    const name: Record<AreaAction, string> = fi
      ? { repair: 'Aluekorjaus', assist: 'Aluerakennus', gatherWood: 'Hae puuta alueelta', gatherGold: 'Hae kultaa alueelta', attack: 'Aluehyökkäys', fight: 'Aluetaistelu' }
      : { repair: 'Area repair', assist: 'Area help build', gatherWood: 'Area gather wood', gatherGold: 'Area gather gold', attack: 'Area attack', fight: 'Area fight' };
    return fi ? `${name[action]}: vedä ympyrä hiirellä` : `${name[action]}: drag a circle`;
  }
  const r = Math.round(radius);
  const radText = fi ? `säde ${r}` : `radius ${r}`;
  switch (action) {
    case 'repair': {
      const machines = scan.machines ?? 0;
      const buildings = scan.count - machines;
      if (machines > 0 && buildings === 0) {
        return fi
          ? `Aluekorjaus: ${machines} ${machines === 1 ? 'kone' : 'konetta'} (${radText})`
          : `Area repair: ${machines} ${machines === 1 ? 'machine' : 'machines'} (${radText})`;
      }
      if (machines > 0 && buildings > 0) {
        return fi
          ? `Aluekorjaus: ${scan.count} kohdetta (${radText})`
          : `Area repair: ${scan.count} targets (${radText})`;
      }
      if (scan.count === 0) {
        return fi
          ? `Aluekorjaus: 0 kohdetta (${radText})`
          : `Area repair: 0 targets (${radText})`;
      }
      return fi
        ? `Aluekorjaus: ${buildings} ${buildings === 1 ? 'rakennus' : 'rakennusta'} (${radText})`
        : `Area repair: ${buildings} ${buildings === 1 ? 'building' : 'buildings'} (${radText})`;
    }
    case 'assist':
      return fi
        ? `Aluerakennus: ${scan.count} ${scan.count === 1 ? 'työmaa' : 'työmaata'} (${radText})`
        : `Area help build: ${scan.count} ${scan.count === 1 ? 'site' : 'sites'} (${radText})`;
    case 'gatherWood':
      return fi
        ? `Hae puuta alueelta: ${scan.forestCount} ${scan.forestCount === 1 ? 'puu' : 'puuta'} (${radText})`
        : `Area gather wood: ${scan.forestCount} ${scan.forestCount === 1 ? 'tree' : 'trees'} (${radText})`;
    case 'gatherGold':
      return fi
        ? `Hae kultaa alueelta: ${scan.count} ${scan.count === 1 ? 'kaivos' : 'kaivosta'} (${radText})`
        : `Area gather gold: ${scan.count} ${scan.count === 1 ? 'mine' : 'mines'} (${radText})`;
    case 'attack':
      if (catapultTrees && scan.count === 0 && scan.forestCount > 0) {
        return fi
          ? `Raivaa puut alueelta: ${scan.forestCount} ${scan.forestCount === 1 ? 'puu' : 'puuta'} (${radText})`
          : `Clear trees in area: ${scan.forestCount} ${scan.forestCount === 1 ? 'tree' : 'trees'} (${radText})`;
      }
      return fi
        ? `Aluehyökkäys: ${scan.count} ${scan.count === 1 ? 'kohde' : 'kohdetta'} (${radText})`
        : `Area attack: ${scan.count} ${scan.count === 1 ? 'target' : 'targets'} (${radText})`;
    case 'fight':
      return fi
        ? `Aluetaistelu: ${scan.enemyCount} ${scan.enemyCount === 1 ? 'vihollinen' : 'vihollista'} (${radText})`
        : `Area fight: ${scan.enemyCount} ${scan.enemyCount === 1 ? 'enemy' : 'enemies'} (${radText})`;
  }
}
