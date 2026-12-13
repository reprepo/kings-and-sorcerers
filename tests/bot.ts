// Kaavamainen pelaaja tasapainotesteihin: käyttää vain julkista rajapintaa ja sitä, mitä näkymässä on.
// Ainoa oikopolku on, että se tietää oikean sillan paikan.
import { expect } from 'vitest';
import { BUILDINGS, MAIN_UPGRADES, isMain } from '../src/sim/data';
import { createGame } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { MAP_SIZE, T, TPS, type BuildingKind, type Faction, type Game, type GameView, type MatchHandle, type OwnView, type PlayerId, type TrainableKind, type UnitKind, type Vec } from '../src/sim/types';
import { gap } from './arena';

export interface Plan {
  faction: Faction;
  gold: number; wood: number;                 // työläisiä kullassa ja puussa
  mix: Partial<Record<TrainableKind, number>>; // armeijan osuudet
  army: number;      // näin monen ruoan arvoinen armeija lähtee hyökkäykseen
  barracks: number; soldiers: number; thinkEvery: number; attack: boolean;
  smith: boolean;    // blacksmith ja kehitykset
  towers: number;    // archer towereita tukikohtaan
  workshop: boolean;
}
export const SENSIBLE: Plan = {
  faction: 'brute', gold: 7, wood: 4, mix: { swordsman: 3, archer: 3, spearman: 1, cavalry: 1 }, army: 44, barracks: 2, soldiers: 90, thinkEvery: 2 * TPS, attack: true,
  smith: true, towers: 1, workshop: false,
};
export interface Stats { firstSoldier: number; attacks: number }
export interface Outcome extends Stats { result: GameView['result']; minutes: number }

const FOOD: Partial<Record<UnitKind, number>> = { swordsman: 2, spearman: 1, archer: 2, cavalry: 3, catapult: 4, giant: 6, flyingWagon: 8, mole: 5 };
const foodOf = (us: OwnView[]): number => us.reduce((s, u) => s + (FOOD[u.kind] ?? 0), 0);

interface Bot { stats: Stats; think(): void }

/** Pelaa yhtä paikkaa. side = kummalla puolella karttaa se on. Ensimmäinen käsky lähtee heti, loput think-kutsuista. */
function createBot(g: Game, seed: string, side: 0 | 1, plan: Plan): Bot {
  const m = generateMap(seed), { base, own } = g.view(), king = own[0].id;
  const foeBase = side === 0 ? m.enemyBase : m.playerBase;
  const failed = new Set<string>(); // paikat, joihin rakentaja ei päässyt: niitä ei yritetä uudestaan
  const mine = { x: m.mines[side].x + 1, y: m.mines[side].y + 1 };
  const spot = (kind: BuildingKind, near: Vec, bad: (c: Vec) => number): Vec | null => {
    const half = BUILDINGS[kind].size / 2;
    let best: Vec | null = null, cost = Infinity;
    for (let y = Math.floor(near.y) - 14; y <= near.y + 14; y++) for (let x = Math.floor(near.x) - 14; x <= near.x + 14; x++) {
      const c = { x: x + half, y: y + half }, q = gap(c, near) + bad(c);
      if (q < cost && !failed.has(`${x}/${y}`) && g.canPlace(kind, { x, y }) === 'ok') { best = { x, y }; cost = q; }
    }
    return best;
  };
  const home = spot('main', base, (c) => 3 * Math.abs(gap(c, mine) - 5.5))!;
  const mid = { x: home.x + 1.5, y: home.y + 1.5 };
  const towards = (k: number): Vec => ({ x: mid.x + (foeBase.x - mid.x) * k, y: mid.y + (foeBase.y - mid.y) * k });
  g.command({ unitIds: [king], kind: 'build', building: 'main', points: [home], strength: 1 });
  const asked = new Set<string>();
  const stats: Stats = { firstSoldier: 0, attacks: 0 };
  let ordered: { kind: BuildingKind; at: number; spot: Vec } | null = null;

  const think = (): void => {
    if (g.view().tick % plan.thinkEvery !== 0 || g.view().result) return;
    const v = g.view(), r = v.resources;
    const main = v.buildings.find((b) => isMain(b.kind) && b.progress === 1);
    if (!main) return;
    const workers = v.own.filter((u) => u.kind === 'worker'), gold = workers.filter((u) => u.job === 'gold'), wood = workers.filter((u) => u.job === 'wood');
    const troops = v.own.filter((u) => FOOD[u.kind] !== undefined), here = troops.filter((u) => u.live && gap(u, mid) < 22);
    if (troops.length > 0) stats.firstSoldier ||= v.tick / TPS;
    const count = (k: BuildingKind): number => v.buildings.filter((b) => b.kind === k).length;
    const minute = v.tick / TPS / 60;

    // Talous ja päärakennuksen päivitykset
    const needFortress = (plan.smith || plan.towers > 0) && minute > 4 && main.kind === 'main' && workers.length >= plan.gold + plan.wood;
    const needCastle = plan.workshop && minute > 6.5 && main.kind === 'fortress' && count('blacksmith') > 0;
    const upgradeMain: 'fortress' | 'castle' | null = needFortress ? 'fortress' : needCastle ? 'castle' : null;
    if (upgradeMain && main.queue.length === 0) g.train(main.id, upgradeMain);
    else if (workers.length < plan.gold + plan.wood && main.queue.length === 0) g.train(main.id, 'worker');
    if (gold.length > 0 && wood.length < Math.round((workers.length * plan.wood) / (plan.gold + plan.wood))) {
      let tree = mid, best = Infinity;
      v.chart.terrain.forEach((t, i) => {
        const p = { x: (i % MAP_SIZE) + 0.5, y: Math.floor(i / MAP_SIZE) + 0.5 };
        if (t === T.FOREST && gap(p, mid) < best) { tree = p; best = gap(p, mid); }
      });
      g.command({ unitIds: [gold[0].id], kind: 'gather', points: [tree], strength: 1 });
    }
    const barracks = v.buildings.filter((b) => b.kind === 'barracks'), site = v.buildings.find((b) => b.progress < 1);
    if (ordered && (site || v.tick - ordered.at > 20 * TPS)) {
      if (!site && !v.buildings.some((b) => b.x === ordered!.spot.x && b.y === ordered!.spot.y)) failed.add(`${ordered.spot.x}/${ordered.spot.y}`);
      ordered = null;
    }
    const want: BuildingKind | null = barracks.length === 0 ? 'barracks'
      : r.foodCap - r.foodUsed <= 2 + barracks.length * 3 && r.foodCap < 150 ? 'farm'
      : plan.smith && minute > 5 && count('blacksmith') === 0 && !g.missingFor('blacksmith') ? 'blacksmith'
      : minute > 4.5 && count('archerTower') + count('cannonTower') < plan.towers && !g.missingFor('archerTower') ? 'archerTower'
      : barracks.length < plan.barracks ? 'barracks'
      : plan.workshop && minute > 7 && count('lumberMill') === 0 ? 'lumberMill'
      : plan.workshop && minute > 7 && count('blacksmith') > 0 && count('workshop') === 0 && !g.missingFor('workshop') ? 'workshop' : null;
    // Rakennukseen tai päärakennuksen päivitykseen säästetään, joten armeija odottaa hetken.
    const saveFor = want ? BUILDINGS[want].cost : upgradeMain && main.queue.length === 0 ? MAIN_UPGRADES[upgradeMain].cost : null;
    const saving = saveFor !== null && !site && !ordered && here.length > 3 && (r.gold < saveFor.gold || r.wood < saveFor.wood);
    if (want && !site && !ordered && gold.length > 1 && r.gold >= BUILDINGS[want].cost.gold && r.wood >= BUILDINGS[want].cost.wood) {
      const front = want === 'barracks' || want === 'archerTower';
      const at = spot(want, towards(front ? 0.12 : -0.12), (c) => (gap(c, mine) + gap(c, mid) < gap(mine, mid) + 4 ? 20 : 0) + (gap(c, mid) < 5.5 ? 8 : 0));
      if (at) { ordered = { kind: want, at: v.tick, spot: at }; g.command({ unitIds: [gold[0].id], kind: 'build', building: want, points: [at], strength: 1 }); }
    }

    // Armeija: koulutetaan sitä, mitä osuuksiin nähden on vähiten.
    const kinds = Object.entries(plan.mix) as [TrainableKind, number][];
    const lack = (k: TrainableKind, share: number): number => v.own.filter((u) => u.kind === k).length / share;
    const order = kinds.slice().sort((a, b) => lack(...a) - lack(...b)).map(([k]) => k);
    if (foodOf(here) < plan.soldiers && !saving) for (const b of v.buildings) {
      if (b.queue.length === 0 && b.progress === 1) {
        // Puuttuvaan lajiin säästetään, mutta vain, jos se on mahdollinen.
        const k = order.find((o) => !['requires', 'notPossible'].includes(g.canTrain(b.id, o)));
        if (k) g.train(b.id, k);
      }
    }
    const smith = v.buildings.find((b) => b.kind === 'blacksmith' && b.progress === 1);
    if (plan.smith && smith && smith.queue.length === 0 && foodOf(troops) > 14) g.train(smith.id, v.upgrades.weapons <= v.upgrades.armor ? 'weapons' : 'armor');

    const foe = v.enemies.find((e) => gap(e, mid) < 18), k = v.own.find((u) => u.id === king)!;
    if (foe) {
      g.command({ unitIds: here.filter((u) => u.state !== 'fighting').map((u) => u.id), kind: 'attack', points: [foe], strength: 1, returnHome: true });
      if (k.hp > 250 && here.length < 5) g.command({ unitIds: [king], kind: 'attack', points: [foe], strength: 1 });
      else if (gap(foe, k) < 9) g.command({ unitIds: [king], kind: 'move', points: [{ x: k.x + (k.x - foe.x), y: k.y + (k.y - foe.y) }], strength: 2 });
      return;
    }
    const ready = here.filter((u) => u.state === 'idle');
    if (plan.attack && foodOf(ready) >= plan.army) {
      stats.attacks++;
      const bridge = m.sites.find((s) => s.real)!;
      g.command({ unitIds: ready.map((u) => u.id), kind: 'attack', points: [...(side === 0 ? [bridge.near, bridge.far] : [bridge.far, bridge.near]), foeBase], strength: 1, returnHome: false });
    }
    // Kauan kuulumattomista kysytään kerran.
    const silent = troops.filter((u) => !u.live && !u.awaiting && v.tick - u.seenAt > 90 * TPS && !asked.has(`${u.id}/${u.seenAt}`));
    for (const u of silent) asked.add(`${u.id}/${u.seenAt}`);
    if (silent.length > 0) g.command({ unitIds: silent.map((u) => u.id), kind: 'none', points: [], strength: 1, returnHome: true });
  };
  return { stats, think };
}

/** Harjoitusottelu scriptiä vastaan. */
export function playBot(seed: string, plan: Plan, maxMinutes: number): Outcome {
  const g = createGame(seed, plan.faction), bot = createBot(g, seed, 0, plan);
  while (!g.view().result && g.view().tick < maxMinutes * 60 * TPS) { g.step(); bot.think(); }
  return { result: g.view().result, minutes: g.view().tick / TPS / 60, ...bot.stats };
}

/** Botti ottelun jokaisella paikalla. each kutsutaan joka askeleen jälkeen ennen bottien käskyjä. */
export function playMatch(match: MatchHandle, seed: string, plans: Plan[], maxMinutes: number, each?: (views: GameView[]) => void): Outcome[] {
  const games = plans.map((_, i) => match.seat(i as PlayerId)), bots = games.map((g, i) => createBot(g, seed, i === 0 ? 0 : 1, plans[i]));
  while (!match.over && match.tick < maxMinutes * 60 * TPS) {
    match.step();
    each?.(games.map((g) => g.view()));
    for (const b of bots) b.think();
  }
  return games.map((g, i) => ({ result: g.view().result, minutes: match.tick / TPS / 60, ...bots[i].stats }));
}

/** Testipelaaja voittaa lähes aina ja sopivassa ajassa. Molemmilla factioneilla on oma testitiedosto, jotta ne ajetaan rinnakkain. */
export function sensibleWins(faction: Faction): void {
  const games = Array.from({ length: 12 }, (_, i) => playBot(`tasapaino${i}`, { ...SENSIBLE, faction }, 30));
  const won = games.filter((g) => g.result === 'won').map((g) => g.minutes).sort((a, b) => a - b);
  expect(won.length).toBeGreaterThanOrEqual(11);
  expect(won[0]).toBeGreaterThan(9);
  const middle = won[Math.floor(won.length / 2)];
  expect(middle).toBeGreaterThan(10);
  expect(middle).toBeLessThan(18);
  for (const g of games) expect(g.firstSoldier).toBeLessThan(290); // ennen ensimmäistä hyökkäystä
}
