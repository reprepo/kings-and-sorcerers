// Alkuvalikon ensimmäisen taustaklipin lavastus: ottelu on heti näyttävä, eikä sitä tarvitse pelata piilossa eteenpäin.
// Vain sivun käynnistyksessä. Oikeat ottelut ja muut klipit alkavat aina tavallisesta alusta.
import { addBuilding, canPlaceOn, finishBuilding } from './buildings';
import { slotsAround } from './path';
import type { UnitKind, Vec } from './types';
import { addUnit, dist, rivalsOf, type Player, type World } from './world';

/** base = molemmilla päärakennus ja työläisiä, battle = lisäksi kahakka toisen tukikohdan edustalla. */
export type Stage = 'base' | 'battle';

const WORKERS = 5;
const MAIN_REACH = 6;     // päärakennus enintään näin kaukana aloituspaikasta
const BATTLE_DIST = 11;   // kahakka näin kaukana tukikohdasta vastustajan suuntaan
const FIELD = 70;         // ruutuja, joista joukot saavat paikkansa
const SQUAD: readonly UnitKind[] = ['swordsman', 'swordsman', 'swordsman', 'spearman', 'spearman', 'cavalry', 'archer', 'archer', 'archer'];

export function stageOpening(w: World, stage: Stage): void {
  for (const p of w.players) {
    placeMain(w, p);
    for (const at of slotsAround(w.ground[p.team], p.base, WORKERS * 3).filter((s) => free(w, s)).slice(0, WORKERS)) addUnit(w, p.id, 'worker', at);
  }
  if (stage === 'battle') placeBattle(w);
  w.news = [];
}

const free = (w: World, at: Vec): boolean => !w.units.some((u) => dist(u, at) < 0.9);

function placeMain(w: World, p: Player): void {
  const bx = Math.floor(p.base.x), by = Math.floor(p.base.y), spots: Vec[] = [];
  for (let y = by - MAIN_REACH; y <= by + MAIN_REACH; y++) for (let x = bx - MAIN_REACH; x <= bx + MAIN_REACH; x++) {
    if (canPlaceOn(w.ground[p.team], 'main', { x, y }) === 'ok') spots.push({ x, y });
  }
  const corner = { x: bx - 1, y: by - 1 };
  const at = spots.sort((a, b) => dist(a, corner) - dist(b, corner))[0];
  if (at) finishBuilding(w, addBuilding(w, p.id, 'main', at.x, at.y));
}

/** Kaksi joukkoa vastakkain samalla aukealla: puolustaja tukikohtansa puolella, hyökkääjä sitä vastapäätä. */
function placeBattle(w: World): void {
  const me = w.players[w.rng.int(0, w.players.length - 1)], foe = rivalsOf(w, me.team)[0];
  const d = dist(me.base, foe.base), f = { x: (foe.base.x - me.base.x) / d, y: (foe.base.y - me.base.y) / d };
  const along = (s: Vec): number => s.x * f.x + s.y * f.y;
  const field = slotsAround(w.ground[me.team], { x: me.base.x + f.x * BATTLE_DIST, y: me.base.y + f.y * BATTLE_DIST }, FIELD)
    .filter((s, i, all) => free(w, s) && all.findIndex((o) => o.x === s.x && o.y === s.y) === i)
    .sort((a, b) => along(a) - along(b));
  // Jousimiehet taakse, miekkamiehet eteen.
  SQUAD.forEach((kind, i) => {
    const mine = field[SQUAD.length - 1 - i], theirs = field[field.length - SQUAD.length + i];
    if (mine) addUnit(w, me.id, kind, mine);
    if (theirs && theirs !== mine) addUnit(w, foe.id, kind, theirs);
  });
}
