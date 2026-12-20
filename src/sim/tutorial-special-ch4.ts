// Erikoisjoukkotutoriaali, luku 4: Loppu. Lopputaistelu linnoitusta vastaan. Aallot, täydennykset ja leiri ovat tiedostossa tutorial-special-foe.ts.
import { centreOf } from './places';
import { drawBuildings } from './scouts';
import { ensureFunds } from './tutorial-kit';
import { raiseCastle } from './tutorial-special-ch3';
import { FOE_WORKS, type FoeWork } from './tutorial-special-foe';
import { BREAKERS, chk, type SpecialKit, type SpecialStep } from './tutorial-special-kit';
import { AIR_SPOT, ENEMY_BASE, KNOWLEDGE_SPOT, SANCTUM_SPOT, TECH_SPOT, WALL_X, WORKSHOP_SPOT, YARD } from './tutorial-special-map';
import type { BuildingKind, Faction, UnitKind, Vec } from './types';

/** Kertatäydennys vaiheen alussa: tämän jälkeen varat tulevat kaivoksista. */
const SUPPLY = { gold: 3000, wood: 2200, food: 40 };

/** Vakiotukikohta: kaikki, mitä aiemmissa vaiheissa on rakennettu. Vain puuttuvat lisätään. */
const BASE: readonly [BuildingKind, Vec][] = [
  ['barracks', { x: 21, y: 49 }], ['lumberMill', { x: 16, y: 37 }], ['archerTower', { x: 30, y: 44 }], ['blacksmith', TECH_SPOT], ['stable', TECH_SPOT], ['knowledgeTower', KNOWLEDGE_SPOT],
  ['manaFountain', SANCTUM_SPOT], ['workshop', WORKSHOP_SPOT], ['airComplex', AIR_SPOT],
];
/** Vakiojoukot: myös suoraan lopputaisteluun aloittava saa reilun alun, jossa on mukana jokainen opetettu joukko. */
const ARMY: readonly [UnitKind, number][] = [
  ['worker', 8], ['messenger', 2], ['minicommander', 1], ['sorcerer', 1],
  ['swordsman', 4], ['spearman', 3], ['archer', 6], ['shieldBearer', 2], ['centaur', 3], ['catapult', 1],
];
function standardArmy(k: SpecialKit): void {
  raiseCastle(k);
  for (const [kind, at] of BASE) k.ensureBuilding(kind, at);
  for (const [kind, n] of ARMY) k.ensureUnits(kind, n, YARD);
  const { raider, mage, breaker, flyer } = k.kinds;
  for (const [kind, n] of [[raider, 1], [mage, 1], [breaker, BREAKERS[k.faction]], [flyer, 1]] as const) k.ensureUnits(kind, n, YARD);
}

/** Puolustus nousee yllättäen täyteen: muurin sisään jääneet pelaajan joukot palaavat kotipihaan eivätkä jää sen keskelle. */
function pullBack(k: SpecialKit): void {
  for (const u of k.own()) if (u.x > WALL_X - 1 && u.aboard === 0) { u.burrowed = false; k.place(u, k.freeSpot(u.kind, YARD)); }
  k.syncBelief();
}

/** Linnoituksen tuotantorakennukset pelaajan kartalle ajantasaisina: tuhotut raunioiksi jääneet merkit pyyhitään, tornit eivät näy. */
function showWorks(k: SpecialKit): void {
  const { chart } = k.me.belief!;
  for (const id of chart.buildings.keys()) if (!k.w.buildings.some((b) => b.id === id && b.hp > 0)) chart.buildings.delete(id);
  for (const b of k.w.buildings) if (b.owner === 1 && b.hp > 0 && (FOE_WORKS as readonly BuildingKind[]).includes(b.kind)) drawBuildings(k.w, chart, k.me.team, centreOf(b), 1);
}

const WORK_TEXTS: readonly [FoeWork, string, string][] = [
  ['barracks', 'Destroy the barracks: no new foot soldiers', 'Tuhoa parakit: ei uusia jalkaväen joukkoja'],
  ['stable', 'Destroy the stable: no new cavalry or centaurs', 'Tuhoa talli: ei uusia ratsumiehiä eikä kentaureja'],
  ['workshop', 'Destroy the workshop: no new siege machines', 'Tuhoa työpaja: ei uusia piirityskoneita'],
  ['airComplex', 'Destroy the air complex: no new flyers', 'Tuhoa ilmakeskus: ei uusia lentäjiä'],
  ['fortress', 'Destroy the fortress: all reinforcements and waves stop', 'Tuhoa linnoitus: kaikki täydennykset ja aallot loppuvat'],
];

export function chapterFour(faction: Faction): SpecialStep[] {
  const brute = faction === 'brute';
  return [{
    id: 'final_battle',
    enter(k) {
      pullBack(k);
      k.army.beginFinale(k.resumed);
      showWorks(k);
      standardArmy(k);
      k.foodRoom(SUPPLY.food);
      ensureFunds(k.w, SUPPLY.gold, SUPPLY.wood);
      k.syncBelief();
    },
    done: () => false, // ottelu päättyy kuninkaan kuolemaan
    skip() { /* viimeistä vaihetta ei voi ohittaa */ },
    card: (k) => ({
      titleEn: 'Final battle: slay the enemy King!', titleFi: 'Lopputaistelu: surmaa vihollisen kuningas!',
      bodyEn: 'Everything you have learned is now yours to use. The enemy King stands in front of his fortress behind the wall. A new army has gathered in the camp and sets out in about two and a half minutes; the next waves grow stronger twice. You are warned 20 seconds before each one, and your own King can die. Gold and wood now come only from your workers.',
      bodyFi: 'Kaikki oppimasi on nyt käytössäsi. Vihollisen kuningas seisoo linnoituksensa edessä muurin takana. Leiriin on kerääntynyt uusi armeija, joka lähtee liikkeelle noin kahden ja puolen minuutin päästä, ja seuraavat aallot kovenevat kaksi kertaa. Saat varoituksen 20 sekuntia ennen jokaista, ja myös oma kuninkaasi voi kuolla. Kulta ja puu tulevat nyt vain työläisiltäsi.',
      tipEn: brute
        ? 'Beat the waves at home with Powder-cart traps, towers and raised skeletons while your army grows. Then shell the camp with Catapults, blow a hole in the wall and advance behind your giants. Without the camp the land waves wait until it has been rebuilt.'
        : 'Beat the waves at home with towers, mud and a surfacing M.O.L.E while your army grows. Then shell the camp with Catapults under the cover of fog and dig under the wall. Without the camp the land waves wait until it has been rebuilt.',
      tipFi: brute
        ? 'Torju aallot kotona ruutikärryjen ansoilla, torneilla ja luurangoilla, kun armeijasi kasvaa. Tulita sitten leiriä katapulteilla, räjäytä muuriin aukko ja etene jättien takana. Ilman leiriä maa-aallot odottavat, kunnes se on rakennettu uudestaan.'
        : 'Torju aallot kotona torneilla, mudalla ja pintaan nousevalla M.O.L.E:lla, kun armeijasi kasvaa. Tulita sitten leiriä katapulteilla sumun suojassa ja kaivaudu muurin ali. Ilman leiriä maa-aallot odottavat, kunnes se on rakennettu uudestaan.',
      checklist: [
        chk('king', k.foe.king.dead, 'Defeat the enemy King', 'Surmaa vihollisen kuningas'),
        chk('foe-camp', k.army.campDown(), 'Destroy the camp towers: the land waves are delayed', 'Tuhoa leirin tornit: maa-aallot viivästyvät', true),
        ...WORK_TEXTS.map(([kind, en, fi]) => chk(`foe-${kind}`, !k.army.stands(kind), en, fi, true)),
      ],
      spotlight: { at: ENEMY_BASE, radius: 8, key: 'finale' },
    }),
  }];
}
