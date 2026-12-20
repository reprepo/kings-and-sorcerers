// Tekoälyotteluiden mittaus (docs/VAIHE6.md, Mittaukset). Ei kuulu testeihin: ajetaan erikseen, koska ottelut ovat raskaita.
//   npx vite build --ssr tests/ai-measure.ts --outDir <kansio> && node <kansio>/ai-measure.js <asetelma> <ensimmäinen> <viimeinen> [minuutit]
// Asetelmat: bn-easy, bn-normal, bn-hard (Brute – Noble), hn-brute, hn-noble (vaikea – tavallinen), ne-brute, ne-noble (tavallinen – helppo).
// Saaristo: sama asetelma etuliitteellä a- (iso kartta, esim. a-bn-normal), ah- (huge) tai am- (massive).
// Neljän pelaajan asetelmat (vain Saaristossa, esim. ah-2v2-hard, ah-ffa-hard): 2v2 = Brute ja Noble kummassakin joukkueessa,
// ffa = kaikki kaikkia vastaan (Brute, Noble, Brute, Noble). Paikat kierretään; winner on voittajan faction.
// Paikat vaihdetaan joka toisessa ottelussa. Tulostaa yhden JSON-rivin ottelua kohti: A on asetelman ensimmäinen osapuoli.
import type { Ai } from '../src/ai/index';
import { MAP_SIZES, type GameView, type MapKind, type UnitKind } from '../src/sim/types';
import { playAis, type Side } from './ai-match';

const SETUPS: Record<string, [Side, Side]> = {
  'bn-easy': [{ faction: 'brute', level: 'easy' }, { faction: 'noble', level: 'easy' }],
  'bn-normal': [{ faction: 'brute', level: 'normal' }, { faction: 'noble', level: 'normal' }],
  'bn-hard': [{ faction: 'brute', level: 'hard' }, { faction: 'noble', level: 'hard' }],
  'hn-brute': [{ faction: 'brute', level: 'hard' }, { faction: 'brute', level: 'normal' }],
  'hn-noble': [{ faction: 'noble', level: 'hard' }, { faction: 'noble', level: 'normal' }],
  'ne-brute': [{ faction: 'brute', level: 'normal' }, { faction: 'brute', level: 'easy' }],
  'ne-noble': [{ faction: 'noble', level: 'normal' }, { faction: 'noble', level: 'easy' }],
};
const AIR: UnitKind[] = ['fighter', 'bomber', 'airTransport', 'flyingWagon'];
// Factionien omat joukot: montako kukin puoli koulutti ottelun aikana.
const OWN: UnitKind[] = ['giant', 'flyingWagon', 'fireShip', 'mole', 'spy', 'submarine',
  'shieldBearer', 'centaur', 'powderCart', 'griffinRider', 'weatherMage', 'necromancer', 'apprentice', 'sorcerer', 'pigeon', 'minelayer'];
const NAVY: UnitKind[] = ['fighterShip', 'antiAirShip', 'battleship', 'flagship', 'fireShip', 'submarine'];
const FOUR: Record<string, Side[]> = {
  '2v2-normal': [{ faction: 'brute', level: 'normal', team: 0 }, { faction: 'noble', level: 'normal', team: 1 }, { faction: 'noble', level: 'normal', team: 0 }, { faction: 'brute', level: 'normal', team: 1 }],
  '2v2-hard': [{ faction: 'brute', level: 'hard', team: 0 }, { faction: 'noble', level: 'hard', team: 1 }, { faction: 'noble', level: 'hard', team: 0 }, { faction: 'brute', level: 'hard', team: 1 }],
  'ffa-normal': [{ faction: 'brute', level: 'normal' }, { faction: 'noble', level: 'normal' }, { faction: 'brute', level: 'normal' }, { faction: 'noble', level: 'normal' }],
  'ffa-hard': [{ faction: 'brute', level: 'hard' }, { faction: 'noble', level: 'hard' }, { faction: 'brute', level: 'hard' }, { faction: 'noble', level: 'hard' }],
};

const [name, first, last, limit] = process.argv.slice(2);
const isle = /^(a|ah|am)-(.*)$/.exec(name);
const four = isle ? FOUR[isle[2]] : undefined;
const sides = SETUPS[isle ? isle[2] : name];
if (!sides && !four) throw new Error(`Tuntematon asetelma ${name}`);
const mapKind: MapKind | undefined = isle ? 'archipelago' : undefined;
const mapSize = isle ? MAP_SIZES[isle[1] === 'a' ? 'large' : isle[1] === 'ah' ? 'huge' : 'massive'] : undefined;
for (let i = Number(first); i <= Number(last) && four; i++) {
  // Neljä pelaajaa: paikat kierretään, jotta kukin faction aloittaa vuorollaan joka paikalta.
  const order = four.map((_s, k) => four[(k + i) % 4]);
  const fleets = order.map(() => ({} as Record<string, number>));
  const each = (views: GameView[]): void => views.forEach((v, p) => { for (const k of NAVY) fleets[p][k] = Math.max(fleets[p][k] ?? 0, v.own.filter((u) => u.kind === k).length); });
  const r = playAis(`saari${i}`, order, Number(limit ?? 45), { each, mapKind, mapSize, ffa: isle![2].startsWith('ffa') });
  const w = r.winner === null ? null : order[r.winner];
  console.log(JSON.stringify({ setup: name, seed: i, winner: w ? w.faction : null, team: w ? w.team ?? null : null, minutes: +r.minutes.toFixed(2), ms: +r.msPerStep.toFixed(4),
    sides: order.map((o, p) => ({ faction: o.faction, alive: r.match.seat(p as never).view().result !== 'lost', fleet: fleets[p], naval: r.ais[p].inspect()?.naval?.fleet ?? null })) }));
}
for (let i = Number(first); i <= Number(last) && sides; i++) {
  const swap = i % 2 === 1, order: [Side, Side] = swap ? [sides[1], sides[0]] : sides;
  // Ilmajoukkojen ja ilmatorjunnan käyttö: suurin samaan aikaan nähty määrä kummallakin paikalla.
  // Laajentuminen: exp[k] = minuutti, jolloin valmiita päärakennuksia oli ensimmäisen kerran k + 2; at15/at25 = valmiita
  // päärakennuksia 15. ja 25. minuutilla; lost = menetetyt valmiit päärakennukset; towers = tornit (suurin määrä).
  const most = [0, 1].map(() => ({ air: {} as Record<string, number>, fleet: {} as Record<string, number>, rocket: 0, airComplex: 0, landings: 0, mains: 0, idle: 0, ships: 0, yard: -1, gold0: -1, naval: null as unknown,
    recruits: null as unknown, exp: [] as number[], at15: 0, at25: 0, lost: 0, towers: 0, army20: 0 }));
  const trained = [0, 1].map(() => Object.fromEntries(OWN.map((k) => [k, new Set<number>()])) as Record<string, Set<number>>);
  const readyMains = [new Set<number>(), new Set<number>()];
  const aboard = [new Set<number>(), new Set<number>()];
  let ais: Ai[] = [];
  const each = (views: GameView[], all: Ai[]): void => views.forEach((v, p) => {
    ais = all;
    most[p].ships = Math.max(most[p].ships, v.own.filter((u) => u.kind === 'transportShip').length);
    if (most[p].yard < 0 && v.buildings.some((b) => b.kind === 'shipyard' && b.progress === 1)) most[p].yard = +(v.tick / 1200).toFixed(1); // minuutteina
    if (most[p].gold0 < 0 && v.tick > 1200 * 10 && v.resources.gold < 20) most[p].gold0 = +(v.tick / 1200).toFixed(1); // kulta loppui
    for (const u of v.own) trained[p][u.kind]?.add(u.id);
    for (const k of AIR) most[p].air[k] = Math.max(most[p].air[k] ?? 0, v.own.filter((u) => u.kind === k).length);
    if (isle) for (const k of NAVY) most[p].fleet[k] = Math.max(most[p].fleet[k] ?? 0, v.own.filter((u) => u.kind === k).length);
    most[p].rocket = Math.max(most[p].rocket, v.buildings.filter((b) => b.kind === 'rocketTower').length);
    most[p].airComplex = Math.max(most[p].airComplex, v.buildings.filter((b) => b.kind === 'airComplex').length);
    most[p].mains = Math.max(most[p].mains, v.buildings.filter((b) => b.kind === 'main' || b.kind === 'fortress' || b.kind === 'castle').length);
    const ready = v.buildings.filter((b) => (b.kind === 'main' || b.kind === 'fortress' || b.kind === 'castle') && b.progress === 1);
    for (const id of readyMains[p]) if (!ready.some((b) => b.id === id)) { readyMains[p].delete(id); most[p].lost++; }
    for (const b of ready) readyMains[p].add(b.id);
    while (ready.length >= most[p].exp.length + 2) most[p].exp.push(+(v.tick / 1200).toFixed(1));
    if (v.tick === 1200 * 15) most[p].at15 = ready.length;
    if (v.tick === 1200 * 25) most[p].at25 = ready.length;
    if (v.tick === 1200 * 20) most[p].army20 = v.resources.foodUsed - v.own.filter((u) => u.kind === 'worker').length;
    most[p].towers = Math.max(most[p].towers, v.buildings.filter((b) => b.kind === 'archerTower' || b.kind === 'cannonTower' || b.kind === 'rocketTower').length);
    // Toimettomat työläiset: talouden pullonkaula (esimerkiksi kaivos loppui eikä uutta löydy).
    most[p].idle = Math.max(most[p].idle, v.own.filter((u) => u.kind === 'worker' && u.live && u.job === null && u.state === 'idle').length);
    // Maihinlasku: kyydissä ollut joukko on nyt maassa yli 25 ruudun päässä kotoa.
    for (const u of v.own) {
      if (u.aboard) aboard[p].add(u.id);
      else if (aboard[p].delete(u.id) && Math.hypot(u.x - v.base.x, u.y - v.base.y) > 25) most[p].landings++;
    }
  });
  const r = playAis(isle ? `saari${i}` : `mitta${i}`, order, Number(limit ?? (isle ? 45 : 40)), { each, mapKind, mapSize });
  const a = swap ? 1 : 0;
  // Saariston tekoälyn omat tilastot (valtaukset, maihinnousut, evakuoinnit).
  if (isle) [0, 1].forEach((p) => { const n = ais[p]?.inspect()?.naval; if (n) { const { voyages: _v, ...rest } = n; most[p].naval = rest; } });
  [0, 1].forEach((p) => { most[p].recruits = ais[p]?.inspect()?.recruits ?? null; });
  const winner = r.winner === null ? null : r.winner === a ? 'A' : 'B';
  const own = (p: number): Record<string, number> => Object.fromEntries(OWN.flatMap((k) => (trained[p][k].size > 0 ? [[k, trained[p][k].size]] : [])));
  console.log(JSON.stringify({ setup: name, seed: i, winner, minutes: +r.minutes.toFixed(2), ms: +r.msPerStep.toFixed(4), A: { ...most[a], own: own(a) }, B: { ...most[1 - a], own: own(1 - a) } }));
}
