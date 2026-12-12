// Kaavamainen pelaaja tasapainotesteihin: käyttää vain julkista rajapintaa ja sitä, mitä näkymässä on.
// Ainoa oikopolku on, että se tietää oikean sillan paikan.
import { BUILDINGS } from '../src/sim/data';
import { createGame } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { MAP_SIZE, T, TPS, type BuildingKind, type GameView, type Vec } from '../src/sim/types';
import { gap } from './arena';

export interface Plan { gold: number; wood: number; army: number; barracks: number; soldiers: number; thinkEvery: number; attack: boolean }
export const SENSIBLE: Plan = { gold: 6, wood: 3, army: 20, barracks: 1, soldiers: 40, thinkEvery: 2 * TPS, attack: true };

export function playBot(seed: string, plan: Plan, maxMinutes: number): { result: GameView['result']; minutes: number; firstSoldier: number } {
  const g = createGame(seed), m = generateMap(seed), { base, own } = g.view(), king = own[0].id;
  const mine = { x: m.mines[0].x + 1, y: m.mines[0].y + 1 };
  const spot = (kind: BuildingKind, near: Vec, bad: (c: Vec) => number): Vec | null => {
    const half = BUILDINGS[kind].size / 2;
    let best: Vec | null = null, cost = Infinity;
    for (let y = Math.floor(near.y) - 14; y <= near.y + 14; y++) for (let x = Math.floor(near.x) - 14; x <= near.x + 14; x++) {
      const c = { x: x + half, y: y + half }, q = gap(c, near) + bad(c);
      if (q < cost && g.canPlace(kind, { x, y }) === 'ok') { best = { x, y }; cost = q; }
    }
    return best;
  };
  const home = spot('main', base, (c) => 3 * Math.abs(gap(c, mine) - 5.5))!;
  const mid = { x: home.x + 1.5, y: home.y + 1.5 };
  g.command({ unitIds: [king], kind: 'build', building: 'main', points: [home], strength: 1 });
  const asked = new Set<string>();
  let firstSoldier = 0, ordered: { kind: BuildingKind; at: number } | null = null;

  while (!g.view().result && g.view().tick < maxMinutes * 60 * TPS) {
    g.step();
    if (g.view().tick % plan.thinkEvery !== 0) continue;
    const v = g.view(), r = v.resources;
    const main = v.buildings.find((b) => b.kind === 'main' && b.progress === 1);
    if (!main) continue;
    const workers = v.own.filter((u) => u.kind === 'worker'), gold = workers.filter((u) => u.job === 'gold'), wood = workers.filter((u) => u.job === 'wood');
    const troops = v.own.filter((u) => u.kind === 'swordsman' || u.kind === 'archer'), here = troops.filter((u) => u.live && gap(u, mid) < 22);
    if (troops.length > 0) firstSoldier ||= v.tick / TPS;

    // Talous
    if (workers.length < plan.gold + plan.wood && main.queue.length === 0) g.train(main.id, 'worker');
    if (gold.length > 0 && wood.length < Math.round((workers.length * plan.wood) / (plan.gold + plan.wood))) {
      let tree = mid, best = Infinity;
      v.chart.terrain.forEach((t, i) => {
        const p = { x: (i % MAP_SIZE) + 0.5, y: Math.floor(i / MAP_SIZE) + 0.5 };
        if (t === T.FOREST && gap(p, mid) < best) { tree = p; best = gap(p, mid); }
      });
      g.command({ unitIds: [gold[0].id], kind: 'gather', points: [tree], strength: 1 });
    }
    const barracks = v.buildings.filter((b) => b.kind === 'barracks'), site = v.buildings.find((b) => b.progress < 1);
    if (ordered && (site || v.tick - ordered.at > 20 * TPS)) ordered = null;
    const want: BuildingKind | null = barracks.length === 0 ? 'barracks' : r.foodCap - r.foodUsed <= 2 + barracks.length * 2 ? 'farm' : barracks.length < plan.barracks ? 'barracks' : null;
    if (want && !site && !ordered && gold.length > 1 && r.gold >= BUILDINGS[want].cost.gold && r.wood >= BUILDINGS[want].cost.wood) {
      const k = want === 'farm' ? -0.12 : 0.12;
      const at = spot(want, { x: mid.x + (m.enemyBase.x - mid.x) * k, y: mid.y + (m.enemyBase.y - mid.y) * k }, (c) => (gap(c, mine) + gap(c, mid) < gap(mine, mid) + 4 ? 20 : 0) + (gap(c, mid) < 5.5 ? 8 : 0));
      if (at) { ordered = { kind: want, at: v.tick }; g.command({ unitIds: [gold[0].id], kind: 'build', building: want, points: [at], strength: 1 }); }
    }

    // Armeija
    if (here.length < plan.soldiers) for (const b of barracks) if (b.queue.length === 0) {
      if (troops.filter((u) => u.kind === 'archer').length * 2 >= troops.length || r.wood < 90 || g.train(b.id, 'archer') !== 'ok') g.train(b.id, 'swordsman');
    }
    const foe = v.enemies.find((e) => gap(e, mid) < 18), k = v.own.find((u) => u.id === king)!;
    if (foe) {
      g.command({ unitIds: here.filter((u) => u.state !== 'fighting').map((u) => u.id), kind: 'attack', points: [foe], strength: 1, returnHome: true });
      if (k.hp > 250 && here.length < 5) g.command({ unitIds: [king], kind: 'attack', points: [foe], strength: 1 });
      else if (gap(foe, k) < 9) g.command({ unitIds: [king], kind: 'move', points: [{ x: k.x + (k.x - foe.x), y: k.y + (k.y - foe.y) }], strength: 2 });
      continue;
    }
    const ready = here.filter((u) => u.state === 'idle');
    if (plan.attack && ready.length >= plan.army) {
      const bridge = m.sites.find((s) => s.real)!;
      g.command({ unitIds: ready.map((u) => u.id), kind: 'attack', points: [bridge.near, bridge.far, m.enemyBase], strength: 1, returnHome: false });
    }
    // Kauan kuulumattomista kysytään kerran.
    const silent = troops.filter((u) => !u.live && !u.awaiting && v.tick - u.seenAt > 90 * TPS && !asked.has(`${u.id}/${u.seenAt}`));
    for (const u of silent) asked.add(`${u.id}/${u.seenAt}`);
    if (silent.length > 0) g.command({ unitIds: silent.map((u) => u.id), kind: 'none', points: [], strength: 1, returnHome: true });
  }
  return { result: g.view().result, minutes: g.view().tick / TPS / 60, firstSoldier };
}
