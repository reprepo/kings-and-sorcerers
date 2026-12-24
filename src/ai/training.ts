// Koulutus: mitä joukkoja tehdään, milloin kehitetään aseita ja mihin raha riittää.
import { BUILDINGS, MAIN_UPGRADES, RESEARCH, TRAINING, UPGRADES, missingResearch, trainInfo, type Cost } from '../sim/data';
import type { BuildingKind, BuildingView, ProductKind, TrainableKind, UnitKind, UpgradeKind } from '../sim/types';
import { airProduct, towerToRocket } from './air';
import { cartWanted } from './carts';
import { expansionNear } from './economy';
import { SECOND, sum } from './geo';
import { griffinWanted } from './griffins';
import { layerWanted } from './minelayer';
import { isGone, minute, ownCount, ready, unitCount, type Mind } from './mind';
import { firstWarship, warshipProduct } from './fleet';
import { glutted, settleNear, settledIsles, shipProduct, shipsWanted } from './naval';
import { pigeonLoft } from './post';
import { researchWish } from './research';
import { foodOf, isSoldier, valueOf } from './stats';

type Mix = Partial<Record<TrainableKind, number>>;
/** Sota-alus ostetaan vain, kun sen jälkeen jää näin paljon yli varausten (Saaristo, fleet.ts). */
const FLEET_CUSHION = { gold: 250, wood: 100 };
export interface Training { style: Mix; messengerAt: number; burst: number; restUntil: number }

/** Jokaisessa ottelussa on hieman oma tyylinsä. */
export function createTraining(m: Mind): Training {
  const brute = m.v.faction === 'brute', d = m.dice;
  const base: Mix = brute ? { swordsman: 3, spearman: 2, archer: 2, cavalry: 1, giant: 0.7 } : { swordsman: 2.5, spearman: 3, archer: 3, cavalry: 1 };
  const style: Mix = {};
  for (const k of Object.keys(base) as TrainableKind[]) style[k] = base[k]! * d.range(0.75, 1.3);
  // Kilpimies ja kentauri: helppo suosii jompaakumpaa joskus, tavallinen käyttää molempia ja vaikea vastaa niillä nähtyihin (counter).
  const { footmen } = m.skill, taste = d.next();
  if (footmen === 'rare') { if (taste < 0.2) style.shieldBearer = 0.5; else if (taste < 0.4) style.centaur = 0.6; }
  else { const by = footmen === 'plain' ? 1 : 0.7; style.shieldBearer = 0.8 * by * d.range(0.75, 1.3); style.centaur = 0.9 * by * d.range(0.75, 1.3); }
  return { style, messengerAt: -1e9, burst: 0, restUntil: 0 };
}

/** Kuinka paljon joukkoja (ruokana) pitää olla ennen seuraavaa kehitystä, joka koskee vain niitä: ensimmäinen taso ja lisä tasoa kohti. */
const SHOOTERS_FOR = { first: 10, step: 8 }, SIEGE_FOR = { first: 6, step: 6 };
/** Jousien kantama ei mitattuna auta taistelussa juuri lainkaan (docs/VAIHE6.md), joten siihen käytetään vain ylimääräistä kultaa. */
const BOWS_SPARE = 1000;

/** Varat, jotka jätetään seuraavalle laajennukselle, kun se on ajankohtainen ja vapaa paikka on tiedossa: päärakennus, ja uudelle
 *  saarelle myös kuljetuslaiva. Muuten Saaristossa laivaston tavallinen vara. Matkalle jo sidotut varat (pledge) ovat varauksessa. */
function expansionKeep(m: Mind): Cost {
  const main = BUILDINGS.main.cost, ship = trainInfo('transportShip', m.v.faction).cost, base = m.isles ? FLEET_CUSHION : { gold: 0, wood: 0 };
  const next = settleNear(m) ? { gold: main.gold + ship.gold, wood: main.wood + ship.wood } : expansionNear(m) ? main : base;
  return { gold: Math.max(base.gold, next.gold - m.pledge.gold), wood: Math.max(base.wood, next.wood - m.pledge.wood) };
}

/** Vain osaa armeijasta koskevat kehitykset sen mukaan, mitä omassa armeijassa on: sahalta nuolet jousimiehille ja kentaureille ja
 *  niiden jälkeen jouset ylimääräisellä kullalla, sepältä katapulttien vahinko. Sepän yleiset kehitykset menevät edelle: katapulttien
 *  kehitys ei saa varata seppää, kun armeija riittää jo seuraavaan aseiden tai haarniskojen tasoon (general).
 *  Saaristossa kuljetuslaivat menevät edelle: maihinnousut ratkaisevat ottelun, ja sahan kehitykset veisivät niiden puun.
 *  Laajentuminenkin menee edelle (expansionKeep): ilman sitä vaikea sai Saaristossa 18 minuutissa yhden päärakennuksen vähemmän. */
function trainSpecial(m: Mind, general: UpgradeKind | null, can: (b: BuildingView, kind: ProductKind, gold: number, wood: number) => boolean): void {
  if (m.isles && shipsWanted(m) > 0) return;
  const { v, game, skill } = m, { upgrades: have } = v;
  const food = (...kinds: UnitKind[]): number => sum(m.soldiers.filter((u) => kinds.includes(u.kind)), (u) => foodOf(u.kind));
  const buy = (b: BuildingView | undefined, kind: UpgradeKind, spare = 0): void => {
    const next = UPGRADES[kind][have[kind]];
    if (!b || !next || have[kind] >= skill.upgrades || !can(b, kind, next.cost.gold, next.cost.wood)) return;
    const keep = expansionKeep(m);
    if (!can(b, kind, next.cost.gold + keep.gold + spare, next.cost.wood + keep.wood) || game.train(b.id, kind) !== 'ok') return;
    v.resources.gold -= next.cost.gold; v.resources.wood -= next.cost.wood;
  };
  const idle = (kind: BuildingKind): BuildingView | undefined => ready(m, kind).find((b) => b.queue.length === 0);
  const shooters = food('archer', 'centaur'), smith = idle('blacksmith'), mill = idle('lumberMill');
  const enough = (level: number): boolean => shooters >= SHOOTERS_FOR.first + SHOOTERS_FOR.step * level;
  // Nuolet on tehty, kun taso tai päärakennus ei salli enempää.
  const arrowsDone = have.arrows >= skill.upgrades || (mill !== undefined && game.canTrain(mill.id, 'arrows') === 'requires');
  if (!arrowsDone) { if (enough(have.arrows)) buy(mill, 'arrows'); } else if (enough(have.bows)) buy(mill, 'bows', BOWS_SPARE);
  const smithFree = !smith || general === null || game.canTrain(smith.id, general) === 'requires';
  if (smithFree && have.weapons > have.siege && food('catapult') >= SIEGE_FOR.first + SIEGE_FOR.step * have.siege) buy(smith, 'siege');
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
  const canSave = (why: string): boolean =>
    (why === 'gold' && m.mine !== null && m.workers.some((u) => u.job === 'gold'))
    || (why === 'wood' && m.workers.some((u) => u.job === 'wood'));
  if (!danger && !upgrading) {
    const hasFort = mains.some((b) => b.kind === 'fortress' || b.kind === 'castle'), hasCastle = mains.some((b) => b.kind === 'castle');
    // Saaristossa kukaan ei hyökkää ennen laivoja, ja telakka vaatii fortressin: se tehdään pienemmän armeijan turvin aiemmin,
    // jotta ensimmäinen uusi saari vallataan aiemmin.
    const early = m.isles !== null;
    if (!hasFort && minute(m) > (early ? 3 : 4.5) && army >= (early ? 2 : 6)) {
      const hall = mains.find((b) => b.kind === 'main' && b.queue.length === 0);
      if (hall) {
        const { cost } = MAIN_UPGRADES.fortress;
        if (can(hall, 'fortress', cost.gold, cost.wood) && game.train(hall.id, 'fortress') === 'ok') {
          v.resources.gold -= cost.gold; v.resources.wood -= cost.wood;
        } else if (minute(m) > (early ? 3.2 : 5.5) && army >= (early ? 2 : 10)) {
          const why = game.canTrain(hall.id, 'fortress');
          if (canSave(why)) m.reserve = { gold: m.reserve.gold + cost.gold, wood: m.reserve.wood + cost.wood };
        }
      }
    } else if (hasFort && !hasCastle && skill.upgrades > 1 && minute(m) > 8.5 && army >= (skill.upgrades >= 3 ? 12 : 16)) {
      const fort = mains.find((b) => b.kind === 'fortress' && b.queue.length === 0);
      if (fort) {
        const { cost } = MAIN_UPGRADES.castle;
        if (can(fort, 'castle', cost.gold, cost.wood) && game.train(fort.id, 'castle') === 'ok') {
          v.resources.gold -= cost.gold; v.resources.wood -= cost.wood;
        } else if (skill.upgrades >= 3 || minute(m) > 10) {
          const why = game.canTrain(fort.id, 'castle');
          if (canSave(why)) m.reserve = { gold: m.reserve.gold + cost.gold, wood: m.reserve.wood + cost.wood };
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
  // Saaristossa lähetti vie käskyt merellä oleville laivoille ja saarille jääneille.
  const wantMessengers = army >= 10 || v.own.some((u) => !u.live && !u.thrall && !isGone(m, u) && isSoldier(u.kind)) || (m.isles !== null && ownCount(m, 'shipyard') > 0) ? 1 : 0;
  if (freeMain && !upgrading && m.tick - t.messengerAt > 45 * SECOND && unitCount(m, 'messenger') < wantMessengers) {
    if (buy(freeMain, 'messenger')) t.messengerAt = m.tick;
  }
  const loft = upgrading || danger ? null : pigeonLoft(m, army), nest = loft === null ? undefined : v.buildings.find((b) => b.id === loft);
  if (nest) buy(nest, 'pigeon');
  const smith = ready(m, 'blacksmith')[0], general = v.upgrades.weapons <= v.upgrades.armor ? 'weapons' as const : 'armor' as const;
  const generalDue = v.upgrades[general] < skill.upgrades && army >= 10 + 5 * (v.upgrades.weapons + v.upgrades.armor);
  if (smith && smith.queue.length === 0 && generalDue && can(smith, general, 120, 60)) game.train(smith.id, general);
  trainSpecial(m, generalDue ? general : null, can);
  // Viisaiden torni: yksi kehitys kerrallaan sen mukaan, mitä joukkoja juuri nyt tarvittaisiin.
  const tower = ready(m, 'knowledgeTower')[0], study = tower && tower.queue.length === 0 && !danger ? researchWish(m, army) : null;
  if (tower && study) {
    const { cost } = RESEARCH[study];
    if (can(tower, study, cost.gold, cost.wood) && game.train(tower.id, study) === 'ok') { v.resources.gold -= cost.gold; v.resources.wood -= cost.wood; }
  }
  // Rocket tower, kun vihollisen lentäviä on nähty (kaikki tasot). Hädässä päivitetään varoista välittämättä.
  const rocket = towerToRocket(m);
  if (rocket && can(rocket, 'rocketTower', 130, 80)) {
    if (game.train(rocket.id, 'rocketTower') === 'ok') { v.resources.gold -= 130; v.resources.wood -= 80; }
  }
  // Saaristo: telakka tekee kuljetuslaivoja (naval.ts). Ensimmäiseen säästetään, jos varat eivät riitä. Kun kuljetuksia on
  // tarpeeksi, sota-aluksia (fleet.ts) vain ylimääräisillä varoilla: maihinnousut ratkaisevat ottelun, eivät laivat.
  // Kun sota-alus olisi varojen puolesta ostettavissa mutta ruoka on täynnä, parakit pitävät sille tilaa (fleetKeep).
  // Samoin puuttuville kuljetuksille: täyden ruoan kanssa sotilaat veivät vapautuneen ruoan, eikä upotettujen tilalle saatu uusia.
  // Vaaran aikana ruokaa ei pidetä laivoille: kotia puolustavat sotilaat menevät edelle.
  let fleetKeep = !danger && m.isles && ready(m, 'shipyard').length > 0 ? shipsWanted(m) * foodOf('transportShip') : 0;
  // Suuri armeija ja kertyvä kulta, mutta laivoja puuttuu: laiva menee uuden päärakennuksen varauksen edelle, ja sille säästetään
  // puuta. Ennen 200–360 puun varaus esti laivat koko loppuottelun, ja 130 sotilasta odotti kotona, vaikka vihollisella oli 11
  // (saari3, docs/VAIHE6.md, Saariston maihinnousut 2).
  const bought = new Set<number>(); // tällä kierroksella tilanneet telakat: näkymän jono ei vielä näytä tilausta
  const first = m.isles && !danger ? firstWarship(m) : null, dock = first ? ready(m, 'shipyard').find((b) => b.queue.length === 0) : undefined;
  if (first && dock) {
    // Matkalla olevan retken päärakennuksen rahoihin (pledge) ei kosketa: uusi saari on alusta tärkeämpi.
    const { cost } = trainInfo(first, v.faction), why = game.canTrain(dock.id, first);
    const spare = v.resources.gold - cost.gold >= m.pledge.gold && v.resources.wood - cost.wood >= m.pledge.wood;
    if (why === 'ok' && spare && game.train(dock.id, first) === 'ok') { v.resources.gold -= cost.gold; v.resources.wood -= cost.wood; bought.add(dock.id); }
    else if (why === 'food' && spare) fleetKeep = Math.max(fleetKeep, foodOf(first));
  }
  if (m.isles && glutted(m) && shipsWanted(m) > 0) {
    const yard = ready(m, 'shipyard').find((b) => b.queue.length === 0 && !bought.has(b.id)), { cost } = trainInfo('transportShip', v.faction);
    if (yard && game.train(yard.id, 'transportShip') === 'ok') { v.resources.gold -= cost.gold; v.resources.wood -= cost.wood; bought.add(yard.id); }
    else if (yard) m.reserve = { gold: m.reserve.gold, wood: m.reserve.wood + cost.wood };
  }
  if (m.isles) for (const b of ready(m, 'shipyard')) {
    if (b.queue.length > 0 || bought.has(b.id)) continue;
    if (!shipProduct(m)) {
      const war = danger ? null : layerWanted(m, army) ? 'minelayer' as const : warshipProduct(m);
      if (!war) continue;
      const { cost } = trainInfo(war, v.faction);
      // Ei säästetä sota-aluksiin: kokeiltu vaikealle (ydinlaivasto varauksella), ja vaikean ja tavallisen ottelut jäivät
      // useammin ratkaisematta, kun maihinnousujen joukot ohenivat (docs/VAIHE6.md, Merisota).
      if (v.resources.gold - cost.gold >= m.reserve.gold + FLEET_CUSHION.gold && v.resources.wood - cost.wood >= m.reserve.wood + FLEET_CUSHION.wood && !buy(b, war)) fleetKeep = Math.max(fleetKeep, foodOf(war));
      continue;
    }
    // Ensimmäinen kuljetus menee muiden varausten edelle: ilman sitä ei vallata yhtään saarta, ja valmis telakka odotti laivaa
    // jopa 0,9 minuuttia, kun kulta oli varattu tallille ja viisaiden tornille.
    if (!danger && unitCount(m, 'transportShip') === 0 && settledIsles(m) === 0) {
      const { cost } = trainInfo('transportShip', v.faction);
      if (game.train(b.id, 'transportShip') === 'ok') { v.resources.gold -= cost.gold; v.resources.wood -= cost.wood; }
      else m.reserve = { gold: m.reserve.gold + cost.gold, wood: m.reserve.wood + cost.wood };
      continue;
    }
    if (!buy(b, 'transportShip') && unitCount(m, 'transportShip') === 0 && canSave(game.canTrain(b.id, 'transportShip'))) {
      const { cost } = trainInfo('transportShip', v.faction);
      m.reserve = { gold: m.reserve.gold + cost.gold, wood: m.reserve.wood + cost.wood };
    }
  }
  if (army >= skill.army) return;

  // Työpajat ja Air complex kouluttavat raskaat koneet omassa tahdissaan (pitkä rakennusaika ei pysäytä parakkeja).
  // Flying wagon tehdään Air complexissa, joten ilman sitä työpaja jatkaa katapulteilla. Air complexissa hävittäjät
  // nähtyjä lentäviä vastaan menevät kaiken edelle, sitten vaunut, kuljetukset ja pommittajat (air.ts).
  let savedHeavy = false;
  const air = ready(m, 'airComplex').length > 0 && missingResearch(v.research, 'flyingWagon') === null;
  for (const b of [...ready(m, 'workshop'), ...ready(m, 'airComplex')]) {
    if (b.queue.length > 0) continue;
    let kind = machineFor(m, air), urgent = false;
    if (kind && !BUILDINGS[b.kind].makes.includes(kind)) kind = b.kind === 'workshop' ? machineFor(m, false) : null;
    if (b.kind === 'airComplex') {
      const want = airProduct(m);
      if (want && (want.kind === 'fighter' || !kind)) { kind = want.kind; urgent = want.urgent; }
      if (want?.kind !== 'fighter' && griffinWanted(m)) { kind = 'griffinRider'; urgent = false; }
    } else if (cartWanted(m) && (kind === null || unitCount(m, 'catapult') > 0)) kind = 'powderCart'; // halpa ja nopea: katapultti ehtii perään
    if (!kind) continue;
    if (!buy(b, kind) && (urgent || (!danger && !savedHeavy && army >= 24 && (kind === 'flyingWagon' || b.kind === 'workshop')))) {
      const why = game.canTrain(b.id, kind);
      if (canSave(why)) {
        const { cost } = trainInfo(kind, v.faction);
        m.reserve = { gold: m.reserve.gold + cost.gold, wood: m.reserve.wood + cost.wood };
        savedHeavy = true;
      }
    }
  }

  if (!danger && m.tick < t.restUntil) return;

  // Sykäyksittäinen koulutus: tehdään yksi erä kerrallaan ja pidetään sitten tauko, paitsi hädässä.
  let longest = 0;
  const orderTroop = (b: BuildingView, kind: TrainableKind): 'done' | 'ok' | 'no' => {
    if (!buy(b, kind)) return 'no';
    if (danger) return 'ok';
    const secs = Math.min(24, trainInfo(kind, v.faction).seconds);
    if (secs > longest) longest = secs;
    if (++t.burst >= skill.trainBurst) {
      t.burst = 0;
      t.restUntil = m.tick + Math.round((longest + skill.trainRest) * SECOND);
      return 'done';
    }
    return 'ok';
  };

  let wish = skill.counters ? counter(m, t.style) : t.style;
  if (v.faction === 'brute' && skill.heavy && wish.giant) {
    const late = Math.max(0, Math.min(1, (minute(m) - 14) / 14));
    if (late > 0) wish = { ...wish, giant: wish.giant * (1 + late * (skill.upgrades >= 3 ? 4.5 : 3)) };
  }
  // Rauhan aikana yksi kerrallaan, jotta erien väliin jää oikea tauko; hädässä rikas pitää jonossa kaksi.
  const depth = danger && v.resources.gold > 600 ? 2 : 1;
  const shooters = unitCount(m, 'archer') + unitCount(m, 'centaur'); // kilpimies suojaa ampujia: ensin on oltava ketä suojata
  const lack = (k: TrainableKind): number => (unitCount(m, k) * TRAINING[k].food) / wish[k]!;
  // Talli tekee ratsuväkeä ja kentaureja vain, kun ne ovat kahden eniten puuttuvan joukossa, kuten parakit varojen ollessa
  // vähissä: muuten talli olisi ylimääräinen jono, joka vie laajennusten varat.
  const kinds = Object.keys(wish) as TrainableKind[], lacking = kinds.filter((k) => missingResearch(v.research, k) === null).sort((x, y) => lack(x) - lack(y)).slice(0, 2);
  for (const b of [...ready(m, 'stable'), ...ready(m, 'barracks')]) {
    if (b.queue.length >= depth || (fleetKeep > 0 && v.resources.foodUsed + fleetKeep > v.resources.foodCap)) continue;
    const order = kinds.filter((k) => !['notPossible', 'requires'].includes(game.canTrain(b.id, k)) && (k !== 'shieldBearer' || shooters >= 3) && (b.kind !== 'stable' || danger || lacking.includes(k)))
      .sort((x, y) => lack(x) - lack(y));
    if (order[0] === 'giant' && !danger && !savedHeavy && skill.heavy && minute(m) >= 15 && army >= 24) {
      const why = game.canTrain(b.id, 'giant');
      if (canSave(why)) {
        const { cost } = trainInfo('giant', v.faction);
        m.reserve = { gold: m.reserve.gold + cost.gold, wood: m.reserve.wood + cost.wood };
        savedHeavy = true;
      }
    }
    for (const k of order.slice(0, v.resources.gold > 400 || danger ? order.length : 2)) {
      const res = orderTroop(b, k);
      if (res === 'done') return;
      if (res === 'ok') break;
    }
  }
}

/** Katapultteja torneja vastaan, M.O.L.E:ja ja flying wagoneita loppupeliin. canWagon = false: wagoneita ei voi nyt tehdä. */
export function machineFor(m: Mind, canWagon = true): TrainableKind | null {
  const { faction } = m.v, t = minute(m), hard = m.skill.upgrades >= 3;
  if (!m.skill.heavy) return null;
  const cats = unitCount(m, 'catapult');
  const late = Math.max(0, Math.min(1, (t - 14) / 14));
  if (faction === 'noble') {
    const moles = unitCount(m, 'mole');
    const catGoal = Math.round((hard ? 2 : 1) + late * (hard ? 3 : 2));
    const moleGoal = t < 13 ? 0 : Math.round(1 + late * (hard ? 4 : 2));
    if (cats >= catGoal && moles >= moleGoal) return null;
    if (moles < moleGoal && (cats >= catGoal || moles * 2 < cats)) return 'mole';
    return cats < catGoal ? 'catapult' : null;
  }
  const wagons = unitCount(m, 'flyingWagon');
  const catGoal = Math.round((hard ? 2 : 1) + late * (hard ? 3 : 2));
  const wagonGoal = !canWagon || t < (hard ? 15 : 18) ? 0 : Math.round(1 + late * (hard ? 2 : 1));
  if (wagons < wagonGoal && cats >= Math.min(2, catGoal)) return 'flyingWagon';
  if (cats < catGoal) return 'catapult';
  if (wagons < wagonGoal) return 'flyingWagon';
  return null;
}

/** Painottaa joukkoja, jotka pärjäävät nähtyjä vihollisia vastaan. */
function counter(m: Mind, style: Mix): Mix {
  const power: Partial<Record<UnitKind, number>> = {};
  let all = 0;
  for (const f of m.foes.values()) if (isSoldier(f.kind)) { const p = valueOf(f.kind, m.v.enemyFaction); power[f.kind] = (power[f.kind] ?? 0) + p; all += p; }
  if (all < 150) return style;
  const part = (k: UnitKind): number => (power[k] ?? 0) / all, out: Mix = { ...style };
  const scale = (k: TrainableKind, by: number): void => { if (out[k]) out[k] *= Math.max(0.1, by); };
  const fliers = [...m.foeFliers.values()].filter((f) => f.kind === 'griffinRider').length;
  scale('spearman', 1 + 3 * (part('cavalry') + part('centaur')) - 0.6 * part('archer'));
  scale('archer', 1 + 1.2 * part('spearman') + 6 * (part('flyingWagon') + part('bomber') + part('fighter')) + 0.15 * Math.min(4, fliers) - 0.5 * part('cavalry') - 0.8 * part('shieldBearer'));
  scale('cavalry', 1 + 2 * (part('archer') + part('centaur')) + part('catapult') - 0.8 * part('spearman'));
  scale('shieldBearer', 1 + 3 * (part('archer') + part('centaur')) + 1.2 * part('swordsman') + 1.2 * (part('giant') + part('mole')) - 2 * part('catapult') - 0.5 * part('cavalry'));
  scale('centaur', 1 + 1.5 * (part('swordsman') + part('shieldBearer')) + 2 * (part('giant') + part('mole')) + 3 * part('flyingWagon') - 1.5 * part('cavalry') - part('archer') - 0.5 * part('spearman'));
  scale('swordsman', 1 + 0.6 * part('archer') + 0.5 * part('swordsman'));
  return out;
}
