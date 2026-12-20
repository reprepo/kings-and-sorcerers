// Saaristotutoriaali, luku 4: Talvi ja loppu. Jää, rannan tulitus ja lopputaistelu. Täällä on myös vihollisen linnoitus.
import { setTutorialClimate } from './climate';
import { BUILDINGS, isShip } from './data';
import { halt } from './movement';
import { breaksIce } from './naval';
import { centreOf } from './places';
import { drawBuildings } from './scouts';
import { ensureFunds, rescueUnitsFromIce } from './tutorial-kit';
import { FOE_WORKS, FORT, raise, SeaFoe } from './tutorial-sea-foe';
import { chk, type SeaKit, type SeaStep } from './tutorial-sea-kit';
import { COAST_TOWER, ENEMY_BASE, HARBOUR, HOME_SEA, ISLANDS, KNOWLEDGE_SPOT, PLAYER_BASE } from './tutorial-sea-map';
import { T, TPS, type BuildingKind, type Faction, type Vec } from './types';
import { dist, tileOf, vec, type Building, type Unit } from './world';

// ---- Vihollisen pääsaari ----

/** Kuningas seisoo keskellä saarta, jotta lippulaivan maatykki (16 ruutua) yltää häneen vain aivan rannan tuntumasta. */
const KING_SPOT: Vec = { x: 76.5, y: 25.5 };
/** Näihin kuningas väistää lippulaivan tulta: jokaisesta meren paikasta katsoen ainakin yksi on kantaman ulkopuolella. */
const COVER: readonly Vec[] = [{ x: 74.5, y: 24.5 }, { x: 82.5, y: 24.5 }, { x: 79.5, y: 19.5 }];

/** Vihollisen linnoitus pääsaarella heti ottelun alussa. Palauttaa kuninkaan. Lopputaistelun puolustus täydennetään vasta vaiheessa 16. */
export function placeFoeFort(k: SeaKit): Unit {
  for (const [kind, x, y] of FORT) k.raiseFoe(kind, x, y);
  k.raiseFoe('archerTower', COAST_TOWER.x, COAST_TOWER.y);
  return k.spawnFoe('commander', KING_SPOT, { rooted: true, stance: 'whenAttacked' });
}

/** Vihollisen rantatornit, joihin laiva yltää. */
const coastTowers = (k: SeaKit): Building[] => k.foeBuildings('foe').filter((b) => b.kind === 'archerTower' || b.kind === 'cannonTower');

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

// ---- Pelaajan lähtötilanne lopputaistelussa ----

const BARRACKS_YARD: Vec = { x: 26.5, y: 63.5 };
const SUPPLY = { gold: 3000, wood: 2200, food: 40 };

/** Vaiheen 15 laiva jäi juuri nousevan puolustuksen eteen: se vetäytyy kantamien ulkopuolelle, jottei se uppoa ennen kuin pelaaja ehtii reagoida. */
const RETREAT: Vec = { x: 46.5, y: 41.5 }, GUNS_REACH = 33;
function pullBack(k: SeaKit): void {
  for (const u of k.own()) if (isShip(u.kind) && u.aboard === 0 && dist(u, ISLANDS.foe.at) < GUNS_REACH) k.place(u, k.freeSpot(u.kind, RETREAT));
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
  k.ensureBuilding('knowledgeTower', KNOWLEDGE_SPOT);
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
      return [{ kind: 'shipyard', n: 1 }, ...(gunships(k).length > 0 || ordered ? [] : [...k.researchNeeds('heavyShips'), { kind: 'flagship' as const, n: 1 }])];
    },
    done: shelled,
    skip(k) {
      k.learn('heavyShips');
      if (gunships(k).length === 0) k.ensureUnits('battleship', 1, HOME_SEA);
      for (const b of coastTowers(k)) k.raze(b);
    },
    card(k) {
      const ship = gunships(k).length > 0, yard = k.building('shipyard'), tower = coastTowers(k).find((b) => targets?.has(b.id));
      return {
        titleEn: 'Shell the enemy shore', titleFi: 'Tulita vihollisen rantaa',
        bodyEn: 'Summer is back and the ice has melted. Your Fortress is now a Castle, which the Flagship requires. Research Heavy ships [H] at the Tower of knowledge. Then click the Shipyard and build a Battleship [B] or a Flagship [F]. Sail it to the enemy island, press Attack ground [G] and click the tower on the shore. Other ships reach only 3 tiles inland.',
        bodyFi: 'Kesä palasi ja jää suli. Linnoituksesi on nyt Linna, jonka lippulaiva vaatii. Kehitä viisaiden tornissa Raskaat laivat [H]. Klikkaa sitten telakkaa ja tee Taistelulaiva [B] tai Lippulaiva [F]. Aja se vihollisen saaren edustalle, paina Ammu kohtaan [G] ja klikkaa rannan tornia. Muut laivat yltävät maalle vain 3 ruutua.',
        tipEn: 'The Battleship reaches 7 tiles and is strong against buildings. The Flagship reaches 16 tiles on land and carries its own command radius, but it is very slow.',
        tipFi: 'Taistelulaiva yltää 7 ruutua ja on vahva rakennuksia vastaan. Lippulaiva yltää maalle 16 ruutua ja tuo käskyalueen mukanaan, mutta on hyvin hidas.',
        checklist: [
          ...k.researchChecks('heavyShips', 'Heavy ships', 'Raskaat laivat'),
          chk('gunship', ship, 'Build a Battleship or a Flagship', 'Tee taistelulaiva tai lippulaiva'),
          chk('tower', shelled(k), 'Destroy a tower on the enemy shore', 'Tuhoa torni vihollisen rannalta'),
        ],
        spotlight: !ship && yard ? k.researchSpot('heavyShips', true) ?? { at: centreOf(yard), radius: 5, key: 'shell-yard' }
          : { at: tower ? centreOf(tower) : { x: COAST_TOWER.x + 1, y: COAST_TOWER.y + 1 }, radius: 5, key: 'shell-tower' },
      };
    },
  };

  // ---- 16. Lopputaistelu ----
  let foe: SeaFoe | null = null;
  const finale: SeaStep = {
    id: 'final_battle',
    enter(k) {
      pullBack(k);
      wipeRuins(k);
      foe = new SeaFoe(k);
      foe.raiseGarrison();
      for (const b of k.foeBuildings('foe')) if ((FOE_WORKS as readonly BuildingKind[]).includes(b.kind)) drawBuildings(k.w, k.me.belief!.chart, k.me.team, centreOf(b), 1); // välitavoitteet näkyvät kartalla, tornit eivät
      standardArmy(k);
      // Kertatäydennys: tämän jälkeen varat tulevat kaivoksista.
      k.foodRoom(SUPPLY.food);
      ensureFunds(k.w, SUPPLY.gold, SUPPLY.wood);
    },
    tick(k) {
      kingTakesCover(k);
      foe!.tick();
    },
    done: () => false, // ottelu päättyy kuninkaan kuolemaan
    skip() { /* viimeistä vaihetta ei voi ohittaa */ },
    card: (k) => ({
      titleEn: 'Final battle: slay the enemy King!', titleFi: 'Lopputaistelu: surmaa vihollisen kuningas!',
      bodyEn: 'The enemy King stands beside his fortress in the middle of his island. The enemy also attacks you: the first wave sets out in about three minutes, and the waves of warships, bombers and landings grow stronger. You are warned before each one, so leave some troops at home. Fallen enemies are replaced until you destroy the buildings listed below. The southwest beach is heavily defended, the northwest beach less so. Gold and wood now come only from your workers, and your own King can now die.',
      bodyFi: 'Vihollisen kuningas seisoo linnoituksensa vieressä saarensa keskellä. Vihollinen myös hyökkää: ensimmäinen aalto lähtee noin kolmen minuutin päästä, ja sotalaivojen, pommittajien ja maihinnousujen aallot kovenevat. Saat varoituksen ennen jokaista, joten jätä osa joukoista kotiin. Kaatuneiden tilalle tulee uusia, kunnes tuhoat alla luetellut rakennukset. Lounaisranta on vahvasti puolustettu, luoteisranta heikommin. Kultaa ja puuta saat nyt vain työläisiltä, ja oma kuninkaasi voi nyt kuolla.',
      tipEn: 'Build up your army and fleet first. Shell the northwest beach towers with Battleships and the Flagship, keep fighters and Anti-Air Ships beside them, and land with several full transports at once.',
      tipFi: 'Kasvata ensin armeija ja laivasto. Tulita luoteisrannan tornit taistelulaivoilla ja lippulaivalla, pidä niiden vierellä hävittäjiä ja ilmatorjuntalaivoja ja nouse maihin usealla täydellä kuljetuslaivalla yhtä aikaa.',
      checklist: [
        chk('king', k.foe.king.dead, 'Defeat the enemy King', 'Surmaa vihollisen kuningas'),
        chk('foe-barracks', !foe!.stands('barracks'), 'Destroy the barracks: no new soldiers', 'Tuhoa parakit: ei uusia sotilaita', true),
        chk('foe-shipyard', !foe!.stands('shipyard'), 'Destroy the shipyard: no new ships or landings', 'Tuhoa telakka: ei uusia laivoja eikä maihinnousuja', true),
        chk('foe-air', !foe!.stands('airComplex'), 'Destroy the air complex: no new aircraft', 'Tuhoa ilmakeskus: ei uusia lentokoneita', true),
        chk('foe-fortress', !foe!.stands('fortress'), 'Destroy the fortress: all reinforcements and waves stop', 'Tuhoa linnoitus: kaikki täydennykset ja aallot loppuvat', true),
      ],
      spotlight: { at: ENEMY_BASE, radius: 8, key: 'finale' },
    }),
  };
  return [ice, bombardment, finale];
}
