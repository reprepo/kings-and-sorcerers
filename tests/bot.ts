// Kaavamainen pelaaja tasapainotesteihin: käyttää vain julkista rajapintaa ja sitä, mitä näkymässä on.
// Ainoa oikopolku on, että se tietää oikean sillan paikan.
import { expect } from 'vitest';
import { BUILDINGS, MAIN_UPGRADES, isMain } from '../src/sim/data';
import { createGame } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { findPath } from '../src/sim/path';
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
  // Oman puolen lisäkaivokset (ilman siltaa saavutettavat), lähin ensin.
  const noBridges = m.terrain.map((t) => (t === T.BRIDGE ? T.WATER : t));
  const extras = m.mines.slice(2).map((o) => ({ x: o.x + 1, y: o.y + 1 }))
    .filter((o) => [[-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5]].some(([dx, dy]) => {
      const end = findPath(noBridges, base, { x: o.x + dx, y: o.y + dy }).at(-1);
      return end !== undefined && gap({ x: end % MAP_SIZE + 0.5, y: Math.floor(end / MAP_SIZE) + 0.5 }, o) < 4;
    }))
    .sort((a, b) => gap(a, base) - gap(b, base));
  let scouted = false;
  const spot = (kind: BuildingKind, near: Vec, bad: (c: Vec) => number): Vec | null => {
    const half = BUILDINGS[kind].size / 2;
    let best: Vec | null = null, cost = Infinity;
    for (let y = Math.floor(near.y) - 14; y <= near.y + 14; y++) for (let x = Math.floor(near.x) - 14; x <= near.x + 14; x++) {
      const c = { x: x + half, y: y + half }, q = gap(c, near) + bad(c);
      if (q < cost && !failed.has(`${x}/${y}`) && g.canPlace(kind, { x, y }) === 'ok') { best = { x, y }; cost = q; }
    }
    return best;
  };
  const realPath = findPath(m.terrain, base, foeBase);
  const crossed = m.sites
    .filter((s) => s.real)
    .map((s) => ({ s, at: realPath.findIndex((t) => s.tiles.includes(t)) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at);
  const attackPoints: Vec[] = [];
  for (const { s, at } of crossed) {
    const prev = realPath[Math.max(0, at - 4)]!;
    const ep = { x: (prev % MAP_SIZE) + 0.5, y: Math.floor(prev / MAP_SIZE) + 0.5 };
    const forward = gap(ep, s.near) <= gap(ep, s.far);
    attackPoints.push(...(forward ? [s.near, s.far] : [s.far, s.near]));
  }
  attackPoints.push(foeBase);
  const home = spot('main', base, (c) => 3 * Math.abs(gap(c, mine) - 5.5))!;
  const mid = { x: home.x + 1.5, y: home.y + 1.5 };
  const towards = (k: number): Vec => ({ x: mid.x + (foeBase.x - mid.x) * k, y: mid.y + (foeBase.y - mid.y) * k });
  g.command({ unitIds: [king], kind: 'build', building: 'main', points: [home], strength: 1 });
  const asked = new Set<string>();
  const stats: Stats = { firstSoldier: 0, attacks: 0 };
  let ordered: { kind: BuildingKind; at: number; spot: Vec } | null = null;
  let messengerAt = -1e9;

  const think = (): void => {
    if (g.view().tick % plan.thinkEvery !== 0 || g.view().result) return;
    const v = g.view(), r = v.resources;
    const mains = v.buildings.filter((b) => isMain(b.kind) && b.progress === 1);
    const main = mains[0];
    if (!main) return;
    const workers = v.own.filter((u) => u.kind === 'worker'), gold = workers.filter((u) => u.job === 'gold'), wood = workers.filter((u) => u.job === 'wood');
    const idleWorkers = workers.filter((u) => u.job === null && u.state === 'idle' && u.live);
    const troops = v.own.filter((u) => FOOD[u.kind] !== undefined), here = troops.filter((u) => u.live && mains.some((b) => gap(u, b) < 22));
    if (troops.length > 0) stats.firstSoldier ||= v.tick / TPS;
    const count = (k: BuildingKind): number => v.buildings.filter((b) => b.kind === k).length;
    const minute = v.tick / TPS / 60;

    // Laajentaminen: jos lisäkaivosta ei vielä ole kartalla, scoutti käy katsomassa oman puolen lähimmän.
    const mineCenter = (o: { x: number; y: number }): Vec => ({ x: o.x + 1, y: o.y + 1 });
    const homeMine = v.mines.find((o) => gap(mineCenter(o), mine) < 3);
    const expMines = v.mines
      .filter((o) => o.gold > 0 && gap(mineCenter(o), mine) > 5 && extras.some((e) => gap(mineCenter(o), e) < 3))
      .sort((a, b) => gap(mineCenter(a), mid) - gap(mineCenter(b), mid));
    const expMine = expMines.find((o) => !mains.some((b) => gap(b, mineCenter(o)) < 12) && spot('main', mineCenter(o), (c) => 3 * Math.abs(gap(c, mineCenter(o)) - 5.5)) !== null) ?? expMines[0];
    const freeMine = v.mines
      .filter((o) => o.gold > 0 && o.workers < o.maxWorkers && (gap(mineCenter(o), mine) < 3 || extras.some((e) => gap(mineCenter(o), e) < 3)))
      .sort((a, b) => gap(mineCenter(a), mid) - gap(mineCenter(b), mid))[0];
    const unscouted = extras.find((e) => !v.mines.some((o) => gap(mineCenter(o), e) < 3));
    const needScout = !!unscouted && (!expMine || !freeMine);
    const scouts = v.own.filter((u) => u.kind === 'scout');
    if (scouts.length === 0) scouted = false;
    if (needScout && !scouted && scouts.length > 0) {
      const sc = scouts.find((u) => u.live && u.state === 'idle');
      if (sc) {
        scouted = true;
        g.command({ unitIds: [sc.id], kind: 'move', points: [unscouted], strength: 1, returnHome: true });
      }
    }

    // Talous ja päärakennuksen päivitykset
    const maxGold = mains.length > 1 ? 10 : Math.min(plan.gold, 5);
    const hasFortress = mains.some((b) => b.kind !== 'main' || b.queue.some((q) => q.kind === 'fortress'));
    const needFortress = (plan.smith || plan.towers > 0) && (mains.length > 1 || minute > 6) && !hasFortress && workers.length >= Math.min(plan.gold, 5) + plan.wood;
    const fortress = mains.find((b) => b.kind === 'fortress');
    const needCastle = plan.workshop && minute > 6.5 && !!fortress && !mains.some((b) => b.kind === 'castle' || b.queue.some((q) => q.kind === 'castle')) && count('blacksmith') > 0;
    const upgradeMain: 'fortress' | 'castle' | null = needFortress ? 'fortress' : needCastle ? 'castle' : null;
    const upHost = upgradeMain === 'castle' ? fortress! : main;
    if (upgradeMain && upHost.queue.length === 0 && !ordered && g.canTrain(upHost.id, upgradeMain) === 'ok') g.train(upHost.id, upgradeMain);
    const trainMain = (mains.length > 1 ? mains.slice().reverse() : mains).find((b) => b.queue.length === 0 && (b.id !== upHost.id || !upgradeMain));
    for (const b of mains) {
      if (!b.rally && freeMine) {
        const nearMine = v.mines
          .filter((o) => o.gold > 0 && (gap(mineCenter(o), mine) < 3 || extras.some((e) => gap(mineCenter(o), e) < 3)))
          .sort((a, o) => gap(mineCenter(a), b) - gap(mineCenter(o), b))[0];
        if (nearMine) g.setRally(b.id, { kind: 'gather', at: { x: nearMine.x + 0.5, y: nearMine.y + 0.5 }, resource: 'gold' });
      }
    }
    const messengerCount = v.own.filter((u) => u.kind === 'messenger' && !u.thrall).length + v.buildings.reduce((s, b) => s + b.queue.filter((q) => q.kind === 'messenger').length, 0);
    if (workers.length < maxGold + plan.wood && trainMain && g.canTrain(trainMain.id, 'worker') === 'ok') g.train(trainMain.id, 'worker');
    else if (stats.attacks > 0 && messengerCount === 0 && v.tick - messengerAt > 30 * TPS && trainMain && g.canTrain(trainMain.id, 'messenger') === 'ok' && g.train(trainMain.id, 'messenger') === 'ok') messengerAt = v.tick;
    const usedIdle = new Set<number>();
    if (idleWorkers.length > 0 && freeMine) {
      const send = idleWorkers.slice(0, freeMine.maxWorkers - freeMine.workers);
      for (const u of send) usedIdle.add(u.id);
      g.command({ unitIds: send.map((u) => u.id), kind: 'gather', points: [{ x: freeMine.x + 0.5, y: freeMine.y + 0.5 }], strength: 1 });
    }
    const stillIdle = idleWorkers.filter((u) => !usedIdle.has(u.id));
    const liveGold = gold.filter((u) => u.live), liveWood = wood.filter((u) => u.live);
    const woodPick = stillIdle[0] ?? liveGold[0];
    if (woodPick && wood.length < Math.round((workers.length * plan.wood) / (maxGold + plan.wood))) {
      let tree = mid, best = Infinity;
      v.chart.terrain.forEach((t, i) => {
        const p = { x: (i % MAP_SIZE) + 0.5, y: Math.floor(i / MAP_SIZE) + 0.5 };
        if (t === T.FOREST && gap(p, mid) < best) { tree = p; best = gap(p, mid); }
      });
      g.command({ unitIds: [woodPick.id], kind: 'gather', points: [tree], strength: 1 });
    }
    const barracks = v.buildings.filter((b) => b.kind === 'barracks'), site = v.buildings.find((b) => b.progress < 1);
    if (needScout && scouts.length === 0 && barracks.length > 0 && barracks[0].progress === 1 && barracks[0].queue.length === 0 && minute > 2.5 && g.canTrain(barracks[0].id, 'scout') === 'ok') {
      g.train(barracks[0].id, 'scout');
    }
    if (ordered && (site || v.tick - ordered.at > (ordered.kind === 'main' ? 60 : 20) * TPS)) {
      if (!site && !v.buildings.some((b) => b.x === ordered!.spot.x && b.y === ordered!.spot.y)) failed.add(`${ordered.spot.x}/${ordered.spot.y}`);
      ordered = null;
    }
    const activeMains = mains.filter((b) => v.mines.some((o) => o.gold > 500 && gap(b, mineCenter(o)) < 12)).length;
    const needExpand = plan.soldiers > 0 && !!expMine && !mains.some((b) => gap(b, mineCenter(expMine)) < 12) && barracks.length >= plan.barracks && (activeMains < 2 && ((homeMine?.gold ?? 0) <= 3500 || minute > 5));
    const needFood = r.foodCap - r.foodUsed <= 2 + barracks.length * 3 && r.foodCap < 150;
    const urgentFood = r.foodCap - r.foodUsed <= 3 && r.foodCap < 150;
    const want: BuildingKind | null = barracks.length === 0 ? 'barracks'
      : urgentFood ? 'farm'
      : minute > 4.5 && count('archerTower') + count('cannonTower') < plan.towers && !g.missingFor('archerTower') ? 'archerTower'
      : barracks.length < plan.barracks ? 'barracks'
      : needExpand ? 'main'
      : needFood ? 'farm'
      : plan.smith && minute > 5 && count('blacksmith') === 0 && !g.missingFor('blacksmith') ? 'blacksmith'
      : plan.workshop && minute > 7 && count('lumberMill') === 0 ? 'lumberMill'
      : plan.workshop && minute > 7 && count('blacksmith') > 0 && count('workshop') === 0 && !g.missingFor('workshop') ? 'workshop' : null;
    // Rakennukseen tai päärakennuksen päivitykseen säästetään, joten armeija odottaa hetken.
    const siteCost = site ? { gold: Math.ceil(BUILDINGS[site.kind].cost.gold * (1 - site.progress)), wood: Math.ceil(BUILDINGS[site.kind].cost.wood * (1 - site.progress)) } : null;
    const saveFor = ordered ? BUILDINGS[ordered.kind].cost : siteCost ? siteCost : want ? BUILDINGS[want].cost : upgradeMain && upHost.queue.length === 0 ? MAIN_UPGRADES[upgradeMain].cost : null;
    const saving = saveFor !== null && (ordered !== null || (siteCost !== null && (r.gold < saveFor.gold || r.wood < saveFor.wood)) || (here.length > 3 && (r.gold < saveFor.gold || r.wood < saveFor.wood)));
    const liveBuilders = [...stillIdle, ...liveGold, ...liveWood];
    if (want && !site && !ordered && liveBuilders.length > 0 && (gold.length > 1 || want === 'main' || want === 'farm') && r.gold >= BUILDINGS[want].cost.gold && r.wood >= BUILDINGS[want].cost.wood) {
      const front = want === 'barracks' || want === 'archerTower';
      const at = want === 'main' && expMine
        ? spot('main', mineCenter(expMine), (c) => 3 * Math.abs(gap(c, mineCenter(expMine)) - 5.5))
        : spot(want, towards(front ? 0.12 : -0.12), (c) => (gap(c, mine) + gap(c, mid) < gap(mine, mid) + 4 ? 20 : 0) + (gap(c, mid) < 5.5 ? 8 : 0));
      if (at) {
        const builder = liveBuilders.reduce((a, b) => (gap(b, at) < gap(a, at) ? b : a));
        ordered = { kind: want, at: v.tick, spot: at };
        g.command({ unitIds: [builder.id], kind: 'build', building: want, points: [at], strength: 1 });
      }
    }

    // Armeija: koulutetaan sitä, mitä osuuksiin nähden on vähiten.
    const kinds = Object.entries(plan.mix) as [TrainableKind, number][];
    const lack = (k: TrainableKind, share: number): number => v.own.filter((u) => u.kind === k).length / share;
    const order = kinds.slice().sort((a, b) => lack(...a) - lack(...b)).map(([k]) => k);
    if (foodOf(here) < plan.soldiers && !saving) for (const b of v.buildings) {
      if (b.queue.length === 0 && b.progress === 1) {
        // Puuttuvaan lajiin säästetään, mutta vain, jos se on mahdollinen.
        const k = order.find((o) => !['requires', 'notPossible'].includes(g.canTrain(b.id, o)));
        if (k && g.canTrain(b.id, k) === 'ok') g.train(b.id, k);
      }
    }
    const smith = v.buildings.find((b) => b.kind === 'blacksmith' && b.progress === 1);
    const up = v.upgrades.weapons <= v.upgrades.armor ? 'weapons' : 'armor';
    if (plan.smith && smith && smith.queue.length === 0 && !ordered && foodOf(troops) > 14 && g.canTrain(smith.id, up) === 'ok') g.train(smith.id, up);

    const foe = v.enemies.find((e) => gap(e, mid) < 18 || mains.some((b) => gap(e, b) < 10)), k = v.own.find((u) => u.id === king)!;
    if (foe) {
      g.command({ unitIds: here.filter((u) => u.state !== 'fighting').map((u) => u.id), kind: 'attack', points: [foe], strength: 1, returnHome: true });
      if (minute < 9 && k.hp > 250 && here.length < 5 && gap(foe, k) < 14) g.command({ unitIds: [king], kind: 'attack', points: [foe], strength: 1 });
      else if (gap(foe, k) < 9) g.command({ unitIds: [king], kind: 'move', points: [{ x: k.x + (k.x - foe.x), y: k.y + (k.y - foe.y) }], strength: 2 });
      return;
    }
    if (k.state === 'idle' && gap(k, mid) > 6) g.command({ unitIds: [king], kind: 'move', points: [mid], strength: 1 });
    const ready = here.filter((u) => u.state === 'idle');
    if (plan.attack && foodOf(ready) >= plan.army) {
      stats.attacks++;
      g.command({ unitIds: ready.map((u) => u.id), kind: 'attack', points: attackPoints, strength: 1, returnHome: false });
    }
    // Kauan kuulumattomista kysytään kerran, jos vapaa viestinviejä on saatavilla.
    if (v.own.some((u) => u.kind === 'messenger' && !u.thrall && !u.busy)) {
      const silent = troops.filter((u) => !u.live && !u.awaiting && v.tick - u.seenAt > 90 * TPS && !asked.has(`${u.id}/${u.seenAt}`));
      for (const u of silent) asked.add(`${u.id}/${u.seenAt}`);
      if (silent.length > 0) g.command({ unitIds: silent.map((u) => u.id), kind: 'none', points: [], strength: 1, returnHome: true });
    }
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
