// Osumat: yksi malli kaikille aseille, myös torneille. Ase osuu vain oikeisiin kerroksiin (maa, ilma, maan alla),
// ja kaikki räjähdykset / laajat iskut (splash) satuttavat myös omia yksiköitä ja rakennuksia (mutta eivät ampujaa itseään).
import { isNightSpy } from './climate';
import { CATAPULT_TREE_HITS, FORTS, WADING, WEATHER } from './data';
import { changeTerrain } from './movement';
import { cartsNear, ignite, sparks } from './powder';
import { razer } from './raze';
import { centreOf, inRect, nearestPoint, rectDist } from './places';
import { arrowShare, parry } from './shield';
import { fly, launch, launches, leadPoint } from './shots';
import { T, idx, type Team, type Vec } from './types';
import { BUILDING_ARMOR, TRAIL_TICKS, armorFactor, flies, hasMainGun, hitsBuildings, layerOf, type Weapon } from './units';
import { soaked } from './weather';
import { TREE_WOOD } from './workers';
import { cloaked, devRule, dist, spared, vec, type Building, type Unit, type World } from './world';

export const canHit = (weapon: Weapon, u: Unit): boolean => weapon.hits.includes(layerOf(u));

/** Voiko vastapuoli huomata yksikön: paljastumaton vakooja näyttää omalta, öinen vakooja on täysin näkymätön, ja maan alla olevasta kertoo vain tuore kohouma.
 *  Puuksi naamioitunut ruutikärry on osa maisemaa (powder.ts).
 *  Kuljetuksen kyydissä olevaa ei näe kukaan: näkyvissä on vain kuljetus. Sukelluksissa olevaa sukellusvenettä ei huomaa kukaan. */
export function noticeable(w: World, u: Unit): boolean {
  if (u.dead || u.safe || u.aboard !== 0 || u.dived || u.fakeTree !== 0 || cloaked(w, u) || isNightSpy(w, u)) return false;
  if (u.kind === 'spy') return w.tick < u.exposedUntil;
  return !u.burrowed || (u.mound !== null && w.tick - u.mound.tick <= TRAIL_TICKS);
}

// Valejoukko on kohteena sama kuin joukko, jolta se näyttää, kunnes vihollinen on tunnistanut sen.
export const looksArmed = (u: Unit): boolean => hasMainGun(u.looks && !u.unmasked ? u.looks : u.kind);
export const canAim = (weapon: Weapon, u: Unit): boolean => (u.looks && !u.unmasked && flies(u.looks) ? weapon.hits.includes('air') : canHit(weapon, u));

/** Hallittu joukko, joka osuu omistajansa puoleen, on sille tästä lähtien vihollinen. */
function blame(w: World, attacker: number, targetTeam: Team): void {
  const by = w.byId.get(attacker);
  if (by?.thrall && targetTeam === w.players[by.owner].team) by.thrall.struck = true;
}

const TOUCH = 0.01; // näin lähellä rakennuksen reunaa räjähtänyt ammus osui siihen

export let hurtSeq = 0;

/** Palauttaa true, jos kilpimies torjui iskun. */
export function strikeUnit(w: World, t: Unit, weapon: Weapon, damage: number, attacker: number): boolean {
  const blocked = parry(w, t, weapon, attacker);
  if (!blocked && !devRule(w, 'god', t.owner)) t.hp -= damage * (t.wading ? WADING.hurt : 1) * (weapon.vs[t.kind] ?? 1) * armorFactor(w.players[t.owner].power[t.kind].armor);
  const own = razer(w, attacker, t);
  if (own) { // käskystä tuhottava oma ei puolustaudu, pakene eikä hälytä muita avuksi
    if (own.master !== t.master) w.news.push({ kind: 'betrayed', owner: t.master, by: own.master, what: null, unit: t.kind, at: vec(t), unitId: t.id });
  } else {
    t.attacker = attacker;
    t.attackedAt = w.tick;
    hurtSeq++;
    blame(w, attacker, t.team);
  }
  if (t.hp <= 0) { t.hp = 0; t.dead = true; }
  return blocked;
}

function hurtBuilding(w: World, b: Building, weapon: Weapon, damage: number, attacker: number): void {
  if (!devRule(w, 'god', b.owner)) b.hp -= damage * weapon.building * (FORTS.has(b.kind) ? weapon.forts ?? 1 : 1) * armorFactor(BUILDING_ARMOR);
  const own = razer(w, attacker, b);
  if (own) {
    if (own.master !== b.owner) w.news.push({ kind: 'betrayed', owner: b.owner, by: own.master, what: b.kind, at: centreOf(b), unitId: 0 });
    return;
  }
  b.attacker = attacker;
  b.attackedAt = w.tick;
  hurtSeq++;
  blame(w, attacker, b.team);
  w.news.push({ kind: 'attacked', owner: b.owner, what: b.kind, at: centreOf(b), unitId: 0 });
}

/** Räjähdys tai laaja isku: osuu säteen sisällä oleviin yksiköihin ja rakennuksiin (myös omiin, muttei ampujaan itseensä). Osumaruudun ulkopuolella vahinko on weapon.outside-osuus. main = se, johon tähdättiin. */
export function blast(w: World, team: Team, at: Vec, radius: number, weapon: Weapon, damage: number, attacker: number, main?: Unit | Building): void {
  // Osumaruutu on ruutu, johon ammus osui. Rakennukseen osunut ammus on sen reunalla, joten silloin osumaruutu on koko rakennus.
  const struck = weapon.outside < 1 ? w.buildings.filter((b) => b.hp > 0 && rectDist(at, b) <= TOUCH) : [];
  const onTile = (t: Unit | Building): boolean =>
    (isBuilding(t) ? struck.includes(t)
      : struck.length > 0 ? struck.some((b) => inRect(t, b))
      : Math.floor(t.x) === Math.floor(at.x) && Math.floor(t.y) === Math.floor(at.y));
  const share = (t: Unit | Building): number =>
    damage * (main && t !== main ? weapon.around : 1) * (weapon.outside < 1 && !onTile(t) ? weapon.outside : 1);
  const carts = sparks(weapon) ? cartsNear(w, at) : [];
  for (const u of w.units) {
    if (u.dead || u.safe || u.id === attacker || carts.includes(u) || spared(team, u) || !canHit(weapon, u)) continue;
    if (dist(u, at) <= radius) strikeUnit(w, u, weapon, share(u), attacker);
  }
  for (const b of w.buildings) {
    if (b.hp <= 0 || b.id === attacker || !hitsBuildings(weapon)) continue;
    if (rectDist(at, b) <= radius) hurtBuilding(w, b, weapon, share(b), attacker);
  }
  if (weapon.fells && radius > 0) { // katapultti, pommittaja ja tykkitorni kaatavat puita
    const N = w.mapSize, r2 = radius * radius, chip = Math.ceil(TREE_WOOD / CATAPULT_TREE_HITS);
    const felled: number[] = [];
    for (let ty = Math.max(0, Math.floor(at.y - radius)); ty <= Math.min(N - 1, Math.floor(at.y + radius)); ty++) {
      for (let tx = Math.max(0, Math.floor(at.x - radius)); tx <= Math.min(N - 1, Math.floor(at.x + radius)); tx++) {
        const dx = tx + 0.5 - at.x, dy = ty + 0.5 - at.y;
        if (dx * dx + dy * dy > r2) continue;
        const tile = idx(tx, ty, N);
        if (w.ground[0][tile] !== T.FOREST) continue;
        const taken = (w.chopped.get(tile) ?? 0) + chip;
        if (taken >= TREE_WOOD) { w.chopped.delete(tile); felled.push(tile); }
        else w.chopped.set(tile, taken);
      }
    }
    if (felled.length > 0) changeTerrain(w, felled, T.GRASS, null);
  }
  ignite(w, carts);
}

export const isBuilding = (t: Unit | Building): t is Building => 'builders' in t;

/** Yksi lyönti tai laukaus. power = ampujan vahinkokerroin, dive = griipin syöksy. Lentävä ammus tekee vahingon vasta osuessaan (stepShots). */
export function fire(w: World, shooter: { id: number; team: Team }, from: Vec, weapon: Weapon, power: number, target: Unit | Building, dive = false): void {
  const damage = w.rng.int(weapon.dmgMin, weapon.dmgMax) * power;
  if (launches(weapon)) { launch(w, shooter, from, weapon, damage, isBuilding(target) ? nearestPoint(from, target) : leadPoint(w, from, weapon, target)); return; }
  const at = isBuilding(target) ? nearestPoint(from, target) : vec(target);
  const hit: World['hits'][number] = { kind: weapon.look, from: vec(from), to: at, splash: weapon.splash, ...(dive ? { dive: true as const } : {}) };
  w.hits.push(hit);
  if (weapon.splash > 0) blast(w, shooter.team, at, weapon.splash, weapon, damage, shooter.id, target);
  else if (isBuilding(target)) { if (hitsBuildings(weapon)) hurtBuilding(w, target, weapon, damage, shooter.id); }
  else if (!spared(shooter.team, target) && strikeUnit(w, target, weapon, weapon.look === 'arrow' ? damage * arrowShare(w, from, target) : damage, shooter.id)) hit.blocked = true;
}

/** Laukaus suoraan maapisteeseen (aluevahinkojoukkojen hyökkäys maahan). Kaikkien niiden ammus lentää. */
export function fireAt(w: World, shooter: { id: number; team: Team }, from: Vec, weapon: Weapon, power: number, to: Vec): void {
  launch(w, shooter, from, weapon, w.rng.int(weapon.dmgMin, weapon.dmgMax) * power, to);
}

/** Ammukset lentävät askeleen. Joukot ovat jo liikkuneet, joten osuma ratkeaa samoista paikoista, jotka näkymä näyttää. */
export function stepShots(w: World): void {
  if (w.shots.length === 0) return;
  w.shots = w.shots.filter((s) => {
    if (s.born === w.tick) return true;
    const at = fly(w, s);
    if (!at) return true;
    const { weapon } = s;
    w.hits.push({ kind: weapon.look, from: { x: s.px, y: s.py }, to: at, splash: weapon.splash, z: s.pz });
    const wet = weapon.look === 'fireball' && soaked(w, at); // säävelhon sumu sammuttaa tulipallosta puolet
    blast(w, s.team, at, weapon.splash, weapon, wet ? s.damage * WEATHER.soakedBlast : s.damage, s.attacker);
    return false;
  });
}
