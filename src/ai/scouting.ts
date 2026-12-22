// Tiedustelu: minne scoutit ja vakoojat lähetetään, milloin tieto on liian vanhaa ja milloin karttaan ei voi luottaa.
import { T, type OwnView, type Vec } from '../sim/types';
import { MINUTE, SECOND, centreOf, clampPoint, distanceTo, gap, least, reaches, tileAt, toward } from './geo';
import { fieldFrom, fledFrom, foeBase, foeLost, foesNear, isGone, lightMul, minute, order, ready, sightMul, thawWarning, towersNear, unitCount, type Mind } from './mind';

interface Tour { unitId: number; sentAt: number; due: number; goal: 'base' | 'doubt' | 'land'; guess?: Vec } // guess: arvaus, jota reissu käy katsomassa
export interface Scouting {
  tours: Tour[]; side: 1 | -1; lost: number; wait: number;
  guessed: Vec[];    // raunioiden jälkeen läpikäydyt arvaukset: reissulta palattiin, paikkaa ei voi kiertää tai scout katosi sinne kahdesti
  missed: Vec[];     // arvaukset, joiden reissulta scout ei kerran palannut: niihin yritetään vielä, mutta muut käydään ensin
  fled: Vec | null;  // rauniot, joiden jälkeen arvauksia kierretään: kun ne siirtyvät, kierros alkaa alusta
}
export const createScouting = (m: Mind): Scouting => ({ tours: [], side: m.dice.next() < 0.5 ? 1 : -1, lost: 0, wait: 0, guessed: [], missed: [], fled: null });

const LIMIT = 100 * SECOND; // pidemmän reissun jälkeen scoutin uskotaan kaatuneen

export function runScouting(m: Mind, s: Scouting): void {
  const { v } = m, seekers = v.own.filter((u) => (u.kind === 'scout' || u.kind === 'spy') && !u.thrall && !isGone(m, u));
  for (const t of s.tours) if (m.tick > t.due && t.due > 0) {
    t.due = 0; s.lost++; s.wait = m.tick + Math.min(3, s.lost) * 20 * SECOND;
    // Arvaus, jonne scout katosi, jää käymättä: sinne yritetään vielä kerran, jottei paennut kuningas jää juuri sinne.
    if (t.guess) (s.missed.includes(t.guess) ? s.guessed : s.missed).push(t.guess);
  }
  s.tours = s.tours.filter((t) => t.due > 0 || seekers.some((u) => u.id === t.unitId));
  const free: OwnView[] = [];
  for (const u of seekers) {
    const tour = s.tours.find((t) => t.unitId === u.id);
    if (tour && (!u.live || u.state !== 'idle' || m.tick - tour.sentAt < 5 * SECOND)) continue;
    if (!u.live || !m.main || gap(u, m.home) > 14) continue;
    if (tour) { if (tour.due > 0) { s.lost = 0; if (tour.guess) s.guessed.push(tour.guess); } s.tours.splice(s.tours.indexOf(tour), 1); }
    free.push(u);
  }
  for (const u of free) send(m, s, u);
  recruit(m, s, seekers.filter((u) => !s.tours.some((t) => t.unitId === u.id && t.due === 0)).length);
}

function recruit(m: Mind, s: Scouting, now: number): void {
  const barracks = ready(m, 'barracks')[0];
  if (!barracks || m.tick < s.wait || m.tick - m.alarm < 15 * SECOND || m.workers.length < 6) return;
  const queued = m.v.buildings.reduce((n, b) => n + b.queue.filter((q) => q.kind === 'scout' || q.kind === 'spy').length, 0);
  // Saaristossa tutkittavaa on enemmän, ja scout soutaa saarelta toiselle.
  if (now + queued >= m.skill.scouts + (m.beaten ? 2 : 0) + (m.isles ? 1 : 0)) return;
  // Vakooja pääsee vihollisen tukikohtaan asti, joten Noble vaihtaa siihen, kun voi. Saaristossa vakooja ei pääse saarelta toiselle.
  if (m.v.faction === 'noble' && m.skill.counters && !m.isles && minute(m) > 6 && unitCount(m, 'spy') === 0 && m.game.canTrain(barracks.id, 'spy') !== 'requires') {
    if (m.game.canTrain(barracks.id, 'spy') === 'ok') m.game.train(barracks.id, 'spy');
    return;
  }
  if (barracks.queue.length < 2 && m.game.canTrain(barracks.id, 'scout') === 'ok') m.game.train(barracks.id, 'scout');
}

/** Milloin vihollisen tukikohta on nähty viimeksi. */
export const newsAge = (m: Mind): number => (m.foeSeenAt < 0 ? Infinity : m.tick - m.foeSeenAt);

function send(m: Mind, s: Scouting, u: OwnView): void {
  const others = s.tours.map((t) => t.goal), doubt = m.skill.doubts ? m.doubts.find((d) => !d.checked) : undefined;
  let goal: Tour['goal'] = 'land', points: Vec[] = [], guess: Vec | undefined;
  const sea = m.isles !== null && u.kind === 'scout'; // Saaristossa scout soutaa: koko kartta on sen ulottuvilla
  if (m.beaten) points = sea ? seaTour(m, u) : landTour(m, u);
  else if (doubt && !others.includes('doubt') && (!thawWarning(m) || m.land[tileAt(doubt.at, m.mapSize)] !== T.ICE)) {
    goal = 'doubt'; doubt.checked = true;
    points = [doubt.at];
  } else if (!others.includes('base') && ((m.foeBuildings.size === 0 && (m.foeHomes.length > 1 || (newsAge(m) > 45 * SECOND && !foeLost(m)))) || (newsAge(m) > (m.skill.focus ? 75 : 180) * SECOND && !foeLost(m)))) {
    // FFA: viimeisen vihollisen kotipesä on tuhottu, ja foeBase on sen jo nähdyt rauniot (fledFrom). Niitä ei kierretä, vaan kunkin
    // karsimattoman aloituspaikka-arvauksen luona käydään kerran (se karsiutuu, tai paennut kuningas löytyy). Muuten tutkitaan karttaa.
    // Arvaus on käyty vasta, kun scout palaa reissulta (runScouting): matkalla kaatuneen scoutin arvaukseen palataan.
    const fled = fledFrom(m);
    if (fled && (!s.fled || gap(fled, s.fled) > 1)) { s.fled = fled; s.guessed = []; s.missed = []; } // kuningas pakeni uudestaan
    const at = fled ? least(m.foeHomes.filter((p) => gap(p, fled) > 16 && !s.guessed.includes(p)), (p) => gap(p, m.home) + (m.foeHomesChecked.includes(p) ? 1000 : 0) + (s.missed.includes(p) ? 500 : 0)) : foeBase(m);
    if (at) {
      points = baseTour(m, s, u, at);
      if (!fled) goal = 'base';
      else if (points.length > 0) { goal = 'base'; guess = at; } else s.guessed.push(at); // kierrettävää ei ole (vettä tai jäätä): ei jäädä yrittämään
    }
  }
  if (points.length === 0) points = sea ? seaTour(m, u) : landTour(m, u);
  if (points.length === 0) return;
  let length = 0, at: Vec = u;
  for (const p of [...points, m.home]) { length += gap(at, p); at = p; }
  const speed = u.kind === 'spy' ? 2.4 : sea ? 2.2 : 3.8;
  s.tours.push({ unitId: u.id, sentAt: m.tick, due: m.tick + Math.max(LIMIT, ((length * 1.5) / speed + 20) * SECOND), goal, guess });
  order(m, [u], 'move', [...points, m.home], { returnHome: true });
}

/** Kierros vihollisen tukikohdan laidalla: tornien kantaman ulkopuolelta, joka kerralla toiselta puolelta. */
function baseTour(m: Mind, s: Scouting, u: OwnView, base: Vec): Vec[] {
  const known = m.foeSeenAt > 0, spy = u.kind === 'spy';
  const d = gap(base, m.home) || 1, ax = (m.home.x - base.x) / d, ay = (m.home.y - base.y) / d;
  s.side = s.side === 1 ? -1 : 1;
  const sm = sightMul(m), lm = lightMul(m), avoidIce = thawWarning(m);
  const r = (spy ? 5 : known ? 8.5 : 7) * sm;
  const round = (along: number, across: number): Vec => clampPoint({ x: base.x + ax * along - ay * across * s.side, y: base.y + ay * along + ax * across * s.side }, m.mapSize);
  // Jos vihollisen tukikohtaa ei vielä tunneta, kierretään koko ehdokasalue, jotta se varmasti paljastuu tai karsiutuu.
  const points = m.foeBuildings.size === 0
    ? [round(5 * sm, 6 * sm), round(-6 * sm, 5 * sm), round(-6 * sm, -5 * sm), round(5 * sm, -6 * sm)]
    : spy ? [round(r, r * 0.6), round(0, r + 1), round(-r, 0), round(r, -r)] : [round(12, 21), round(1, r + 1.5), round(-2, r), round(12, 21)];
  const towerPad = spy ? (m.v.climate?.isNight ? 2 : 4) : Math.max(7.2, 8.5 * lm);
  return points.map((p) => awayFromTowers(m, p, towerPad)).filter((p) => {
    const t = m.land[tileAt(p, m.mapSize)];
    return t !== T.WATER && (!avoidIce || t !== T.ICE);
  });
}

function awayFromTowers(m: Mind, p: Vec, r: number): Vec {
  for (const b of towersNear(m, p, r)) { const c = centreOf(b); p = clampPoint(toward(c, gap(c, p) < 0.1 ? m.home : p, r + 0.5), m.mapSize); }
  return p;
}

/** Tutkimattomat ja vanhentuneet alueet: ensin oma puoli ja tie vihollisen luo. */
function landTour(m: Mind, u: OwnView): Vec[] {
  const base = foeBase(m), f = fieldFrom(m, 'home', m.home), line = gap(m.home, base) || 1, early = minute(m) < 6, lost = foeLost(m), oldest = lost ? 6 : 1; // siirtynyttä vihollista etsitään sieltä, missä on käyty kauimmin sitten
  const N = m.mapSize, scale = Math.max(1, N / 96), earlyCap = Math.round(55 * (N / 96)), avoidIce = thawWarning(m);
  const spots: { p: Vec; score: number }[] = [];
  for (let gy = 4; gy < N; gy += 8) for (let gx = 4; gx < N; gx += 8) {
    if (avoidIce && m.land[gy * N + gx] === T.ICE) continue;
    let dark = 0, age = 0, n = 0;
    for (let dy = -3; dy <= 3; dy += 3) for (let dx = -3; dx <= 3; dx += 3) {
      const y = gy + dy, x = gx + dx;
      if (y < 0 || y >= N || x < 0 || x >= N) continue;
      const i = y * N + x, at = m.landAt[i];
      n++;
      if (at < 0) dark++; else age += Math.min(oldest, (m.tick - at) / ((m.beaten ? 3 : 8) * MINUTE));
    }
    if (n === 0) continue;
    const p = { x: gx + 0.5, y: gy + 0.5 }, worth = (dark * (lost ? oldest : 3) + age) / n;
    if (worth < 0.4 || !reaches(f, p) || foesNear(m, p, 10, 2 * MINUTE).length > 0 || towersNear(m, p, 10).length > 0) continue;
    const detour = lost ? 0 : (gap(m.home, p) + gap(p, base)) / line - 1, far = distanceTo(f, p);
    if (early && far > earlyCap) continue;
    spots.push({ p, score: worth * 2 - detour * 1.6 - far * (0.008 / scale) + m.dice.next() * 0.5 });
  }
  spots.sort((a, b) => b.score - a.score);
  const first = spots[0];
  if (!first) return [];
  const out = [first.p];
  // Muutama kohde samalta suunnalta, ja ne kierretään järjestyksessä.
  for (const s of spots) if (out.length < 4 && s.score > first.score - 1.6 && out.every((p) => gap(p, s.p) > 8) && out.some((p) => gap(p, s.p) < 24)) out.push(s.p);
  const round: Vec[] = [];
  let at: Vec = u;
  while (out.length > 0) { const next = least(out, (p) => gap(p, at))!; out.splice(out.indexOf(next), 1); round.push(next); at = next; }
  return round;
}

/**
 * Saaristo: scout soutaa, joten se voi tutkia minkä tahansa paikan. Ensin oman saaren ympäristö ja lähisaaret,
 * sitten kohti vihollisen arvattua kotia. Matka lasketaan suoraan (soutu on hidasta, joten kaukaiset paikat ovat kalliita).
 */
function seaTour(m: Mind, u: OwnView): Vec[] {
  const base = foeBase(m), line = gap(m.home, base) || 1, early = minute(m) < 6, lost = foeLost(m), oldest = lost ? 6 : 1; // siirtynyttä vihollista etsitään sieltä, missä on käyty kauimmin sitten
  const N = m.mapSize, scale = Math.max(1, N / 96), earlyCap = Math.round(48 * (N / 96)), avoidIce = thawWarning(m);
  const spots: { p: Vec; score: number }[] = [];
  for (let gy = 4; gy < N; gy += 8) for (let gx = 4; gx < N; gx += 8) {
    if (avoidIce && m.land[gy * N + gx] === T.ICE) continue;
    let dark = 0, age = 0, n = 0;
    for (let dy = -3; dy <= 3; dy += 3) for (let dx = -3; dx <= 3; dx += 3) {
      const y = gy + dy, x = gx + dx;
      if (y < 0 || y >= N || x < 0 || x >= N) continue;
      const i = y * N + x, at = m.landAt[i];
      n++;
      if (at < 0) dark++; else age += Math.min(oldest, (m.tick - at) / ((m.beaten ? 3 : 8) * MINUTE));
    }
    if (n === 0) continue;
    const p = { x: gx + 0.5, y: gy + 0.5 }, worth = (dark * (lost ? oldest : 3) + age) / n;
    if (worth < 0.4 || foesNear(m, p, 10, 2 * MINUTE).length > 0 || towersNear(m, p, 10).length > 0) continue;
    const detour = lost ? 0 : (gap(m.home, p) + gap(p, base)) / line - 1, far = gap(m.home, p) * 1.6;
    if (early && far > earlyCap * 1.6) continue;
    spots.push({ p, score: worth * 2 - detour * 1.2 - far * (0.008 / scale) + m.dice.next() * 0.5 });
  }
  spots.sort((a, b) => b.score - a.score);
  const first = spots[0];
  if (!first) return [];
  const out = [first.p];
  for (const s of spots) if (out.length < 4 && s.score > first.score - 1.6 && out.every((p) => gap(p, s.p) > 8) && out.some((p) => gap(p, s.p) < 24)) out.push(s.p);
  const round: Vec[] = [];
  let at: Vec = u;
  while (out.length > 0) { const next = least(out, (p) => gap(p, at))!; out.splice(out.indexOf(next), 1); round.push(next); at = next; }
  return round;
}
