// Kaatuneet ja manaajan loitsut (UUDET_JOUKOT.md, luku 5): nosta kaatunut, ruumiin räjäytys ja kuolleen muisti.
// Luurankoa ei käskytetä: se seuraa manaajaa ja hajoaa, kun aika loppuu, manaaja kuolee tai vaihtaa puolta.
import { mergeChart } from './chart';
import { sightTo, unitSight } from './climate';
import { canSee } from './combat';
import { CORPSES, RAISED, isMachine, isSkeleton, spellInfo } from './data';
import { copyOf, readOrder } from './deceit';
import { followUnitStep } from './follow';
import { CAST_GAP, MANA_WAIT, endCast, shows } from './magic';
import { follow, followOrder, halt, holdPost, plan } from './movement';
import { slotsAround } from './path';
import { T, TPS, idx, inMap, type Chart, type CorpseView, type LetterView, type PlayerId, type SkeletonKind, type SpellKind, type Team, type UnitKind, type Vec } from './types';
import { CORPSE_WEAPON, STATS, UPGRADE_STEP, hasMainGun, usesBow } from './units';
import { blast } from './weapons';
import type { Crews, UnitCrews } from './workers';
import { addUnit, cloaked, dist, vec, type Courier, type News, type Unit, type World } from './world';

/** Kaatunut maassa. id on kuolleen joukon. courier ja sketch = mitä se kantoi kuollessaan: niitä ei kerrota näkymässä. */
export interface Corpse {
  id: number; kind: UnitKind; owner: PlayerId; x: number; y: number; tick: number; until: number;
  courier: Courier | null; sketch: Chart | null;
}
/** Tieto, jota joukko kantaa, kunnes on yhteydessä: manaajan kuolleesta lukema tai nähty kuninkaan kaatuminen.
 *  by = kenelle se kerrotaan, king = kenen kuningas kaatui. */
export interface Memory { by: PlayerId; kind: UnitKind; at: Vec; team: Team; letter: LetterView | null; sketch: Chart | null; king?: PlayerId }

// ---- Kaatuneet ----

/** Jääkö joukosta nostettava ruumis. Kuninkaasta, koneesta, laivasta, valejoukosta, luurangosta ja kyyhkystä ei jää. */
export const leavesCorpse = (k: UnitKind): boolean => k !== 'commander' && k !== 'decoy' && k !== 'pigeon' && !isMachine(k) && !isSkeleton(k);

/** Vihollisen kuninkaan kaatumisen nähneet joukot muistavat sen ja kertovat pelaajalle, kun ovat yhteydessä (hearMemories). */
export function witnessKings(w: World): void {
  for (const k of w.fallen) {
    if (k.kind !== 'commander' || k.aboard !== 0) continue;
    const team = w.players[k.owner].team;
    for (const u of w.units) {
      if (u.dead || u.aboard !== 0 || u.team === team || dist(u, k) > sightTo(w, u, k)) continue;
      u.learned.push({ by: u.master, kind: 'commander', at: { x: k.x, y: k.y }, team, letter: null, sketch: null, king: k.owner });
    }
  }
}

/** Tällä askeleella kuolleet jäävät maahan. Hukkuneet, kyydissä olleet ja veden päältä pudonneet katoavat. */
export function recordCorpses(w: World): void {
  const winter = w.climate.season === 'winter';
  for (const u of w.fallen) {
    if (!leavesCorpse(u.kind) || u.aboard !== 0 || u.rowing || w.climate.drownedIds.has(u.id) || !lies(w, u)) continue;
    w.corpses.push({
      id: u.id, kind: u.kind, owner: u.owner, x: u.x, y: u.y, tick: w.tick, until: w.tick + (winter ? CORPSES.winterSeconds : CORPSES.seconds) * TPS,
      courier: u.courier && !u.courier.home && u.courier.todo.length > 0 ? u.courier : null, sketch: u.sketch,
    });
  }
  if (w.corpses.length > CORPSES.max) w.corpses.splice(0, w.corpses.length - CORPSES.max);
}

/** Voiko ruumis maata tässä: ei vedessä (myös sulanut jää) eikä rakennuksen alla. */
function lies(w: World, at: Vec): boolean {
  const x = Math.floor(at.x), y = Math.floor(at.y);
  if (!inMap(x, y, w.mapSize)) return false;
  const i = idx(x, y, w.mapSize);
  return w.ground[0]![i] !== T.WATER && w.occupied[i] === 0;
}

export const corpseView = (w: World, viewer: Team, c: Corpse): CorpseView => {
  const { team, faction, color } = w.players[c.owner]!;
  return { id: c.id, kind: c.kind, x: c.x, y: c.y, tick: c.tick, until: c.until, team: team === viewer ? 0 : 1, ...(w.colored ? { faction, color } : {}) };
};

/** Vanhat kaatuneet pois ja luurangot hajoavat. Ajetaan hallinnan päivityksen jälkeen, joten manaajan puolen vaihto näkyy heti. */
export function stepCorpses(w: World): void {
  if (w.corpses.length > 0) w.corpses = w.corpses.filter((c) => w.tick < c.until && lies(w, c));
  for (const u of w.units) {
    if (!u.raised || u.dead) continue;
    const leader = w.byId.get(u.raised.by);
    if (!leader || leader.dead || leader.master !== u.owner || w.tick >= u.raised.until) { u.hp = 0; u.dead = true; continue; }
    u.followId = leader.id;
    u.stance = leader.stance;
  }
}

// ---- Luurangot ----

const RIDERS: ReadonlySet<UnitKind> = new Set<UnitKind>(['cavalry', 'minicommander', 'scout', 'messenger']);
/** Luuranko muistaa aseensa: ampuja ampuu ja ratsastaja on nopea. */
export const skeletonOf = (k: UnitKind): SkeletonKind => (k === 'archer' || k === 'centaur' ? 'skeletonArcher' : RIDERS.has(k) ? 'skeletonRider' : 'skeleton');
export const skeletonsOf = (w: World, by: Unit): number => w.units.reduce((n, u) => n + (u.raised?.by === by.id && !u.dead ? 1 : 0), 0);

/** Kesto ja vahinkokerroin alkuperäisen joukon arvoista sen omistajan kertoimilla. Vahinko lasketaan sekuntia kohti, koska luurangon ase on omanlaisensa.
 *  Nuolet eivät periydy: luuranko ampuu nostajansa nuolia, joten arrow lisätään vasta luurangon omistajan tason mukaan (damageOf). */
function strengthOf(w: World, c: Corpse, kind: SkeletonKind): { hp: number; damage: number; arrow: number } {
  const p = w.players[c.owner]!, power = p.power[c.kind], old = hasMainGun(c.kind) ? STATS[c.kind].weapon : null, own = STATS[kind].weapon!, hit = (own.dmgMin + own.dmgMax) / 2;
  const share = old ? ((old.dmgMin + old.dmgMax) / 2 / old.cooldown) * RAISED.damage * own.cooldown : 0;
  const arrow = usesBow(c.kind) ? p.multipliers.damage * UPGRADE_STEP.arrows : 0;
  return {
    hp: Math.max(1, Math.round(power.hp * RAISED.hp)),
    damage: Math.max(RAISED.minHit, share * (power.damage - arrow * p.upgrades.arrows)) / hit,
    arrow: (share * arrow) / hit,
  };
}

/** Luurangon arvo taistelussa pelaajalle by: kesto kertaa vahinko sekunnissa. */
function worthOf(w: World, c: Corpse, by: PlayerId): number {
  const kind = skeletonOf(c.kind), s = strengthOf(w, c, kind), own = STATS[kind].weapon!;
  return (s.hp * (s.damage + s.arrow * w.players[by]!.upgrades.arrows) * (own.dmgMin + own.dmgMax)) / 2 / own.cooldown;
}

function raise(w: World, by: Unit, c: Corpse): void {
  const kind = skeletonOf(c.kind), ground = w.ground[by.team]!;
  const tile = ground[idx(Math.floor(c.x), Math.floor(c.y), w.mapSize)];
  // Metsään tai vuorelle pudonnut griippi nousee lähimmästä kuljettavasta ruudusta.
  const at = tile === T.FOREST || tile === T.MOUNTAIN || tile === T.MINE ? slotsAround(ground, c, 1, by)[0]! : vec(c);
  const u = addUnit(w, by.master, kind, at, by.nav.slice()), s = strengthOf(w, c, kind);
  u.raised = { from: c.kind, by: by.id, until: w.tick + spellInfo(by.kind, 'raiseDead').seconds * TPS, ...s };
  u.hp = s.hp;
  u.hold = u.returnHome = false;
  u.stance = by.stance;
  u.followId = by.id;
}

/** Luurangon matka: hyökkäyskäskyn suuntaan manaajan edelle, muuten manaajan vierellä. */
export function skeletonStep(w: World, u: Unit, crews: Crews, unitCrews: UnitCrews): void {
  const leader = w.byId.get(u.raised!.by);
  if (!leader || leader.dead || leader.aboard !== 0) { holdPost(w, u); return; }
  const a = leader.active;
  if (!a || (a.kind !== 'attack' && !leader.current?.fight)) { followUnitStep(w, u, crews, unitCrews); return; }
  const d = dist(leader, a.center), k = d > RAISED.lead ? RAISED.lead / d : 1;
  const to = { x: leader.x + (a.center.x - leader.x) * k, y: leader.y + (a.center.y - leader.y) * k };
  if (dist(u, to) < 1.5) { if (u.goal) halt(u); u.post = vec(u); return; }
  if (w.tick < u.restUntil) return;
  if (!u.goal || (dist(u.goal, to) > 2 && (w.tick + u.id) % 6 === 0)) plan(w, u, to);
  if (follow(w, u)) { halt(u); u.post = vec(u); u.restUntil = w.tick + TPS; } // paikkaan ei pääse: yritetään hetken päästä uudestaan
}

// ---- Loitsut ----

/** Vihollisen joukot, joilla voi olla luettavaa. */
const READABLE: ReadonlySet<UnitKind> = new Set<UnitKind>(['messenger', 'scout', 'spy']);
export const isReadable = (k: UnitKind): boolean => READABLE.has(k);

const sees = (w: World, u: Unit, c: Corpse): boolean => dist(u, c) <= unitSight(w, u.kind) || canSee(w, u, c);

/** Lähin sopiva kaatunut osoitetun pisteen vierestä, jos loitsija näkee paikan. */
function corpseAt(w: World, u: Unit, at: Vec, ok: (c: Corpse) => boolean): Corpse | null {
  let best: Corpse | null = null, near: number = CORPSES.reach;
  for (const c of w.corpses) {
    const d = dist(c, at);
    if (d > near || (best && d === near) || !ok(c) || !sees(w, u, c)) continue;
    best = c; near = d;
  }
  return best;
}

/** Manaajan loitsuvaihe: lähemmäs pistettä ja loitsu. Epäonnistunut loitsu ei kuluta manaa. */
export function corpseCastStep(w: World, u: Unit): void {
  const step = u.current!, spell = step.spell!, info = spellInfo(u.kind, spell), at = step.dest;
  if (dist(u, at) > info.range) {
    if (u.active) followOrder(w, u);
    if (!u.active) endCast(w, u, null);
    return;
  }
  if (u.goal) halt(u);
  if (w.tick < u.castAt + CAST_GAP) return;
  const enemy = (c: Corpse): boolean => w.players[c.owner]!.team !== u.team;
  const c = corpseAt(w, u, at, spell === 'deadMemory' ? (x) => isReadable(x.kind) && enemy(x) : () => true);
  const memory = c && spell === 'deadMemory' ? memoryOf(w, u, c) : null;
  const fail: News['kind'] | null = !c ? (spell === 'deadMemory' ? 'noMemory' : 'noCorpse')
    : spell === 'raiseDead' && skeletonsOf(w, u) >= RAISED.max ? 'skeletonLimit'
      : spell === 'deadMemory' && !memory ? 'emptyMemory' : null;
  if (!c || fail) { endCast(w, u, fail); return; }
  if (u.mana < info.mana) {
    if (u.castWait === 0) u.castWait = w.tick;
    if (w.tick - u.castWait >= MANA_WAIT) endCast(w, u, 'mana');
    return;
  }
  castOnCorpse(w, u, c, spell, memory);
  endCast(w, u, null);
}

/** Loitsu kaatuneeseen, kun ehdot on jo tarkistettu. */
function castOnCorpse(w: World, u: Unit, c: Corpse, spell: SpellKind, memory: Memory | null): void {
  u.mana -= spellInfo(u.kind, spell).mana;
  u.castAt = w.tick;
  u.cloakUntil = 0; // loitsu paljastaa loitsijan
  w.hits.push({ kind: 'magic', from: vec(u), to: vec(c), splash: 0, seenBy: w.ground.map((_, team) => shows(w, team as Team, u)) });
  if (memory) u.learned.push(memory); // ruumis jää: kirje tai piirros luettiin vain
  else w.corpses = w.corpses.filter((x) => x !== c);
  if (spell === 'raiseDead') raise(w, u, c);
  else if (spell === 'corpseBlast') {
    u.foughtAt = w.tick;
    // z: räjähdys näkyy kaikille paikan näkeville, vaikka loitsija olisi pimeässä.
    w.hits.push({ kind: 'fireball', from: vec(c), to: vec(c), splash: CORPSE_WEAPON.splash, z: 0 });
    blast(w, u.team, vec(c), CORPSE_WEAPON.splash, CORPSE_WEAPON, w.rng.int(CORPSE_WEAPON.dmgMin, CORPSE_WEAPON.dmgMax), u.id);
  }
}

const RAISE_RESERVE = 25; // automaattinosto jättää aina näin paljon manaa: yksi ruumiin räjäytys tai kuolleen muisti

/** Automaattinosto: kantamalla näkyvistä kaatuneista se, josta tulee vahvin luuranko. Vihollisen viestinviejät, tiedustelijat ja
 *  vakoojat jätetään kuolleen muistille. Nosto paljastaisi näkymättömän manaajan, joten silloin odotetaan. */
export function raiseNearby(w: World, u: Unit): void {
  const { mana, range } = spellInfo(u.kind, 'raiseDead');
  if (w.corpses.length === 0 || u.mana < mana + RAISE_RESERVE || cloaked(w, u)) return;
  let best: Corpse | null = null, bestWorth = -1, bestD = 0;
  for (const c of w.corpses) {
    const d = dist(u, c);
    if (d > range || (isReadable(c.kind) && w.players[c.owner]!.team !== u.team)) continue;
    const worth = worthOf(w, c, u.master);
    if (worth < bestWorth || (worth === bestWorth && d >= bestD) || !sees(w, u, c)) continue;
    best = c; bestWorth = worth; bestD = d;
  }
  if (best && skeletonsOf(w, u) < RAISED.max) castOnCorpse(w, u, best, 'raiseDead', null);
}

/** Mitä kaatunut kantoi: käsky sellaisena kuin sen sai lukea (myös väärennetty) tai piirros. null = ei mitään. */
function memoryOf(w: World, u: Unit, c: Corpse): Memory | null {
  const letter = c.courier ? readOrder(w, c.courier, c.owner, c) : null;
  const sketch = !letter && c.sketch?.seenAt.some((t) => t >= 0) ? copyOf(c.sketch) : null;
  return letter || sketch ? { by: u.master, kind: c.kind, at: vec(c), team: w.players[c.owner]!.team, letter, sketch } : null;
}

/** Yhdistää vihollisen piirroksen pelaajan karttaan. Sen tekijä ei merkinnyt omia joukkojaan, joten niistä tiedetään yhä sama kuin ennen,
 *  ja pelaajan oma puoli jätetään pois. Tekijän oma portti on muille rakennus. */
export function readSketch(w: World, me: PlayerId, chart: Chart, m: Memory): ReturnType<typeof mergeChart> {
  const { team } = w.players[me]!, s = m.sketch!, ground = w.ground[team]!;
  const foreign = (o: { owner?: PlayerId }): boolean => o.owner !== undefined && ![team, m.team].includes(w.players[o.owner]!.team);
  for (const all of [s.marks, s.buildings]) for (const [id, o] of all) if (!foreign(o)) all.delete(id);
  for (let i = 0; i < s.terrain.length; i++) if (s.terrain[i] === T.GATE) s.terrain[i] = T.BUILDING;
  const marks = [...chart.marks], houses = [...chart.buildings];
  const got = mergeChart(chart, s);
  for (const [id, o] of marks) if (!foreign(o) && !chart.marks.has(id)) chart.marks.set(id, o);
  for (const [id, o] of houses) if (!foreign(o) && !chart.buildings.has(id)) chart.buildings.set(id, o);
  for (const p of w.players) if (p.team === team) for (const t of p.ours) chart.terrain[t] = ground[t]!;
  return got;
}
