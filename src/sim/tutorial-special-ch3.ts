// Erikoisjoukkotutoriaali, luku 3: Murto. Linna ja vihollisen välihyökkäys (ruutikärryn ansa tai M.O.L.E:n nousu), muuri ja ilmaisku.
import { say } from './belief';
import { canPlaceOn } from './buildings';
import { BUILDINGS } from './data';
import { startCourier } from './messengers';
import { makeOrder } from './orders';
import { centreOf } from './places';
import { drawBuildings } from './scouts';
import { WAVE_WARNING } from './tutorial-special-foe';
import {
  AIR_SPOT, BREACH, CAMP, COURTYARD, ENEMY_BASE, GATES, PLAYER_BASE, SANCTUM_SPOT, TECH_SPOT, TRAP_SPOT, WALL_X, WALL_Y, WORKSHOP_SPOT, YARD,
} from './tutorial-special-map';
import { BREAKERS, chk, type SpecialKit, type SpecialStep, type StepNeed } from './tutorial-special-kit';
import { TPS, type BuildingKind, type Faction, type UnitKind, type Vec } from './types';
import { dist, maxHpOf, vec, type Building, type Unit } from './world';

export function chapterThree(faction: Faction): SpecialStep[] {
  return [castleAttack(faction), faction === 'brute' ? cartWall() : moleWall(), faction === 'brute' ? wagonStrike() : griffinStrike()];
}

// ---- Yhteiset ----

/** Joukko, vaikka se olisi kaatunut juuri tällä askeleella. */
const lately = (k: SpecialKit, id: number): Unit | undefined => k.w.byId.get(id) ?? k.w.fallen.find((u) => u.id === id);

/** Kone tai lentäjä kaatuu usein käskyalueen ulkopuolella. Pelaaja saa tietää siitä heti, jotta hän osaa tehdä uuden. */
function lossTeller(): (k: SpecialKit) => void {
  let known: number[] = [];
  return (k) => {
    k.tellGone(known);
    known = k.own(k.kinds.breaker, k.kinds.flyer).map((u) => u.id);
  };
}

/** Pelaajan linnoitus linnaksi heti. */
export function raiseCastle(k: SpecialKit): void {
  if (k.hasDone('castle')) return;
  const main = k.buildings('main')[0] ?? k.giveBuilding('fortress', PLAYER_BASE);
  main.kind = 'castle';
  main.maxHp = BUILDINGS.castle.hp;
  main.hp = main.maxHp;
  main.queue = main.queue.filter((q) => q.kind !== 'fortress' && q.kind !== 'castle');
}
/** Linnan vaiheen rakennukset: linna, työpaja ja sen vaatima sepän paja. Brutella myös ruutikärryn vaatima kehitys. */
function ensureWorks(k: SpecialKit): void {
  raiseCastle(k);
  k.ensureBuilding('lumberMill', { x: 16, y: 37 });
  k.ensureBuilding('barracks', { x: 21, y: 49 });
  k.ensureBuilding('blacksmith', TECH_SPOT);
  k.ensureBuilding('workshop', WORKSHOP_SPOT);
  if (k.faction === 'brute') k.learn('explosives');
}
/** Vakiojoukot, joilla hävitty hyökkäys aloitetaan uudestaan. Vain puuttuvat lisätään. */
const ARMY: readonly [UnitKind, number][] = [
  ['worker', 6], ['messenger', 2], ['minicommander', 1], ['sorcerer', 1], ['swordsman', 5], ['spearman', 2], ['archer', 5], ['shieldBearer', 2], ['centaur', 3],
];
function standardBase(k: SpecialKit): void {
  ensureWorks(k);
  k.ensureBuilding('stable', TECH_SPOT);
  k.ensureBuilding('manaFountain', SANCTUM_SPOT);
  for (const [kind, n] of ARMY) k.ensureUnits(kind, n, YARD);
  k.ensureUnits(k.kinds.mage, 1, YARD);
  if (k.faction === 'brute') k.ensureUnits('giant', 1, YARD);
}

const isWall = (b: Building): boolean => b.owner === 1 && b.hp > 0 && (b.kind === 'wall' || b.kind === 'gate') && b.x === WALL_X;
/** Muurin rivit, joissa on nyt aukko. */
function gaps(k: SpecialKit): number[] {
  const up = new Set(k.w.buildings.filter(isWall).map((b) => b.y)), out: number[] = [];
  for (let y = WALL_Y[0]; y <= WALL_Y[1]; y++) if (!up.has(y)) out.push(y);
  return out;
}
/** Muuri on ehjä, kun sen murtamista opetetaan: aiemmin syntyneet aukot umpeutuvat. */
function mendWall(k: SpecialKit): void {
  for (const y of gaps(k)) if (canPlaceOn(k.w.ground[1]!, 'wall', { x: WALL_X, y }, 'classic') === 'ok') k.raiseFoe(GATES.includes(y) ? 'gate' : 'wall', WALL_X, y);
}
/** Kohteen maasto ja vihollisen rakennukset pelaajan kartalle, jotta kohdetta voi klikata jo ennen kuin joukko näkee sen. */
function show(k: SpecialKit, at: Vec, r: number, kinds: readonly BuildingKind[]): void {
  k.reveal(at, r);
  for (const b of k.w.buildings) {
    if (b.owner === 1 && kinds.includes(b.kind) && dist(centreOf(b), at) <= r) drawBuildings(k.w, k.me.belief!.chart, k.me.team, centreOf(b), 0);
  }
}

// ---- 9. Linna ja vihollisen hyökkäys ----

function castleAttack(faction: Faction): SpecialStep {
  const brute = faction === 'brute', n = BREAKERS[faction];
  let warnedAt = -1, launched = false, size = 0, set = false, hit = false;
  let hidden = new Set<number>(); // edellisellä askeleella maan alla olleet M.O.L.E:t tai puiksi naamioituneet kärryt
  const breakers = (k: SpecialKit): Unit[] => k.own(k.kinds.breaker);
  const beaten = (k: SpecialKit): boolean => launched && k.army.raiders().length === 0;

  /** Ansa räjähti hyökkääjien vieressä tai M.O.L.E nousi niiden keskelle. */
  const noteAmbush = (k: SpecialKit): void => {
    const foes = [...k.army.raiders(), ...k.w.fallen.filter((u) => u.owner === 1)];
    for (const id of hidden) {
      const u = k.w.byId.get(id);
      const sprung = brute ? u === undefined || u.dead : u !== undefined && !u.dead && !u.burrowed;
      if (sprung && foes.some((f) => f.attacker === id && k.w.tick - f.attackedAt <= TPS)) hit = true;
    }
    hidden = new Set(breakers(k).filter((u) => (brute ? u.fakeTree !== 0 : u.burrowed)).map((u) => u.id));
    set ||= hidden.size > 0;
  };
  return {
    id: 'castle_attack',
    enter(k) {
      if (!k.resumed) return;
      standardBase(k);
      k.army.muster('raid', true);
    },
    tick(k) {
      noteAmbush(k);
      if (warnedAt < 0) {
        if (!k.hasDone('castle') || breakers(k).length < n) return;
        warnedAt = k.stepTick;
        say(k.w, k.me.belief!, { k: 'campRaid', raid: 'land' }, 'bad', vec(CAMP));
      } else if (!launched && k.stepTick - warnedAt >= WAVE_WARNING) {
        launched = true;
        size = k.army.launch().length;
      }
    },
    needs(k) {
      const need: StepNeed[] = [{ kind: 'castle', n: 1 }, { kind: 'workshop', n: 1 }, { kind: 'blacksmith', n: 1 }, { kind: 'worker', n: 1 }];
      return set ? need : [...need, ...(brute ? k.researchNeeds('explosives') : []), { kind: k.kinds.breaker, n }];
    },
    done: (k) => beaten(k) && set,
    skip(k) {
      ensureWorks(k);
      k.remove([...k.army.raiders(), ...k.army.units()].map((u) => u.id)); // torjuttu: lopputaistelun armeija kerätään alusta
      k.ensureUnits(k.kinds.breaker, n, YARD);
    },
    card(k) {
      const castle = k.hasDone('castle'), shop = k.building('workshop'), have = Math.min(n, breakers(k).length), ready = warnedAt >= 0 || have >= n;
      const left = k.army.raiders(), main = k.buildings('main')[0], front = left[0];
      const down = launched ? Math.max(0, size - left.length) : 0;
      const spotlight = !castle && main ? { at: centreOf(main), radius: 5, key: 'attack-castle' }
        : !ready ? (brute ? k.researchSpot('explosives') : null) ?? { at: shop ? centreOf(shop) : WORKSHOP_SPOT, radius: 4.5, key: shop?.done ? 'attack-train' : 'attack-shop' }
          : !set || !front ? { at: TRAP_SPOT, radius: 4, key: 'attack-trap' } : { at: vec(front), radius: 6, key: 'attack-army' };
      return {
        titleEn: 'The Castle and the enemy attack', titleFi: 'Linna ja vihollisen hyökkäys',
        bodyEn: brute
          ? `Click the Fortress and upgrade it to a Castle [A]. Then open a worker's Tech tab [X] and build a Workshop [K], research Explosives [E] at the Tower of knowledge and train ${n} Powder carts [P]. As soon as they are ready, the army gathered in the enemy camp sets out. Send the carts to the road by the bridge and press Trap [K]: a cart that stands still looks like a tree to the enemy and blows up when they come next to it. Keep your own troops further back.`
          : 'Click the Fortress and upgrade it to a Castle [A]. Then open a worker\'s Tech tab [X] and build a Workshop [K] and train a M.O.L.E [M]. As soon as it is ready, the army gathered in the enemy camp sets out. Send the M.O.L.E to the road by the bridge and press Burrow [B]. When the enemies are above it, press [B] again: it bursts up and hurts everyone around it. Then strike with the rest of your troops.',
        bodyFi: brute
          ? `Klikkaa linnoitusta ja päivitä se linnaksi [A]. Avaa sitten työläisen Kehitys-välilehti [X] ja rakenna työpaja [K], kehitä viisaiden tornissa Räjähteet [E] ja kouluta ${n} ruutikärryä [P]. Heti kun ne ovat valmiina, vihollisen leiriin kerääntynyt armeija lähtee liikkeelle. Vie kärryt sillan viereen tielle ja paina Ansa [K]: paikallaan seisova kärry näyttää viholliselta puulta ja räjähtää, kun vihollinen tulee viereen. Pidä omat joukkosi kauempana.`
          : 'Klikkaa linnoitusta ja päivitä se linnaksi [A]. Avaa sitten työläisen Kehitys-välilehti [X] ja rakenna työpaja [K] ja kouluta M.O.L.E [M]. Heti kun se on valmis, vihollisen leiriin kerääntynyt armeija lähtee liikkeelle. Vie M.O.L.E sillan viereen tielle ja paina Kaivaudu [B]. Kun viholliset ovat sen yläpuolella, paina [B] uudestaan: se nousee pintaan ja vahingoittaa kaikkia ympärillään. Iske sitten muilla joukoilla.',
        tipEn: 'Your King can die in this battle. Gather your army behind the road before the last machine is ready: the longer you have taken, the bigger the enemy army is. Lead the fight yourself: a large army breaks defenders who only wait.',
        tipFi: 'Kuninkaasi voi kuolla tässä taistelussa. Kokoa armeija tien taakse ennen kuin viimeinen kone on valmis: mitä kauemmin olet viipynyt, sitä suurempi vihollisen armeija on. Johda taistelua itse: suuri armeija murtaa puolustajat, jotka vain odottavat.',
        checklist: [
          chk('castle', castle, 'Upgrade the Fortress to a Castle', 'Päivitä linnoitus linnaksi'),
          chk('workshop', k.hasDone('workshop'), 'Build a Workshop (Tech tab)', 'Rakenna työpaja (Kehitys-välilehti)'),
          ...(brute ? k.researchChecks('explosives', 'Explosives', 'Räjähteet') : []),
          brute ? chk('breakers', ready, `Train Powder carts (${ready ? n : have}/${n})`, `Kouluta ruutikärryjä (${ready ? n : have}/${n})`)
            : chk('breakers', ready, 'Train a M.O.L.E', 'Kouluta M.O.L.E'),
          brute ? chk('set', set, 'Set a cart as a trap [K]', 'Aseta kärry ansaksi [K]') : chk('set', set, 'Burrow the M.O.L.E [B]', 'Kaivaudu M.O.L.E:lla [B]'),
          brute ? chk('ambush', hit, 'A trap blows up next to the enemy', 'Ansa räjähtää vihollisen vieressä', true)
            : chk('ambush', hit, 'Surface in the middle of the enemy', 'Nouse pintaan vihollisen keskellä', true),
          chk('beaten', beaten(k), launched ? `Beat the attack (${down}/${size})` : 'Beat the attack', launched ? `Torju hyökkäys (${down}/${size})` : 'Torju hyökkäys'),
        ],
        spotlight,
      };
    },
  };
}

// ---- 10. Muuri ----

/** Välihyökkäyksen jälkeen vihollinen alkaa kerätä lopputaistelun armeijaa. */
function approachWall(k: SpecialKit): void {
  k.army.muster('final');
  mendWall(k);
}

function cartWall(): SpecialStep {
  return {
    id: 'wall',
    tick: lossTeller(),
    enter(k) { approachWall(k); show(k, BREACH, 6, ['wall', 'gate']); },
    needs: (k) => (gaps(k).length > 0 ? [] : [{ kind: 'castle', n: 1 }, { kind: 'blacksmith', n: 1 }, { kind: 'workshop', n: 1 }, { kind: 'worker', n: 1 }, { kind: 'powderCart', n: 1 }]),
    done: (k) => gaps(k).length > 0,
    skip(k) { for (const b of k.w.buildings.filter((b) => isWall(b) && Math.abs(b.y + 0.5 - BREACH.y) <= 1)) k.raze(b); },
    card(k) {
      const cart = k.count('powderCart') > 0, shop = k.building('workshop');
      return {
        titleEn: 'Blow open the wall', titleFi: 'Räjäytä muuri',
        bodyEn: 'The enemy King sits behind a wall. A Powder cart does triple damage to walls, gates and towers, so one cart is enough to open a gap. Select a cart, press Attack [A] and click the wall at the marked spot. The gap stays open, and your army can march through it later.',
        bodyFi: 'Vihollisen kuningas on muurin takana. Ruutikärry tekee muureihin, portteihin ja torneihin kolminkertaisen vahingon, joten yksi kärry riittää aukkoon. Valitse kärry, paina Hyökkää [A] ja klikkaa muuria merkityssä kohdassa. Aukko jää auki, ja armeijasi voi myöhemmin kulkea siitä.',
        tipEn: 'The camp in front of the gate shoots at everything. Hold Shift to queue a route that goes round it from the north. A cart that is shot down just breaks, and you can train a new one in the Workshop.',
        tipFi: 'Portin edessä oleva leiri ampuu kaikkea. Anna reitti pisteittäin Shift pohjassa ja kierrä leiri pohjoisesta. Ammuttu kärry vain hajoaa, ja uuden voi kouluttaa työpajassa.',
        checklist: [
          chk('cart', cart || gaps(k).length > 0, 'Have a Powder cart', 'Hanki ruutikärry'),
          chk('gap', gaps(k).length > 0, 'Blow a gap in the wall', 'Räjäytä aukko muuriin'),
        ],
        spotlight: !cart && shop ? { at: centreOf(shop), radius: 4.5, key: 'wall-shop' } : { at: { x: WALL_X + 0.5, y: BREACH.y }, radius: 3.5, key: 'wall-gap' },
      };
    },
  };
}

/** Portin vartijat muurin sisäpuolella (tutorial-special-foe.ts). Ne ovat väsyneitä: yksi nousu niiden keskeltä ratkaisee melkein kaiken. */
const TIRED = 0.5;
const GATE_INSIDE: Vec = { x: 73.5, y: 48.5 };

function moleWall(): SpecialStep {
  let guards: number[] = [], under = false;
  const tell = lossTeller();
  const tire = (k: SpecialKit): void => { for (const u of k.alive(guards)) u.hp = Math.min(u.hp, Math.round(maxHpOf(k.w, u) * TIRED)); };
  return {
    id: 'wall',
    enter(k) {
      approachWall(k);
      show(k, { x: WALL_X + 0.5, y: 47.5 }, 5, ['wall', 'gate']);
      k.army.mendGate();
      guards = k.army.gateGuards().map((u) => u.id);
    },
    tick(k) {
      under ||= k.own('mole').some((u) => u.burrowed && u.x > WALL_X + 1);
      tire(k);
      tell(k);
    },
    needs: () => [{ kind: 'castle', n: 1 }, { kind: 'blacksmith', n: 1 }, { kind: 'lumberMill', n: 1 }, { kind: 'workshop', n: 1 }, { kind: 'worker', n: 1 }, { kind: 'mole', n: 1 }],
    done: (k) => under && k.alive(guards).length === 0,
    skip(k) { k.remove(guards); },
    card(k) {
      const mole = k.count('mole') > 0, shop = k.building('workshop'), down = guards.length - k.alive(guards).length;
      return {
        titleEn: 'Under the wall', titleFi: 'Muurin ali',
        bodyEn: 'The enemy King sits behind a wall. Underground, the M.O.L.E passes beneath walls and buildings. Burrow it [B] and move it round the camp from the north by holding Shift. Then press Attack [A] and click the guards behind the gate: it digs under the wall and comes up right beneath them.',
        bodyFi: 'Vihollisen kuningas on muurin takana. Maan alla M.O.L.E kulkee muurien ja rakennusten ali. Kaivaudu [B] ja kierrä leiri pohjoisesta antamalla reitti Shift pohjassa. Paina sitten Hyökkää [A] ja klikkaa portin takana olevia vartijoita: M.O.L.E kaivaa muurin ali ja nousee pintaan suoraan niiden alta.',
        tipEn: 'Arrows cannot hit a burrowed M.O.L.E, but the cannon towers of the camp can. It does not heal by itself: a worker repairs it [R].',
        tipFi: 'Nuolet eivät osu kaivautuneeseen M.O.L.E:en, mutta leirin tykkitornit osuvat. Se ei parane itsestään, vaan työläinen korjaa sen [R].',
        checklist: [
          chk('under', under, 'Dig under the wall with the M.O.L.E', 'Kaiva M.O.L.E:lla muurin ali'),
          chk('guards', guards.length > 0 && down === guards.length, `Defeat the gate guards (${down}/${guards.length})`, `Voita portin vartijat (${down}/${guards.length})`),
        ],
        spotlight: !mole && shop ? { at: centreOf(shop), radius: 4.5, key: 'wall-shop' } : { at: GATE_INSIDE, radius: 3.5, key: 'wall-guards' },
      };
    },
  };
}

// ---- 11. Ilmaisku ----

const AIR_NEEDS: readonly StepNeed[] = [{ kind: 'fortress', n: 1 }, { kind: 'lumberMill', n: 1 }, { kind: 'blacksmith', n: 1 }, { kind: 'airComplex', n: 1 }, { kind: 'worker', n: 1 }];
const airLight = (k: SpecialKit): { at: Vec; radius: number; key: string } => {
  const air = k.building('airComplex');
  return { at: air ? centreOf(air) : AIR_SPOT, radius: 5, key: air?.done ? 'air-train' : 'air-build' };
};
function skipAir(k: SpecialKit, n: number): void {
  const air = k.ensureBuilding('airComplex', AIR_SPOT);
  k.ensureUnits(k.kinds.flyer, n, { x: air.x + 1.5, y: air.y + 4 });
}

/** Tornin paikka, jos vihollisella ei ole muurin sisällä yhtään tykkitornia. */
const SPARE_TOWER: Vec = { x: 73, y: 39 };
/** Kohdetorni on valmiiksi vaurioitunut: yksi vaunu ehtii tuhota sen ennen kuin jousimiehet pudottavat vaunun. */
const CRACKED = 0.6;

function wagonStrike(): SpecialStep {
  let target: Building | null = null, spot: Vec = SPARE_TOWER, aimed = false, down = false;
  const tell = lossTeller();
  /** Uusi kohde: murtokohtaa lähin tykkitorni. Jos niitä ei ole, vihollinen on rakentanut uuden. */
  const choose = (k: SpecialKit): void => {
    const t = k.army.cannons().sort((a, b) => dist(centreOf(a), BREACH) - dist(centreOf(b), BREACH) || a.id - b.id)[0];
    if (t) target = t;
    else if (canPlaceOn(k.w.ground[1]!, 'cannonTower', spot, 'classic') === 'ok') target = k.raiseFoe('cannonTower', spot.x, spot.y);
    if (!target) return;
    spot = { x: target.x, y: target.y };
    target.hp = Math.min(target.hp, target.maxHp * CRACKED);
    show(k, centreOf(target), 4, ['cannonTower', 'wall', 'gate']);
  };
  return {
    id: 'air_strike',
    enter: choose,
    onCommand(k, spec) { aimed ||= [spec, ...(spec.then ?? [])].some((s) => s.kind === 'attack' && s.ground) && spec.unitIds.some((id) => k.w.byId.get(id)?.kind === 'flyingWagon'); },
    tick(k) {
      tell(k);
      if (!target || target.hp > 0) return;
      // Pudonnut vaunu on voinut ehtiä osua viimeisenä, joten lajia ei tarkisteta elossa olevista.
      if (aimed && lately(k, target.attacker)?.owner !== 1) down = true;
      else choose(k);
    },
    needs: () => (down ? [] : [...AIR_NEEDS, { kind: 'flyingWagon', n: 1 }]),
    done: () => aimed && down,
    skip(k) {
      skipAir(k, 1);
      if (target && target.hp > 0) k.raze(target);
    },
    card(k) {
      const wagon = k.count('flyingWagon') > 0;
      return {
        titleEn: 'Air strike: the Flying wagon', titleFi: 'Ilmaisku: lentävä vaunu',
        bodyEn: 'Build an Air complex (Tech tab [X], then [E]) and train a Flying wagon [F]. It flies over rivers and walls, and cannon towers cannot hit it. Select it, press Attack ground [G] and click the marked cannon tower behind the wall. It keeps bombing the same spot until you give a new order.',
        bodyFi: 'Rakenna ilmakeskus (Kehitys-välilehti [X], sitten [E]) ja kouluta lentävä vaunu [F]. Se lentää jokien ja muurien yli, eivätkä tykkitornit osu siihen. Valitse vaunu, paina Ammu kohtaan [G] ja klikkaa merkittyä tykkitornia muurin takana. Vaunu pommittaa samaa kohtaa, kunnes annat uuden käskyn.',
        tipEn: 'The bombs also hurt your own troops below. Archers and archer towers can shoot the wagon down, so fly round the camp from the north: hold Shift to queue the route.',
        tipFi: 'Pommit osuvat myös omiin joukkoihin. Jousimiehet ja jousitornit voivat ampua vaunun alas, joten kierrä leiri pohjoisesta: anna reitti pisteittäin Shift pohjassa.',
        checklist: [
          chk('complex', k.hasDone('airComplex'), 'Build an Air complex (Tech tab)', 'Rakenna ilmakeskus (Kehitys-välilehti)'),
          chk('flyer', wagon || down, 'Train a Flying wagon', 'Kouluta lentävä vaunu'),
          chk('aim', aimed, 'Order it to Attack ground [G]', 'Anna käsky Ammu kohtaan [G]'),
          chk('tower', down, 'Destroy the cannon tower behind the wall', 'Tuhoa tykkitorni muurin takana'),
        ],
        spotlight: wagon && target ? { at: centreOf(target), radius: 4, key: `air-tower-${target.id}` } : airLight(k),
      };
    },
  };
}

const GRIFFINS = 2;
/** Vihollisen katapultit joen itäpuolella, leirin pohjoispuolella. Keihäsmiehet eivät yllä lentävään, jousimies yltää. */
const BATTERY: Vec = { x: 53.5, y: 37.5 };
const CREW: readonly UnitKind[] = ['spearman', 'spearman', 'archer'];
const REST = 5 * TPS;          // näin kauan maassa levännyt griippi on laskeutunut kunnolla
const NEXT_CATAPULT = 20 * TPS; // uusi katapultti lähtee leiristä näin pian, jos edelliset kaatuivat ilman syöksyä
const PIGEON_EVERY = 8 * TPS;  // uusi kyyhky lähtee näin pian edellisen jälkeen
const PIGEON_NEAR = 14;        // näin lähellä katapultteja kyyhky lentää hitaammin kuin griippi
/** Kyyhky kiertää näitä etsiessään saajaansa, ettei griippi joudu leirin tornien eteen sitä jahdatessaan. */
const PIGEON_ROUND: readonly Vec[] = [{ x: 51.5, y: 35.5 }, { x: 51.5, y: 39.5 }, { x: 55.5, y: 39.5 }, { x: 55.5, y: 35.5 }];

function griffinStrike(): SpecialStep {
  let catapults: number[] = [], crew: number[] = [], pigeon = 0, nextPigeon = 0, trained = false, dived = false, caught = false, rested = false, round = 0, goneAt = 0;
  const tell = lossTeller();
  const landedAt = new Map<number, number>();
  const spawnCatapult = (k: SpecialKit, dy = 0): void => { catapults.push(k.spawnFoe('catapult', { x: BATTERY.x, y: BATTERY.y + dy }, { leash: 4 }).id); };
  /** Kaatuneiden tilalle tulee uusi vain, jos syöksy on tekemättä ja pelaajalla on griippi. Se kävelee leiristä, joten se ei ilmesty pelaajan joukkojen keskelle. */
  const replaceCatapult = (k: SpecialKit): void => {
    if (dived || k.alive(catapults).length > 0 || k.count('griffinRider') === 0) { goneAt = 0; return; }
    goneAt ||= k.w.tick;
    if (k.w.tick - goneAt < NEXT_CATAPULT) return;
    const u = k.spawnFoe('catapult', k.army.campDown() ? COURTYARD : CAMP, { leash: null });
    k.setLeash(u, { at: vec(BATTERY), r: 4 }); // lieka vie sen paikalleen (keepFoesHome)
    catapults = [u.id];
    goneAt = 0;
  };
  /** Kyyhky vie käskyä katapulteille, mutta saaja ei ole enää siellä: se kiertää paikkaa, kunnes joku saa sen kiinni. */
  const sendPigeon = (k: SpecialKit): void => {
    const u = k.spawnFoe('pigeon', ENEMY_BASE, { leash: null, stance: 'dontAttack' }), lost = { id: -1, kind: 'catapult' as const, ...BATTERY };
    const order = makeOrder(k.w, 1, { unitIds: [lost.id], kind: 'attack', points: [vec(TRAP_SPOT)] }, [lost], k.w.ground[1]!);
    startCourier(k.w, u, order, [{ id: lost.id, kind: lost.kind, at: vec(BATTERY), route: [] }]);
    pigeon = u.id;
  };
  const noteGriffins = (k: SpecialKit): void => {
    const own = k.own('griffinRider'), w = k.w;
    trained ||= own.length >= GRIFFINS;
    for (const id of catapults) {
      const by = w.byId.get(lately(k, id)?.attacker ?? 0);
      if (by?.kind === 'griffinRider' && by.owner === 0 && by.diveAt > w.tick) dived = true;
    }
    for (const u of own) {
      if (!u.landed) { landedAt.delete(u.id); continue; }
      if (!landedAt.has(u.id)) landedAt.set(u.id, w.tick);
      if (w.tick - landedAt.get(u.id)! >= REST) rested = true;
    }
  };
  return {
    id: 'air_strike',
    enter(k) {
      spawnCatapult(k);
      spawnCatapult(k, 2);
      crew = CREW.map((kind, i) => k.spawnFoe(kind, { x: BATTERY.x + 1.5, y: BATTERY.y + i }, { leash: 4 }).id);
      k.reveal(BATTERY, 7);
    },
    tick(k) {
      noteGriffins(k);
      replaceCatapult(k);
      tell(k);
      const bird = k.w.byId.get(pigeon);
      if (bird && !bird.dead) {
        const seek = bird.courier?.todo[0];
        if (seek && dist(bird, seek.at) < 1.5) { // ei täällä: seuraava paikka
          seek.at = vec(PIGEON_ROUND[round++ % PIGEON_ROUND.length]!);
          seek.leads = null;
          bird.courier!.checked = [];
        }
        if (bird.aboard !== 0) { k.remove([pigeon]); pigeon = 0; nextPigeon = k.stepTick + PIGEON_EVERY; return; }
        // Griippi lentää kyyhkyä hitaammin: etsivä kyyhky hidastuu niin, että sen saa kiinni.
        if (dist(bird, BATTERY) < PIGEON_NEAR && k.w.tick % 5 > 1) { bird.x = bird.px; bird.y = bird.py; }
        return;
      }
      if (pigeon !== 0) {
        if (k.w.byId.get(lately(k, pigeon)?.attacker ?? 0)?.kind === 'griffinRider') caught = true;
        pigeon = 0;
        nextPigeon = k.stepTick + PIGEON_EVERY;
      }
      if (trained && !caught && k.stepTick >= nextPigeon) sendPigeon(k);
    },
    needs: () => [...AIR_NEEDS, { kind: 'griffinRider', n: trained ? 1 : GRIFFINS }],
    done: () => trained && dived && caught && rested,
    skip(k) {
      k.remove([...catapults, ...crew, pigeon]);
      skipAir(k, GRIFFINS);
    },
    card(k) {
      const have = trained ? GRIFFINS : Math.min(GRIFFINS, k.count('griffinRider')), gun = k.alive(catapults)[0], bird = k.alive([pigeon])[0], wasted = !dived && !gun;
      return {
        titleEn: 'Air strike: the Griffin riders', titleFi: 'Ilmaisku: griippiratsastajat',
        bodyEn: `Build an Air complex (Tech tab [X], then [E]) and train ${GRIFFINS} Griffin riders [G]. Press Attack [A] and click the catapults across the river: the first strike from the air is a dive with double damage, and a new dive is ready every 10 seconds. Then catch the enemy messenger pigeon that circles there. Finally, Land [B] in a safe place: on the ground a griffin heals quickly.`,
        bodyFi: `Rakenna ilmakeskus (Kehitys-välilehti [X], sitten [E]) ja kouluta ${GRIFFINS} griippiratsastajaa [G]. Paina Hyökkää [A] ja klikkaa katapultteja joen takana: ensimmäinen isku ilmasta on syöksy, joka tekee kaksinkertaisen vahingon, ja uusi syöksy on valmis 10 sekunnin välein. Sieppaa sitten siellä kiertelevä vihollisen viestikyyhky. Laskeudu [B] lopuksi turvalliseen paikkaan: maassa griippi paranee nopeasti.`,
        tipEn: wasted ? `The catapults fell without a dive, and only a griffin's strike from the air counts. ${k.count('griffinRider') > 0 ? 'A new catapult is on its way from the enemy camp.' : 'A new one leaves the enemy camp once you have a Griffin rider.'}`
          : 'Move the Commander to the east end of the bridge: near one you see the fight and the griffins obey at once. Swordsmen and spearmen cannot reach a griffin in the air, but arrows can.',
        tipFi: wasted ? `Katapultit kaatuivat ilman syöksyä, ja vain griipin isku ilmasta kelpaa. ${k.count('griffinRider') > 0 ? 'Uusi katapultti on tulossa vihollisen leiristä.' : 'Uusi lähtee vihollisen leiristä, kun sinulla on griippiratsastaja.'}`
          : 'Siirrä komentaja sillan itäpäähän: sen lähellä näet taistelun, ja griipit tottelevat heti. Miekkamiehet ja keihäsmiehet eivät yllä ilmassa olevaan griippiin, mutta nuolet osuvat siihen.',
        checklist: [
          chk('complex', k.hasDone('airComplex'), 'Build an Air complex (Tech tab)', 'Rakenna ilmakeskus (Kehitys-välilehti)'),
          chk('flyer', trained, `Train Griffin riders (${have}/${GRIFFINS})`, `Kouluta griippiratsastajia (${have}/${GRIFFINS})`),
          chk('dive', dived, 'Dive at a catapult', 'Tee syöksyisku katapulttiin'),
          chk('pigeon', caught, 'Catch an enemy pigeon', 'Sieppaa vihollisen kyyhky'),
          chk('land', rested, 'Land [B] and rest for a moment', 'Laskeudu [B] ja lepää hetki'),
        ],
        spotlight: !trained ? airLight(k)
          : !dived && gun ? { at: vec(gun), radius: 5, key: 'air-catapult' }
            : !caught ? { at: bird && dist(bird, BATTERY) < PIGEON_NEAR ? vec(bird) : BATTERY, radius: 6, key: 'air-pigeon' }
              : { at: YARD, radius: 4, key: 'air-land' },
      };
    },
  };
}
