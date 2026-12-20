// Saaristotutoriaali, luku 3: Ilmasota. Torjunta, ilmakeskus, ilmataistelu ja saaren valtaus.
import { planningMap } from './belief';
import { BUILDINGS, isMain } from './data';
import { makeOrder, receiveOrder } from './orders';
import { REACH, centreOf, rectDist } from './places';
import { drawBuildings } from './scouts';
import { COMBAT_SOLDIERS } from './tutorial-kit';
import { chk, type FoeOptions, type SeaKit, type SeaNeed, type SeaStep } from './tutorial-sea-kit';
import { AIR_SPOT, ENEMY_BASE, GOLD_LANDING, GOLD_MAIN, GOLD_MINE, HOME_SEA, ISLANDS, TOWER_SPOT } from './tutorial-sea-map';
import { TPS, type Faction, type UnitKind, type Vec } from './types';
import { flies } from './units';
import { dist, vec, type Building, type Unit } from './world';

const GOLD = ISLANDS.gold.at;
const THINK = TPS;             // näin monen askeleen välein viholliset saavat uudet käskyt

// Torjunta
const RAID = 3;                // pommittajia
const RAID_HP = 0.6;           // osuus täydestä kestosta: yksi ilotulitustorni ehtii ampua ne alas
const RAID_DELAY = 3 * TPS;    // tornin valmistumisesta hyökkäykseen
const RAID_FROM = 26;          // pommittajat tulevat näin kaukaa vihollisen pääsaaren suunnasta
const RAID_NEAR = 5;           // kohde on enintään näin kaukana tornista, joten torni yltää varmasti

// Ilmakeskus ja ilmataistelu
const FIGHTERS = 3, BOMBERS = 2;
const GUARDS = 2;              // vihollisen hävittäjiä
const ALARM = 16;              // hävittäjät nousevat, kun pelaajan lentävä on näin lähellä saaren keskustaa
const CHASE = 14;              // niin kaukana saaresta ne vielä käyvät lentävien kimppuun
const OUTPOST = [['barracks', 48, 47], ['farm', 52, 54], ['scoutTower', 47, 53]] as const;

// Saaren valtaus
const CREW = 3, ESCORT = 4;    // työläiset ja sotilaat, jotka saarelle kannattaa viedä
const SURVIVORS: readonly UnitKind[] = ['swordsman', 'swordsman', 'spearman']; // ei ampujia: ne upottaisivat kuljetuslaivan rantaan
const RUINS: readonly Vec[] = [{ x: 49.5, y: 50.5 }, { x: 47.5, y: 52.5 }, { x: 53.5, y: 53.5 }, { x: 46.5, y: 48.5 }, { x: 52.5, y: 46.5 }, { x: 57.5, y: 53.5 }];
const RUIN_GAP = 5;            // eloonjäänyt ei ilmesty näin lähelle pelaajan joukkoa

/** Vihollisen sivutukikohta kultasaarella. Pystytetään heti ottelun alussa. Mikään siellä ei ammu. */
export function placeOutpost(k: SeaKit): void {
  for (const [kind, x, y] of OUTPOST) k.raiseFoe(kind, x, y);
}

/** Vihollisen lentävä tarkalleen pisteeseen (spawnFoe etsisi maata). */
function launch(k: SeaKit, kind: UnitKind, at: Vec, o: FoeOptions): Unit {
  const u = k.spawnFoe(kind, at, { hold: false, ...o });
  k.place(u, at);
  return u;
}

/** Piirtää kultasaaren pelaajan kartalle: maaston ja vihollisen pystyssä olevat rakennukset. Tuhotut pyyhitään. */
function chartGold(k: SeaKit): void {
  const b = k.me.belief!;
  for (const [id, o] of b.chart.buildings) {
    if (k.islandOf(centreOf(o)) === 'gold' && !k.w.buildings.some((x) => x.id === id && x.hp > 0)) b.chart.buildings.delete(id);
  }
  k.reveal(GOLD, 11);
  drawBuildings(k.w, b.chart, k.me.team, GOLD, 11);
}

const aircraft = (k: SeaKit): Unit[] => k.own().filter((u) => flies(u.kind));
const soldiers = (k: SeaKit): Unit[] => k.own().filter((u) => COMBAT_SOLDIERS.has(u.kind) || u.kind === 'giant');

export function chapterThree(faction: Faction): SeaStep[] {
  return [airDefense(), airComplex(faction), airBattle(), islandCapture()];
}

function airDefense(): SeaStep {
  let raid: number[] = [], readyAt = -1, launched = false, away = false;
  const tower = (k: SeaKit): Building | undefined => k.buildings('rocketTower')[0];
  const from = (t: Vec): Vec => {
    const d = dist(t, ENEMY_BASE) || 1, at = (a: number, b: number): number => Math.max(2, Math.min(98, a + ((b - a) / d) * RAID_FROM));
    return { x: at(t.x, ENEMY_BASE.x), y: at(t.y, ENEMY_BASE.y) };
  };
  /** Tornin vieressä oleva kestävin rakennus, tai torni itse: pommittajat tulevat aina tornin kantamalle. */
  const target = (k: SeaKit, t: Building): Building => {
    const near = k.w.buildings.filter((b) => b !== t && b.owner === 0 && b.done && b.hp > 0 && b.kind !== 'wall' && b.kind !== 'gate' && rectDist(centreOf(t), b) <= RAID_NEAR);
    return near.sort((a, b) => b.maxHp - a.maxHp || a.id - b.id)[0] ?? t;
  };
  return {
    id: 'air_defense',
    tick(k) {
      const t = tower(k);
      if (!t) {
        // Torni tuhoutui kesken hyökkäyksen: pommittajat odottavat merellä, kunnes uusi on valmis.
        readyAt = -1;
        if (launched && !away) k.orderFoe(k.alive(raid), { kind: 'move', points: [from(TOWER_SPOT)] });
        away = true;
        return;
      }
      away = false;
      if (readyAt < 0) readyAt = k.w.tick;
      if (k.w.tick - readyAt < RAID_DELAY) return;
      if (!launched) {
        launched = true;
        const at = from(centreOf(t));
        // Tulitila 'dontAttack': matkalla ei pommiteta mitään, vaan vasta käsketyn kohteen luona, jossa torni yltää niihin.
        for (let i = 0; i < RAID; i++) raid.push(launch(k, 'bomber', { x: at.x + (i - 1) * 1.5, y: at.y + Math.abs(i - 1) * 1.2 }, { hp: RAID_HP, stance: 'dontAttack', leash: null }).id);
      }
      if (k.w.tick % THINK !== 0) return;
      const idle = k.alive(raid).filter((u) => u.active?.kind !== 'attack' || !k.w.buildings.some((b) => b.id === u.active!.targetId && b.hp > 0));
      const goal = target(k, t);
      k.orderFoe(idle, { kind: 'attack', points: [centreOf(goal)], targetId: goal.id });
    },
    needs(k) {
      if (tower(k)) return [];
      const base: SeaNeed[] = [{ kind: 'rocketTower', n: 1 }];
      return k.buildings('archerTower', false).length > 0 ? base : [...base, { kind: 'archerTower', n: 1 }, { kind: 'worker', n: 1 }];
    },
    done: (k) => launched && k.alive(raid).length === 0,
    skip(k) {
      k.remove(raid);
      raid = [];
      if (!tower(k)) {
        const t = k.ensureBuilding('archerTower', TOWER_SPOT);
        t.kind = 'rocketTower';
        t.maxHp = t.hp = BUILDINGS.rocketTower.hp;
        t.queue = [];
      }
    },
    card(k) {
      const left = k.alive(raid), t = tower(k) ?? k.building('archerTower'), down = launched ? RAID - left.length : 0;
      return {
        titleEn: 'Air defense: the rocket tower', titleFi: 'Ilmatorjunta: ilotulitustorni',
        bodyEn: 'Enemy bombers are on their way! Click your Archer tower and upgrade it to a Rocket tower [K]. Its rockets burst in the air and hit only flying units, so keep other towers against ground troops. At sea, the Anti-air ship from the Shipyard does the same job.',
        bodyFi: 'Vihollisen pommittajat ovat tulossa! Klikkaa jousitornia ja päivitä se ilotulitustorniksi [K]. Sen ilotulitteet räjähtävät ilmassa ja osuvat vain lentäviin, joten maajoukkoja vastaan tarvitset muita torneja. Merellä saman tekee telakan ilmatorjuntalaiva.',
        tipEn: 'Archers, sorcerers and archer towers can also hit flying units. Spearmen and swordsmen cannot.',
        tipFi: 'Myös jousimiehet, velhot ja jousitornit osuvat lentäviin. Keihäsmiehet ja miekkamiehet eivät osu.',
        checklist: [
          chk('tower', k.hasDone('rocketTower'), 'Upgrade an Archer tower to a Rocket tower', 'Päivitä jousitorni ilotulitustorniksi'),
          chk('bombers', launched && left.length === 0, `Shoot down the enemy bombers (${down}/${RAID})`, `Ammu alas vihollisen pommittajat (${down}/${RAID})`),
        ],
        spotlight: left[0]
          ? { at: vec(left[0]), radius: 5.5, key: 'air-bombers' }
          : { at: t ? centreOf(t) : TOWER_SPOT, radius: 4.5, key: 'air-tower' },
      };
    },
  };
}

function airComplex(faction: Faction): SeaStep {
  const brute = faction === 'brute';
  return {
    id: 'air_complex',
    needs: (k) => [
      { kind: 'lumberMill', n: 1 }, { kind: 'blacksmith', n: 1 }, { kind: 'airComplex', n: 1 }, { kind: 'worker', n: 1 },
      ...k.researchNeeds('explosives'), { kind: 'fighter', n: FIGHTERS }, { kind: 'bomber', n: BOMBERS },
      ...(brute ? [{ kind: 'flyingWagon', n: 1 } as const] : []), // vapaaehtoiseenkin on varaa, mutta vaihe valmistuu ilman sitä
    ],
    done: (k) => k.hasDone('airComplex') && k.count('fighter') >= FIGHTERS && k.count('bomber') >= BOMBERS,
    skip(k) {
      const air = k.ensureBuilding('airComplex', AIR_SPOT), near = { x: air.x + 1.5, y: air.y + 5 };
      k.learn('explosives');
      k.ensureUnits('fighter', FIGHTERS, near);
      k.ensureUnits('bomber', BOMBERS, near);
    },
    card(k) {
      const air = k.building('airComplex'), f = Math.min(FIGHTERS, k.count('fighter')), b = Math.min(BOMBERS, k.count('bomber'));
      return {
        titleEn: 'Build an air force', titleFi: 'Rakenna ilmavoimat',
        bodyEn: `Select a worker, open the Tech tab [X] and build an Air complex [E]. It requires a Fortress, a Lumber mill and a Blacksmith, which you already have. Then train ${FIGHTERS} Fighters [H] and ${BOMBERS} Bombers [B]. Fighters hit only flying units. Bombers hit only ground units, buildings and ships.${brute ? ' As the Brute you can also build a Flying wagon [F]: a slow but very tough bomber.' : ' They require Explosives [E], researched at the Tower of knowledge.'}`,
        bodyFi: `Valitse työläinen, avaa Kehitys-välilehti [X] ja rakenna ilmakeskus [E]. Se vaatii linnoituksen, sahan ja sepän pajan, jotka sinulla jo on. Kouluta sitten ${FIGHTERS} hävittäjää [H] ja ${BOMBERS} pommittajaa [B]. Hävittäjä osuu vain lentäviin. Pommittaja osuu vain maajoukkoihin, rakennuksiin ja laivoihin.${brute ? ' Brutena voit tehdä myös lentävän vaunun [F]: se on hidas mutta erittäin kestävä pommittaja.' : ' Se vaatii viisaiden tornista kehityksen Räjähteet [E].'}`,
        tipEn: 'Aircraft are machines: they do not heal by themselves. A worker repairs them (Repair [R]).',
        tipFi: 'Ilmajoukot ovat koneita, joten ne eivät parane itsestään. Työläinen korjaa ne (Korjaa [R]).',
        checklist: [
          chk('complex', k.hasDone('airComplex'), 'Build an Air complex (Tech tab)', 'Rakenna ilmakeskus (Kehitys-välilehti)'),
          chk('fighters', f >= FIGHTERS, `Train Fighters (${f}/${FIGHTERS})`, `Kouluta hävittäjiä (${f}/${FIGHTERS})`),
          ...(brute ? [] : k.researchChecks('explosives', 'Explosives', 'Räjähteet')), // Brute kehitti ne tulilaivaa varten
          chk('bombers', b >= BOMBERS, `Train Bombers (${b}/${BOMBERS})`, `Kouluta pommittajia (${b}/${BOMBERS})`),
          ...(brute ? [chk('wagon', k.count('flyingWagon') > 0, 'Train a Flying wagon', 'Kouluta lentävä vaunu', true)] : []),
        ],
        spotlight: (air?.done && !brute ? k.researchSpot('explosives') : null) ?? { at: air ? centreOf(air) : AIR_SPOT, radius: 5, key: air?.done ? 'air-train' : 'air-build' },
      };
    },
  };
}

function airBattle(): SeaStep {
  let guards: number[] = [], risen = false;
  const houses = (k: SeaKit): Building[] => k.foeBuildings('gold');
  return {
    id: 'air_battle',
    enter: chartGold,
    tick(k) {
      const near = aircraft(k).filter((u) => dist(u, GOLD) <= ALARM), left = houses(k);
      if (!risen) {
        // Hälytys tulee lentävistä tai siitä, että sivutukikohtaan on jo osuttu (laivat, katapultit tai aiempi pommitus).
        if (near.length === 0 && left.length === OUTPOST.length && left.every((b) => b.hp >= b.maxHp)) return;
        risen = true;
        const base = left[0] ? centreOf(left[0]) : GOLD;
        for (let i = 0; i < GUARDS; i++) {
          const u = launch(k, 'fighter', { x: base.x + i * 1.6 - 0.8, y: base.y - 1 }, { leash: null });
          k.setLeash(u, { at: GOLD, r: CHASE + 5 });
          guards.push(u.id);
        }
      }
      if (k.w.tick % THINK !== 0) return;
      for (const g of k.alive(guards)) {
        if (g.target !== 0) continue;
        const prey = near.filter((u) => dist(u, GOLD) <= CHASE).sort((a, b) => dist(a, g) - dist(b, g) || a.id - b.id)[0];
        if (prey) k.orderFoe([g], { kind: 'attack', points: [vec(prey)], targetId: prey.id });
        else if (!g.active && dist(g, GOLD) > 5) k.orderFoe([g], { kind: 'move', points: [GOLD] });
      }
    },
    needs(k) {
      const out: SeaNeed[] = [{ kind: 'airComplex', n: 1 }, { kind: 'worker', n: 1 }];
      if (!risen || k.alive(guards).length > 0) out.push({ kind: 'fighter', n: FIGHTERS });
      if (houses(k).length > 0) out.push({ kind: 'bomber', n: BOMBERS });
      return out;
    },
    done: (k) => risen && k.alive(guards).length === 0 && houses(k).length === 0,
    skip(k) {
      risen = true;
      k.remove(guards);
      guards = [];
      for (const b of houses(k)) k.raze(b);
    },
    card(k) {
      const up = k.alive(guards), left = houses(k), shot = risen ? GUARDS - up.length : 0, razed = OUTPOST.length - left.length;
      return {
        titleEn: 'Battle in the air', titleFi: 'Ilmataistelu',
        bodyEn: 'The big gold mine on the middle island belongs to an enemy outpost. Send your Fighters there first: choose Attack area [A] and click the island. Enemy fighters take off when you get close. Send the Bombers only when the sky is clear, and right-click a building to bomb it.',
        bodyFi: 'Keskisaaren ison kultakaivoksen vieressä on vihollisen sivutukikohta. Lähetä sinne ensin hävittäjät: valitse Hyökkää alueelle [A] ja klikkaa saarta. Vihollisen hävittäjät nousevat vastaan, kun lähestyt. Lähetä pommittajat vasta, kun ilma on puhdas, ja pommita rakennusta klikkaamalla sitä oikealla.',
        tipEn: 'Give orders while the aircraft are still at home: far away, they must wait for a messenger. Lost aircraft can be trained again at the Air complex.',
        tipFi: 'Anna käskyt, kun ilmajoukot ovat vielä kotona: kaukana ne joutuvat odottamaan viestinviejää. Menetetyt ilmajoukot voit kouluttaa uudestaan ilmakeskuksessa.',
        checklist: [
          chk('guards', risen && up.length === 0, `Shoot down the enemy fighters (${shot}/${GUARDS})`, `Ammu alas vihollisen hävittäjät (${shot}/${GUARDS})`),
          chk('outpost', left.length === 0, `Destroy the outpost buildings (${razed}/${OUTPOST.length})`, `Tuhoa sivutukikohdan rakennukset (${razed}/${OUTPOST.length})`),
        ],
        spotlight: up[0]
          ? { at: vec(up[0]), radius: 5.5, key: 'battle-guards' }
          : risen && left[0]
            ? { at: centreOf(left[0]), radius: 5, key: `battle-house-${left[0].id}` }
            : { at: GOLD, radius: 8, key: 'battle-island' },
      };
    },
  };
}

function islandCapture(): SeaStep {
  let survivors: number[] = [], count = 0, landed = false, delivered = false;
  const empty = new Set<number>();  // kultasaarella ilman kuormaa olleet työläiset: kotoa tuotu kuorma ei kelpaa
  const loaded = new Set<number>(); // kultasaarelta haettua kultaa kantavat työläiset
  const site = (k: SeaKit): Building | undefined =>
    k.w.buildings.find((b) => b.owner === 0 && b.hp > 0 && isMain(b.kind) && k.islandOf(centreOf(b)) === 'gold');
  const crew = (k: SeaKit): Unit[] => k.own('worker').filter((u) => k.ashore(u, 'gold'));
  return {
    id: 'island_capture',
    enter(k) {
      chartGold(k);
      if (k.mainOn('gold')) return; // saari on jo vallattu
      const taken = [...k.own().filter((u) => k.ashore(u, 'gold')), ...k.w.buildings.filter((b) => b.owner === 0 && k.islandOf(centreOf(b)) === 'gold').map(centreOf)];
      const spots = RUINS.filter((r) => taken.every((p) => dist(p, r) >= RUIN_GAP));
      SURVIVORS.slice(0, spots.length).forEach((kind, i) => survivors.push(k.spawnFoe(kind, spots[i]!, { hold: false }).id));
      count = survivors.length;
    },
    tick(k) {
      const main = k.mainOn('gold');
      landed ||= site(k) !== undefined || (crew(k).length >= CREW && soldiers(k).filter((u) => k.ashore(u, 'gold')).length >= ESCORT);
      for (const u of crew(k)) {
        if (u.carrying === 'gold') { if (empty.has(u.id)) loaded.add(u.id); continue; }
        empty.add(u.id);
        // Kuorma katoaa kädestä vain luovutettaessa, ja luovuttaja seisoo päärakennuksen vieressä.
        if (loaded.delete(u.id) && main && rectDist(u, main) <= REACH + 0.5) delivered = true;
      }
    },
    needs(k) {
      // Varaa on kumpaankin kuljetukseen: pelaaja valitsee laivan tai ilmakuljetuksen.
      const out: SeaNeed[] = [{ kind: 'worker', n: CREW + 1 }, { kind: 'shipyard', n: 1 }, { kind: 'transportShip', n: 1 }, { kind: 'airTransport', n: 1 }];
      const short = ESCORT - soldiers(k).length;
      if (short > 0 && k.alive(survivors).length > 0) out.push({ kind: 'swordsman', n: k.count('swordsman') + short });
      // Kodin päärakennus ei kelpaa: tarvitaan yksi lisää, kunnes kultasaarella on työmaa.
      if (!site(k)) out.push({ kind: 'main', n: k.buildings('main', false).length + 1 });
      return out;
    },
    done: (k) => delivered && k.mainOn('gold') !== undefined,
    skip(k) {
      k.remove(survivors);
      survivors = [];
      k.ensureUnits('transportShip', 1, HOME_SEA);
      const have = site(k);
      if (!have) k.giveBuilding('main', GOLD_MAIN); else if (!have.done) k.finish(have);
      for (let n = crew(k).length; n < CREW; n++) { k.foodRoom(1); k.giveUnit('worker', GOLD_LANDING); }
      k.syncBelief();
      const idle = crew(k).filter((u) => u.gather === null), chart = planningMap(k.me.belief!);
      const order = makeOrder(k.w, 0, { unitIds: idle.map((u) => u.id), kind: 'gather', points: [{ x: GOLD_MINE.x + 1.5, y: GOLD_MINE.y + 1.5 }] }, idle, chart);
      for (const u of idle) receiveOrder(k.w, u, order);
    },
    card(k) {
      const foes = k.alive(survivors), main = site(k), done = k.mainOn('gold') !== undefined, { gold, wood } = BUILDINGS.main.cost;
      const ship = k.own('transportShip', 'airTransport')[0], down = count - foes.length;
      return {
        titleEn: 'Capture the gold island', titleFi: 'Valtaa kultasaari',
        bodyEn: `Now take the gold! Select ${CREW} workers and ${ESCORT} soldiers, right-click a Transport ship to board it, sail to the island, press Unload [T] and click the shore. An Air transport from the Air complex works too. Defeat the surviving enemy soldiers first, because workers flee from them. Then build a Town hall next to the mine (${gold} gold, ${wood} wood) and send the workers to gather gold.`,
        bodyFi: `Nyt kulta on otettavissa! Valitse ${CREW} työläistä ja ${ESCORT} sotilasta, klikkaa kuljetuslaivaa oikealla, purjehdi saarelle, paina Pura [T] ja klikkaa rantaa. Myös ilmakeskuksen ilmakuljetus käy. Voita ensin eloonjääneet vihollissotilaat, sillä työläiset pakenevat niitä. Rakenna sitten kaivoksen viereen päärakennus (${gold} kultaa, ${wood} puuta) ja käske työläiset hakemaan kultaa.`,
        tipEn: 'Take the King along: his command radius travels with the ship, so units on the island obey at once. Later the new Town hall gives the island its own command radius.',
        tipFi: 'Ota kuningas mukaan: hänen käskyalueensa kulkee laivassa, joten joukot tottelevat saarella heti. Valmis päärakennus tuo saarelle oman käskyalueen.',
        checklist: [
          chk('land', landed, `Land ${CREW} workers and ${ESCORT} soldiers on the gold island`, `Vie kultasaarelle ${CREW} työläistä ja ${ESCORT} sotilasta`),
          ...(count > 0 ? [chk('survivors', foes.length === 0, `Defeat the surviving enemy soldiers (${down}/${count})`, `Voita eloonjääneet vihollissotilaat (${down}/${count})`)] : []),
          chk('main', done, 'Build a Town hall on the gold island', 'Rakenna päärakennus kultasaarelle'),
          chk('gold', delivered && done, 'Bring the first load of gold to it', 'Tuo siihen ensimmäinen kultakuorma'),
        ],
        spotlight: done
          ? { at: { x: GOLD_MINE.x + 1.5, y: GOLD_MINE.y + 1.5 }, radius: 4.5, key: 'capture-gold' }
          : main
            ? { at: centreOf(main), radius: 4.5, key: 'capture-site' }
            : !landed && crew(k).length === 0
              ? ship && ship.cargo.length === 0 && dist(ship, GOLD) > 14
                ? { at: vec(ship), radius: 4.5, key: 'capture-load' }
                : { at: GOLD_LANDING, radius: 5, key: 'capture-land' }
              : foes[0]
                ? { at: vec(foes[0]), radius: 5, key: 'capture-survivors' }
                : { at: { x: Math.floor(GOLD_MAIN.x) + 1.5, y: Math.floor(GOLD_MAIN.y) + 1.5 }, radius: 4.5, key: 'capture-main' },
      };
    },
  };
}
