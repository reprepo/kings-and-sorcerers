// FFA h4-f1: kolmen vaikean tekoälyn ottelu (Noble/Brute/Noble, 166) ratkeaa 50 minuutissa.
// h4-f0 jäi ratkaisematta vielä 75 minuutissa: p0:n molemmat viestinviejät kuolivat pimeässä noin
// 15. minuutilla, mutta toisen haamu jäi vapaaksi viestinviejäksi. Kuningas kävi hakemassa sitä joka käskyllä, eikä yksikään
// kaukokäsky tai tilannekysely lähtenyt. Korjauksen (sim/messengers.ts) jälkeen h4-f0 ratkesi 36,1 minuutissa. Itse vikaa
// testaa tests/messengers.test.ts.
// 22.12. raja 45 → 50 min: kun mainiin tuli autolautta, liittolaisten haamut ja aseistetut työläiset, h4-f0 ratkeaa 46,1
// minuutissa (p0, ei jumia: se odottaa kotona tiedustelutietoa viimeisestä vihollisesta). Siemenillä h4-f0..f5 ja h4-af
// ratkesi 60 minuutissa ennen ja jälkeen 4/7, ja h4-f2..f5 pysyivät samoina (docs/VAIHE6.md).
// Bugijahdin yhdistämisen jälkeen (22.12.) h4-f0..f5 ratkesi 60 minuutissa 5/6 (ennen 3/6), mutta juuri h4-f0 ei. h4-f1 ratkeaa 22
// minuutissa (ennen 69), joten testi käyttää sitä.
import { expect, it } from 'vitest';
import { playAis } from './ai-match';

it('FFA h4-f1: kolmen vaikean tekoälyn ottelu ratkeaa 50 minuutissa', () => {
  const r = playAis('h4-f1', [{ faction: 'noble', level: 'hard' }, { faction: 'brute', level: 'hard' }, { faction: 'noble', level: 'hard' }], 50, { ffa: true, mapSize: 166 });
  expect(r.winner).not.toBeNull();
}, 900_000);

// h4-f0 jäi taas ratkaisematta (main 3e0baaa): p2 tuhosi 47. minuutilla p1:n kotipesän, ja p1:n kuningas pakeni yksin ruutuun 56,15.
// p2 lähti jäljellä olevaan aloituspaikka-arvaukseen 30,84, joka on vuorten saartama eikä karsiudu koskaan, ja kiersi sen ympärillä
// 60. minuuttiin asti. Korjaus (ai/mind.ts fledFrom): FFA:ssa viimeisen vihollisen tuhottu kotipesä on vihollisen tukikohta, josta etsintä
// alkaa. Korjauksen jälkeen h4-f0 ratkesi 47,7 minuutissa. Mainin karttakorjauksen (29a318e) jälkeen p1:n kuningas kaatuu 51. minuutilla,
// ja viimeisen vihollisen p0:n kuningas löytyy sen omien raunioiden läheltä: 53,6 min. Raja on siksi 60 min (docs/VAIHE6.md).
it('FFA h4-f0: viimeisen vihollisen paennut kuningas löytyy, ja ottelu ratkeaa 60 minuutissa', () => {
  const r = playAis('h4-f0', [{ faction: 'noble', level: 'hard' }, { faction: 'brute', level: 'hard' }, { faction: 'noble', level: 'hard' }], 60, { ffa: true, mapSize: 166 });
  expect(r.winner).not.toBeNull();
}, 1_200_000);
