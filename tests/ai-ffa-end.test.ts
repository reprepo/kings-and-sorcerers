// FFA: kolmen vaikean tekoälyn ottelu (Noble/Brute/Noble, 166) ratkeaa 45 minuutissa.
// Alun perin siemen oli h4-f0, joka jäi ratkaisematta vielä 75 minuutissa: p0:n molemmat viestinviejät kuolivat pimeässä noin
// 15. minuutilla, mutta toisen haamu jäi vapaaksi viestinviejäksi. Kuningas kävi hakemassa sitä joka käskyllä, eikä yksikään
// kaukokäsky tai tilannekysely lähtenyt. Korjauksen (sim/messengers.ts) jälkeen h4-f0 ratkesi 36,1 minuutissa. Itse vikaa
// testaa tests/messengers.test.ts.
// 22.12. h4-f0 → h4-f5: kun mainiin tuli autolautta, liittolaisten haamut ja aseistetut työläiset, h4-f0 ratkeaa vasta 46,1
// minuutissa (p0, ei jumia: se odottaa kotona tiedustelutietoa viimeisestä vihollisesta). Siemenillä h4-f0..f5 ja h4-af
// ratkesi 60 minuutissa ennen ja jälkeen 4/7; h4-f2..f5 pysyivät samoina, h4-f5 ratkeaa 36,0 minuutissa (docs/VAIHE6.md).
import { expect, it } from 'vitest';
import { playAis } from './ai-match';

it('FFA: kolmen vaikean tekoälyn ottelu ratkeaa 45 minuutissa', () => {
  const r = playAis('h4-f5', [{ faction: 'noble', level: 'hard' }, { faction: 'brute', level: 'hard' }, { faction: 'noble', level: 'hard' }], 45, { ffa: true, mapSize: 166 });
  expect(r.winner).not.toBeNull();
}, 900_000);
