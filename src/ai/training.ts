// Koulutus: mitä joukkoja tehdään, milloin kehitetään aseita ja mihin raha riittää.
import { MAIN_UPGRADES, TRAINING, trainInfo } from '../sim/data';
import type { BuildingView, ProductKind, TrainableKind, UnitKind } from '../sim/types';
import { SECOND, sum } from './geo';
import { isGone, minute, ready, unitCount, type Mind } from './mind';
import { foodOf, isSoldier, valueOf } from './stats';

type Mix = Partial<Record<TrainableKind, number>>;
export interface Training { style: Mix; messengerAt: number; burst: number; restUntil: number }

/** Jokaisessa ottelussa on hieman oma tyylinsä. */
export function createTraining(m: Mind): Training {
  const brute = m.v.faction === 'brute', d = m.dice;
  const base: Mix = brute ? { swordsman: 3, spearman: 2, archer: 2, cavalry: 1, giant: 0.7 } : { swordsman: 2.5, spearman: 3, archer: 3, cavalry: 1 };
  const style: Mix = {};
  for (const k of Object.keys(base) as TrainableKind[]) style[k] = base[k]! * d.range(0.75, 1.3);
  return { style, messengerAt: -1e9, burst: 0, restUntil: 0 };
}

export function runTraining(m: Mind, t: Training): void {
  const { v, game, skill } = m, army = sum(m.soldiers.filter((u) => u.live || m.tick - u.seenAt < 35 * SECOND), (u) => foodOf(u.kind)), danger = m.tick - m.alarm < 15 * SECOND;
  const can = (b: BuildingView, kind: ProductKind, gold: number, wood: number): boolean =>
    (danger || (v.resources.gold - gold >= m.reserve.gold && v.resources.wood - wood >= m.reserve.wood)) && game.canTrain(b.id, kind) === 'ok';
  const buy = (b: BuildingView, kind: TrainableKind): boolean => {
    const { cost } = trainInfo(kind, v.faction);
    if (!can(b, kind, cost.gold, cost.wood) || game.train(b.id, kind) !== 'ok') return false;
    v.resources.gold -= cost.gold; v.resources.wood -= cost.wood; // sama näkymä kelpaa loppuun asti
    return true;
  };

  // Päärakennuksen päivitys: Fortress avaa blacksmithin, archer towerin ja mana fountainin, Castle workshopin.
  const mains = ready(m, 'main');
  const upgrading = mains.some((b) => b.queue.some((q) => q.kind === 'fortress' || q.kind === 'castle'));
  if (!danger && !upgrading) {
    const hasFort = mains.some((b) => b.kind === 'fortress' || b.kind === 'castle'), hasCastle = mains.some((b) => b.kind === 'castle');
    if (!hasFort && minute(m) > 4.5 && army >= 6) {
      const hall = mains.find((b) => b.kind === 'main' && b.queue.length === 0);
      const { cost } = MAIN_UPGRADES.fortress;
      if (hall && can(hall, 'fortress', cost.gold, cost.wood) && game.train(hall.id, 'fortress') === 'ok') { v.resources.gold -= cost.gold; v.resources.wood -= cost.wood; }
    } else if (hasFort && !hasCastle && skill.upgrades > 1 && minute(m) > 8.5 && army >= (skill.upgrades >= 3 ? 12 : 22)) {
      const fort = mains.find((b) => b.kind === 'fortress' && b.queue.length === 0);
      if (fort) {
        const { cost } = MAIN_UPGRADES.castle;
        if (can(fort, 'castle', cost.gold, cost.wood) && game.train(fort.id, 'castle') === 'ok') {
          v.resources.gold -= cost.gold; v.resources.wood -= cost.wood;
        } else if (skill.upgrades >= 3 && m.mine !== null && v.resources.gold >= 450 && v.resources.wood >= 250) {
          const why = game.canTrain(fort.id, 'castle');
          if (why === 'gold' || why === 'wood') m.reserve = { gold: m.reserve.gold + cost.gold, wood: m.reserve.wood + cost.wood };
        }
      }
    }
  }

  // Komentaja ensin: ilman sitä armeija ei tottele kaukana.
  const main = ready(m, 'main').find((b) => b.queue.length < 2), minis = unitCount(m, 'minicommander');
  if (main && army >= 12 && !danger && minis < Math.min(2, ready(m, 'main').length)) {
    const { cost } = trainInfo('minicommander', v.faction);
    if (!buy(main, 'minicommander') && minis === 0 && game.canTrain(main.id, 'minicommander') === 'gold') m.reserve = { gold: m.reserve.gold + cost.gold, wood: m.reserve.wood + cost.wood };
  }
  // Viestinviejä kaukokäskyihin (25 kultaa, 0 ruokaa): pidetään 1 valmiina kotona, kun armeija on kasassa.
  const freeMain = ready(m, 'main').find((b) => b.queue.length === 0);
  const wantMessengers = army >= 10 || v.own.some((u) => !u.live && !u.thrall && !isGone(m, u) && isSoldier(u.kind)) ? 1 : 0;
  if (freeMain && !upgrading && m.tick - t.messengerAt > 45 * SECOND && unitCount(m, 'messenger') < wantMessengers) {
    if (buy(freeMain, 'messenger')) t.messengerAt = m.tick;
  }
  const smith = ready(m, 'blacksmith')[0];
  if (smith && smith.queue.length === 0 && army >= 10 + 5 * (v.upgrades.weapons + v.upgrades.armor)) {
    const kind = v.upgrades.weapons <= v.upgrades.armor ? 'weapons' : 'armor';
    if (v.upgrades[kind] < skill.upgrades && can(smith, kind, 120, 60)) game.train(smith.id, kind);
  }
  if (army >= skill.army) return;
  if (!danger && m.tick < t.restUntil) return;

  // Sykäyksittäinen koulutus: tehdään yksi erä kerrallaan ja pidetään sitten tauko, paitsi hädässä.
  let longest = 0;
  const orderTroop = (b: BuildingView, kind: TrainableKind): 'done' | 'ok' | 'no' => {
    if (!buy(b, kind)) return 'no';
    if (danger) return 'ok';
    const secs = trainInfo(kind, v.faction).seconds;
    if (secs > longest) longest = secs;
    if (++t.burst >= skill.trainBurst) {
      t.burst = 0;
      t.restUntil = m.tick + Math.round((longest + skill.trainRest) * SECOND);
      return 'done';
    }
    return 'ok';
  };

  for (const b of ready(m, 'workshop')) {
    if (b.queue.length > 0) continue;
    const kind = machineFor(m);
    if (kind && orderTroop(b, kind) === 'done') return;
  }
  const wish = skill.counters ? counter(m, t.style) : t.style;
  // Rauhan aikana yksi kerrallaan, jotta erien väliin jää oikea tauko; hädässä rikas pitää jonossa kaksi.
  const depth = danger && v.resources.gold > 600 ? 2 : 1;
  for (const b of ready(m, 'barracks')) {
    if (b.queue.length >= depth) continue;
    const order = (Object.keys(wish) as TrainableKind[]).filter((k) => !['notPossible', 'requires'].includes(game.canTrain(b.id, k)))
      .sort((x, y) => (unitCount(m, x) * TRAINING[x].food) / wish[x]! - (unitCount(m, y) * TRAINING[y].food) / wish[y]!);
    for (const k of order.slice(0, v.resources.gold > 400 || danger ? order.length : 2)) {
      const res = orderTroop(b, k);
      if (res === 'done') return;
      if (res === 'ok') break;
    }
  }
}

/** Katapultteja torneja vastaan, M.O.L.E:ja ja flying wagoneita loppupeliin. */
function machineFor(m: Mind): TrainableKind | null {
  const { faction, resources } = m.v;
  if (faction === 'noble') return unitCount(m, 'catapult') < 1 + Math.floor(unitCount(m, 'mole') / 2) ? 'catapult' : 'mole';
  if (unitCount(m, 'catapult') < 2) return 'catapult';
  const archers = [...m.foes.values()].filter((f) => f.kind === 'archer').length;
  if (minute(m) > 13 && resources.gold > 500 && archers < 8 && unitCount(m, 'flyingWagon') < 2) return 'flyingWagon';
  return unitCount(m, 'catapult') < 3 ? 'catapult' : null;
}

/** Painottaa joukkoja, jotka pärjäävät nähtyjä vihollisia vastaan. */
function counter(m: Mind, style: Mix): Mix {
  const power: Partial<Record<UnitKind, number>> = {};
  let all = 0;
  for (const f of m.foes.values()) if (isSoldier(f.kind)) { const p = valueOf(f.kind, m.v.enemyFaction); power[f.kind] = (power[f.kind] ?? 0) + p; all += p; }
  if (all < 150) return style;
  const part = (k: UnitKind): number => (power[k] ?? 0) / all, out: Mix = { ...style };
  const scale = (k: TrainableKind, by: number): void => { if (out[k]) out[k] *= by; };
  scale('spearman', 1 + 3 * part('cavalry') - 0.6 * part('archer'));
  scale('archer', 1 + 1.2 * part('spearman') + 6 * part('flyingWagon') - 0.5 * part('cavalry'));
  scale('cavalry', 1 + 2 * part('archer') + part('catapult') - 0.8 * part('spearman'));
  scale('swordsman', 1 + 0.6 * part('archer') + 0.5 * part('swordsman'));
  return out;
}
