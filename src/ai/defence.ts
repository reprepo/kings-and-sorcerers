// Puolustus: uhat kotona, kotijoukkojen käyttö ja kuninkaan turva.
import { BUILDINGS } from '../sim/data';
import { T, type OwnView, type Vec } from '../sim/types';
import { MINUTE, SECOND, centreOf, clampPoint, explore, fieldLimit, gap, least, middle, pointOf, sum, tileAt, toward } from './geo';
import { fieldFrom, foeBase, foeKing, foePower, foesNear, minute, order, powerOf, ready, thawWarning, type Foe, type Mind } from './mind';
import { sameIsle } from './naval';
import { AA_TOWER, airValueOf, flies, hitsAir, hitsGround, isArmed, isTower, towerValue, valueOf } from './stats';

export interface Defence { orderedAt: number; kingAt: number; target: Vec | null; dryAt: number; dryGold: number } // dryAt = mistä asti kulta on ollut lopussa eikä ole lisääntynyt, -1 = ei ole
export const createDefence = (): Defence => ({ orderedAt: -1e9, kingAt: -1e9, target: null, dryAt: -1, dryGold: 0 });
// at = lähin uhka, ours = kotona olevien voima torneineen, air = uhka on pelkkiä lentäviä (vain ilmaan ampuvat voivat torjua sen)
export interface Threat { foes: Foe[]; power: number; at: Vec; ours: number; air: boolean }

const WATCH = 17;

/** Näkyvät aseistetut viholliset oman tukikohdan tai kuninkaan lähellä. */
export function findThreat(m: Mind, home: readonly OwnView[]): Threat | null {
  const near = (f: Foe): boolean => (m.main !== null && gap(f, m.home) < WATCH) || (m.king !== null && gap(f, m.king) < 12) || m.v.buildings.some((b) => gap(f, centreOf(b)) < 9);
  const foes: Foe[] = [];
  // Hävittäjä ei satuta maajoukkoja eikä rakennuksia: siitä huolehtii ilmasota (air.ts).
  for (const f of m.foes.values()) if (f.seen && isArmed(f.kind) && hitsGround(f.kind) && near(f)) foes.push(f);
  if (foes.length === 0) return null;
  m.alarm = m.tick;
  const at = least(foes, (f) => gap(f, m.home) + (f.kind === 'commander' ? 2 : 0))!;
  // Hyökkääjät tulevat usein jonossa: mukaan lasketaan kaikki, jotka juuri nähtiin lähistöllä.
  const all = new Set([...foes, ...foesNear(m, at, 14, 10 * SECOND)].filter((f) => hitsGround(f.kind)));
  const air = [...all].every((f) => flies(f.kind));
  if (air) {
    // Pommittajia ja lentäviä vaunuja vastaan kelpaavat vain jousimiehet, hävittäjät ja ilmaan ampuvat tornit.
    const aa = sum(m.v.buildings, (b) => (b.progress === 1 && AA_TOWER[b.kind] && gap(centreOf(b), at) < AA_TOWER[b.kind]!.range + 4 ? AA_TOWER[b.kind]!.risk * 40 * (b.hp / b.maxHp) : 0));
    const ours = powerOf(m, home.filter((u) => hitsAir(u.kind))) + sum(m.v.own.filter((u) => u.kind === 'fighter' && u.live && gap(u, at) < 20), (u) => airValueOf(u.kind) * (u.hp / u.maxHp)) + aa;
    return { foes: [...all], power: foePower(m, all), at, ours, air };
  }
  const towers = sum(m.v.buildings, (b) => (b.progress === 1 && isTower(b.kind) && gap(centreOf(b), at) < 11 ? towerValue(b.kind) * (b.hp / b.maxHp) : 0));
  return { foes: [...all], power: foePower(m, all), at, ours: powerOf(m, home) + towers, air };
}

/**
 * Laajennuksen puolustajat: kun uhka on kaukana kodista, mukaan otetaan myös sen lähellä olevat joukot, jotka eivät ole
 * hyökkäyksessä (busy). Kotijoukot lähtevät apuun puolustuksen tavalliseen tapaan, jos voimat riittävät.
 */
export function outpostDefenders(m: Mind, home: readonly OwnView[], at: Vec, busy: ReadonlySet<number>): OwnView[] {
  if (gap(at, m.home) < 20) return [...home];
  const ids = new Set(home.map((u) => u.id));
  const near = m.soldiers.filter((u) => !ids.has(u.id) && !busy.has(u.id) && u.live && u.state !== 'blocked' && gap(u, at) < 30 && (!m.isles || sameIsle(m, u, at)));
  return [...home, ...near];
}

/** Kotijoukot uhkaa vastaan. Selvästi heikompina ne odottavat tornien ja kuninkaan luona, jotta voima ei mene hukkaan yksitellen.
 *  Pelkkiä lentäviä vastaan lähtevät vain ilmaan ampuvat: miekkamies ei yllä pommittajaan. kingBusy = kuningasta ohjataan muualla (pako ilmateitse). */
export function defend(m: Mind, d: Defence, threat: Threat, home: OwnView[], kingBusy = false): void {
  const king = m.king, kingPower = king && !threat.air ? valueOf('commander', m.v.faction) * (king.hp / king.maxHp) : 0;
  const brave = threat.ours + kingPower * 0.7 > threat.power * 0.7 || gap(threat.at, m.home) < 8;
  if (m.tick - d.orderedAt > (m.skill.focus ? 1.2 : 2.5) * SECOND) {
    d.orderedAt = m.tick;
    // Saaristossa vain samalla saarella olevat: toiselle saarelle ei kävellä (sameIsle on Mantereella aina tosi).
    const free = home.filter((u) => u.live && u.state !== 'fighting' && (!threat.air || hitsAir(u.kind)) && (!m.isles || sameIsle(m, u, threat.at)));
    if (brave) order(m, gap(threat.at, m.home) >= 20 ? enough(m, home, free, threat) : free, 'attack', [threat.at], { returnHome: true });
    else order(m, free.filter((u) => gap(u, stand(m)) > 4), 'move', [stand(m)], { returnHome: false });
  }
  if (!kingBusy) guardKing(m, d, threat, brave && !threat.air);
}

/** Kaukaiselle laajennukselle lähtee lähimmistä alkaen vain sen verran, että voitto on selvä: koti ei jää tyhjäksi. */
function enough(m: Mind, home: readonly OwnView[], free: readonly OwnView[], threat: Threat): OwnView[] {
  const out: OwnView[] = [], need = threat.power * 1.6 + 40;
  let have = powerOf(m, home.filter((u) => u.live && gap(u, threat.at) < 12)); // jo paikalla olevat
  for (const u of [...free].sort((a, b) => gap(a, threat.at) - gap(b, threat.at) || a.id - b.id)) {
    if (gap(u, threat.at) < 12) { out.push(u); continue; }
    if (have >= need) break;
    out.push(u); have += powerOf(m, [u]);
  }
  return out;
}

/** Paikka, jossa puolustetaan: torni tai päärakennus. */
function stand(m: Mind): Vec {
  const tower = least(ready(m, 'cannonTower').concat(ready(m, 'archerTower')), (b) => gap(centreOf(b), m.home));
  return tower ? toward(centreOf(tower), m.home, 2.5) : { x: m.home.x - m.front.x * 3, y: m.home.y - m.front.y * 3 };
}

/** Kuningas taistelee vain varmassa voitossa. Muuten se väistää, ja häviön uhatessa se pakenee kauemmas. */
export function guardKing(m: Mind, d: Defence, threat: Threat, brave: boolean): void {
  const k = m.king;
  if (!k || m.tick - d.kingAt < 1 * SECOND) return;
  const close = foesNear(m, k, 10, 2 * SECOND), theirs = foePower(m, close), health = k.hp / k.maxHp;
  const friends = powerOf(m, m.soldiers.filter((u) => u.live && gap(u, k) < 9)) + sum(m.v.buildings, (b) => (b.progress === 1 && gap(centreOf(b), k) < 8 ? towerValue(b.kind) : 0));
  const mine = friends + valueOf('commander', m.v.faction) * health;
  d.kingAt = m.tick;
  if (brave && health > 0.55 && mine > threat.power * 1.15 && gap(threat.at, k) < 14) {
    if (k.state !== 'fighting') order(m, [k], 'attack', [threat.at], { returnHome: true });
    return;
  }
  if (close.length === 0) return;
  const enemy = least(close, (f) => gap(f, k))!;
  if (mine > theirs * 1.3 && health > 0.5) return;
  if (gap(enemy, k) > 8 && mine > theirs * 0.6) return;
  if (cornered(m, k, close) && health > 0.15) { if (k.state !== 'fighting') order(m, [k], 'attack', [enemy]); return; }
  order(m, [k], 'move', [refuge(m, k, close, mine < theirs * 0.5)]);
}

const SHORE = 2; // näin lähellä jäätä kuningas ei ole sulamisvaroituksen aikana: reitin mutka veisi sen takaisin jäälle
/**
 * Jää sulaa parinkymmenen sekunnin päästä (oman näkymän varoitus), ja jäällä seisova kuningas hukkuisi: ottelu päättyisi siihen.
 * Näin kävi vaikean ja tavallisen Saaristossa aina 22,8 minuutin kohdalla, saari0:ssa molemmille yhtä aikaa (docs/VAIHE6.md).
 * Kuningas kävelee lähimpään kuivaan paikkaan. Kutsutaan taisteluajatuksen lopussa, jotta tämä käsky jää voimaan.
 * fleeing = kuningas pakenee laivalla tai ilmateitse ja on matkalla noutopaikalle: rannassa jään vieressä saa silloin odottaa
 * kyytiä (muuten tämä käsky veisi sen joka ajatuksella pois rannasta, ja pako jäisi tekemättä). Itse jäältä lähdetään silti.
 */
export function offIce(m: Mind, fleeing = false): void {
  const k = m.king, N = m.mapSize;
  if (!k || k.aboard || !thawWarning(m)) return;
  const icy = (t: number, r: number): boolean => {
    const x = t % N, y = (t - x) / N;
    for (let b = Math.max(0, y - r); b <= Math.min(N - 1, y + r); b++) for (let a = Math.max(0, x - r); a <= Math.min(N - 1, x + r); a++) if (m.land[b * N + a] === T.ICE) return true;
    return false;
  };
  if (!icy(tileAt(k, N), fleeing ? 0 : SHORE)) return;
  const f = explore(m.land, k, null); // kävelykartta (m.walk) pitää Saariston jäätä vetenä
  let best = -1;
  for (let t = 0; t < f.cost.length; t++) if (f.cost[t]! < fieldLimit && (best < 0 || f.cost[t]! < f.cost[best]!) && m.land[t] !== T.BRIDGE && !icy(t, SHORE)) best = t;
  if (best >= 0) order(m, [k], 'move', [pointOf(best, N)]);
}

/** Pakeneminen ei auta, kun nopeampia on jo iholla ja niitä on vähän. */
const cornered = (m: Mind, k: Vec, close: Foe[]): boolean => close.length <= 2 && close.some((f) => gap(f, k) < 1.8) && foePower(m, close) < 90;

/** Turvallisin saavutettava suunta: pois vihollisista, omien joukkojen ja tornien luo. */
function refuge(m: Mind, k: OwnView, close: Foe[], far: boolean): Vec {
  const f = fieldFrom(m, 'king', k), from = middle(close), troops = m.soldiers.filter((u) => u.live && gap(u, k) < 30), friend = troops.length > 2 ? middle(troops) : m.home;
  let best: Vec = m.home, score = -Infinity;
  for (let i = 0; i < 16; i++) for (const r of far ? [9, 14] : [5, 9]) {
    const p = clampPoint({ x: k.x + cosine(i) * r, y: k.y + cosine(i + 12) * r }, m.mapSize);
    const ti = tileAt(p, m.mapSize);
    if (m.land[ti] === T.ICE) continue;
    const c = f.cost[ti];
    if (c >= fieldLimit || c > r * 16) continue;
    const s = Math.min(gap(p, from), 16) - gap(p, friend) * (far ? 0.15 : 0.4);
    if (s > score) { best = p; score = s; }
  }
  return best;
}
// Trigonometrian tulos saa vaihdella alustoittain, joten suunnat ovat taulukossa.
const COS = [1, 0.9239, 0.7071, 0.3827, 0, -0.3827, -0.7071, -0.9239, -1, -0.9239, -0.7071, -0.3827, 0, 0.3827, 0.7071, 0.9239];
const cosine = (i: number): number => COS[i % 16];

/** Kaikki on menetetty: kuningas ei jää piiloon odottamaan, vaan lähtee viimeiseen rynnäkköön. */
export function lastStand(m: Mind, d: Defence): boolean {
  const { gold, wood } = m.v.resources, cost = BUILDINGS.main.cost;
  if (!m.king || m.v.buildings.length > 0 || m.soldiers.length > 0 || m.workers.length > 0 || (gold >= cost.gold && wood >= cost.wood)) return false;
  if (m.tick - d.kingAt < 4 * SECOND || m.king.state === 'fighting') return true;
  d.kingAt = m.tick;
  const foe = foeKing(m) ?? least(m.foes.values(), (f) => gap(f, m.king!)) ?? foeBase(m);
  order(m, [m.king], 'attack', [{ x: foe.x, y: foe.y }], { returnHome: false });
  return true;
}

// Joukkuepelissä liittolainen voi vielä vahvistua tai lahjoittaa ja vapaassa ottelussa muut heikentää toisiaan, joten odotetaan pidempään.
const DRY = 5 * MINUTE, DRY_MANY = 8 * MINUTE;
const DRY_GOLD = 200;
/**
 * Kultaa ei ole tullut minuutteihin, ja jäljellä on vain muutaman sotilaan hinta, joka voi jäädä säästöön: uutta armeijaa ei enää tule.
 * Kaivosten kultaan ei luoteta: kaukaisten kaivosten määrä on vanhaa tietoa.
 * Maalla kuningas ja loput taistelijat hyökkäävät, jottei ottelu jää ikuisesti ratkeamatta: pitkässä FFA:ssa kartan kaivokset tyhjenevät.
 */
export function lastPush(m: Mind, d: Defence): boolean {
  const { resources: { gold }, ffa } = m.v;
  // Kaukana kaatuneista ei kuulla, joten kauan näkemättömiä ei lasketa armeijaksi.
  const army = m.soldiers.filter((u) => u.live || m.tick - u.seenAt < 3 * MINUTE).length;
  const dry = !m.isles && minute(m) > 12 && gold < DRY_GOLD && army < 8;
  if (!dry) { d.dryAt = -1; return false; }
  if (d.dryAt < 0 || gold > d.dryGold) d.dryAt = m.tick;
  d.dryGold = gold;
  if (!m.king || m.tick - d.dryAt < (m.v.ally || ffa ? DRY_MANY : DRY)) return false;
  if (m.tick - d.kingAt < 5 * SECOND) return true;
  d.kingAt = m.tick;
  const { king } = m, foe = foeKing(m), building = least(m.foeBuildings.values(), (b) => gap(centreOf(b), king) + (b.kind === 'wall' || b.kind === 'gate' ? 60 : 0));
  let goal: Vec | null = foe && m.tick - foe.tick < MINUTE ? foe : building ? centreOf(building) : null;
  if (!goal) {
    // Vihollisesta ei ole tietoa: ensin sen kotipaikka, sitten sattumanvaraisia paikkoja, joihin pääsee.
    if (d.target && gap(d.target, king) > 5 && king.state !== 'idle') return true;
    goal = foeBase(m);
    const field = fieldFrom(m, 'king', king);
    for (let i = 0; i < 20 && (gap(goal, king) < 8 || field.cost[tileAt(goal, m.mapSize)] >= fieldLimit); i++) goal = clampPoint({ x: m.dice.next() * m.mapSize, y: m.dice.next() * m.mapSize }, m.mapSize);
  }
  d.target = { x: goal.x, y: goal.y };
  const troops = [king, ...m.minis, ...m.soldiers].filter((u) => u.live && u.state !== 'fighting');
  order(m, troops, 'attack', [d.target], { returnHome: false });
  return true;
}
