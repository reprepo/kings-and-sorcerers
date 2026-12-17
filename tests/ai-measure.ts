// Tekoälyotteluiden mittaus (docs/VAIHE6.md, Mittaukset). Ei kuulu testeihin: ajetaan erikseen, koska ottelut ovat raskaita.
//   npx vite build --ssr tests/ai-measure.ts --outDir <kansio> && node <kansio>/ai-measure.js <asetelma> <ensimmäinen> <viimeinen> [minuutit]
// Asetelmat: bn-easy, bn-normal, bn-hard (Brute – Noble), hn-brute, hn-noble (vaikea – tavallinen), ne-brute, ne-noble (tavallinen – helppo).
// Paikat vaihdetaan joka toisessa ottelussa. Tulostaa yhden JSON-rivin ottelua kohti: A on asetelman ensimmäinen osapuoli.
import type { GameView, UnitKind } from '../src/sim/types';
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

const [name, first, last, limit] = process.argv.slice(2);
const sides = SETUPS[name];
if (!sides) throw new Error(`Tuntematon asetelma ${name}`);
for (let i = Number(first); i <= Number(last); i++) {
  const swap = i % 2 === 1, order: [Side, Side] = swap ? [sides[1], sides[0]] : sides;
  // Ilmajoukkojen ja ilmatorjunnan käyttö: suurin samaan aikaan nähty määrä kummallakin paikalla.
  const most = [0, 1].map(() => ({ air: {} as Record<string, number>, rocket: 0, airComplex: 0, landings: 0, mains: 0, idle: 0 }));
  const aboard = [new Set<number>(), new Set<number>()];
  const each = (views: GameView[]): void => views.forEach((v, p) => {
    for (const k of AIR) most[p].air[k] = Math.max(most[p].air[k] ?? 0, v.own.filter((u) => u.kind === k).length);
    most[p].rocket = Math.max(most[p].rocket, v.buildings.filter((b) => b.kind === 'rocketTower').length);
    most[p].airComplex = Math.max(most[p].airComplex, v.buildings.filter((b) => b.kind === 'airComplex').length);
    most[p].mains = Math.max(most[p].mains, v.buildings.filter((b) => b.kind === 'main' || b.kind === 'fortress' || b.kind === 'castle').length);
    // Toimettomat työläiset: talouden pullonkaula (esimerkiksi kaivos loppui eikä uutta löydy).
    most[p].idle = Math.max(most[p].idle, v.own.filter((u) => u.kind === 'worker' && u.live && u.job === null && u.state === 'idle').length);
    // Maihinlasku: kyydissä ollut joukko on nyt maassa yli 25 ruudun päässä kotoa.
    for (const u of v.own) {
      if (u.aboard) aboard[p].add(u.id);
      else if (aboard[p].delete(u.id) && Math.hypot(u.x - v.base.x, u.y - v.base.y) > 25) most[p].landings++;
    }
  });
  const r = playAis(`mitta${i}`, order, Number(limit ?? 40), { each });
  const a = swap ? 1 : 0;
  const winner = r.winner === null ? null : r.winner === a ? 'A' : 'B';
  console.log(JSON.stringify({ setup: name, seed: i, winner, minutes: +r.minutes.toFixed(2), ms: +r.msPerStep.toFixed(4), A: most[a], B: most[1 - a] }));
}
