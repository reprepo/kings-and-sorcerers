// Talous: työläiset, rakennusjärjestys, rakennuspaikat ja korjaaminen.
import { BUILDINGS, FOOD_MAX, isMain, type Cost } from '../sim/data';
import { T, idx, inMap, type BuildingKind, type BuildingView, type OwnView, type Vec } from '../sim/types';
import { airComplexWanted } from './air';
import { MINUTE, SECOND, centreOf, distanceTo, fieldLimit, gap, least, pointOf, reaches, sum, toward } from './geo';
import { jobless, fieldFrom, foeBase, foePower, foesNear, minute, order, ownCount, ready, type Mind } from './mind';
import { lodes, type Lode } from './mines';
import { isleOf, navalWants, ownIsles, sameIsle, settledIsles, shipyardSpot } from './naval';
import { towerWanted } from './research';
import { foodOf, isTower } from './stats';

interface Project { kind: BuildingKind; at: Vec; tick: number; builder: number }
export interface Economy {
  projects: Project[];          // tilatut työmaat, joita ei vielä näy
  failed: Map<string, number>;  // paikat, joihin ei päästy rakentamaan
  movedAt: number; helpedAt: number;
  expansion: Vec | null;        // kaivos, jonka luo seuraava päärakennus tehdään
  guard: Vec | null;            // laajennus, jolle seuraava torni tehdään
  digs: Map<number, Dig>;       // työläisten viimeiset keräyskäskyt kaivokselle
  duds: Map<string, number>;    // työläinen:kaivos → mihin asti työläistä ei lähetetä sinne, koska käskyt eivät saaneet sitä liikkeelle
}
/** Keräyskäsky: mille kaivokselle, milloin ja missä työläinen silloin oli. times = montako tuloksetonta käskyä sitä ennen. */
interface Dig { tile: number; tick: number; x: number; y: number; times: number }
export const createEconomy = (): Economy => ({ projects: [], failed: new Map(), movedAt: 0, helpedAt: 0, expansion: null, guard: null, digs: new Map(), duds: new Map() });

export function runEconomy(m: Mind, e: Economy): void {
  const cur = m.mine && m.v.mines.find((o) => {
    const hs = (o.size ?? 2) / 2;
    return Math.abs(o.x + hs - m.mine!.x) < hs && Math.abs(o.y + hs - m.mine!.y) < hs;
  });
  const far = Math.round(m.mapSize * 1.5);
  if (!m.mine || gap(m.mine, m.home) > 25 || (cur && cur.gold <= 0)) m.mine = (nearestMine(m, m.home, 25) ?? nearestMine(m, m.home, far))?.at ?? null;
  if (!m.main) { foundHome(m, e); return; }
  settleProjects(m, e);
  trainWorkers(m);
  shareWork(m, e);
  build(m, e);
  if (m.skill.kingBuilds) kingHelps(m, e);
  repair(m, e);
}

// ---- Päärakennus ----

/** Ei valmista päärakennusta: kuningas rakentaa sen, ja kaikki auttavat. Kuninkaan kuoltua sen aloittaa työläinen. */
function foundHome(m: Mind, e: Economy): void {
  const site = m.v.buildings.find((b) => isMain(b.kind)), king = m.king;
  m.reserve = BUILDINGS.main.cost;
  if (site) {
    const idle = [...(king ? [king] : []), ...m.workers].filter((u) => u.job !== 'build' && u.live && u.state !== 'fighting' && !u.aboard);
    if (idle.length > 0 && m.tick - e.helpedAt > 4 * SECOND) { e.helpedAt = m.tick; m.game.command({ unitIds: idle.map((u) => u.id), kind: 'assist', buildingId: site.id, points: [] }); }
    return;
  }
  const { gold, wood } = m.v.resources;
  const lead = king ?? m.workers.find((u) => u.live && !u.aboard);
  if (!lead || gold < BUILDINGS.main.cost.gold || wood < BUILDINGS.main.cost.wood || m.tick - e.helpedAt < 6 * SECOND) return;
  if (lead.job === 'build' || lead.queue.some((q) => q.kind === 'build') || foesNear(m, lead, 10, 3 * SECOND).length > 0) return;
  e.helpedAt = m.tick;
  const at = mainSpot(m, lead);
  if (at) m.game.command({ unitIds: [lead.id, ...m.workers.filter((u) => u.live && u !== lead).map((u) => u.id)], kind: 'build', building: 'main', points: [at] });
}

/** Lähelle kaivosta, jotta kuormat kulkevat lyhyen matkan, ja mieluiten metsän puolelle. Ilman kaivosta kelpaa avoin paikka. */
function mainSpot(m: Mind, from: Vec): Vec | null {
  const mine = nearestMine(m, from, m.tick < MINUTE ? 22 : 60, { strict: true })?.at ?? null, wood = nearestForest(m, mine ?? from), reach = fieldFrom(m, 'home', from);
  const cost = (c: Vec): number => (mine ? 3 * Math.abs(gap(c, mine) - 4.3) : 0) + gap(c, from) * 0.15 + (wood ? gap(c, wood) * 0.3 : 0) + (reaches(reach, c) ? 0 : 1000);
  if (mine && m.tick > MINUTE) { m.mine = mine; return bestSpot(m, 'main', mine, 9, cost, new Map()) ?? bestSpot(m, 'main', from, 14, cost, new Map()); }
  return bestSpot(m, 'main', mine ?? from, 10, cost, new Map());
}

/**
 * Lähin tunnettu kaivos, jossa on vielä kultaa (ja haluttaessa tilaa) eikä sen luona ole vihollisia.
 * Saaristossa vain kävellen saavutettavat: saman saaren kaivokset tai (ellei strict) saaret, joilla on oma päärakennus.
 */
function nearestMine(m: Mind, at: Vec, r: number, { needSpace = false, strict = false, skip }: { needSpace?: boolean; strict?: boolean; skip?: (tile: number) => boolean } = {}): Lode | null {
  const here = m.isles ? isleOf(m, at) : 0, owned = m.isles && !strict ? ownIsles(m) : null;
  let best: Lode | null = null, bestD = r, base: Vec | null = null;
  for (const o of lodes(m)) {
    const c = o.at, d = gap(c, at);
    if (d >= bestD || skip?.(o.tile) || (o.info && (o.info.gold <= 0 || (needSpace && o.info.workers >= o.info.maxWorkers)))) continue;
    if (m.isles) { const isle = isleOf(m, c); if (isle !== here && !owned?.has(isle)) continue; }
    if (foesNear(m, c, 16, 3 * MINUTE).length < 3 && gap(c, (base ??= foeBase(m))) > 22) { best = o; bestD = d; }
  }
  return best;
}

function nearestForest(m: Mind, at: Vec): Vec | null {
  const N = m.mapSize;
  let best = -1, bestD = 24 * 24;
  for (let i = m.land.indexOf(T.FOREST); i >= 0; i = m.land.indexOf(T.FOREST, i + 1)) {
    const dx = (i % N) + 0.5 - at.x, dy = Math.floor(i / N) + 0.5 - at.y, d = dx * dx + dy * dy;
    if (d < bestD) { best = i; bestD = d; }
  }
  return best < 0 ? null : pointOf(best, N);
}

// ---- Työläiset ----

function trainWorkers(m: Mind): void {
  const now = m.workers.length + sum(m.v.buildings, (b) => b.queue.filter((q) => q.kind === 'worker').length);
  // Jokainen kultaa kaivava laajennus tarvitsee omat työläisensä.
  const cap = m.skill.workers + m.skill.perMain * Math.max(0, goldMains(m) - 1);
  let missing = Math.min(cap, 5 + minute(m) * 2) - now;
  if (m.tick - m.alarm < 10 * SECOND && m.soldiers.length < 6 && now > 5) return; // ensin sotilaita
  // Saaristossa työläinen ei kävele toiselle saarelle: saari, jolla edellinen ei saanut töitä, ei tee lisää (ruoka jää joukoille,
  // ja laivasto vie jouten olevat saarelle, jolla on tilaa, naval.ts).
  for (const b of ready(m, 'main')) {
    if (missing <= 0 || b.queue.length > 0 || m.idleIsles.includes(isleOf(m, centreOf(b)))) continue;
    if (m.game.canTrain(b.id, 'worker') === 'ok' && m.game.train(b.id, 'worker') === 'ok') missing--;
  }
}

// Jumiin jäänyt (blocked: kotimatka katkesi, Saaristossa usein meri välissä) odottaa uutta käskyä kuten jouten oleva.
const isFree = (m: Mind, u: OwnView): boolean =>
  u.live && u.job === null && (u.state === 'idle' || u.state === 'blocked') && !u.awaiting && (gap(u, m.home) < 40 || ready(m, 'main').some((b) => gap(u, centreOf(b)) < 40));

/** Saaristossa puuta näin paljon ja kultaa alle 200: puunhakkaajat kaivokselle tai toiselle saarelle (shareWork). */
const WOOD_GLUT = 3000;

/** Puuta ja kultaa sen mukaan, kumpaa tarvitaan. Yksi työläinen kerrallaan vaihtaa työtä. */
function shareWork(m: Mind, e: Economy): void {
  const { gold, wood } = m.v.resources, cutters = m.workers.filter((u) => u.job === 'wood'), diggers = m.workers.filter((u) => u.job === 'gold');
  const free = m.workers.filter((u) => isFree(m, u));
  let share = m.workers.length <= 5 ? 0.4 : 0.36;
  if (wood < 60 && gold > 180) share += 0.1;
  if (wood > 350 && gold < wood) share -= 0.14;
  if (wood > 700 && gold < wood) share -= 0.12;
  if (wood > 1400 && gold < 600) share = 0.06;
  // Kultaa on kasassa, mutta puu loppu: laivat, tornit, koneet ja uudet päärakennukset odottavat puuta, joten puuta hakataan enemmän.
  if (gold > 1500 && wood < 500) share = 0.65;
  const want = Math.round(m.workers.length * share);
  // Saaristossa puuta on kasassa, mutta kultaa ei (yleensä häviäjä, jonka kaivos on tyhjä): puu ei kelpaa mihinkään, joten
  // puunhakkaajat siirtyvät kaivokselle. Ellei omalla saarella ole kaivoksessa tilaa, ne jäävät jouten, ja laivasto vie ne
  // saarelle, jolla on (naval.ts, rehome). Ennen puuvarasto kasvoi häviäjällä 4 300:sta 8 400:aan (docs/VAIHE6.md).
  const glut = m.isles !== null && wood > WOOD_GLUT && gold < 200;
  if (glut && m.tick - e.movedAt >= 5 * SECOND) {
    // Yksi kerrallaan kaivokselle (näkymän työläismäärä päivittyy vasta seuraavalla askeleella); ellei tilaa ole, kaikki seis.
    const first = cutters.find((u) => u.live);
    if (first && !sendToGold(m, e, first)) m.game.command({ unitIds: cutters.filter((u) => u.live).map((u) => u.id), kind: 'stop', points: [] });
    if (cutters.length > 0) e.movedAt = m.tick;
    cutters.length = 0;
  }
  // Kaivos täyttyy (Saaristossa se on saaren oma): kun kultaa ei saa, hakataan puuta, eikä jäädä seisomaan.
  const idle = new Set<number>();
  for (const u of free) {
    const toWood = !glut && (cutters.length < want || !m.mine);
    const job = toWood ? (sendToWood(m, u) || sendToGold(m, e, u) ? 'wood' : null)
      : sendToGold(m, e, u) ? 'gold' : !glut && sendToWood(m, u) ? 'wood' : null;
    if (!job) { if (m.isles) idle.add(isleOf(m, u)); continue; }
    (job === 'wood' ? cutters : diggers).push(u);
  }
  m.idleIsles = [...idle];
  if (glut || free.length > 0 || m.tick - e.movedAt < 5 * SECOND) return;
  if (cutters.length < want && diggers.length > 1) { const u = diggers.find((o) => o.live && !o.carrying); if (u && sendToWood(m, u)) e.movedAt = m.tick; }
  else if (cutters.length > want + 1) { const u = cutters.find((o) => o.live && !o.carrying); if (u && sendToGold(m, e, u)) e.movedAt = m.tick; }
}

function sendToGold(m: Mind, e: Economy, u: OwnView): boolean {
  // Vapaa työläinen seisoo yhä siinä, missä se sai edellisen käskynsä: käsky ei tehnyt mitään. Muutaman yrityksen jälkeen
  // sama työläinen kokeilee muuta kaivosta, ja tätä uudestaan vasta myöhemmin (tie tai tiedot ovat voineet muuttua).
  const last = e.digs.get(u.id);
  const vain = last !== undefined && isFree(m, u) && gap(u, last) < 1 && m.tick > last.tick && m.tick - last.tick < 10 * SECOND ? last.times + 1 : 0;
  if (last && vain >= VAIN_ORDERS) e.duds.set(`${u.id}:${last.tile}`, m.tick + VAIN_REST);
  const skip = (tile: number): boolean => (e.duds.get(`${u.id}:${tile}`) ?? 0) > m.tick;
  // Saaristossa työläinen kaivaa omalla saarellaan: toiselle saarelle ei kävellä.
  // Mantereella ensin lähin kaivos, jonka luona on oma päärakennus (laajennuksen työläiset jäävät sinne).
  const far = Math.round(m.mapSize * 1.5);
  const target = m.isles ? nearestMine(m, u, far, { needSpace: true, strict: true, skip }) : servedMine(m, u, skip) ?? nearestMine(m, m.home, far, { needSpace: true, skip });
  if (!target) return false;
  e.digs.set(u.id, { tile: target.tile, tick: m.tick, x: u.x, y: u.y, times: last?.tile === target.tile ? vain : 0 });
  m.game.command({ unitIds: [u.id], kind: 'gather', points: [target.dig] });
  return true;
}
/** Näin monen tuloksettoman käskyn jälkeen työläistä ei lähetetä samalle kaivokselle näin pitkään aikaan. */
const VAIN_ORDERS = 6, VAIN_REST = 2 * MINUTE;
/** Lähin kaivos, jossa on kultaa ja tilaa ja jonka vieressä on oma valmis päärakennus, eikä vihollisia ole lähellä. */
function servedMine(m: Mind, u: Vec, skip: (tile: number) => boolean): Lode | null {
  const halls = ready(m, 'main').map(centreOf);
  const ok = lodes(m).filter((o) => o.info && o.info.gold > 0 && o.info.workers < o.info.maxWorkers && !skip(o.tile) && halls.some((h) => gap(h, o.at) < 12) && foesNear(m, o.at, 12, 20 * SECOND).length === 0);
  return least(ok, (o) => gap(o.at, u)) ?? null;
}
/** Metsä, josta kuorman saa nopeimmin perille ja jonka lähellä ei ole vihollisia. */
function sendToWood(m: Mind, u: OwnView): boolean {
  if (m.isles) return sendToIsleWood(m, u);
  const drops = [m.home, ...ready(m, 'lumberMill').map(centreOf)], f = fieldFrom(m, 'home', m.home);
  let best: Vec | null = null, cost = Infinity;
  const land = m.land, chart = m.v.chart.terrain;
  for (let i = land.indexOf(T.FOREST); i >= 0; i = land.indexOf(T.FOREST, i + 1)) {
    if (chart[i] !== T.FOREST) continue;
    const p = pointOf(i, m.mapSize);
    let d = Infinity;
    for (const o of drops) d = Math.min(d, gap(p, o));
    if (d > 26 || d >= cost || !beside(f.cost, i, m.mapSize)) continue;
    if (foesNear(m, p, 8, 20 * SECOND).length > 0) continue;
    best = p; cost = d;
  }
  if (!best) return false;
  m.game.command({ unitIds: [u.id], kind: 'gather', points: [best] });
  return true;
}
/** Saaristossa puuta hakataan omalla saarella, ja kuorma viedään saaren päärakennukseen tai sahalle. Rikkaalla saarella puuta ei ole. */
function sendToIsleWood(m: Mind, u: OwnView): boolean {
  const isle = isleOf(m, u), drops = m.v.buildings.filter((b) => b.progress === 1 && (isMain(b.kind) || b.kind === 'lumberMill') && isleOf(m, centreOf(b)) === isle).map(centreOf);
  const hall = least(drops, (p) => gap(p, u));
  if (!hall) return false;
  const f = fieldFrom(m, `puu${isle}`, hall);
  let best: Vec | null = null, cost = Infinity;
  const land = m.land, chart = m.v.chart.terrain;
  for (let i = land.indexOf(T.FOREST); i >= 0; i = land.indexOf(T.FOREST, i + 1)) {
    if (chart[i] !== T.FOREST) continue;
    const p = pointOf(i, m.mapSize);
    let d = Infinity;
    for (const o of drops) d = Math.min(d, gap(p, o));
    if (d > 26 || d >= cost || !beside(f.cost, i, m.mapSize)) continue;
    if (foesNear(m, p, 8, 20 * SECOND).length > 0) continue;
    best = p; cost = d;
  }
  if (!best) return false;
  m.game.command({ unitIds: [u.id], kind: 'gather', points: [best] });
  return true;
}
/** Pääseekö ruudun viereen kotoa. */
const beside = (cost: Int32Array, i: number, N: number): boolean =>
  Math.min(cost[i - 1] ?? fieldLimit, cost[i + 1] ?? fieldLimit, cost[i - N] ?? fieldLimit, cost[i + N] ?? fieldLimit) < 500;

// ---- Rakentaminen ----

/** Parakkien enimmäismäärä: päärakennuksen taso avaa lisäparakit (1 / 2 / 4), vaikeustaso rajaa katon. */
export function barracksCap(m: Mind): number {
  const tier = ready(m, 'castle').length > 0 ? 4 : ready(m, 'fortress').length > 0 ? 2 : 1;
  return Math.min(m.skill.barracks, tier);
}

/** Mitä seuraavaksi, tärkein ensin. */
function wants(m: Mind, e: Economy): BuildingKind[] {
  const { v, skill } = m, r = v.resources, t = minute(m), out: BuildingKind[] = [], workers = m.workers.length;
  const n = (k: BuildingKind): number => ownCount(m, k) + e.projects.filter((p) => p.kind === k).length;
  const barracks = n('barracks'), readyBarracks = ready(m, 'barracks'), army = sum(m.soldiers, (u) => foodOf(u.kind)), danger = m.tick - m.alarm < 20 * SECOND;
  const coming = sum(v.buildings, (b) => (b.progress < 1 ? BUILDINGS[b.kind].food : 0)) + sum(e.projects, (p) => BUILDINGS[p.kind].food);
  const room = r.foodCap + coming - r.foodUsed;
  const farm = r.foodCap + coming < FOOD_MAX && room < 2 + readyBarracks.length * 4 + (ready(m, 'workshop').length + ready(m, 'airComplex').length) * 6 + ready(m, 'main').length * 2 + (t > 8 ? 4 : 0) + Math.min(12, Math.floor(r.gold / 100));

  if (barracks === 0 && workers >= 5) out.push('barracks');
  if (farm) out.push('farm');
  if (danger && army < 10) return out; // ensin armeija, sitten muu
  if (n('lumberMill') === 0 && workers >= 8 && barracks > 0) out.push('lumberMill');
  if (n('blacksmith') === 0 && t > 4 && army >= 6) out.push('blacksmith');
  if (m.isles) out.push(...navalWants(m, n)); // Saaristo: telakka heti fortressin jälkeen
  // Laajentuminen: uusi päärakennus arvokkaan ja turvallisen kaivoksen luo tason tahdissa ennen tornien ja parakkien
  // lisäyksiä, jotta muut työmaat eivät vie sen varoja. Kotikaivoksen loputtua
  // (mineFar) seuraava kaivos saa päärakennuksen heti.
  const mainCount = n('main');
  const activeMains = goldMains(m) + e.projects.filter((p) => p.kind === 'main').length;
  const mineFar = m.mine !== null && !m.v.buildings.some((b) => isMain(b.kind) && gap(centreOf(b), m.mine!) < 16) && !e.projects.some((p) => p.kind === 'main');
  e.expansion = mineFar ? m.mine : expansionSite(m);
  // Kulta on vähissä (dwindling): uuteen kaivokseen säästetään, kun tuloja vielä on, eikä vasta tyhjillä kaivoksilla. Silloin ei
  // odoteta tason tahtia eikä 140 kullan alkua, joka jäi koulutuksen takia saamatta, ja vain kultaa kaivavat päärakennukset lasketaan.
  const low = dwindling(m);
  const needMain = mainCount < skill.mains || ((activeMains <= 1 || mineFar) && mainCount < skill.mains + 2) || (low && activeMains < skill.mains);
  const due = expandDue(m, activeMains);
  if (e.expansion && needMain && (t > due || activeMains === 0 || mineFar || low) && (army >= skill.expandArmy || activeMains === 0) && (r.gold > 140 || activeMains === 0 || mineFar || low)) out.push('main');
  // Laajennuksen torni ennen kodin lisätorneja: kotia puolustaa koko armeija, laajennusta vain se.
  e.guard = unguarded(m, e);
  if (e.guard && army >= 6) out.push('archerTower');
  const towers = homeTowers(m, e);
  if (towers < skill.towers && t > 5 + towers * 4 && army >= 8) out.push('archerTower');
  // Talli ratsuväelle ja kentaureille: yksi riittää, koska niiden osuus armeijasta on pieni (training.ts). Se tehdään vasta
  // ylimääräisillä varoilla, jottei se viivytä laajennuksia.
  if (n('stable') === 0 && ready(m, 'blacksmith').length > 0 && army >= 12 && !out.includes('main') && r.gold >= 300 && r.wood >= 200) out.push('stable');
  // Viisaiden torni avaa jätit, kentaurit, pommittajat ja muut erikoisjoukot (research.ts). Vasta ylimääräisillä varoilla, kuten talli.
  if (n('knowledgeTower') === 0 && !out.includes('main') && r.gold >= 250 && r.wood >= 200 && towerWanted(m, army)) out.push('knowledgeTower');
  const busy = readyBarracks.length === barracks && (readyBarracks.every((b) => b.queue.length > 0) || (r.gold >= 250 && r.wood >= 150));
  if (barracks > 0 && barracks < barracksCap(m) && busy && workers >= 5 + barracks * 4) out.push('barracks');
  const workshops = n('workshop');
  if (n('blacksmith') > 0 && workshops < skill.workshops && ((workshops === 0 && t > 8 && army >= 12) || (workshops > 0 && t > 16 && army >= 32 && r.gold >= 400 && r.wood >= 250))) out.push('workshop');
  // Air complex: ilmajoukot (air.ts) ja Bruten flying wagonit loppupeliin.
  if (n('airComplex') === 0 && (airComplexWanted(m, army) || (v.faction === 'brute' && skill.heavy && workshops > 0 && t > (skill.upgrades >= 3 ? 13 : 16) && army >= 20))) out.push('airComplex');
  if (skill.tricks > 0 && ready(m, 'blacksmith').length > 0 && n('manaFountain') === 0 && t > 8 && army >= 14) out.push('manaFountain');
  if (m.outpost && n('scoutTower') === 0) out.push('scoutTower');
  // Futuristic tech -radiokeskus: omat joukot näkyvät aina ja käskyt menevät perille heti ilman lähettejä (SUUNNITELMA.md).
  // Vasta, kun kultaa on kertynyt kauas yli hinnan: tavallisesti varat menevät joukkoihin, mutta täyden ruoan kanssa kulta
  // jäi muuten käyttämättä (Saaristossa voittaja keräsi 10 000 – 40 000), ja laivat ja saarille jääneet olivat pimeässä.
  const radio = BUILDINGS.futuristicTech.cost;
  if (skill.heavy && n('futuristicTech') === 0 && n('workshop') > 0 && r.gold >= radio.gold + 1500 && r.wood >= radio.wood + 300) out.push('futuristicTech');
  // Saaristo: ennen ensimmäistä uutta saarta varat menevät telakkaan, laivaan ja päärakennukseen. Muut odottavat enintään
  // muutaman minuutin (karttaa ei ehkä tunneta tai saaria ei ole vapaana).
  if (m.isles && barracks > 0 && settledIsles(m) === 0 && t < skill.expandAt + 4) return out.filter((k) => !AFTER_LANDFALL.has(k));
  return out;
}
const AFTER_LANDFALL: ReadonlySet<BuildingKind> = new Set<BuildingKind>(['barracks', 'stable', 'knowledgeTower', 'manaFountain', 'workshop', 'airComplex']);

// ---- Laajennukset ----

const mineCentre = (o: { x: number; y: number; size?: number }): Vec => ({ x: o.x + (o.size ?? 2) / 2, y: o.y + (o.size ?? 2) / 2 });
/** Päärakennukset (myös työmaat), joiden lähellä on kaivos, jossa on vielä kultaa. */
export const goldMains = (m: Mind): number =>
  m.v.buildings.filter((b) => isMain(b.kind) && m.v.mines.some((o) => o.gold > 0 && gap(centreOf(b), mineCentre(o)) < 16)).length;

/** Minuutti, josta alkaen tason tahti sallii seuraavan päärakennuksen. */
const expandDue = (m: Mind, active: number): number => m.skill.expandAt + Math.max(0, active - 1) * m.skill.expandEvery;
/** Seuraava päärakennus on ajankohtainen (tason tahti täyttyy minuutin sisällä), ja sille on tiedossa vapaa kaivos samalla maalla. */
export function expansionNear(m: Mind): boolean {
  const active = goldMains(m);
  return ownCount(m, 'main') < m.skill.mains && active < m.skill.mains && minute(m) > expandDue(m, active) - 1 && expansionSite(m) !== null;
}

/** Yksi kaivaja tuo noin 75 kultaa minuutissa, ja uusi päärakennus (säästö, matka ja 90 s työtä) vie noin 4 minuuttia. */
const DIG_AHEAD = 300;
/** Omien päärakennusten kaivoksissa on kultaa enää noin neljäksi minuutiksi nykyisillä kaivajilla. Alussa ei koskaan. */
export function dwindling(m: Mind): boolean {
  if (minute(m) < m.skill.expandAt) return false;
  const halls = m.v.buildings.filter((b) => isMain(b.kind)).map(centreOf);
  const left = sum(m.v.mines.filter((o) => o.gold > 0 && halls.some((c) => gap(c, mineCentre(o)) < 16)), (o) => o.gold);
  return left < digAhead(m);
}
/** Kulta, jonka nykyiset kaivajat kaivavat, ennen kuin uusi päärakennus on valmis. */
export const digAhead = (m: Mind): number => Math.max(5, m.workers.filter((u) => u.job === 'gold').length) * DIG_AHEAD;

/**
 * Paras kaivos uudelle päärakennukselle: paljon kultaa, metsää lähellä, lyhyt kävelymatka kotoa ja turvassa
 * (ei vihollisen rakennuksia, torneja eikä joukkoja lähellä; vihollisen puoleinen paikka saa tason mukaisen sakon).
 * Saaristossa vain kotisaarelta ja saarilta, joilla on jo oma päärakennus: uudet saaret vallataan laivoilla (naval.ts).
 */
export function expansionSite(m: Mind): Vec | null {
  const N = m.mapSize, f = fieldFrom(m, 'home', m.home), base = foeBase(m), home = m.isles ? isleOf(m, m.home) : 0, owned = m.isles ? ownIsles(m) : null;
  let best: Vec | null = null, score = -Infinity;
  for (const { at: c, x, y, size: sz, info } of lodes(m)) {
    if (info && info.gold <= 0) continue;
    const isle = m.isles ? isleOf(m, c) : 0;
    if (isle !== home && !owned?.has(isle)) continue;
    if (m.v.buildings.some((b) => isMain(b.kind) && gap(centreOf(b), c) < 12)) continue;
    const enemy = gap(c, base);
    if (enemy < 22) continue;
    let foeNear = false;
    for (const b of m.foeBuildings.values()) if (gap(centreOf(b), c) < (isTower(b.kind) ? 13 : 15)) { foeNear = true; break; }
    if (foeNear) continue;
    const danger = foePower(m, foesNear(m, c, 16, 3 * MINUTE));
    if (danger > 120) continue;
    // Toisella omalla saarella matka mitataan sen päärakennuksesta (kotoa ei kävellä sinne).
    const walk = isle === home ? mineReach(f, x, y, sz, N) : 1.3 * Math.min(...m.v.buildings.filter((b) => isMain(b.kind) && isleOf(m, centreOf(b)) === isle).map((b) => gap(centreOf(b), c)));
    if (walk === Infinity || walk > N * 1.5) continue;
    const gold = info?.gold ?? (sz === 3 ? 20000 : 5000);
    const contested = enemy < gap(c, m.home) * 1.15 ? m.skill.outBold : 0;
    const s = Math.min(gold, 10000) / 1000 + Math.min(3, forestAround(m, c) / 12) - walk * 0.12 - contested - danger / 25 - Math.max(0, 34 - enemy) * 0.3;
    if (s > score) { best = c; score = s; }
  }
  return best;
}

/** Lyhin kävelymatka kotoa kaivoksen viereen (Infinity = ei reittiä). */
function mineReach(f: ReturnType<typeof fieldFrom>, x: number, y: number, sz: number, N: number): number {
  let best = Infinity;
  for (let ty = y - 1; ty <= y + sz; ty++) for (let tx = x - 1; tx <= x + sz; tx++) {
    if ((tx >= x && tx < x + sz && ty >= y && ty < y + sz) || !inMap(tx, ty, N)) continue;
    best = Math.min(best, distanceTo(f, { x: tx + 0.5, y: ty + 0.5 }));
  }
  return best;
}

const TOWERS: readonly BuildingKind[] = ['archerTower', 'cannonTower', 'rocketTower'];
/** Kodin tornit (myös tilatut): laajennusten tornit eivät vie kodin kiintiötä. */
function homeTowers(m: Mind, e: Economy): number {
  return m.v.buildings.filter((b) => (b.kind === 'archerTower' || b.kind === 'cannonTower') && gap(centreOf(b), m.home) < 18).length
    + e.projects.filter((p) => p.kind === 'archerTower' && gap(p.at, m.home) < 18).length;
}

/** Valmis laajennus (päärakennus kaukana kodista), jolla on vähemmän torneja kuin taso haluaa. Lähin ensin. */
function unguarded(m: Mind, e: Economy): Vec | null {
  if (m.skill.outTowers <= 0 || !m.main) return null;
  const outs = m.v.buildings.filter((b) => isMain(b.kind) && b.progress === 1 && b.id !== m.main!.id && gap(centreOf(b), m.home) > 14).map(centreOf);
  const lacking = outs.filter((c) => m.v.buildings.filter((b) => TOWERS.includes(b.kind) && gap(centreOf(b), c) < 9).length
    + e.projects.filter((p) => p.kind === 'archerTower' && gap(p.at, c) < 9).length < m.skill.outTowers);
  return least(lacking, (c) => gap(c, m.home)) ?? null;
}

/** Laajennuksen torni päärakennuksen viereen vihollisen puolelle, ei kaivoksen ja päärakennuksen väliin. */
function guardSpot(m: Mind, e: Economy, hall: Vec): Vec | null {
  const mine = least(m.v.mines.filter((o) => o.gold > 0).map(mineCentre), (c) => gap(c, hall));
  const lane = mine && gap(mine, hall) < 16 ? mine : null, want = toward(hall, foeBase(m), 4);
  const others = m.v.buildings.filter((b) => TOWERS.includes(b.kind)).map(centreOf);
  const cost = (c: Vec): number => {
    if (gap(c, hall) > 7) return Infinity; // unguarded() laskee tornit 9 ruudun säteeltä
    let k = gap(c, want) + (others.some((o) => gap(o, c) < 4) ? 6 : 0);
    if (lane) { if (gap(c, lane) < 3.6) return Infinity; for (let s = 0.2; s < 1; s += 0.2) if (gap(c, { x: hall.x + (lane.x - hall.x) * s, y: hall.y + (lane.y - hall.y) * s }) < 2.2) k += 20; }
    return k;
  };
  return bestSpot(m, 'archerTower', want, 7, cost, e.failed, true);
}

function build(m: Mind, e: Economy): void {
  m.reserve = { gold: sum(e.projects, (p) => BUILDINGS[p.kind].cost.gold) + m.pledge.gold, wood: sum(e.projects, (p) => BUILDINGS[p.kind].cost.wood) + m.pledge.wood };
  let open = e.projects.length + m.v.buildings.filter((b) => b.progress < 1).length, guarded = false;
  for (const kind of wants(m, e)) {
    if (open >= m.skill.projects + Math.floor(m.v.resources.gold / 700)) return;
    const cost = BUILDINGS[kind].cost, left: Cost = { gold: m.v.resources.gold - m.reserve.gold, wood: m.v.resources.wood - m.reserve.wood };
    if (m.game.missingFor(kind)) continue;
    m.reserve = { gold: m.reserve.gold + cost.gold, wood: m.reserve.wood + cost.wood };
    if (left.gold < cost.gold || left.wood < cost.wood) {
      // Pienen puutteen takia säästetään, samoin ensimmäiseen työpajaan ja lisäpäärakennukseen; muuten ei jäädytetä taloutta.
      const keep = kind === 'main' || kind === 'shipyard' || (kind === 'workshop' && ownCount(m, 'workshop') === 0);
      if (cost.gold > 160 && left.gold < cost.gold * 0.5 && !(keep && m.mine !== null && m.workers.some((u) => u.job === 'gold'))) {
        m.reserve = { gold: m.reserve.gold - cost.gold, wood: m.reserve.wood - cost.wood };
        continue;
      }
      return;
    }
    // Ensimmäinen torni listalla on laajennuksen torni, jos sellainen haluttiin.
    const guard = kind === 'archerTower' && e.guard && !guarded ? e.guard : null;
    if (kind === 'archerTower') guarded = true;
    const at = guard ? guardSpot(m, e, guard) : spotFor(m, e, kind), builder = at && builderNear(m, e, at);
    if (!at || !builder) { m.reserve = { gold: m.reserve.gold - cost.gold, wood: m.reserve.wood - cost.wood }; continue; }
    m.game.command({ unitIds: [builder.id], kind: 'build', building: kind, points: [at] });
    e.projects.push({ kind, at, tick: m.tick, builder: builder.id });
    open++;
  }
}

/** Alkanut työmaa poistuu listasta. Jos mitään ei synny ajoissa, paikka merkitään huonoksi. */
function settleProjects(m: Mind, e: Economy): void {
  e.projects = e.projects.filter((p) => {
    if (m.v.buildings.some((b) => b.x === p.at.x && b.y === p.at.y)) return false;
    if (m.tick - p.tick < (18 + gap(p.at, m.home) * 0.8) * SECOND) return true;
    e.failed.set(`${p.at.x}/${p.at.y}`, m.tick);
    return false;
  });
  // Keskeneräinen työmaa, jota kukaan ei rakenna.
  const left = m.v.buildings.find((b) => b.progress < 1 && b.builders === 0);
  if (!left || m.tick - e.helpedAt < 8 * SECOND || m.workers.some((u) => u.job === 'build')) return;
  const builder = builderNear(m, e, centreOf(left));
  if (builder) { e.helpedAt = m.tick; m.game.command({ unitIds: [builder.id], kind: 'assist', buildingId: left.id, points: [] }); }
}

function builderNear(m: Mind, e: Economy, at: Vec): OwnView | undefined {
  const isle = m.isles ? isleOf(m, at) : 0; // Saaristossa rakentaja on samalla saarella
  const able = m.workers.filter((u) => u.live && u.job !== 'build' && u.job !== 'repair' && !e.projects.some((p) => p.builder === u.id) && (!m.isles || isleOf(m, u) === isle));
  return least(able, (u) => gap(u, at) + (u.carrying ? 4 : 0));
}

function spotFor(m: Mind, e: Economy, kind: BuildingKind): Vec | null {
  const { home, front } = m, at = (k: number): Vec => ({ x: home.x + front.x * k, y: home.y + front.y * k });
  // Vihollisen puolelle parakit ja tornit, taakse maatilat ja muut.
  if (kind === 'barracks') return bestSpot(m, kind, at(7), 11, (c) => gap(c, at(7)), e.failed) ?? bestSpot(m, kind, home, 22, (c) => gap(c, home), e.failed);
  if (kind === 'archerTower') {
    const towers = m.v.buildings.filter((b) => b.kind === 'archerTower' || b.kind === 'cannonTower');
    // Saaristossa toinen torni sille rannalle, jolle vihollisen laivoja on nähty.
    const shore = m.shore && towers.length > 0 && gap(m.shore, home) < 22 ? toward(m.shore, home, 3) : null;
    const want = shore ?? (towers.length === 0 ? at(7) : m.mine ? toward(m.mine, at(40), 3) : at(5));
    return bestSpot(m, kind, want, 9, (c) => gap(c, want) + (towers.some((b) => gap(centreOf(b), c) < 4) ? 6 : 0), e.failed);
  }
  if (kind === 'scoutTower') return m.outpost && bestSpot(m, kind, m.outpost, 6, (c) => gap(c, m.outpost!), e.failed);
  if (kind === 'shipyard') return shipyardSpot(m, e.failed);
  if (kind === 'lumberMill') {
    const wood = nearestForest(m, home);
    return wood && bestSpot(m, kind, wood, 8, (c) => 12 - Math.min(12, forestAround(m, c) * 0.6) + gap(c, home) * 0.35, e.failed);
  }
  if (kind === 'main') {
    const mine = (ownCount(m, 'main') >= 1 ? e.expansion : null) ?? m.mine;
    return bestSpot(m, kind, mine ?? home, 11, (c) => (mine ? 2 * Math.abs(gap(c, mine) - 4.8) : 0) + gap(c, home) * 0.2, e.failed);
  }
  // Kun lähellä ei enää ole tilaa, levittäydytään kauemmas.
  return bestSpot(m, kind, at(-5), 13, (c) => gap(c, at(-5)), e.failed) ?? bestSpot(m, kind, home, 24, (c) => gap(c, home), e.failed);
}

function forestAround(m: Mind, c: Vec): number {
  let n = 0;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const x = Math.floor(c.x) + dx, y = Math.floor(c.y) + dy;
    if (inMap(x, y, m.mapSize) && m.land[idx(x, y, m.mapSize)] === T.FOREST) n++;
  }
  return n;
}

/** Halvin paikka, jonka ympärille jää kulkutie ja joka ei tuki kaivoksen ja päärakennuksen väliä. */
function bestSpot(m: Mind, kind: BuildingKind, near: Vec, r: number, cost: (c: Vec) => number, failed: Map<string, number>, far = kind === 'main'): Vec | null {
  const size = BUILDINGS[kind].size, half = size / 2, f = fieldFrom(m, 'home', m.home), maxDist = far ? m.mapSize * 1.5 : m.mapSize * 0.5, found: { x: number; y: number; c: number }[] = [];
  const reach = !m.isles || sameIsle(m, near, m.home); // toisen saaren paikkaa ei voi mitata kotoa kävellen
  const lanes = m.mine && kind !== 'main' && m.main ? workLanes(m, m.mine) : null;
  // Ehdot ovat sivuvaikutuksettomia, joten halvin ja useimmin hylkäävä (roomy) tarkistetaan ensin.
  for (let y = Math.max(1, Math.floor(near.y - r)); y <= near.y + r; y++) for (let x = Math.max(1, Math.floor(near.x - r)); x <= near.x + r; x++) {
    if (!inMap(x + size, y + size, m.mapSize) || !roomy(m, x, y, size) || (failed.size > 0 && failed.has(`${x}/${y}`))) continue;
    const c = { x: x + half, y: y + half };
    if (lanes && blocksWork(lanes, c, half)) continue;
    if (m.main && reach && distanceTo(f, c) > maxDist) continue;
    const k = cost(c);
    if (Number.isFinite(k)) found.push({ x, y, c: k });
  }
  found.sort((a, b) => a.c - b.c);
  let spare: Vec | null = null; // ahtaassa kodissa kelpaa sekin, joka sulkee taskun: ilman farmeja armeija ei kasva
  let tries = 0;
  for (const s of found) {
    if (m.game.canPlace(kind, { x: s.x, y: s.y }) !== 'ok') continue;
    if (!shutsIn(m, kind, s.x, s.y, size)) return { x: s.x, y: s.y };
    spare ??= { x: s.x, y: s.y };
    if (++tries >= 40) break; // jokainen tarkistus käy koko saaren läpi
  }
  return spare;
}

const MUSTERS: ReadonlySet<BuildingKind> = new Set<BuildingKind>(['main', 'fortress', 'castle', 'barracks', 'stable', 'workshop', 'manaFountain', 'airComplex']);
const POCKET_MAX = 12;
/**
 * Katkaisisiko rakennus kulun niin, että joukkoja jäisi umpeen: metsä, vesi ja muut rakennukset sulkevat muut sivut.
 * Rakennuksen viereiset ruudut ovat nyt yhteydessä sen oman paikan kautta. Jos ne rakennuksen jälkeen jakautuvat erillisiin alueisiin,
 * suurin on koti ja muut taskuja. Pieni tasku haittaa vain, jos kouluttava rakennus on sen vieressä.
 */
export function shutsIn(m: Pick<Mind, 'mapSize' | 'land' | 'v'>, kind: BuildingKind, x: number, y: number, size: number): boolean {
  const N = m.mapSize, sides: number[] = [];
  const open = (t: number): boolean => { const k = m.land[t]!; return k === T.GRASS || k === T.BRIDGE || k === T.GATE || k === T.UNKNOWN; };
  for (let k = 0; k < size; k++) for (const [sx, sy] of [[x + k, y - 1], [x + k, y + size], [x - 1, y + k], [x + size, y + k]] as const) if (inMap(sx, sy, N) && open(idx(sx, sy, N))) sides.push(idx(sx, sy, N));
  if (sides.length < 2 && !MUSTERS.has(kind)) return false;
  const area = new Int16Array(N * N), stack: number[] = [], found: { count: number; exit: boolean }[] = [];
  for (let ty = y; ty < y + size; ty++) for (let tx = x; tx < x + size; tx++) if (inMap(tx, ty, N)) area[idx(tx, ty, N)] = -1;
  const doors = new Set<number>(); // kouluttavien rakennusten viereiset ruudut
  const musters: { x: number; y: number; size: number }[] = m.v.buildings.filter((b) => MUSTERS.has(b.kind));
  for (const b of MUSTERS.has(kind) ? [...musters, { x, y, size }] : musters) {
    for (let ty = b.y - 1; ty <= b.y + b.size; ty++) for (let tx = b.x - 1; tx <= b.x + b.size; tx++) if (inMap(tx, ty, N)) doors.add(idx(tx, ty, N));
  }
  const isSide = new Set(sides);
  let left = isSide.size; // kun ensimmäinen alue on tavoittanut kaikki reunat, mikään ei jäänyt umpeen: leveyshaku huomaa sen heti
  for (const start of sides) {
    if (area[start] !== 0) continue;
    const id = found.length + 1;
    let count = 0, exit = false;
    area[start] = id;
    stack.length = 0;
    stack.push(start);
    for (let head = 0; head < stack.length; head++) {
      const t = stack[head]!, tx = t % N;
      count++;
      if (isSide.has(t) && --left === 0 && found.length === 0) return false;
      if (!exit && doors.has(t)) exit = true;
      if (tx > 0 && area[t - 1] === 0 && open(t - 1)) { area[t - 1] = id; stack.push(t - 1); }
      if (tx < N - 1 && area[t + 1] === 0 && open(t + 1)) { area[t + 1] = id; stack.push(t + 1); }
      if (t >= N && area[t - N] === 0 && open(t - N)) { area[t - N] = id; stack.push(t - N); }
      if (t + N < N * N && area[t + N] === 0 && open(t + N)) { area[t + N] = id; stack.push(t + N); }
    }
    found.push({ count, exit });
  }
  if (found.length < 2) return false;
  const home = found.reduce((a, b) => (b.count > a.count ? b : a));
  return found.some((p) => p !== home && (p.exit || p.count > POCKET_MAX));
}

/** Kaivos ja pisteet sen ja jokaisen päärakennuksen välillä. Lasketaan kerran paikkahakua kohti, ei jokaiselle ruudulle. */
interface Lanes { mine: Vec; points: Vec[] }
function workLanes(m: Mind, mine: Vec): Lanes {
  const points: Vec[] = [];
  for (const b of m.v.buildings) {
    if (!isMain(b.kind)) continue;
    const o = centreOf(b);
    for (let k = 0.2; k < 1; k += 0.2) points.push({ x: o.x + (mine.x - o.x) * k, y: o.y + (mine.y - o.y) * k });
  }
  return { mine, points };
}
/** Kaivoksen ja päärakennuksen väli sekä kaivoksen ympäristö pidetään auki. */
function blocksWork(l: Lanes, c: Vec, half: number): boolean {
  if (gap(c, l.mine) < 2.6 + half) return true;
  for (const p of l.points) if (gap(c, p) < 1 + half) return true;
  return false;
}

function roomy(m: Mind, x: number, y: number, size: number): boolean {
  for (let ty = y - 1; ty <= y + size; ty++) for (let tx = x - 1; tx <= x + size; tx++) {
    if (!inMap(tx, ty, m.mapSize)) return false;
    const t = m.land[idx(tx, ty, m.mapSize)], inside = tx >= x && ty >= y && tx < x + size && ty < y + size;
    if (inside ? t !== T.GRASS : t === T.BUILDING || t === T.GATE || t === T.MINE) return false;
  }
  return true;
}

/** Kuningas rakentaa nopeasti, joten se auttaa kotona, kun on rauhallista. */
function kingHelps(m: Mind, e: Economy): void {
  const k = m.king;
  if (!k || k.aboard || m.tick - m.alarm < 12 * SECOND || !jobless(m, k) || k.job !== null || m.tick - e.helpedAt < 2 * SECOND) return;
  const site = least(m.v.buildings.filter((b) => b.progress < 1 && gap(centreOf(b), m.home) < 16), (b) => gap(centreOf(b), k));
  if (!site) return;
  e.helpedAt = m.tick;
  m.game.command({ unitIds: [k.id], kind: 'assist', buildingId: site.id, points: [] });
}

/** Taistelun jälkeen korjataan tärkeimmät rakennukset. */
function repair(m: Mind, e: Economy): void {
  if (m.tick - m.alarm < 12 * SECOND || m.workers.some((u) => u.job === 'repair') || m.workers.length < 6 || m.v.resources.gold < 100) return;
  const broken = least(m.v.buildings.filter((b: BuildingView) => b.progress === 1 && b.hp < b.maxHp * 0.7 && b.kind !== 'wall' && b.kind !== 'gate'), (b) => b.hp / b.maxHp);
  const u = broken && builderNear(m, e, centreOf(broken));
  if (u) m.game.command({ unitIds: [u.id], kind: 'repair', buildingId: broken.id, points: [] });
}

/** Kuningas takaisin kodin suojaan. */
export function kingHome(m: Mind): void {
  const k = m.king;
  if (!k || k.aboard || !m.main || !jobless(m, k) || k.job !== null) return;
  const spot = { x: m.home.x - m.front.x * 3.5, y: m.home.y - m.front.y * 3.5 };
  if (gap(k, spot) > 4 && k.live) order(m, [k], 'move', [spot]);
}
