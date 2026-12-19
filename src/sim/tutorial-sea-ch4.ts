// Saaristotutoriaali, luku 4: Talvi ja loppu. Jää, rannan tulitus ja lopputaistelu. Täällä on myös vihollisen linnoitus.
import { canPlaceOn } from './buildings';
import { setTutorialClimate } from './climate';
import { BUILDINGS, isShip } from './data';
import { halt } from './movement';
import { breaksIce } from './naval';
import { centreOf } from './places';
import { drawBuildings } from './scouts';
import { ensureFunds, findFreeBuildSpot, rescueUnitsFromIce } from './tutorial-kit';
import { chk, type FoeOptions, type SeaKit, type SeaStep } from './tutorial-sea-kit';
import { COAST_TOWER, ENEMY_BASE, HARBOUR, HOME_SEA, ISLANDS, PLAYER_BASE } from './tutorial-sea-map';
import { T, TPS, type BuildingKind, type Faction, type UnitKind, type Vec } from './types';
import { dist, maxHpOf, tileOf, vec, type Building, type Unit } from './world';

// ---- Vihollisen pääsaari ----

/** Kuningas seisoo keskellä saarta, jotta lippulaivan maatykki (16 ruutua) yltää häneen vain aivan rannan tuntumasta. */
const KING_SPOT: Vec = { x: 76.5, y: 25.5 };
/** Näihin kuningas väistää lippulaivan tulta: jokaisesta meren paikasta katsoen ainakin yksi on kantaman ulkopuolella. */
const COVER: readonly Vec[] = [{ x: 74.5, y: 24.5 }, { x: 82.5, y: 24.5 }, { x: 79.5, y: 19.5 }];
/** Linnoitus ja parakit näkyvät alusta asti: vasen yläruutu. */
const FORT: readonly [BuildingKind, number, number][] = [['fortress', 78, 22], ['barracks', 81, 26]];

/** Lopputaistelun tornit: lounaisranta vahva, luoteisranta heikko, loput kuninkaan ympärillä. Rantatorni (COAST_TOWER) on näiden lisäksi. */
const TOWER_PLACES: readonly [BuildingKind, number, number][] = [
  ['cannonTower', 68, 31], ['archerTower', 70, 35], ['cannonTower', 72, 30],
  ['archerTower', 69, 14],
  ['archerTower', 76, 18], ['cannonTower', 73, 26],
  ['rocketTower', 75, 21], ['rocketTower', 75, 28],
];
interface Post { at: Vec; o: FoeOptions; units: readonly UnitKind[] }
/** Vartiojoukot. Maajoukot ja hävittäjät saavat ajaa takaa liekansa verran; taistelulaiva pitää paikkansa. Mikään lieka ei yllä kultasaarelle. */
const POSTS: readonly Post[] = [
  // Lounaisranta
  { at: { x: 68.5, y: 34.5 }, o: { hold: false, leash: 10 }, units: ['swordsman', 'swordsman', 'spearman', 'spearman', 'archer', 'archer'] },
  { at: { x: 71.5, y: 33.5 }, o: { leash: 6 }, units: ['catapult', 'archer'] },
  // Luoteisranta
  { at: { x: 69.5, y: 16.5 }, o: { hold: false, leash: 10 }, units: ['swordsman', 'spearman', 'spearman', 'archer'] },
  // Linnoitus
  { at: { x: 75.5, y: 24.5 }, o: { hold: false, leash: 10 }, units: ['swordsman', 'swordsman', 'spearman', 'spearman', 'spearman', 'cavalry'] },
  { at: { x: 77.5, y: 26.5 }, o: { hold: false, leash: 8 }, units: ['archer', 'archer', 'archer', 'archer', 'catapult', 'spearman'] },
  // Laivat rantojen edustalla
  { at: { x: 61.5, y: 34.5 }, o: { leash: 5 }, units: ['battleship'] },
  { at: { x: 63.5, y: 37.5 }, o: { hold: false, leash: 5 }, units: ['fighterShip', 'fighterShip'] },
  { at: { x: 62.5, y: 11.5 }, o: { hold: false, leash: 6 }, units: ['fighterShip', 'antiAirShip'] },
  // Ilmajoukot
  { at: { x: 77.5, y: 20.5 }, o: { hold: false, leash: 12 }, units: ['fighter', 'fighter', 'fighter'] },
];

/** Pystyttää vihollisen rakennuksen annettuun kohtaan tai sen viereen, jos pelaaja on rakentanut tielle. */
function raise(k: SeaKit, kind: BuildingKind, x: number, y: number): void {
  const free = (p: Vec): boolean => canPlaceOn(k.w.ground[1]!, kind, p, 'archipelago') === 'ok';
  const at = free({ x, y }) ? { x, y } : findFreeBuildSpot(k.w, kind, { x, y });
  if (free(at)) k.raiseFoe(kind, at.x, at.y);
}
const standing = (k: SeaKit, kind: BuildingKind): boolean => k.foeBuildings('foe').some((b) => b.kind === kind);

/** Vihollisen linnoitus pääsaarella heti ottelun alussa. Palauttaa kuninkaan. Lopputaistelun puolustus täydennetään vasta vaiheessa 16. */
export function placeFoeFort(k: SeaKit): Unit {
  for (const [kind, x, y] of FORT) k.raiseFoe(kind, x, y);
  k.raiseFoe('archerTower', COAST_TOWER.x, COAST_TOWER.y);
  return k.spawnFoe('commander', KING_SPOT, { rooted: true, stance: 'whenAttacked' });
}

/** Vihollisen rantatornit, joihin laiva yltää. */
const coastTowers = (k: SeaKit): Building[] => k.foeBuildings('foe').filter((b) => b.kind === 'archerTower' || b.kind === 'cannonTower');

/** Saarta vartioiva laiva ja sen oma paikka. */
interface Picket { ship: Unit; at: Vec; r: number }

/** Lopputaistelun puolustus: tornit, joukot, laivat ja hävittäjät. Pelaajan jo tuhoama linnoitus rakentuu uudestaan. Palauttaa liikkuvat laivat. */
function raiseGarrison(k: SeaKit): Picket[] {
  const pickets: Picket[] = [];
  for (const [kind, x, y] of FORT) if (!standing(k, kind)) raise(k, kind, x, y);
  for (const [kind, x, y] of TOWER_PLACES) raise(k, kind, x, y);
  for (const { at, o, units } of POSTS) for (const kind of units) {
    const u = k.spawnFoe(kind, at, o);
    if (isShip(kind) && o.hold === false && o.leash) pickets.push({ ship: u, at: vec(u), r: o.leash });
  }
  k.foe.king.hp = maxHpOf(k.w, k.foe.king);
  return pickets;
}

/** Kuningas väistää lippulaivaa, joka ampuu häntä kaukaa mereltä: muuten yksi laiva ratkaisisi lopputaistelun. Muuten hän pysyy paikallaan. */
function kingTakesCover(k: SeaKit): void {
  const king = k.foe.king;
  if (!king.active) king.rooted = true;
  const by = k.w.byId.get(king.attacker);
  if (!by || by.kind !== 'flagship' || k.w.tick - king.attackedAt > TPS || dist(by, king) < 10) return;
  const to = COVER.reduce((a, b) => (dist(b, by) > dist(a, by) ? b : a));
  if (dist(king, to) < 1.5 || (king.active && dist(king.active.dest, to) < 1.5)) return;
  king.rooted = false;
  k.orderFoe([king], { kind: 'move', points: [to] });
}

const COAST_WATCH = 33;          // näin kaukana saaren keskeltä rantaa tulittavan laivan kimppuun käydään
const HUNT_TICKS = 5 * TPS;

/** Vihollisen laivat käyvät saarta tulittavan taistelulaivan tai lippulaivan kimppuun ja palaavat sitten paikoilleen. */
function defendCoast(k: SeaKit, pickets: readonly Picket[]): void {
  const raider = k.own('battleship', 'flagship')
    .filter((u) => k.w.tick - u.foughtAt <= HUNT_TICKS && dist(u, ISLANDS.foe.at) <= COAST_WATCH)
    .sort((a, b) => dist(a, ISLANDS.foe.at) - dist(b, ISLANDS.foe.at))[0];
  for (const { ship, at, r } of pickets) {
    k.setLeash(ship, raider ? { at: ISLANDS.foe.at, r: COAST_WATCH + 1 } : { at, r });
    if (raider && ship.target === 0) k.orderFoe([ship], { kind: 'attack', points: [vec(raider)], targetId: raider.id });
  }
}

// ---- Pelaajan lähtötilanne lopputaistelussa ----

const BARRACKS_YARD: Vec = { x: 26.5, y: 63.5 };
const SUPPLY = { gold: 3000, wood: 2200, food: 40 };

/** Vaiheen 15 laiva jäi juuri nousevan puolustuksen eteen: se vetäytyy kantamien ulkopuolelle, jottei se uppoa ennen kuin pelaaja ehtii reagoida. */
const RETREAT: Vec = { x: 46.5, y: 41.5 };
function pullBack(k: SeaKit): void {
  for (const u of k.own()) if (isShip(u.kind) && u.aboard === 0 && dist(u, ISLANDS.foe.at) < COAST_WATCH) k.place(u, k.freeSpot(u.kind, RETREAT));
  k.syncBelief();
}

/** Pelaaja näki tornin sortuvan, mutta perääntynyt laiva ei enää näe rauniota: tuhotut rakennukset pyyhitään kartalta. */
function wipeRuins(k: SeaKit): void {
  const { buildings } = k.me.belief!.chart;
  for (const id of buildings.keys()) if (!k.w.buildings.some((b) => b.id === id && b.hp > 0)) buildings.delete(id);
}

/** Kohtuullinen perusarmeija: vain puuttuvat lisätään, joten myös suoraan lopputaisteluun aloittava saa reilun alun. */
function standardArmy(k: SeaKit): void {
  k.ensureBuilding('barracks', { x: 28, y: 70 });
  k.ensureBuilding('lumberMill', { x: 18, y: 68 });
  k.ensureBuilding('blacksmith', { x: 29, y: 75 });
  k.ensureBuilding('manaFountain', { x: 22, y: 66 });
  k.ensureShipyard();
  const air = k.ensureBuilding('airComplex', { x: 33, y: 72 });
  k.ensureUnits('worker', 8, { x: 19.5, y: 74.5 });
  k.ensureUnits('messenger', 2, PLAYER_BASE);
  k.ensureUnits('sorcerer', 1, BARRACKS_YARD);
  k.ensureUnits('archer', 4, BARRACKS_YARD);
  k.ensureUnits('spearman', 2, BARRACKS_YARD);
  const line = k.own('swordsman', 'cavalry', 'giant').length;
  k.ensureUnits('swordsman', k.count('swordsman') + Math.max(0, 4 - line), BARRACKS_YARD);
  k.ensureUnits('transportShip', 2, HOME_SEA);
  k.ensureUnits('fighterShip', 2, HOME_SEA);
  if (k.count('flagship') === 0) k.ensureUnits('battleship', 1, HOME_SEA);
  const pad = { x: air.x + 1.5, y: air.y + 5 };
  k.ensureUnits('fighter', 3, pad);
  k.ensureUnits('bomber', 2, pad);
}

/** Siirtää jäällä olevat maalle ennen sulamista. Siirretyt laskevat reittinsä uudestaan. */
function leaveIce(k: SeaKit): void {
  const before = new Map(k.w.units.map((u) => [u.id, tileOf(u, k.w.mapSize)]));
  rescueUnitsFromIce(k.w);
  for (const u of k.w.units) if (before.get(u.id) !== tileOf(u, k.w.mapSize)) { halt(u); u.navTile = -1; }
}

const ICE_TILES = 2; // näin monta jääruutua pelaajan laivojen pitää rikkoa
const ICE_OUT = 3;   // tai näin kauas jäihin jääneen laivan ajaa: uloimmasta ruudusta merelle lähtevä ei riko enää yhtään uutta
const ICE_SHOW = 6 * TPS;
const ICE_SPOT: Vec = { x: HARBOUR.x, y: 55.5 };

export function chapterFour(faction: Faction): SeaStep[] {
  // ---- 14. Talvi ja jää ----
  let broken = 0;        // pelaajan laivojen rikkomat jääruudut
  let through = false;   // jokin laiva on ajanut jään läpi
  let passedAt = 0;      // milloin: kesä palaa vasta hetken päästä, jotta railon ehtii nähdä
  const frozen = new Map<number, Vec>(); // talven alkaessa jään keskellä olleet laivat ja niiden paikat
  let continued = false;
  const breakers = (k: SeaKit): Unit[] => k.own().filter(breaksIce);
  const ice: SeaStep = {
    id: 'winter_ice',
    enter(k) {
      setTutorialClimate(k.w, 'winter', false, { announce: true });
      for (const u of breakers(k)) if (k.w.ground[0]![tileOf(u, k.w.mapSize)] === T.ICE) frozen.set(u.id, vec(u));
    },
    tick(k) {
      // Ensimmäisellä askeleella rikkoutuu jää, joka jäätyi paikallaan olevien laivojen alle.
      if (k.stepTick <= 1) return;
      const under = new Set(breakers(k).map((u) => tileOf(u, k.w.mapSize)));
      broken += k.w.climate.iceBreaks.filter((b) => b.lead && under.has(b.tile)).length;
      through ||= broken >= ICE_TILES || breakers(k).some((u) => frozen.has(u.id) && dist(u, frozen.get(u.id)!) >= ICE_OUT);
      if (through && passedAt === 0) passedAt = k.stepTick;
    },
    needs: (k) => [{ kind: 'shipyard', n: 1 }, ...(breakers(k).length > 0 ? [] : [{ kind: 'transportShip' as const, n: 1 }])],
    done: (k) => continued || (through && k.stepTick - passedAt >= ICE_SHOW),
    onContinue() { continued = true; },
    skip() { /* kesä palaa seuraavan vaiheen alussa */ },
    card(k) {
      const yard = k.building('shipyard'), noble = faction === 'noble';
      return {
        titleEn: 'Winter: break the ice', titleFi: 'Talvi: riko jäätä',
        bodyEn: 'Winter is here, and a rim of ice 3 tiles wide has formed around every island. Sail a ship through it: from the harbour out to sea, or from the sea to a shore. In ice, ships move at half speed and leave a lane of open water behind them. Units can walk on the ice, but anyone caught in the lane drowns. Press Continue if you want to move on.',
        bodyFi: 'Talvi on tullut, ja jokaisen saaren ympärille on jäätynyt 3 ruudun reunus. Aja laiva sen läpi: satamasta merelle tai mereltä rantaan. Laiva kulkee jäässä puolella nopeudella ja jättää taakseen avoimen railon. Jäällä voi kävellä, mutta railoon joutunut hukkuu. Paina Jatka, jos haluat siirtyä eteenpäin.',
        tipEn: noble ? 'A submarine does not break the ice: it dives under it at full speed.' : 'The open sea never freezes, so you cannot walk from island to island.',
        tipFi: noble ? 'Sukellusvene ei riko jäätä, vaan sukeltaa sen alta täydellä nopeudella.' : 'Avomeri ei jäädy koskaan, joten jäätä pitkin ei pääse saarelta toiselle.',
        checklist: [chk('ice', through, 'Sail a ship through the ice', 'Aja laiva jään läpi')],
        spotlight: breakers(k).length === 0 && yard ? { at: centreOf(yard), radius: 5, key: 'ice-yard' } : { at: ICE_SPOT, radius: 5.5, key: 'ice-rim' },
        canContinue: true,
      };
    },
  };

  // ---- 15. Rannan tulitus ----
  let targets: Set<number> | null = null; // rantatornit vaiheen alussa
  const gunships = (k: SeaKit): Unit[] => k.own('battleship', 'flagship');
  const shelled = (k: SeaKit): boolean => targets !== null && coastTowers(k).filter((b) => targets!.has(b.id)).length < targets.size;
  const bombardment: SeaStep = {
    id: 'bombardment',
    enter(k) {
      leaveIce(k);
      setTutorialClimate(k.w, 'summer', false, { announce: true });
      const main = k.buildings('main').find((b) => b.kind === 'castle') ?? k.mainOn('home') ?? k.buildings('main')[0] ?? k.giveBuilding('fortress', PLAYER_BASE);
      if (main.kind !== 'castle') { main.kind = 'castle'; main.maxHp = BUILDINGS.castle.hp; main.hp = main.maxHp; main.queue = main.queue.filter((q) => q.kind !== 'fortress' && q.kind !== 'castle'); }
      k.reveal(ISLANDS.foe.at, ISLANDS.foe.r + 5);
      if (coastTowers(k).length === 0) raise(k, 'archerTower', COAST_TOWER.x, COAST_TOWER.y);
      targets = new Set(coastTowers(k).map((b) => b.id));
      for (const b of coastTowers(k)) drawBuildings(k.w, k.me.belief!.chart, k.me.team, centreOf(b), 2); // kohteen voi klikata jo ennen kuin laiva näkee sen
    },
    needs(k) {
      const ordered = k.w.buildings.some((b) => b.owner === 0 && b.queue.some((q) => (q.kind === 'battleship' || q.kind === 'flagship') && !q.unpaid));
      // Lippulaivan varat ja ruokatila riittävät myös taistelulaivaan, joten pelaaja saa valita.
      return [{ kind: 'shipyard', n: 1 }, ...(gunships(k).length > 0 || ordered ? [] : [{ kind: 'flagship' as const, n: 1 }])];
    },
    done: shelled,
    skip(k) {
      if (gunships(k).length === 0) k.ensureUnits('battleship', 1, HOME_SEA);
      for (const b of coastTowers(k)) k.raze(b);
    },
    card(k) {
      const ship = gunships(k).length > 0, yard = k.building('shipyard'), tower = coastTowers(k).find((b) => targets?.has(b.id));
      return {
        titleEn: 'Shell the enemy shore', titleFi: 'Tulita vihollisen rantaa',
        bodyEn: 'Summer is back and the ice has melted. Your Fortress is now a Castle, which unlocks the Flagship. Click the Shipyard and build a Battleship [B] or a Flagship [F]. Sail it to the enemy island, press Attack ground [G] and click the tower on the shore. Of all ships, only these two can fire at land.',
        bodyFi: 'Kesä palasi ja jää suli. Linnoituksesi on nyt Linna, joten voit tehdä myös lippulaivan. Klikkaa telakkaa ja tee Taistelulaiva [B] tai Lippulaiva [F]. Aja se vihollisen saaren edustalle, paina Ammu kohtaan [G] ja klikkaa rannan tornia. Laivoista vain nämä kaksi ampuvat maalle.',
        tipEn: 'The Battleship reaches 7 tiles and is strong against buildings. The Flagship reaches 16 tiles on land and carries its own command radius.',
        tipFi: 'Taistelulaiva yltää 7 ruutua ja on vahva rakennuksia vastaan. Lippulaiva yltää maalle 16 ruutua ja tuo käskyalueen mukanaan.',
        checklist: [
          chk('gunship', ship, 'Build a Battleship or a Flagship', 'Tee taistelulaiva tai lippulaiva'),
          chk('tower', shelled(k), 'Destroy a tower on the enemy shore', 'Tuhoa torni vihollisen rannalta'),
        ],
        spotlight: !ship && yard ? { at: centreOf(yard), radius: 5, key: 'shell-yard' }
          : { at: tower ? centreOf(tower) : { x: COAST_TOWER.x + 1, y: COAST_TOWER.y + 1 }, radius: 5, key: 'shell-tower' },
      };
    },
  };

  // ---- 16. Lopputaistelu ----
  let pickets: Picket[] = [];
  const finale: SeaStep = {
    id: 'final_battle',
    enter(k) {
      pullBack(k);
      wipeRuins(k);
      pickets = raiseGarrison(k);
      standardArmy(k);
      // Kertatäydennys: tämän jälkeen varat tulevat kaivoksista.
      k.foodRoom(SUPPLY.food);
      ensureFunds(k.w, SUPPLY.gold, SUPPLY.wood);
    },
    tick(k) {
      kingTakesCover(k);
      if (k.w.tick % HUNT_TICKS === 0) defendCoast(k, pickets);
    },
    done: () => false, // ottelu päättyy kuninkaan kuolemaan
    skip() { /* viimeistä vaihetta ei voi ohittaa */ },
    card: (k) => ({
      titleEn: 'Final battle: slay the enemy King!', titleFi: 'Lopputaistelu: surmaa vihollisen kuningas!',
      bodyEn: 'The enemy King stands beside his fortress in the middle of his island. Use any means you like: ships, landings, aircraft, magic or forgeries. The southwest beach is heavily defended, the northwest beach less so. The enemy guards its island but never attacks yours, so take your time to build an army and land as often as you need. Gold and wood now come only from your workers, and your own King can now die.',
      bodyFi: 'Vihollisen kuningas seisoo linnoituksensa vieressä saarensa keskellä. Valitse keinot itse: laivat, maihinnousut, ilmajoukot, taikuus tai väärennökset. Lounaisranta on vahvasti puolustettu, luoteisranta heikommin. Vihollinen vartioi saartaan mutta ei hyökkää sinun saarillesi, joten kokoa armeija rauhassa ja nouse maihin niin monta kertaa kuin tarvitset. Kultaa ja puuta saat nyt vain työläisiltä, ja oma kuninkaasi voi nyt kuolla.',
      tipEn: 'Sink the enemy ships first, shell the beach towers with Battleships, and only then bring in the transports.',
      tipFi: 'Upota ensin vihollisen laivat, tulita rannan tornit taistelulaivoilla ja tuo kuljetuslaivat vasta sitten.',
      checklist: [chk('king', k.foe.king.dead, 'Defeat the enemy King', 'Surmaa vihollisen kuningas')],
      spotlight: { at: ENEMY_BASE, radius: 8, key: 'finale' },
    }),
  };
  return [ice, bombardment, finale];
}
