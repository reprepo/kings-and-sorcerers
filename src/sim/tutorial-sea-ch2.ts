// Saaristotutoriaali, luku 2: Merisota. Saattue, vihollisen maihinnousu, laivojen korjaus, väärentäminen merellä ja erikoislaiva.
import { isShip } from './data';
import { editionOf } from './deceit';
import { startCourier } from './messengers';
import { nearLand } from './naval';
import { makeOrder } from './orders';
import { atYard, centreOf } from './places';
import { isSea } from './regions';
import { embark } from './transport';
import { COMBAT_SOLDIERS } from './tutorial-kit';
import { chk, type SeaKit, type SeaNeed, type SeaStep } from './tutorial-sea-kit';
import {
  AMBUSH_SEA, ANCHORAGES, COURIER_PATH, COURIER_SEA, DRILL_LANDING, EAST_SHORE, FLEET_SEA, HARBOUR, HOME_LANDING, HOME_SEA, ISLANDS, LOOKOUT,
  RAID_SEA, RAID_TARGET, STRONG_SEA, WATCH_TOWER,
} from './tutorial-sea-map';
import { TPS, type Faction, type TutorialSpotlight, type UnitKind, type Vec } from './types';
import { dist, maxHpOf, vec, type Unit } from './world';

const SQUAD = 4;                       // näin monta sotilasta vaiheet vaativat kotisaarelle
const HUNT_DELAY = TPS;                // jahtaaja lähtee näin pian lastauksen alettua
const RAID_DELAY = 3 * TPS;
const RAIDERS: readonly UnitKind[] = ['swordsman', 'swordsman', 'spearman', 'archer'];
const RAIDER_HP = 0.6;
/** Maihinnousun varapaikat, jos itäranta on tukossa. */
const LANDINGS: readonly Vec[] = [EAST_SHORE, LOOKOUT, { x: 38.5, y: 80.5 }];
const LANDING_PATIENCE = 40 * TPS;     // näin kauan laiva yrittää yhteen paikkaan
const DENT = 0.6;                      // kolhitun laivan kesto
const REPAIR_SHORE = 2.2;              // laiva on korjattavissa, kun maa on näin lähellä
const MANA_ENOUGH = 60;                // hallinta 25 + väärennös 15 ja vähän varaa
const COURIER_SLOW = 4;                // viestinviejä soutaa rannan ohi vain joka neljännellä askeleella
const FLEET_STAY = 120 * TPS;          // harhautetut laivat poistuvat viimeistään näin pian
const PAIR_GAP = 1.8;
const COAST_GOAL = 30;                 // näin monta rantaruutua (noin kolmannes) sukellusveneen pitää piirtää

const isSoldier = (u: Unit): boolean => COMBAT_SOLDIERS.has(u.kind) || u.kind === 'giant';
const ships = (k: SeaKit): Unit[] => k.own().filter((u) => isShip(u.kind));
const inCargo = (k: SeaKit): Unit[] => k.own().filter((u) => isSoldier(u) && u.aboard !== 0);
const soldiersOn = (k: SeaKit, island: 'home' | 'drill'): number => k.own().filter((u) => isSoldier(u) && k.ashore(u, island)).length;
const nearestTo = (at: Vec, units: readonly Unit[]): Unit | undefined =>
  units.reduce<Unit | undefined>((best, u) => (!best || dist(u, at) < dist(best, at) ? u : best), undefined);
/** Puuttuvat sotilaat miekkamiehinä. */
const squadNeed = (k: SeaKit): SeaNeed[] => {
  const missing = SQUAD - k.own().filter(isSoldier).length;
  return missing > 0 ? [{ kind: 'swordsman', n: k.count('swordsman') + missing }] : [];
};
const yardSpot = (k: SeaKit, key: string): TutorialSpotlight => {
  const yard = k.building('shipyard');
  return { at: yard ? centreOf(yard) : HARBOUR, radius: 5, key };
};

/** Tähystystorni itärannalle: ilman valoa pelaaja ei näkisi maihinnousua eikä viestinviejää, eikä rannalla oleva velho tottelisi heti. */
function watchShore(k: SeaKit): void {
  if (!k.buildings('scoutTower').some((b) => dist(centreOf(b), WATCH_TOWER) < 5)) k.giveBuilding('scoutTower', WATCH_TOWER);
}

export function chapterTwo(faction: Faction): SeaStep[] {
  return [convoyStep(), landingStep(), repairStep(), ...deceitSteps(faction)];
}

// ---- 5. Saattue ----

function convoyStep(): SeaStep {
  let built = false, sunk = false, hunterId = 0, loadedAt = 0;

  /** Ketä jahdataan: lastattua kuljetusta, ja kun kaikki on jo tuotu pois, lähintä laivaa. */
  const prey = (k: SeaKit, from: Vec): Unit | undefined => {
    const loaded = k.own('transportShip').filter((c) => inCargo(k).some((u) => u.aboard === c.id));
    if (loaded.length > 0) return nearestTo(from, loaded);
    return soldiersOn(k, 'drill') === 0 ? nearestTo(from, ships(k)) : undefined;
  };
  return {
    id: 'convoy',
    tick(k) {
      if (k.count('fighterShip') >= 2) built = true;
      if (sunk) return;
      const hunter = k.alive([hunterId])[0];
      if (!hunter) {
        if (hunterId !== 0) { sunk = true; return; }
        if (!built || !prey(k, AMBUSH_SEA)) { loadedAt = 0; return; }
        if (loadedAt === 0) loadedAt = k.stepTick;
        if (k.stepTick - loadedAt >= HUNT_DELAY) hunterId = k.spawnFoe('fighterShip', AMBUSH_SEA, { hold: false, hp: 0.8, leash: null }).id;
        return;
      }
      // Laiva seuraa kohdettaan: käsky uusitaan, kun kohde on siirtynyt. Ilman kohdetta se odottaa saarten välissä.
      if (hunter.target !== 0 || k.stepTick % 10 !== 0) return;
      const target = prey(k, hunter);
      const to = target ? vec(target) : AMBUSH_SEA;
      if (hunter.active ? dist(hunter.active.center, to) > 2 : dist(hunter, to) > 3) k.orderFoe([hunter], { kind: 'attack', points: [to], stance: 'fireAtWill' });
    },
    needs(k) {
      const needs: SeaNeed[] = squadNeed(k);
      if (!sunk) needs.push({ kind: 'fighterShip', n: 2 });
      if (soldiersOn(k, 'drill') > 0) needs.push({ kind: 'transportShip', n: 1 });
      if (needs.some((n) => n.kind !== 'swordsman')) needs.push({ kind: 'shipyard', n: 1 });
      return needs;
    },
    done: (k) => sunk && soldiersOn(k, 'drill') === 0 && soldiersOn(k, 'home') >= SQUAD,
    skip(k) {
      k.remove([hunterId]);
      k.ensureShipyard();
      k.ensureUnits('transportShip', 1, HOME_SEA);
      k.ensureUnits('fighterShip', 2, HOME_SEA);
      k.ensureSoldiersOn('home', SQUAD, HOME_LANDING);
      for (const u of k.own()) if (isSoldier(u) && k.ashore(u, 'drill')) k.place(u, k.freeSpot(u.kind, HOME_LANDING));
    },
    card(k) {
      const fighters = built ? 2 : Math.min(2, k.count('fighterShip'));
      const home = soldiersOn(k, 'home'), away = soldiersOn(k, 'drill') + inCargo(k).length, all = home + away;
      const hunter = k.alive([hunterId])[0];
      const spotlight: TutorialSpotlight = !built ? yardSpot(k, 'sea5-yard')
        : hunter ? { at: vec(hunter), radius: 5.5, key: 'sea5-hunter' }
          : soldiersOn(k, 'drill') > 0 ? { at: DRILL_LANDING, radius: 6, key: 'sea5-drill' } : { at: HOME_LANDING, radius: 6, key: 'sea5-home' };
      return {
        titleEn: 'Convoy', titleFi: 'Saattue',
        bodyEn: 'A transport ship is fragile, and if it sinks, everyone aboard goes down with it. Train two fighter ships at the shipyard, select them, and right-click your transport: they Follow and guard it. Then bring your soldiers home from the drill island. An enemy fighter ship will hunt the convoy!',
        bodyFi: 'Kuljetuslaiva on hauras, ja uppoava laiva vie kaikki kyydissä olevat mukanaan. Tee telakalla kaksi hävittäjälaivaa, valitse ne ja klikkaa kuljetuslaivaa oikealla: ne seuraavat ja suojaavat sitä. Tuo sitten sotilaat harjoitussaarelta kotiin. Vihollisen hävittäjälaiva lähtee jahtaamaan saattuetta!',
        tipEn: 'Put the King or a Commander aboard the transport: his command radius sails along, so you don’t need messengers.',
        tipFi: 'Ota kuningas tai komentaja kuljetuslaivan kyytiin: käskyalue kulkee silloin mukana, etkä tarvitse viestinviejiä.',
        checklist: [
          chk('fighters', built, `Train two fighter ships (${fighters}/2)`, `Tee kaksi hävittäjälaivaa (${fighters}/2)`),
          chk('hunter', sunk, 'Sink the enemy fighter ship', 'Upota vihollisen hävittäjälaiva'),
          away === 0 && home < SQUAD
            ? chk('home', false, `Train new soldiers on the home island (${home}/${SQUAD})`, `Kouluta kotisaarelle uusia sotilaita (${home}/${SQUAD})`)
            : chk('home', away === 0, `Bring the soldiers to the home island (${home}/${all})`, `Tuo sotilaat kotisaarelle (${home}/${all})`),
        ],
        spotlight,
      };
    },
  };
}

// ---- 6. Vihollisen maihinnousu ----

function landingStep(): SeaStep {
  let spawned = false, shipId = 0, raiderIds: number[] = [], attempt = 0, attemptAt = 0;

  return {
    id: 'enemy_landing',
    enter: watchShore,
    tick(k) {
      if (!spawned) {
        if (k.stepTick < RAID_DELAY) return;
        spawned = true;
        const ship = k.spawnFoe('transportShip', RAID_SEA, { leash: null });
        shipId = ship.id;
        for (const kind of RAIDERS) {
          const u = k.spawnFoe(kind, EAST_SHORE, { hold: false, hp: RAIDER_HP, leash: null });
          embark(ship, u);
          u.px = u.x; u.py = u.y;
          raiderIds.push(u.id);
        }
        attemptAt = k.stepTick;
        k.orderFoe([ship], { kind: 'unload', points: [LANDINGS[0]!] });
        return;
      }
      const ship = k.alive([shipId])[0], raiders = k.alive(raiderIds);
      const ashore = raiders.filter((u) => u.aboard === 0);
      if (ship && ship.cargo.length > 0 && k.stepTick - attemptAt > LANDING_PATIENCE) {
        // Maihin ei päästy: seuraava ranta, ja lopuksi joukot lasketaan maihin joka tapauksessa.
        const next = LANDINGS[++attempt];
        attemptAt = k.stepTick;
        if (next) k.orderFoe([ship], { kind: 'unload', points: [next] });
        else for (const u of raiders) if (u.aboard !== 0) k.place(u, k.freeSpot(u.kind, LOOKOUT));
      }
      if (ship && ship.cargo.length === 0) {
        if (dist(ship, RAID_SEA) < 3 || raiders.length === 0) k.remove([shipId]); // tyhjä laiva palaa sumuun
        else if (!ship.active) k.orderFoe([ship], { kind: 'move', points: [RAID_SEA] });
      }
      // Joutilaat hyökkääjät jatkavat tukikohtaan, tai lähimmän pelaajan sotilaan luo, jos kohdealueella ei ole enää mitään.
      const idle = ashore.filter((u) => !u.active && u.target === 0 && u.siege === 0);
      if (idle.length > 0 && k.stepTick % TPS === 0) {
        const near = dist(idle[0]!, RAID_TARGET) < 5 ? nearestTo(idle[0]!, k.own().filter((u) => k.ashore(u, 'home'))) : undefined;
        k.orderFoe(idle, { kind: 'attack', points: [near ? vec(near) : RAID_TARGET], stance: 'fireAtWill' });
      }
    },
    needs: squadNeed,
    done: (k) => spawned && k.alive(raiderIds).length === 0,
    skip(k) { k.remove([shipId, ...raiderIds]); spawned = true; },
    card(k) {
      const raiders = k.alive(raiderIds), ashore = raiders.find((u) => u.aboard === 0), ship = k.alive([shipId])[0];
      const left = spawned ? raiders.length : RAIDERS.length, beaten = RAIDERS.length - left;
      const spotlight: TutorialSpotlight = ashore ? { at: vec(ashore), radius: 5.5, key: 'sea6-raiders' }
        : ship && raiders.length > 0 ? { at: vec(ship), radius: 5.5, key: 'sea6-ship' }
          : { at: EAST_SHORE, radius: 6, key: 'sea6-shore' };
      return {
        titleEn: 'Enemy landing', titleFi: 'Vihollisen maihinnousu',
        bodyEn: 'An enemy transport ship is bringing soldiers to your eastern shore! Send your fighter ships to sink it at sea, and everyone aboard drowns. Place your soldiers near the shore too, and beat those who make it to land. Your new Scout Tower on the shore shows them coming.',
        bodyFi: 'Vihollisen kuljetuslaiva tuo sotilaita itärannallesi! Lähetä hävittäjälaivat upottamaan se merellä, niin kaikki kyydissä olevat hukkuvat. Vie myös sotilaat rannan lähelle ja lyö ne, jotka pääsevät maihin. Rannalla on nyt tähystystorni, joka näyttää tulijat ajoissa.',
        tipEn: 'Fighter ships reach only 3 tiles inland, so sink the transport before it lands.',
        tipFi: 'Hävittäjälaivat yltävät maalle vain 3 ruutua, joten upota kuljetuslaiva ennen maihinnousua.',
        checklist: [chk('raiders', left === 0, `Defeat the attackers (${beaten}/${RAIDERS.length})`, `Voita hyökkääjät (${beaten}/${RAIDERS.length})`)],
        spotlight,
      };
    },
  };
}

// ---- 7. Laivojen korjaus ----

function repairStep(): SeaStep {
  let damaged = false, ashore = false; // vaurio on ollut olemassa, ja vaurioitunut laiva on käynyt rannassa
  const hurt = (k: SeaKit): Unit[] => ships(k).filter((u) => u.hp < maxHpOf(k.w, u));
  const inReach = (k: SeaKit, u: Unit): boolean => nearLand(k.w, u, REPAIR_SHORE) && dist(u, ISLANDS.home.at) < ISLANDS.home.r + 6;

  return {
    id: 'ship_repair',
    tick(k) {
      const broken = hurt(k);
      if (broken.length > 0) damaged = true;
      else if (!damaged) {
        const fleet = ships(k), one = nearestTo(HOME_SEA, fleet.filter((u) => u.kind === 'fighterShip')) ?? nearestTo(HOME_SEA, fleet);
        if (one && one.aboard === 0) { one.hp = Math.round(maxHpOf(k.w, one) * DENT); damaged = true; broken.push(one); }
      }
      ashore ||= broken.some((u) => inReach(k, u));
    },
    needs: (k) => [
      { kind: 'worker', n: 1 },
      ...(ships(k).length === 0 ? [{ kind: 'shipyard', n: 1 }, { kind: 'fighterShip', n: 1 }] satisfies SeaNeed[] : []),
    ],
    done: (k) => damaged && ships(k).length > 0 && hurt(k).length === 0,
    skip(k) {
      k.ensureShipyard();
      k.ensureUnits('transportShip', 1, HOME_SEA);
      k.ensureUnits('fighterShip', 2, HOME_SEA);
      for (const u of ships(k)) u.hp = maxHpOf(k.w, u);
    },
    card(k) {
      const fleet = ships(k), broken = hurt(k), fit = fleet.length - broken.length;
      const worst = broken.find((u) => !inReach(k, u)) ?? broken[0];
      return {
        titleEn: 'Repairing ships', titleFi: 'Laivojen korjaus',
        bodyEn: 'Ships never heal on their own. Sail every damaged ship right up to your own shore. Then select a few workers, click Repair [R], and click the ship: workers reach it from the shore, about 3 tiles away.',
        bodyFi: 'Laivat eivät parane itsestään. Aja jokainen vaurioitunut laiva aivan oman saaren rantaan. Valitse sitten muutama työläinen, paina Korjaa [R] ja klikkaa laivaa: työläiset yltävät siihen rannasta noin 3 ruudun päästä.',
        tipEn: 'Several workers repair faster. Repairs cost a little gold and wood.',
        tipFi: 'Usea työläinen korjaa nopeammin. Korjaus maksaa vähän kultaa ja puuta.',
        checklist: [
          chk('shore', ashore, 'Sail a damaged ship to your shore', 'Aja vaurioitunut laiva oman saaren rantaan'),
          chk('repair', damaged && broken.length === 0 && fleet.length > 0, `Repair all your ships (${fit}/${fleet.length})`, `Korjaa kaikki laivasi (${fit}/${fleet.length})`),
        ],
        spotlight: worst ? { at: vec(worst), radius: 5, key: `sea7-${worst.id}` } : yardSpot(k, 'sea7-yard'),
      };
    },
  };
}

// ---- 8. Väärentäminen merellä ja 9. erikoislaiva ----
// Vaiheilla on yhteinen laivasto: väärennetyn käskyn saaneet laivat purjehtivat vielä vaiheen 9 aikana.

function deceitSteps(faction: Faction): SeaStep[] {
  let fleetIds: number[] = [], courierId = 0, forged = false;

  const courierOf = (k: SeaKit): Unit | undefined => k.alive([courierId])[0];
  const held = (m: Unit | undefined): boolean => m !== undefined && m.thrall !== null && m.master === 0;
  /** Laivat saavat käskyn vasta, kun viestinviejä tulee perille. Siihen asti ne ovat ankkurissa. */
  const ensureFleet = (k: SeaKit): Unit[] => {
    if (k.alive(fleetIds).length === 0) {
      fleetIds = [-1.5, 1.5].map((dx) => k.spawnFoe('fighterShip', { x: FLEET_SEA.x + dx, y: FLEET_SEA.y }, { stance: 'whenAttacked', hp: 0.6, leash: null }).id);
    }
    return k.alive(fleetIds);
  };
  const sendCourier = (k: SeaKit): void => {
    const { w } = k, fleet = ensureFleet(k);
    const m = k.spawnFoe('messenger', COURIER_SEA, { leash: null });
    m.x = m.px = COURIER_SEA.x; m.y = m.py = COURIER_SEA.y; // soutaa heti, ei lähde rannalta
    m.sparedBy = 0; // pelaajan laivat, tornit ja velho eivät ammu viestinviejää ennen kuin sen ehtii kaapata
    const order = makeOrder(
      w, 1, { unitIds: fleet.map((u) => u.id), kind: 'attack', points: [HOME_SEA] },
      fleet.map((u) => ({ id: u.id, kind: u.kind, x: u.x, y: u.y })), w.ground[1]!,
    );
    startCourier(w, m, order, fleet.map((u) => ({ id: u.id, kind: u.kind, at: vec(u), route: [] })));
    for (const t of m.courier!.todo) t.leads = [...COURIER_PATH.map(vec), vec(t.at)]; // reitti pelaajan rannan vieritse
    courierId = m.id;
  };

  const forgery: SeaStep = {
    id: 'sea_forgery',
    enter(k) {
      watchShore(k);
      for (const u of k.own('sorcerer')) u.mana = Math.max(u.mana, MANA_ENOUGH);
    },
    tick(k) {
      for (const u of k.own('sorcerer')) if (u.mana < MANA_ENOUGH) u.mana += 0.15;
      if (forged) return;
      const m = courierOf(k);
      if (held(m)) return;
      const c = m?.courier, open = c && !c.home && c.todo.length > 0;
      // Ohi päässyt, kuollut tai saajansa menettänyt viestinviejä poistuu, ennen kuin hyökkäyskäsky on perillä, ja uusi lähtee tilalle.
      if (!m || !open || k.alive(fleetIds).length === 0 || k.alive(fleetIds).some((u) => dist(u, m) < 8)) {
        k.remove([courierId]);
        sendCourier(k);
      } else if (nearHome(m) && k.w.tick % COURIER_SLOW !== 0) {
        m.x = m.px; m.y = m.py;
      }
    },
    needs: () => [{ kind: 'manaFountain', n: 1 }, { kind: 'sorcerer', n: 1 }],
    onForgeLetter(_k, unitId) { if (unitId === courierId) forged = true; },
    done: (k) => forged && !held(courierOf(k)),
    skip(k) {
      k.remove([courierId, ...fleetIds]);
      forged = true;
      k.ensureUnits('sorcerer', 1, HOME_LANDING);
    },
    card(k) {
      const m = courierOf(k), mine = held(m);
      const close = m !== undefined && mine && editionOf(k.w, m)?.what === 'order';
      return {
        titleEn: 'Forging at sea', titleFi: 'Väärentäminen merellä',
        bodyEn: 'An enemy messenger is rowing past your eastern shore with an attack order for enemy ships. Take your Sorcerer to the spotlighted shore and cast Mind Control [I] on the messenger. Keep the Sorcerer within 6 tiles of it, click Forge order [Z], and send the ships somewhere harmless. Finally press Release [R] so the messenger delivers the lie.',
        bodyFi: 'Vihollisen viestinviejä soutaa itärantasi ohi ja vie hyökkäyskäskyä vihollisen laivoille. Vie velho valaistulle rannalle ja loitsi Mielenhallinta [I] viestinviejään. Pidä velho enintään 6 ruudun päässä siitä, paina Väärennä käsky [Z] ja lähetä laivat väärään paikkaan. Paina lopuksi Vapauta [R], niin viestinviejä vie valheen perille.',
        tipEn: 'If the messenger gets past, wait by the shore: a new one is on its way. You can also order a controlled messenger to row closer.',
        tipFi: 'Jos viestinviejä pääsee ohi, odota rannalla: uusi on jo tulossa. Hallitun viestinviejän voi myös käskeä soutamaan lähemmäs.',
        checklist: [
          chk('capture', mine || forged, 'Mind Control [I] the enemy messenger', 'Ota viestinviejä mielenhallintaan [I]'),
          chk('near', close || forged, 'Bring the Sorcerer within 6 tiles of it', 'Vie velho enintään 6 ruudun päähän siitä'),
          chk('forge', forged, 'Forge the order [Z]', 'Väärennä käsky [Z]'),
          chk('release', forged && !mine, 'Release the messenger [R]', 'Vapauta viestinviejä [R]'),
        ],
        spotlight: m && (mine || nearHome(m)) ? { at: vec(m), radius: 5.5, key: 'sea8-messenger' } : { at: LOOKOUT, radius: 5.5, key: 'sea8-shore' },
      };
    },
  };

  /** Vaiheen 8 laivat ja viestinviejä poistuvat, kun ne ovat tehneet tehtävänsä poissa pelaajan luota. */
  const dismiss = (k: SeaKit, now: boolean): void => {
    const left = k.alive([courierId, ...fleetIds]);
    const delivered = k.alive(fleetIds).every((u) => !u.active) && !courierOf(k)?.courier?.todo.length;
    for (const u of left) {
      if (now || k.stepTick > FLEET_STAY || (delivered && k.stepTick > 20 * TPS && !k.own().some((o) => dist(o, u) < 14))) k.remove([u.id]);
    }
  };
  return [forgery, faction === 'brute' ? fireShipStep(dismiss) : submarineStep(dismiss)];
}

/** Soutaako viestinviejä pelaajan rannan ohi (tässä se hidastaa). */
const nearHome = (m: Unit): boolean => m.x < 47 && m.y > 60 && m.y < 77;

type Dismiss = (k: SeaKit, now: boolean) => void;

/** Brute: tulilaiva kahden ankkurissa olevan laivan väliin. */
function fireShipStep(dismiss: Dismiss): SeaStep {
  let pair: number[] = [], at: Vec = ANCHORAGES[0]!, hits = 0;
  const bombs = new Set<number>(); // kaikki pelaajan tulilaivat, myös jo räjähtäneet

  return {
    id: 'special_ship',
    tick(k) {
      dismiss(k, hits > 0);
      for (const u of k.own('fireShip')) bombs.add(u.id);
      const { w } = k;
      const struck = [...w.units, ...w.fallen].filter((u) => u.owner === 1 && isShip(u.kind) && u.attackedAt === w.tick && bombs.has(u.attacker));
      hits = Math.max(hits, struck.length);
      // Jos pelaaja upottaa laivat muulla tavalla, uudet ankkuroituvat kauemmas pelaajan laivoista.
      if (hits === 0 && k.alive(pair).length < 2) {
        k.remove(pair);
        const room = (p: Vec): number => Math.min(...ships(k).map((u) => dist(u, p)), 99);
        at = ANCHORAGES.reduce((a, b) => (room(b) > Math.max(room(a), 10) && room(a) < 10 ? b : a));
        pair = [-PAIR_GAP / 2, PAIR_GAP / 2].map((dy) => {
          const u = k.spawnFoe('fighterShip', at, { stance: 'whenAttacked', rooted: true, hp: 0.5 });
          k.place(u, { x: at.x, y: at.y + dy });
          return u.id;
        });
      }
      if (hits > 0) { k.remove(pair); k.tellGone(bombs); }
    },
    needs: (k) => [{ kind: 'shipyard', n: 1 }, ...k.researchNeeds('explosives'), { kind: 'fireShip', n: 1 }],
    done: () => hits > 0,
    skip(k) {
      dismiss(k, true);
      k.remove(pair);
      k.learn('explosives');
      k.ensureUnits('fireShip', 1, HOME_SEA);
    },
    card(k) {
      const ready = k.count('fireShip') > 0 || hits > 0;
      return {
        titleEn: 'The Fire Ship', titleFi: 'Tulilaiva',
        bodyEn: 'A fire ship explodes once and hits every ship within 2 tiles, also your own. Two enemy ships lie at anchor close together. Build a Tower of knowledge and research Explosives [E]. Then train a fire ship at the shipyard and send it between them: it explodes by itself when it reaches an enemy ship.',
        bodyFi: 'Tulilaiva räjähtää kerran ja osuu kaikkiin laivoihin 2 ruudun säteellä, myös omiin. Kaksi vihollislaivaa on ankkurissa lähekkäin. Rakenna viisaiden torni ja kehitä siellä Räjähteet [E]. Tee sitten telakalla tulilaiva ja aja se niiden väliin: se räjähtää itse, kun se pääsee vihollislaivan viereen.',
        tipEn: 'Keep your other ships well away. A fire ship that is sunk does not explode.',
        tipFi: 'Pidä muut laivasi kaukana. Upotettu tulilaiva ei räjähdä.',
        checklist: [
          ...k.researchChecks('explosives', 'Explosives', 'Räjähteet', true),
          chk('train', ready, 'Train a fire ship at the shipyard', 'Tee tulilaiva telakalla'),
          chk('explode', hits > 0, 'Blow it up next to the enemy ships', 'Räjäytä se vihollislaivojen vieressä'),
        ],
        spotlight: ready ? { at, radius: 5, key: `sea9-pair-${at.x}` } : k.researchSpot('explosives', true) ?? yardSpot(k, 'sea9-yard'),
      };
    },
  };
}

/** Noble: sukellusvene tutkii vihollisen rannan ja tuo piirroksen telakalle. */
function submarineStep(dismiss: Dismiss): SeaStep {
  let coast: number[] = [], drawn = 0; // drawn = telakalle tuodut ja piirroksissa vielä olevat rantaruudut yhteensä
  const brought = new Set<number>();
  const sketched = new Map<number, number[]>(); // sukellusvene -> sen piirroksessa viimeksi olleet rantaruudut

  /** Vihollissaaren rantaruudut: maata, jonka vieressä on merta. Maan ja meren raja ei muutu. */
  const shoreTiles = (k: SeaKit): number[] => {
    const N = k.w.mapSize, g = k.w.ground[0]!, out: number[] = [], { at, r } = ISLANDS.foe;
    for (let y = Math.floor(at.y - r) - 2; y <= at.y + r + 2; y++) for (let x = Math.floor(at.x - r) - 2; x <= at.x + r + 2; x++) {
      const t = y * N + x;
      if (!isSea(g[t]!) && [1, -1, N, -N].some((d) => isSea(g[t + d]!))) out.push(t);
    }
    return out;
  };
  return {
    id: 'special_ship',
    enter(k) { coast = shoreTiles(k); },
    tick(k) {
      const all = new Set(brought);
      for (const u of k.own('submarine')) {
        const tiles = coast.filter((t) => u.sketch!.seenAt[t]! >= 0);
        // Piirros tyhjenee, kun telakka on ottanut sen vastaan (belief.ts).
        if (tiles.length === 0 && atYard(k.w, u)) for (const t of sketched.get(u.id) ?? []) { brought.add(t); all.add(t); }
        sketched.set(u.id, tiles);
        for (const t of tiles) all.add(t);
      }
      drawn = all.size;
      dismiss(k, brought.size >= COAST_GOAL);
    },
    needs: (k) => [{ kind: 'shipyard', n: 1 }, ...k.researchNeeds('diving'), { kind: 'submarine', n: 1 }],
    done: () => brought.size >= COAST_GOAL,
    skip(k) {
      dismiss(k, true);
      k.learn('diving');
      k.ensureUnits('submarine', 1, HOME_SEA);
      k.reveal(STRONG_SEA, 13);
    },
    card(k) {
      const ready = drawn > 0 || k.count('submarine') > 0, n = Math.min(COAST_GOAL, drawn), enough = n >= COAST_GOAL;
      return {
        titleEn: 'The Submarine', titleFi: 'Sukellusvene',
        bodyEn: 'A submarine sketches the map like a Scout, but sees much farther. The enemy notices it only within 2 tiles of land. Build a Tower of knowledge and research Diving [D]. Then train a submarine at the shipyard and sail it along the shore of the enemy main island in the northeast, then return it to your shipyard: only there is the sketch added to your map.',
        bodyFi: 'Sukellusvene piirtää karttaa kuten tiedustelija, mutta näkee paljon kauemmas. Vihollinen huomaa sen vain enintään 2 ruudun päässä rannasta. Rakenna viisaiden torni ja kehitä siellä Sukellustekniikka [D]. Tee sitten telakalla sukellusvene, aja se koillisessa olevan vihollisen pääsaaren rannan vieritse ja tuo se takaisin telakalle: vasta siellä piirros siirtyy kartallesi.',
        tipEn: 'Hold Shift and click several spots along the shore. With Return to shipyard [H] on, the submarine comes back by itself.',
        tipFi: 'Pidä Shift pohjassa ja klikkaa useita kohtia rannan vierestä. Kun Palaa telakalle [H] on päällä, sukellusvene palaa itse.',
        checklist: [
          ...k.researchChecks('diving', 'Diving', 'Sukellustekniikka', true),
          chk('train', ready, 'Train a submarine at the shipyard', 'Tee sukellusvene telakalla'),
          chk('scout', enough, `Explore the enemy shore (${n}/${COAST_GOAL})`, `Tutki vihollisen rantaa (${n}/${COAST_GOAL})`),
          chk('return', brought.size >= COAST_GOAL, 'Bring the sketch to your shipyard', 'Tuo piirros telakallesi'),
        ],
        spotlight: !ready ? k.researchSpot('diving', true) ?? yardSpot(k, 'sea9-yard') : enough ? yardSpot(k, 'sea9-return') : { at: STRONG_SEA, radius: 7, key: 'sea9-coast' },
      };
    },
  };
}
