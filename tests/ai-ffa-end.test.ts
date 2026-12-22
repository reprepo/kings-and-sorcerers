// FFA h4-f0 (Noble/Brute/Noble vaikea, 166) ratkeaa. Ennen ottelu jäi ratkaisematta vielä 75 minuutissa: p0:n molemmat
// viestinviejät kuolivat pimeässä noin 15. minuutilla, mutta toisen haamu jäi vapaaksi viestinviejäksi. Kuningas kävi hakemassa
// sitä joka käskyllä, eikä yksikään kaukokäsky tai tilannekysely lähtenyt. Tekoäly ei kouluttanut uutta, kaukaiset joukot
// unohtuivat (isGone) ja jäivät jouten ympäri karttaa, ja kultakin loppui. Nyt kuningas merkitsee löytymättömän haamun kadonneeksi.
import { expect, it } from 'vitest';
import { playAis } from './ai-match';

it('FFA h4-f0: kolmen vaikean tekoälyn ottelu ratkeaa 45 minuutissa', () => {
  const r = playAis('h4-f0', [{ faction: 'noble', level: 'hard' }, { faction: 'brute', level: 'hard' }, { faction: 'noble', level: 'hard' }], 45, { ffa: true, mapSize: 166 });
  expect(r.winner).not.toBeNull();
}, 900_000);
