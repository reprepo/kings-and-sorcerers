// Joukkojen hintateho kenttäkokeissa (docs/VAIHE6.md, Faction-tasapaino). Ei kuulu testeihin: ajetaan erikseen.
//   npx vite build --ssr tests/duel-measure.ts --outDir <kansio> && node <kansio>/duel-measure.js <kokeen numero | list>
// Puoli A on kiinteä armeija. Puoli B saa saman seoksen eri budjeteilla (osuus A:n hinnasta, kulta + puu), ja tulos on
// budjetti, jolla B voittaa puolet taisteluista: 1,30 = A vastaa 30 % kalliimpaa B:n armeijaa. Tornit ja parannukset eivät ole mukana.
import { trainInfo } from '../src/sim/data';
import { T, idx, type Faction, type TrainableKind, type UnitKind } from '../src/sim/types';
import { STATS } from '../src/sim/units';
import { DUEL, arena } from './arena';

type Army = Partial<Record<TrainableKind, number>>;
/** apart = ruutikärryt ajavat erillään, kukin omaa kohdettaan päin: tiiviinä joukkona ne räjäyttävät toisensa. */
interface Trial { name: string; a: Faction; army: Army; mix: Army; sea?: boolean; dig?: boolean; apart?: boolean }
const CART_GAP = 2.8;
const BASIC: Army = { swordsman: 3, spearman: 2, archer: 3 };
const one = (k: TrainableKind): Army => ({ [k]: 1 });
const TRIALS: Trial[] = [
  { name: 'Brute perusseos – Noble perusseos', a: 'brute', army: { swordsman: 9, spearman: 6, archer: 9 }, mix: BASIC },
  { name: 'Brute miekkamies – Noble miekkamies', a: 'brute', army: { swordsman: 16 }, mix: one('swordsman') },
  { name: 'Brute jousimies – Noble jousimies', a: 'brute', army: { archer: 16 }, mix: one('archer') },
  { name: 'Brute ratsuväki – Noble ratsuväki', a: 'brute', army: { cavalry: 12 }, mix: one('cavalry') },
  { name: 'Jätti – Noble perusseos', a: 'brute', army: { giant: 4 }, mix: BASIC },
  { name: 'Jätti – Noble miekkamies', a: 'brute', army: { giant: 4 }, mix: one('swordsman') },
  { name: 'Jätti – Noble jousimies', a: 'brute', army: { giant: 4 }, mix: one('archer') },
  { name: 'Jätti – Noble ratsuväki', a: 'brute', army: { giant: 4 }, mix: one('cavalry') },
  { name: 'Jätti – M.O.L.E (pinnalla)', a: 'brute', army: { giant: 4 }, mix: one('mole') },
  { name: '2 jättiä + perusseos – Noble perusseos', a: 'brute', army: { giant: 2, swordsman: 6, spearman: 4, archer: 6 }, mix: BASIC },
  { name: 'M.O.L.E pinnalla – Brute perusseos', a: 'noble', army: { mole: 4 }, mix: BASIC },
  { name: 'M.O.L.E maan alta – Brute perusseos', a: 'noble', army: { mole: 4 }, mix: BASIC, dig: true },
  { name: 'M.O.L.E maan alta – Brute miekkamies', a: 'noble', army: { mole: 4 }, mix: one('swordsman'), dig: true },
  { name: 'M.O.L.E maan alta – Brute jousimies', a: 'noble', army: { mole: 4 }, mix: one('archer'), dig: true },
  { name: '2 M.O.L.E + perusseos – Brute perusseos', a: 'noble', army: { mole: 2, swordsman: 6, spearman: 4, archer: 6 }, mix: BASIC, dig: true },
  { name: 'Vaunu – Noble jousimies', a: 'brute', army: { flyingWagon: 2 }, mix: one('archer') },
  { name: 'Vaunu – Noble perusseos', a: 'brute', army: { flyingWagon: 2 }, mix: BASIC },
  { name: 'Vaunu – Noble hävittäjä', a: 'brute', army: { flyingWagon: 2 }, mix: one('fighter') },
  { name: 'Vaunu + perusseos – Noble perusseos', a: 'brute', army: { flyingWagon: 1, swordsman: 6, spearman: 4, archer: 6 }, mix: BASIC },
  { name: 'Noble pommittaja – Brute perusseos', a: 'noble', army: { bomber: 5 }, mix: BASIC },
  { name: 'Brute pommittaja – Noble perusseos', a: 'brute', army: { bomber: 5 }, mix: BASIC },
  { name: 'Noble pommittaja + perusseos – Brute perusseos', a: 'noble', army: { bomber: 2, swordsman: 6, spearman: 4, archer: 6 }, mix: BASIC },
  { name: 'Tulilaiva – Noble hävittäjälaiva', a: 'brute', army: { fireShip: 8 }, mix: one('fighterShip'), sea: true },
  { name: 'Tulilaiva – Noble taistelulaiva', a: 'brute', army: { fireShip: 12 }, mix: one('battleship'), sea: true },
  { name: 'Hävittäjälaiva + 4 tulilaivaa – Noble hävittäjälaiva', a: 'brute', army: { fighterShip: 4, fireShip: 4 }, mix: one('fighterShip'), sea: true },
  { name: 'Brute hävittäjälaiva – Noble hävittäjälaiva', a: 'brute', army: { fighterShip: 6 }, mix: one('fighterShip'), sea: true },
  // Uudet joukot (UUDET_JOUKOT.md). Kilpimies ilman kilpimuuria, griippi ilmasta.
  { name: 'Brute kentauri – Noble perusseos', a: 'brute', army: { centaur: 12 }, mix: BASIC },
  { name: 'Brute kentauri – Noble ratsuväki', a: 'brute', army: { centaur: 12 }, mix: one('cavalry') },
  { name: 'Brute kentauri – Noble miekkamies', a: 'brute', army: { centaur: 12 }, mix: one('swordsman') },
  { name: 'Brute kentauri – Noble jousimies', a: 'brute', army: { centaur: 12 }, mix: one('archer') },
  { name: 'Brute kilpimies – Noble miekkamies', a: 'brute', army: { shieldBearer: 16 }, mix: one('swordsman') },
  { name: 'Brute kilpimies ja jousimies – Noble perusseos', a: 'brute', army: { shieldBearer: 8, archer: 8 }, mix: BASIC },
  { name: 'Jätti – Noble kilpimies', a: 'brute', army: { giant: 4 }, mix: one('shieldBearer') },
  { name: 'Griippi – Brute perusseos', a: 'noble', army: { griffinRider: 6 }, mix: BASIC },
  { name: 'Griippi – Brute miekkamies', a: 'noble', army: { griffinRider: 6 }, mix: one('swordsman') },
  { name: 'Griippi – Brute jousimies', a: 'noble', army: { griffinRider: 6 }, mix: one('archer') },
  { name: '2 griippiä + perusseos – Brute perusseos', a: 'noble', army: { griffinRider: 2, swordsman: 6, spearman: 4, archer: 6 }, mix: BASIC },
  { name: 'Ruutikärry – Noble perusseos', a: 'brute', army: { powderCart: 10 }, mix: BASIC },
  { name: '4 ruutikärryä + perusseos – Noble perusseos', a: 'brute', army: { powderCart: 4, swordsman: 6, spearman: 4, archer: 6 }, mix: BASIC },
  // Vaihtosuhde vaihtelee kärryjen määrän mukaan, joten voimakkuus on näiden keskiarvo.
  ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 12].map((n): Trial => ({ name: `${n} ruutikärryä erillään – Noble perusseos`, a: 'brute', army: { powderCart: n }, mix: BASIC, apart: true })),
];
const price = (k: TrainableKind, f: Faction): number => { const { cost } = trainInfo(k, f); return cost.gold + cost.wood; };
const total = (army: Army, f: Faction): number => Object.entries(army).reduce((s, [k, n]) => s + n * price(k as TrainableKind, f), 0);
const other = (f: Faction): Faction => (f === 'brute' ? 'noble' : 'brute');

/** Budjetti joukoiksi: aina se laji, joka on seoksessa eniten jäljessä. Viimeinen joukko ostetaan, jos yli puolet sen hinnasta riittää. */
function buy(mix: Army, f: Faction, gold: number): Army {
  const out: Army = {}, kinds = Object.keys(mix) as TrainableKind[];
  for (let left = gold; ;) {
    const k = kinds.reduce((p, q) => ((out[q] ?? 0) / mix[q]! < (out[p] ?? 0) / mix[p]! ? q : p));
    if (left < price(k, f) / 2) return out;
    out[k] = (out[k] ?? 0) + 1; left -= price(k, f);
  }
}
/** Yksi taistelu. won: kumpi jäi henkiin (1 = A, 0 = B, 0.5 = ratkaisematta). trade: B:n menetykset (myös vauriot) jaettuna A:n menetyksillä, hintoina. */
function fight(t: Trial, b: Army, n: number): { won: number; trade: number } {
  const left = n % 2 === 0, first = left ? t.a : other(t.a); // puolet vaihtuvat, jotta paikka tai pelaajanumero ei ratkaise
  const a = arena('true', t.sea ? (m) => { for (let y = 25; y < 72; y++) for (let x = 25; x < 72; x++) m[idx(x, y)] = T.WATER; } : undefined, undefined,
    { faction: first, seats: DUEL, seasons: false, dayNight: false, mapKind: t.sea ? 'archipelago' : undefined });
  for (let i = 0; i < n * 7; i++) a.w.rng.next();
  a.raise('futuristicTech', 4, 4, 0); a.raise('futuristicTech', 88, 88, 1); // käskyt heti perille
  const gap = t.sea ? 2 : 0.95, deep = t.sea ? 5 : 9;
  const put = (army: Army, owner: 0 | 1): number[] => {
    const list = (Object.entries(army) as [UnitKind, number][]).flatMap(([k, c]) => Array.from({ length: c }, () => k)).sort((p, q) => STATS[p].range - STATS[q].range);
    return list.map((k, i) => {
      if (t.apart && k === 'powderCart') {
        const line = Math.floor(i / 5), wide = Math.min(5, list.length - line * 5);
        return a.put(owner, k, 48.5 + (owner === 0 ? -1 : 1) * (6 + line * CART_GAP), 48.5 + (i % 5 - (wide - 1) / 2) * CART_GAP + ((n * 37) % 10) / 40).id;
      }
      const row = Math.floor(i / deep), inRow = Math.min(deep, list.length - row * deep), side = owner === 0 ? -1 : 1;
      const u = a.put(owner, k, 48.5 + side * (6 + row * gap), 48.5 + (i % deep - (inRow - 1) / 2) * gap + ((n * 37) % 10) / 40);
      if (k === 'mole' && t.dig) { u.burrowed = true; u.wantBurrow = true; }
      return u.id;
    });
  };
  const A = put(t.army, left ? 0 : 1), B = put(b, left ? 1 : 0), all = new Map(a.w.units.map((u) => [u.id, u]));
  const alive = (ids: number[]): number => ids.filter((id) => !all.get(id)!.dead).length;
  const charge = (): void => {
    for (const [ids, owner] of [[A, left ? 0 : 1], [B, left ? 1 : 0]] as const) {
      const us = ids.filter((id) => !all.get(id)!.dead), foes = (ids === A ? B : A).map((id) => all.get(id)!).filter((u) => !u.dead);
      if (us.length === 0 || foes.length === 0) continue;
      const at = { x: foes.reduce((s, u) => s + u.x, 0) / foes.length, y: foes.reduce((s, u) => s + u.y, 0) / foes.length };
      const idle = us.filter((id) => !all.get(id)!.active);
      if (t.apart && ids === A) for (const id of idle) { // suoraan edessä oleva vihollinen on tärkeämpi kuin lähin
        const me = all.get(id)!, off = (u: typeof me): number => Math.hypot(u.x - me.x, (u.y - me.y) * 2), near = foes.reduce((p, q) => (off(q) < off(p) ? q : p));
        a.command({ unitIds: [id], kind: 'attack', points: [{ x: near.x, y: near.y }] }, owner);
      } else if (idle.length > 0) a.command({ unitIds: idle, kind: 'attack', points: [at] }, owner);
    }
  };
  for (let i = 0; i < 180 && alive(A) > 0 && alive(B) > 0; i++) { if (i % 3 === 0) charge(); a.run(20); }
  const x = alive(A), y = alive(B);
  const lost = (ids: number[], f: Faction): number => ids.reduce((s, id) => {
    const u = all.get(id)!;
    return s + price(u.kind as TrainableKind, f) * (u.dead ? 1 : 1 - u.hp / a.w.players[u.owner].power[u.kind].hp);
  }, 0);
  return { won: x > 0 && y > 0 ? 0.5 : x > 0 ? 1 : y > 0 ? 0 : 0.5, trade: lost(B, other(t.a)) / Math.max(1, lost(A, t.a)) };
}

const which = process.argv[2], rounds = Number(process.argv[3] ?? 10);
if (which === 'list') console.log(TRIALS.length);
else {
  const t = TRIALS[Number(which)], gold = total(t.army, t.a), rate = new Map<number, number>();
  // Puolitushaku: voitto-osuus laskee, kun B:n budjetti kasvaa.
  let lo = 0.2, hi = 4;
  for (let step = 0; step < 7; step++) {
    const f = Math.sqrt(lo * hi), b = buy(t.mix, other(t.a), gold * f);
    let won = 0;
    for (let n = 0; n < rounds; n++) won += fight(t, b, n).won;
    rate.set(+(total(b, other(t.a)) / gold).toFixed(2), won / rounds);
    if (won / rounds > 0.5) lo = f; else hi = f;
  }
  // Vaihtosuhde tasabudjetilla: tulilaivat tuhoutuvat aina itse, joten niistä kertoo vain tämä.
  const equal = buy(t.mix, other(t.a), gold);
  let trade = 0;
  for (let n = 0; n < rounds; n++) trade += fight(t, equal, n).trade / rounds;
  console.log(JSON.stringify({ name: t.name, trade: +trade.toFixed(2), even: +Math.sqrt(lo * hi).toFixed(2), gold, rates: [...rate].sort((p, q) => p[0] - q[0]) }));
}
