// Viisaiden torni: kehitykset avaavat joukkoja, ovat pysyviä ja näkyvät vain sille, joka voi niitä käyttää.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { createMind, look, type Mind } from '../src/ai/mind';
import { SKILLS, type Level } from '../src/ai/levels';
import { researchWish } from '../src/ai/research';
import { Dice } from '../src/ai/rng';
import { createTraining, runTraining } from '../src/ai/training';
import { localRules } from '../src/net/local';
import { syncHoldings } from '../src/sim/belief';
import { canTrain, missingFor, train } from '../src/sim/buildings';
import { NO_UPGRADES, BUILDINGS, RESEARCH, TRAINING, researchesOf, unlockedBy } from '../src/sim/data';
import { createTutorial } from '../src/sim/game';
import { T, TPS, type BuildingKind, type Faction, type GameView, type MapKind, type ProductKind, type ResearchKind, type TrainableKind } from '../src/sim/types';
import type { Building } from '../src/sim/world';
import { productProblem, offeredProducts, productsOf } from '../src/ui/economy';
import { researchHelp, setHelpMap } from '../src/ui/names';
import { arena, type Arena } from './arena';
import { MIN, building, stage, unit } from './ai-stage';

beforeAll(() => setLang('fi'));
afterAll(() => { setLang(DEFAULT_LANG); setHelpMap('classic'); });

const ALL = Object.keys(RESEARCH) as ResearchKind[];
const buy = (a: Arena, b: Building, kind: ProductKind) => { const r = train(a.w, 0, b.id, kind, a.b.resources.foodUsed); syncHoldings(a.w, a.b); return r; };
/** Kaikki rakennukset valmiina. Merta on kartan oikeassa laidassa, jos kartta on Saaristo. */
function town(faction: Faction, mapKind: MapKind = 'classic'): { a: Arena; tower: Building } {
  const a = arena('true', (t) => { if (mapKind === 'archipelago') for (let y = 0; y < 96; y++) for (let x = 50; x < 60; x++) t[y * 96 + x] = T.WATER; }, undefined, { faction, mapKind });
  a.me.gold = a.me.wood = 50000;
  const kinds: BuildingKind[] = ['castle', 'barracks', 'lumberMill', 'blacksmith', 'stable', 'workshop', 'airComplex', 'manaFountain', 'farm', 'farm', 'farm', 'farm', 'farm', 'farm'];
  kinds.forEach((k, i) => a.raise(k, 22 + (i % 6) * 4, 22 + Math.floor(i / 6) * 4));
  if (mapKind === 'archipelago') a.raise('shipyard', 47, 40);
  return { a, tower: a.raise('knowledgeTower', 22, 40) };
}
const maker = (a: Arena, kind: ProductKind): Building => a.w.buildings.find((b) => b.owner === 0 && BUILDINGS[b.kind].makes.includes(kind))!;
const ask = (a: Arena, kind: ProductKind) => canTrain(a.w, 0, maker(a, kind).id, kind, 0);

describe('mitä kehitykset avaavat', () => {
  it('joukot ovat sovitut', () => {
    const all = (k: ResearchKind): TrainableKind[] => (Object.keys(TRAINING) as TrainableKind[]).filter((u) => TRAINING[u].research === k).sort();
    expect(Object.fromEntries(ALL.map((k) => [k, all(k)]))).toEqual({
      explosives: ['bomber', 'fireShip', 'flyingWagon', 'minelayer', 'powderCart'],
      beasts: ['centaur', 'giant', 'griffinRider'],
      forbiddenMagic: ['necromancer', 'weatherMage'],
      heavyShips: ['battleship', 'flagship'],
      diving: ['submarine'],
    });
  });
  it('jokainen tarjottu kehitys avaa jotakin sille, jolle sitä tarjotaan', () => {
    for (const f of ['brute', 'noble'] as const) for (const map of ['classic', 'archipelago'] as const) for (const k of researchesOf(f, map)) expect(unlockedBy(k, f, map).length, `${f} ${map} ${k}`).toBeGreaterThan(0);
    expect(researchesOf('noble', 'classic')).toEqual(['explosives', 'beasts', 'forbiddenMagic']);
    expect(researchesOf('brute', 'archipelago')).toEqual(['explosives', 'beasts', 'forbiddenMagic', 'heavyShips']);
    expect(researchesOf('noble', 'archipelago')).toEqual(ALL);
  });
});

describe('säännöt', () => {
  it('torni vaatii linnoituksen ja sepän pajan', () => {
    const a = arena();
    expect(missingFor(a.w, 0, 'knowledgeTower')).toBe('fortress');
    a.raise('fortress', 26, 14);
    expect(missingFor(a.w, 0, 'knowledgeTower')).toBe('blacksmith');
    a.raise('blacksmith', 24, 20);
    expect(missingFor(a.w, 0, 'knowledgeTower')).toBeNull();
  });

  it.each([['brute', 'classic'], ['noble', 'classic'], ['brute', 'archipelago'], ['noble', 'archipelago']] as const)('joukot ovat lukossa, kunnes kehitys on valmis (%s, %s)', (faction, map) => {
    const { a, tower } = town(faction, map);
    for (const k of researchesOf(faction, map)) {
      const units = unlockedBy(k, faction, map), other = researchesOf(faction, map).filter((o) => o !== k && !a.me.research.includes(o)).flatMap((o) => unlockedBy(o, faction, map));
      for (const u of units) expect(ask(a, u), `${u} ennen`).toBe('requires');
      const gold = a.me.gold;
      expect(buy(a, tower, k)).toBe('ok');
      expect(gold - a.me.gold).toBe(RESEARCH[k].cost.gold);
      a.run(RESEARCH[k].seconds * TPS - 5);
      for (const u of units) expect(ask(a, u), `${u} kesken`).toBe('requires');
      a.run(10);
      for (const u of units) expect(ask(a, u), `${u} jälkeen`).toBe('ok');
      for (const u of other) expect(ask(a, u), `${u} ei kuulu tähän`).toBe('requires');
      expect(a.view().research).toContain(k);
      expect(buy(a, tower, k)).toBe('limit');
    }
  });

  it('samaa kehitystä ei voi tehdä kahdessa tornissa, mutta eri kehitykset voi', () => {
    const { a, tower } = town('brute'), second = a.raise('knowledgeTower', 30, 40);
    expect([buy(a, tower, 'beasts'), buy(a, second, 'beasts'), buy(a, second, 'explosives')]).toEqual(['ok', 'limit', 'ok']);
  });

  it('väärän puolen tai kartan kehitystä ei voi tehdä', () => {
    const classic = town('noble'), isles = town('brute', 'archipelago');
    expect([buy(classic.a, classic.tower, 'heavyShips'), buy(classic.a, classic.tower, 'diving'), buy(isles.a, isles.tower, 'diving'), buy(isles.a, isles.tower, 'heavyShips')])
      .toEqual(['notPossible', 'notPossible', 'notPossible', 'ok']);
  });

  it('valmis kehitys säilyy tornin tuhouduttua, kesken oleva menetetään', () => {
    const { a, tower } = town('brute');
    buy(a, tower, 'beasts');
    a.until(() => a.me.research.includes('beasts'), 2000);
    expect(a.texts()).toContain('Kehitys valmistui: Petojen kesytys.');
    buy(a, tower, 'explosives');
    a.run(20);
    tower.hp = 0;
    a.run(RESEARCH.explosives.seconds * TPS + 10);
    expect(a.w.buildings.includes(tower)).toBe(false);
    expect(a.me.research).toEqual(['beasts']);
    expect([ask(a, 'giant'), ask(a, 'centaur'), ask(a, 'powderCart')]).toEqual(['ok', 'ok', 'requires']);
  });

  it('vihollinen ei saa toisen kehityksiä, ja selain laskee saman kuin simulaatio', () => {
    const { a, tower } = town('noble', 'archipelago');
    a.me.research.push('explosives');
    expect(a.foe.research).toEqual([]);
    const rules = localRules(a.view());
    for (const b of a.w.buildings.filter((o) => o.owner === 0)) for (const k of [...BUILDINGS[b.kind].makes, ...ALL]) expect(rules.canTrain(b.id, k), `${b.kind} ${k}`).toBe(canTrain(a.w, 0, b.id, k, a.b.resources.foodUsed));
    expect(canTrain(a.w, 0, tower.id, 'explosives', 0)).toBe('limit');
  });

  it('Perusteissa joukot ovat auki ilman tornia, Erikoisjoukoissa kaikki ja Saaristossa laivojen kehitykset tehdään itse', () => {
    for (const f of ['brute', 'noble'] as const) {
      expect(createTutorial(f).view().research).toEqual(researchesOf(f));
      expect(createTutorial(f, 'special').view().research).toBeUndefined();
      expect(createTutorial(f, 'sea').view().research).toEqual(['beasts', 'forbiddenMagic']);
    }
  });
});

describe('käyttöliittymä', () => {
  const rich = { gold: 9999, wood: 9999, foodUsed: 0, foodCap: 200 };
  const view = (o: Partial<GameView>): GameView => ({ resources: rich, buildings: [], upgrades: { ...NO_UPGRADES }, faction: 'noble', ...o }) as GameView;

  it('torni näyttää vain käyttökelpoiset kehitykset', () => {
    expect(productsOf('knowledgeTower', 'brute', 'classic')).toEqual(['explosives', 'beasts', 'forbiddenMagic']);
    expect(productsOf('knowledgeTower', 'brute', 'archipelago')).not.toContain('diving');
    expect(productsOf('knowledgeTower', 'noble', 'archipelago')).toEqual(ALL);
  });
  it('valmis kehitys poistuu tornin valikosta, tekeillä oleva jää', () => {
    expect(offeredProducts('knowledgeTower', view({ faction: 'brute' }))).toEqual(['explosives', 'beasts', 'forbiddenMagic']);
    expect(offeredProducts('knowledgeTower', view({ faction: 'brute', research: ['beasts'] }))).toEqual(['explosives', 'forbiddenMagic']);
    expect(offeredProducts('knowledgeTower', view({ faction: 'brute', research: ['explosives', 'beasts', 'forbiddenMagic'] }))).toEqual([]);
    expect(offeredProducts('blacksmith', view({ research: ['beasts'] }))).toEqual(productsOf('blacksmith', 'noble', 'classic'));
  });
  it('syyt sanoin', () => {
    const yard = building(1, 'shipyard', 5, 5), tower = building(2, 'knowledgeTower', 5, 5), fort = building(3, 'castle', 9, 9);
    const why = (v: GameView, b: typeof yard, k: ProductKind, r: Parameters<typeof productProblem>[3]) => productProblem(v, b, k, r)?.text ?? null;
    expect(why(view({ buildings: [yard, fort] }), yard, 'minelayer', 'requires')).toBe('Vaatii kehityksen: Räjähteet');
    expect(why(view({ buildings: [yard] }), yard, 'flagship', 'requires')).toBe('Vaatii linnan'); // puuttuva rakennus ensin
    expect(why(view({ buildings: [yard, fort], research: ['explosives'] }), yard, 'minelayer', 'ok')).toBeNull();
    expect(why(view({ buildings: [tower] }), tower, 'beasts', 'ok')).toBeNull();
    expect(why(view({ buildings: [tower] }), tower, 'beasts', 'limit')).toBe('Kehitys on tekeillä');
    expect(why(view({ buildings: [tower], research: ['beasts'] }), tower, 'beasts', 'limit')).toBe('Kehitetty');
  });
  it('kuvaus kertoo, mitä kehitys avaa tällä kartalla', () => {
    setHelpMap('classic');
    expect(researchHelp('explosives', 'noble')).toBe('Avaa: pommittaja.');
    setHelpMap('archipelago');
    expect(researchHelp('explosives', 'noble')).toBe('Avaa: pommittaja, miinalaiva.');
  });
});

describe('tekoäly', () => {
  /** Tukikohta, jossa on kaikki muu paitsi kehitykset. */
  function camp(level: Level, who: 0 | 1, minutes: number, known: ResearchKind[] = []): { m: Mind; trained: { id: number; kind: ProductKind }[] } {
    const s = stage((v) => {
      v.tick = minutes * MIN; v.research = known;
      v.resources = { gold: 5000, wood: 5000, foodUsed: 40, foodCap: 200 };
      const { x, y } = v.base;
      v.buildings = (['castle', 'barracks', 'blacksmith', 'stable', 'lumberMill', 'workshop', 'airComplex', 'manaFountain', 'knowledgeTower'] as const).map((k, i) => building(50 + i, k, Math.floor(x) - 12 + (i % 5) * 4, Math.floor(y) - 8 + Math.floor(i / 5) * 4));
      v.own = [unit(v, 1, 'commander'), ...Array.from({ length: 10 }, (_, i) => unit(v, 100 + i, 'worker', { job: 'gold' })), ...Array.from({ length: 16 }, (_, i) => unit(v, 200 + i, i % 2 ? 'archer' : 'swordsman'))];
    }, 'classic', who);
    const m = createMind(s.game, SKILLS[level], new Dice(`torni/${level}`));
    look(m);
    return { m, trained: s.trained };
  }
  it('kehittää vain sitä, mitä taso käyttää', () => {
    expect(researchWish(camp('easy', 0, 20).m, 32)).toBe('beasts'); // jätti
    expect(researchWish(camp('easy', 0, 20, ['beasts']).m, 32)).toBeNull();
    expect(researchWish(camp('easy', 1, 20).m, 32)).toBeNull();
    for (const who of [0, 1] as const) {
      expect(researchWish(camp('hard', who, 20).m, 32)).toBe('beasts');
      expect(researchWish(camp('hard', who, 20, ['beasts']).m, 32)).toBe('explosives');
      expect(researchWish(camp('hard', who, 20, ['beasts', 'explosives']).m, 32)).toBe('forbiddenMagic');
      expect(researchWish(camp('hard', who, 20, ['beasts', 'explosives', 'forbiddenMagic']).m, 32)).toBeNull();
    }
  });
  it('ostaa kehityksen tornista, eikä tilaa lukittuja joukkoja', () => {
    const { m, trained } = camp('hard', 1, 20);
    runTraining(m, createTraining(m));
    const kinds = trained.map((o) => o.kind);
    expect(kinds).toContain('beasts');
    expect(kinds).not.toContain('griffinRider');
    expect(kinds).not.toContain('bomber');
  });
});
