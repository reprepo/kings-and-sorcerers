// Säävelho (Noble) ja manaaja (Brute; UUDET_JOUKOT.md, luvut 5 ja 10). Helppo ei käytä niitä. Tavallinen osaa perusloitsut: salama,
// muta ja kaatuneen nosto. Vaikea osaa kaikki: lisäksi sumu, vastatuuli, jääsilta, ruumiin räjäytys ja kuolleen muisti.
// Loitsija kulkee armeijan takana minikomentajan kehässä, jossa se tottelee heti. Luurankoja ei käsketä: ne seuraavat manaajaa ja
// menevät sinne, minne se on käsketty hyökkäämään.
import { CORPSE_BLAST, RAISED, SPELLS, SPLASH, WEATHER, isShip, missingResearch } from '../sim/data';
import { T, type CorpseView, type EnemyView, type OwnView, type SpellKind, type UnitKind, type Vec } from '../sim/types';
import { SECOND, centreOf, distanceTo, gap, least, middle, sum, toward } from './geo';
import { fieldFrom, foeBase, foeKing, foesNear, minute, order, ready, towersNear, unitCount, type Mind } from './mind';
import { SPEED, flies, foodOf, hitsGround, shootsArrows, valueOf } from './stats';
import { reroute, vanguard, type War } from './war';

/** Jääsillan ylitys: from = lähtöranta, mid = sillan keskikohta, to = vastaranta. */
interface Crossing { mage: number; ids: number[]; from: Vec; mid: Vec; to: Vec; phase: 'gather' | 'cast' | 'cross'; at: number }
export interface Mages { castAt: Map<number, number>; read: Set<number>; movedAt: number; crossing: Crossing | null; lookAt: number; casts: Partial<Record<SpellKind, number>> }
export const createMages = (): Mages => ({ castAt: new Map(), read: new Set(), movedAt: -1e9, crossing: null, lookAt: -1e9, casts: {} });

export const mageKind = (m: Mind): 'weatherMage' | 'necromancer' => (m.v.faction === 'noble' ? 'weatherMage' : 'necromancer');

/** Kouluttaako sanctum nyt säävelhon tai manaajan (vaatii kielletyt taiat). */
export const mageWanted = (m: Mind, army: number): boolean => missingResearch(m.v.research, mageKind(m)) === null && mageDue(m, army);
/** Tarvitaanko säävelhoa tai manaajaa: tavallinen yhden, vaikea kaksi. */
export function mageDue(m: Mind, army: number): boolean {
  if (m.skill.mages === 'never') return false;
  const goal = m.skill.mages === 'basic' ? (army >= 22 && minute(m) > 11 ? 1 : 0) : (army >= 20 && minute(m) > 9 ? 1 : 0) + (army >= 36 && minute(m) > 15 ? 1 : 0);
  return unitCount(m, mageKind(m)) < goal;
}

export function runMages(m: Mind, g: Mages, w: War): void {
  if (m.skill.mages === 'never') return;
  const kind = mageKind(m), mages = m.v.own.filter((u) => u.kind === kind && u.live && !u.thrall && !u.aboard);
  if (g.crossing && crossing(m, g, w)) return;
  if (mages.length === 0) return;
  const full = m.skill.mages === 'all';
  for (const u of mages) {
    if (m.tick - (g.castAt.get(u.id) ?? -1e9) < 2 * SECOND) continue; // edellinen loitsu on kesken
    const done = kind === 'necromancer' ? necromancy(m, g, u, full) : weather(m, g, u, full);
    if (done) g.castAt.set(u.id, m.tick);
  }
  if (full && kind === 'weatherMage' && m.tick - g.lookAt > 4 * SECOND) { g.lookAt = m.tick; if (seekCrossing(m, g, w, mages)) return; }
  if (m.tick - g.movedAt > 1.5 * SECOND) { g.movedAt = m.tick; take(m, g, w, mages); }
}

function cast(m: Mind, g: Mages, u: OwnView, spell: SpellKind, at: Vec | null, targetId = 0): true {
  g.casts[spell] = (g.casts[spell] ?? 0) + 1;
  m.game.command({ unitIds: [u.id], kind: 'cast', spell, points: at ? [{ x: at.x, y: at.y }] : [], ...(targetId ? { targetId } : {}) });
  return true;
}
const enough = (u: OwnView, spell: SpellKind): boolean => (u.mana ?? 0) >= SPELLS[spell].mana;

// ---- Paikka ----

/** Armeijan mukaan, kun manaa on ja minikomentaja pitää yhteyden. Muuten sanctumin luo lataamaan. */
function take(m: Mind, g: Mages, w: War, mages: readonly OwnView[]): void {
  const van = vanguard(m, w), army = van && !w.sea?.parted(m, m.home, van.at) ? van : null, fountain = ready(m, 'manaFountain')[0], led = army && m.minis.some((o) => o.live && gap(o, army.at) < 12);
  const front = { x: m.home.x + m.front.x * 5, y: m.home.y + m.front.y * 5 }, base = fountain && gap(front, centreOf(fountain)) > 7 ? toward(centreOf(fountain), front, 4) : front;
  for (const u of mages) {
    if (m.tick - (g.castAt.get(u.id) ?? -1e9) < 2 * SECOND) continue;
    const close = foesNear(m, u, 4.5, SECOND), friends = m.soldiers.filter((o) => o.live && gap(o, u) < 6).length;
    if (close.length > 0 && friends < close.length) { order(m, [u], 'move', [gap(u, m.home) > 9 ? m.home : toward(u, least(close, (f) => gap(f, u))!, -6)], { returnHome: false }); continue; }
    const along = army !== null && led && gap(u, army.at) < 45 && (gap(u, army.at) < 14 || (u.mana ?? 0) >= 60);
    // Luurangot hyökkäävät, kun manaaja käsketään hyökkäämään.
    const foe = u.kind === 'necromancer' && m.v.own.some((o) => o.raised?.by === u.id) ? least(foesNear(m, u, 13, 2 * SECOND).filter((f) => !flies(f.kind)), (f) => gap(f, u)) : undefined;
    if (foe && friends > 0) { if (u.state !== 'fighting') order(m, [u], 'attack', [foe], { stance: 'fireAtWill', returnHome: false }); continue; }
    const post = along ? toward(army.at, army.ahead, -3) : base;
    if (gap(u, post) > (along ? 3.5 : 3) && (along || u.state === 'idle' || gap(u, m.home) > 20)) order(m, [u], 'move', [post], { returnHome: false });
  }
}

// ---- Manaaja ----

/** Räjähdys ei saa osua omiin eikä niihin, jotka ovat juuri kävelemässä siihen. */
const ownNear = (m: Mind, at: Vec, r: number): boolean => m.v.own.some((o) => o.live && !o.aboard && !flies(o.kind) && !o.raised && gap(o, at) < r);

function necromancy(m: Mind, g: Mages, u: OwnView, full: boolean): boolean {
  const corpses = m.v.corpses ?? [], foes = m.v.enemies.filter((e) => hitsGround(e.kind) && gap(e, u) < 14);
  if (full) {
    const c = enough(u, 'corpseBlast') ? blastSpot(m, u, corpses) : null;
    if (c) return cast(m, g, u, 'corpseBlast', c);
    // Kuolleen muisti: kaatuneen viestinviejän, tiedustelijan tai vakoojan kantama tieto, kun ollaan rauhassa.
    const teller = foes.length > 0 || !enough(u, 'deadMemory') ? undefined
      : least(corpses.filter((o) => o.team === 1 && (o.kind === 'messenger' || o.kind === 'scout' || o.kind === 'spy') && !g.read.has(o.id) && gap(o, u) < 12), (o) => gap(o, u));
    if (teller) { g.read.add(teller.id); return cast(m, g, u, 'deadMemory', teller); }
  }
  if (foes.length === 0 || !enough(u, 'raiseDead') || m.v.own.filter((o) => o.raised?.by === u.id).length >= RAISED.max) return false;
  // Nostetaan se, josta tulee vahvin luuranko, läheltä ja vihollisista sivussa.
  const worth = (c: CorpseView): number => valueOf(c.kind, c.team === 0 ? m.v.faction : m.v.enemyFaction) / 12 - gap(c, u);
  const c = least(corpses.filter((o) => gap(o, u) < 9 && o.until - m.tick > 2 * SECOND), (o) => -worth(o));
  return c ? cast(m, g, u, 'raiseDead', c) : false;
}

/** Ruumis, jonka räjähdys osuu eniten vihollisiin eikä yhteenkään omaan. Kaksi vihollista tai yksi arvokas riittää. */
export function blastSpot(m: Mind, u: Vec, corpses: readonly CorpseView[]): CorpseView | null {
  const mid = (CORPSE_BLAST.dmgMin + CORPSE_BLAST.dmgMax) / 2;
  let best: CorpseView | null = null, score = 55;
  for (const c of corpses) {
    if (gap(c, u) > SPELLS.corpseBlast.range + 1) continue;
    const hit = m.v.enemies.filter((e) => !flies(e.kind) && !isShip(e.kind) && gap(e, c) <= SPLASH.radius);
    const s = sum(hit, (e) => Math.min(valueOf(e.kind, m.v.enemyFaction), 40) * (e.hp <= mid ? 1.3 : 1));
    if (s <= score || ownNear(m, c, SPLASH.radius + 0.5)) continue;
    best = c; score = s;
  }
  return best;
}

// ---- Säävelho ----

const PRIZES: Partial<Record<UnitKind, number>> = { commander: 90, minicommander: 80, catapult: 70, sorcerer: 75, necromancer: 80, weatherMage: 80, griffinRider: 65, flyingWagon: 60, bomber: 70, giant: 40, fighter: 45, cavalry: 30, powderCart: 45, airTransport: 60 };

function weather(m: Mind, g: Mages, u: OwnView, full: boolean): boolean {
  const near = m.v.enemies.filter((e) => gap(e, u) < 15), areas = m.v.spellAreas ?? [];
  if (near.length === 0) return false;
  const covered = (kind: string, p: Vec): boolean => areas.some((a) => a.kind === kind && gap(a, p) < a.r);
  // Salama kalliiseen kohteeseen: tappava isku on paras. Kuningas käy aina.
  const worth = (e: EnemyView): number => (PRIZES[e.kind] ?? (isShip(e.kind) ? 30 : 0)) + (e.hp <= 70 ? 25 : 0) - gap(e, u);
  if (enough(u, 'lightning')) {
    const t = least(near.filter((e) => gap(e, u) < 9 && worth(e) > 20), (e) => -worth(e));
    if (t) return cast(m, g, u, 'lightning', null, t.id);
  }
  const friends = m.soldiers.filter((o) => o.live && gap(o, u) < 10);
  if (full) {
    // Sumu kastelee ruudin ja peittää joukon, joka kävelee jousimiesten tai tornin tulessa.
    const cart = near.find((e) => e.kind === 'powderCart' && gap(e, u) < 12 && !covered('fog', e));
    if (cart && enough(u, 'fog')) return cast(m, g, u, 'fog', cart);
    const arrows = near.filter((e) => shootsArrows(e.kind)).length + (towersNear(m, u, 12).length > 0 ? 3 : 0), melee = friends.filter((o) => !shootsArrows(o.kind));
    if (arrows >= 4 && melee.length >= 4 && melee.length > friends.length * 0.5 && enough(u, 'fog')) { const p = middle(melee); if (!covered('fog', p)) return cast(m, g, u, 'fog', p); }
    // Vastatuuli hidastaa lähestyviä laivoja ja lentäviä.
    const gliders = near.filter((e) => e.kind !== 'pigeon' && (isShip(e.kind) || flies(e.kind)));
    if (enough(u, 'headwind') && sum(gliders, (e) => foodOf(e.kind)) >= 8) { const p = middle(gliders); if (!covered('headwind', p)) return cast(m, g, u, 'headwind', p); }
  }
  // Muta vihollisen tihentymän alle, kun se ei ole vielä omien kimpussa: omatkin hidastuisivat siinä.
  if (enough(u, 'mud')) {
    const walkers = near.filter((e) => hitsGround(e.kind) && !flies(e.kind)), size = (p: Vec): number => walkers.filter((o) => gap(o, p) <= WEATHER.radius.mud).length;
    const c = least(walkers.filter((e) => gap(e, u) < 12), (e) => -size(e));
    if (c && size(c) >= 4 && !covered('mud', c) && friends.filter((o) => gap(o, c) < WEATHER.radius.mud && !shootsArrows(o.kind)).length === 0) return cast(m, g, u, 'mud', c);
  }
  return false;
}

// ---- Jääsilta joen yli (vaikea, Classic) ----

const SPAN = 4;            // leveämpää vettä ei ylitetä: silta on 5 ruutua pitkä
const WORTH_IT = 25;       // näin monta ruutua matkan pitää lyhentyä
const PARTY = 14;          // isompi joukko ei ehdi kapean sillan yli ennen kuin se sulaa
const TRIP = 13 * SECOND;  // viimeisenkin pitää olla yli tähän mennessä (silta kestää 20 s)

/** Etsii armeijan läheltä kohdan, jossa joki on kapea ja ylitys lyhentää matkaa paljon. */
function seekCrossing(m: Mind, g: Mages, w: War, mages: readonly OwnView[]): boolean {
  const army = w.phase === 'march' ? vanguard(m, w) : null;
  if (!army || m.isles || m.wasFrozen || m.v.climate?.season === 'winter') return false;
  const mage = mages.find((u) => enough(u, 'iceBridge') && gap(u, army.at) < 12), N = m.mapSize;
  if (!mage || army.near.length > PARTY || army.near.some((u) => (SPEED[u.kind] ?? 2.2) < 2 || gap(u, army.at) > 14) || foesNear(m, army.at, 14, 5 * SECOND).length > 0) return false;
  const goal = foeKing(m) ?? foeBase(m), field = fieldFrom(m, 'ice', { x: goal.x, y: goal.y }), now = distanceTo(field, army.at);
  let best: { from: Vec; mid: Vec; to: Vec } | null = null, gain = WORTH_IT;
  const cx = Math.floor(army.at.x), cy = Math.floor(army.at.y);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let y = cy - 10; y <= cy + 10; y++) for (let x = cx - 10; x <= cx + 10; x++) {
    const land = (k: number): number => { const px = x + dx * k, py = y + dy * k; return px < 2 || py < 2 || px >= N - 2 || py >= N - 2 ? T.UNKNOWN : m.land[py * N + px]; };
    if (land(0) !== T.GRASS || land(-1) !== T.GRASS || land(1) !== T.WATER) continue;
    let n = 1;
    while (n <= SPAN && land(n + 1) === T.WATER) n++;
    if (n > SPAN || land(n + 1) !== T.GRASS || land(n + 2) !== T.GRASS) continue;
    const at = (k: number): Vec => ({ x: x + dx * k + 0.5, y: y + dy * k + 0.5 }), to = at(n + 2);
    const s = now - distanceTo(field, to) - gap(army.at, at(0)) - n - 8;
    if (s > gain) { best = { from: at(-1), mid: at((n + 1) / 2), to }; gain = s; }
  }
  if (!best) return false;
  g.crossing = { mage: mage.id, ids: army.near.map((u) => u.id), ...best, phase: 'gather', at: m.tick };
  return crossing(m, g, w);
}

/** Vie ylitystä eteenpäin. Palauttaa, onko se kesken. Sillalle lähdetään vasta, kun kaikki ovat rannassa. */
function crossing(m: Mind, g: Mages, w: War): boolean {
  const c = g.crossing!, mage = m.v.own.find((u) => u.id === c.mage && u.live), mates = m.v.own.filter((u) => c.ids.includes(u.id) && u.live);
  const leaders = m.minis.filter((u) => u.live && gap(u, c.from) < 16), all = [...mates, ...leaders, ...(mage ? [mage] : [])];
  const end = (): false => { g.crossing = null; g.lookAt = m.tick + 40 * SECOND; w.waitUntil = -1; if (mates.length > 0) reroute(m, w, middle(mates)); return false; };
  if (w.phase !== 'march' || mates.length === 0 || (c.phase !== 'cross' && (!mage || foesNear(m, c.from, 12, 2 * SECOND).length > 0))) return end();
  w.waitUntil = m.tick + 2 * SECOND;
  if (c.phase === 'gather') {
    const late = all.filter((u) => gap(u, c.from) > 4.5);
    if (late.length === 0 && mage && gap(mage, c.from) < 4.5) {
      cast(m, g, mage, 'iceBridge', c.mid);
      c.phase = 'cast'; c.at = m.tick;
    } else if (m.tick - c.at > 25 * SECOND) return end();
    else if ((m.tick - c.at) % (3 * SECOND) < m.skill.pace) order(m, late, 'move', [c.from], { returnHome: false });
    return true;
  }
  if (c.phase === 'cast') {
    if ((m.v.spellAreas ?? []).some((a) => a.kind === 'iceBridge' && gap(a, c.mid) < 1.5)) {
      c.phase = 'cross'; c.at = m.tick;
      order(m, all, 'move', [c.to, toward(c.to, c.mid, -4)], { returnHome: false });
    } else if (m.tick - c.at > 6 * SECOND) return end();
    return true;
  }
  const over = (u: Vec): boolean => gap(u, c.to) < gap(u, c.from), behind = all.filter((u) => !over(u));
  if (behind.length === 0) return end();
  if (m.tick - c.at > TRIP) { order(m, behind, 'move', [c.from], { returnHome: false }); return end(); } // myöhästyneet kiertävät siltaa pitkin
  return true;
}
