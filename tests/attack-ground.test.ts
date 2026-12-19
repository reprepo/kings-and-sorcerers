import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { parseClientMessage, type ClientMessage } from '../src/net/protocol';
import { CATAPULT_TREE_HITS, GROUND_SPLASH } from '../src/sim/data';
import { T, TPS, idx, type OwnView, type UnitKind, type Vec } from '../src/sim/types';
import { aimTower } from '../src/sim/combat';
import { createGame } from '../src/sim/game';
import { STATS, TOWERS } from '../src/sim/units';
import { TREE_WOOD } from '../src/sim/workers';
import { stateOf } from '../src/sim/world';
import { canAttackGround, fellsTrees, groundAimSplash, groundSplashOf, type StepIntent } from '../src/ui/logic';
import { buildSpecs, knownQueue, stepLabel, type Step } from '../src/ui/queue';
import { arena, gap, type Arena } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
function near(a: Arena, x: number, y: number): void {
  const k = a.me.king;
  k.x = k.post.x = x; k.y = k.post.y = y; k.stance = 'dontAttack';
  a.run(1);
}

let uiId = 0;
const viewUnit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: ++uiId, kind, x: 10, y: 10, px: 10, py: 10, hp: 100, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false, fight: false, returnHome: false, repeat: false,
  job: null, carrying: null, followId: null, queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: null, hidden: null, looks: null, thrall: null, ...o,
});
const uiStep = (intent: StepIntent, strength: Step['strength'] = 1): Step => ({ intent, strength });

describe('katapultin hyökkäys maapisteeseen', () => {
  it('ampuu tyhjää maapistettä jatkuvasti, näkyy taistelevana ja lopettaa stop-käskyyn', () => {
    const a = arena();
    near(a, 34.5, 40.5);
    const cat = a.put(0, 'catapult', 38.5, 40.5);
    const target = p(44.5, 40.5);
    a.command({ unitIds: [cat.id], kind: 'attack', ground: true, points: [target] });

    let shots = 0;
    let sawFighting = false;
    a.run(16 * TPS, () => {
      shots += a.w.hits.filter((h) => h.kind === 'stone').length;
      if (stateOf(cat) === 'fighting' && a.own(cat)?.state === 'fighting') sawFighting = true;
    });
    expect(shots).toBeGreaterThanOrEqual(3);
    expect(sawFighting).toBe(true);
    expect(cat.active?.ground).toBe(true);
    expect(stateOf(cat)).toBe('fighting');

    a.command({ unitIds: [cat.id], kind: 'stop', points: [] });
    a.run(1);
    expect(cat.active).toBeNull();
    expect(stateOf(cat)).toBe('idle');

    let afterStop = 0;
    a.run(6 * TPS, () => { afterStop += a.w.hits.filter((h) => h.kind === 'stone').length; });
    expect(afterStop).toBe(0);
  });

  it('räjähdys vahingoittaa maayksiköitä, maan alla olevaa M.O.L.E:a ja rakennuksia', () => {
    const a = arena();
    near(a, 34.5, 40.5);
    const cat = a.put(0, 'catapult', 38.5, 40.5);
    const target = p(44.5, 40.5);

    const sword = a.put(1, 'swordsman', 44.8, 40.5);
    sword.stance = 'dontAttack';
    const mole = a.put(1, 'mole', 44.2, 40.5);
    mole.burrowed = true;
    mole.wantBurrow = true;
    mole.stance = 'dontAttack';
    const farm = a.raise('farm', 45, 40, 1); // ruudut 45..46, reuna etäisyydellä 0.5 <= 1.3

    const swordHp = sword.hp, moleHp = mole.hp, farmHp = farm.hp;
    a.command({ unitIds: [cat.id], kind: 'attack', ground: true, points: [target] });
    a.until(() => sword.hp < swordHp && mole.hp < moleHp && farm.hp < farmHp, 200);

    expect(mole.burrowed).toBe(true);
    expect(sword.hp).toBeLessThan(swordHp);
    expect(mole.hp).toBeLessThan(moleHp);
    expect(farm.hp).toBeLessThan(farmHp);
  });

  it('perääntyy minimikantaman (2.5) ulkopuolelle ennen ampumista', () => {
    const a = arena();
    near(a, 36.5, 40.5);
    const target = p(40.5, 40.5);
    const cat = a.put(0, 'catapult', 39.5, 40.5); // etäisyys 1.0 < 2.5
    expect(gap(cat, target)).toBeLessThan(STATS.catapult.weapon!.minRange);

    a.command({ unitIds: [cat.id], kind: 'attack', ground: true, points: [target] });
    let firedAtDist = -1;
    a.until(() => {
      if (a.w.hits.some((h) => h.kind === 'stone')) {
        firedAtDist = gap(cat, target);
        return true;
      }
      return false;
    }, 300);

    expect(firedAtDist).toBeGreaterThanOrEqual(STATS.catapult.weapon!.minRange);
  });

  it('yksin ampuessaan lähestyy näköetäisyydelle (osuma näkyy view().hitsissä); tähystäjän kanssa ampuu täydeltä kantamalta (~8.5)', () => {
    // Yksin: kuningas (36.5, 40.5) näkee vain 45.5 asti, mutta käskyalue (11) ulottuu 47.5 asti.
    const solo = arena();
    near(solo, 36.5, 40.5);
    const target = p(50.5, 40.5);
    const soloCat = solo.put(0, 'catapult', 38.5, 40.5);
    solo.command({ unitIds: [soloCat.id], kind: 'attack', ground: true, points: [target] });

    let soloDist = -1;
    let soloVisibleHit = false;
    solo.until(() => {
      if (solo.w.hits.some((h) => h.kind === 'stone')) {
        soloDist = gap(soloCat, target);
        soloVisibleHit = solo.view().hits.some((h) => h.kind === 'stone');
        return true;
      }
      return false;
    }, 500);

    expect(soloDist).toBeLessThanOrEqual(STATS.catapult.sight - 0.5 + 0.15);
    expect(soloVisibleHit).toBe(true);

    // Tähystäjän kanssa: scoutti valaisee kohteen, katapultti ampuu täydeltä kantamalta (~8.5).
    const spotted = arena();
    near(spotted, 36.5, 40.5);
    const spotter = spotted.put(0, 'scout', 45.5, 40.5); // etäisyys kuninkaaseen 9 <= 11, kohteeseen 5 <= 9
    expect(spotter.dead).toBe(false);
    const cat = spotted.put(0, 'catapult', 38.5, 40.5);
    spotted.command({ unitIds: [cat.id], kind: 'attack', ground: true, points: [target] });

    let spottedDist = -1;
    let spottedVisibleHit = false;
    spotted.until(() => {
      if (spotted.w.hits.some((h) => h.kind === 'stone')) {
        spottedDist = gap(cat, target);
        spottedVisibleHit = spotted.view().hits.some((h) => h.kind === 'stone');
        return true;
      }
      return false;
    }, 500);

    expect(spottedDist).toBeGreaterThan(STATS.catapult.sight);
    expect(spottedDist).toBeLessThanOrEqual(STATS.catapult.weapon!.range + 0.1);
    expect(spottedVisibleHit).toBe(true);
  });
});

describe('lentävän vaunun hyökkäys maapisteeseen', () => {
  it('lentää kantamalle (3.5), pommittaa jatkuvasti ja vahingoittaa yksiköitä, kaivautunutta M.O.L.E:a ja rakennuksia', () => {
    const a = arena();
    near(a, 34.5, 40.5);
    const wagon = a.put(0, 'flyingWagon', 37.5, 40.5);
    const target = p(44.5, 40.5); // etäisyys 7 > 3.5

    const sword = a.put(1, 'swordsman', 44.8, 40.5);
    sword.stance = 'dontAttack';
    const mole = a.put(1, 'mole', 44.2, 40.5);
    mole.burrowed = true;
    mole.wantBurrow = true;
    mole.stance = 'dontAttack';
    const farm = a.raise('farm', 45, 40, 1);

    const swordHp = sword.hp, moleHp = mole.hp, farmHp = farm.hp;
    a.command({ unitIds: [wagon.id], kind: 'attack', ground: true, points: [target] });

    let firstBombDist = -1;
    let bombs = 0;
    a.run(14 * TPS, () => {
      const n = a.w.hits.filter((h) => h.kind === 'bomb').length;
      if (n > 0) {
        if (firstBombDist < 0) firstBombDist = gap(wagon, target);
        bombs += n;
      }
    });

    expect(firstBombDist).toBeGreaterThan(0);
    expect(firstBombDist).toBeLessThanOrEqual(STATS.flyingWagon.weapon!.range + 0.1);
    expect(bombs).toBeGreaterThanOrEqual(3);
    expect(stateOf(wagon)).toBe('fighting');
    expect(mole.burrowed).toBe(true);
    expect(sword.hp).toBeLessThan(swordHp);
    expect(mole.hp).toBeLessThan(moleHp);
    expect(farm.hp).toBeLessThan(farmHp);
  });

  it('ei kaada puita edes useiden pommien jälkeen', () => {
    const tree = idx(44, 40);
    const a = arena('true', (t) => { t[tree] = T.FOREST; });
    near(a, 38.5, 40.5);
    const wagon = a.put(0, 'flyingWagon', 42.5, 40.5);
    a.command({ unitIds: [wagon.id], kind: 'attack', ground: true, points: [p(44.5, 40.5)] });

    let bombs = 0;
    a.until(() => {
      bombs += a.w.hits.filter((h) => h.kind === 'bomb').length;
      return bombs >= 6;
    }, 600);

    expect(bombs).toBeGreaterThanOrEqual(6);
    expect(a.w.ground[0][tree]).toBe(T.FOREST);
    expect(a.w.chopped.has(tree)).toBe(false);
  });
});

describe('sekaryhmät ja tavallinen aluehyökkäys', () => {
  it('ground: true sekaryhmälle: katapultti pommittaa maapistettä, muut tekevät tavallisen aluehyökkäyksen ja lopettavat', () => {
    const a = arena();
    near(a, 34.5, 40.5);
    const cat = a.put(0, 'catapult', 36.5, 40.5);
    const sword = a.put(0, 'swordsman', 37.5, 39.5);
    const giant = a.put(0, 'giant', 37.5, 40.5);
    const archer = a.put(0, 'archer', 37.5, 41.5);
    const target = p(43.5, 40.5);

    a.command({ unitIds: [cat.id, sword.id, giant.id, archer.id], kind: 'attack', ground: true, points: [target] });
    a.run(1);
    expect(cat.active?.ground).toBe(true);
    expect(sword.active?.ground).toBeFalsy();
    expect(giant.active?.ground).toBeFalsy();
    expect(archer.active?.ground).toBeFalsy();

    a.until(() => !sword.active && !giant.active && !archer.active, 600);
    expect(stateOf(sword)).toBe('idle');
    expect(stateOf(giant)).toBe('idle');
    expect(stateOf(archer)).toBe('idle');

    // Katapultti jatkaa yhä maapisteen pommitusta.
    expect(cat.active?.ground).toBe(true);
    let moreShots = 0;
    a.run(6 * TPS, () => { moreShots += a.w.hits.filter((h) => h.kind === 'stone').length; });
    expect(moreShots).toBeGreaterThanOrEqual(1);
  });

  it('tavallinen hyökkäys ilman ground-lippua toimii katapultilla ja lentävällä vaunulla normaalina aluehyökkäyksenä', () => {
    const a = arena();
    near(a, 34.5, 40.5);
    const cat = a.put(0, 'catapult', 37.5, 39.5);
    const wagon = a.put(0, 'flyingWagon', 37.5, 41.5);
    const area = p(44.5, 40.5);

    // Tyhjä alue: käsky päättyy eikä kumpikaan ammu maata.
    a.command({ unitIds: [cat.id, wagon.id], kind: 'attack', points: [area] });
    let emptyShots = 0;
    a.until(() => {
      emptyShots += a.w.hits.filter((h) => h.kind === 'stone' || h.kind === 'bomb').length;
      return !cat.active && !wagon.active;
    }, 600);
    expect(emptyShots).toBe(0);
    expect(stateOf(cat)).toBe('idle');
    expect(stateOf(wagon)).toBe('idle');

    // Vihollinen alueella: tuhoavat kohteen ja lopettavat sitten.
    const foe = a.put(1, 'swordsman', 44.5, 40.5);
    foe.stance = 'dontAttack';
    a.command({ unitIds: [cat.id, wagon.id], kind: 'attack', points: [area] });
    a.until(() => foe.dead, 500);
    a.until(() => !cat.active && !wagon.active, 400);
    expect(stateOf(cat)).toBe('idle');
    expect(stateOf(wagon)).toBe('idle');
  });
});

describe('katapultin puiden raivaus', () => {
  it('puu säilyy 1. ja 2. osuman jälkeen ja kaatuu 3. osumalla (w.chopped tyhjenee)', () => {
    const tree = idx(44, 40);
    const a = arena('true', (t) => { t[tree] = T.FOREST; });
    near(a, 36.5, 40.5);
    const cat = a.put(0, 'catapult', 38.5, 40.5);
    a.command({ unitIds: [cat.id], kind: 'attack', ground: true, points: [p(44.5, 40.5)] });

    const waitImpact = (): void => {
      a.until(() => a.w.shots.length > 0, 200);
      a.until(() => a.w.hits.some((h) => h.kind === 'stone'), 100);
    };

    waitImpact();
    expect(a.w.ground[0][tree]).toBe(T.FOREST);
    const after1 = a.w.chopped.get(tree) ?? 0;
    expect(after1).toBeGreaterThan(0);
    expect(after1).toBeLessThan(TREE_WOOD);

    waitImpact();
    expect(a.w.ground[0][tree]).toBe(T.FOREST);
    const after2 = a.w.chopped.get(tree) ?? 0;
    expect(after2).toBeGreaterThan(after1);
    expect(after2).toBeLessThan(TREE_WOOD);

    waitImpact();
    expect(a.w.ground[0][tree]).toBe(T.GRASS);
    expect(a.w.chopped.has(tree)).toBe(false);
  });

  it('viereiset ortogonaaliset puut (etäisyys 1.0 <= 1.3) kaatuvat samalla, kulmapuut (~1.414) ja kauemmat säilyvät', () => {
    const center = [45, 40] as const;
    const ortho: [number, number][] = [[44, 40], [46, 40], [45, 39], [45, 41]];
    const outside: [number, number][] = [[44, 39], [46, 39], [44, 41], [46, 41], [47, 40]];

    const a = arena('true', (t) => {
      t[idx(center[0], center[1])] = T.FOREST;
      for (const [x, y] of [...ortho, ...outside]) t[idx(x, y)] = T.FOREST;
    });
    near(a, 36.5, 40.5);
    const cat = a.put(0, 'catapult', 39.5, 40.5);
    a.command({ unitIds: [cat.id], kind: 'attack', ground: true, points: [p(45.5, 40.5)] });

    let shots = 0;
    a.until(() => {
      shots += a.w.hits.filter((h) => h.kind === 'stone').length;
      return !cat.active && a.w.shots.length === 0;
    }, 600);

    expect(shots).toBe(CATAPULT_TREE_HITS);
    expect(a.w.ground[0][idx(center[0], center[1])]).toBe(T.GRASS);
    for (const [x, y] of ortho) {
      expect(a.w.ground[0][idx(x, y)], `ortho (${x},${y})`).toBe(T.GRASS);
      expect(a.w.chopped.has(idx(x, y))).toBe(false);
    }
    for (const [x, y] of outside) {
      expect(a.w.ground[0][idx(x, y)], `outside (${x},${y})`).toBe(T.FOREST);
      expect(a.w.chopped.has(idx(x, y))).toBe(false);
    }
  });

  it('lopettaa ampumisen puun kaaduttua (ei 4. laukausta) ja jatkaa jonon seuraavaan vaiheeseen (toinen puu ja läpikulku)', () => {
    // Metsämuuri sarakkeessa x = 44 sekä erillinen toinen puu kohdassa (47, 40).
    const tree1 = idx(44, 40), tree2 = idx(47, 40);
    const a = arena('true', (t) => {
      for (let y = 30; y <= 50; y++) t[idx(44, y)] = T.FOREST;
      t[tree2] = T.FOREST;
    });
    near(a, 36.5, 40.5);
    const cat = a.put(0, 'catapult', 38.5, 40.5);
    const dest = p(48.5, 40.5);

    a.command({
      unitIds: [cat.id],
      kind: 'attack',
      ground: true,
      points: [p(44.5, 40.5)],
      then: [
        { kind: 'attack', ground: true, points: [p(47.5, 40.5)], strength: 1 },
        { kind: 'move', points: [dest], strength: 1 },
      ],
    });

    let shots = 0;
    a.until(() => {
      shots += a.w.hits.filter((h) => h.kind === 'stone').length;
      return !cat.active && !cat.goal && gap(cat, dest) < 1.5;
    }, 1500);

    // Odotetaan vielä yhden latausajan verran, ettei tule ylimääräistä laukausta.
    a.run(6 * TPS, () => { shots += a.w.hits.filter((h) => h.kind === 'stone').length; });

    expect(shots).toBe(2 * CATAPULT_TREE_HITS);
    expect(a.w.ground[0][tree1]).toBe(T.GRASS);
    expect(a.w.ground[0][tree2]).toBe(T.GRASS);
    expect(cat.x).toBeGreaterThan(46);
    expect(stateOf(cat)).toBe('idle');
  });

  it('2 puun jono, jossa toinen puu on viereinen (splash <= 1.3): molemmat kaatuvat 3 osumalla eikä 4. laukausta ammuta', () => {
    const tree1 = idx(44, 40), tree2 = idx(45, 40);
    const a = arena('true', (t) => {
      t[tree1] = T.FOREST;
      t[tree2] = T.FOREST;
    });
    near(a, 36.5, 40.5);
    const cat = a.put(0, 'catapult', 38.5, 40.5);

    a.command({
      unitIds: [cat.id],
      kind: 'attack',
      ground: true,
      points: [p(44.5, 40.5)],
      then: [{ kind: 'attack', ground: true, points: [p(45.5, 40.5)], strength: 1 }],
    });

    let shots = 0;
    a.until(() => {
      shots += a.w.hits.filter((h) => h.kind === 'stone').length;
      return !cat.active && a.w.shots.length === 0;
    }, 600);
    a.run(6 * TPS, () => { shots += a.w.hits.filter((h) => h.kind === 'stone').length; });

    expect(a.w.ground[0][tree1]).toBe(T.GRASS);
    expect(a.w.ground[0][tree2]).toBe(T.GRASS);
    expect(shots).toBe(CATAPULT_TREE_HITS);
    expect(stateOf(cat)).toBe('idle');
  });

  it('työläisen osittainen hakkuu yhdistyy katapultin osumiin (puu kaatuu vähemmillä osumilla)', () => {
    const tree = idx(20, 15); // lähellä päärakennusta (15.5, 15.5), jotta työläinen palauttaa kuormat nopeasti
    const a = arena('true', (t) => { t[tree] = T.FOREST; });
    const worker = a.put(0, 'worker', 18.5, 15.5);
    a.command({ unitIds: [worker.id], kind: 'gather', points: [p(20.5, 15.5)] });

    // Työläinen hakkaa vähintään 70 puuta (200 - 70 = 130 <= 2 * 67), jolloin 2 katapultin osumaa riittää.
    a.until(() => (a.w.chopped.get(tree) ?? 0) >= 70, 2000);
    expect(a.w.ground[0][tree]).toBe(T.FOREST);
    a.command({ unitIds: [worker.id], kind: 'stop', points: [] });

    const cat = a.put(0, 'catapult', 15.5, 18.5);
    a.command({ unitIds: [cat.id], kind: 'attack', ground: true, points: [p(20.5, 15.5)] });

    let shots = 0;
    a.until(() => {
      shots += a.w.hits.filter((h) => h.kind === 'stone').length;
      return !cat.active && a.w.shots.length === 0;
    }, 600);
    a.run(6 * TPS, () => { shots += a.w.hits.filter((h) => h.kind === 'stone').length; });

    expect(a.w.ground[0][tree]).toBe(T.GRASS);
    expect(a.w.chopped.has(tree)).toBe(false);
    expect(shots).toBe(2);
  });
});

describe('käyttöliittymän logiikka ja käskyjono', () => {
  it('canAttackGround on tosi vain katapultille ja lentävälle vaunulle', () => {
    const all: UnitKind[] = [
      'commander', 'minicommander', 'worker', 'scout', 'messenger', 'sorcerer', 'decoy',
      'swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'giant', 'flyingWagon', 'spy', 'mole',
    ];
    for (const k of all) {
      expect(canAttackGround(k), k).toBe(k === 'catapult' || k === 'flyingWagon');
    }
  });

  it('groundSplashOf palauttaa oikean räjähdyssäteen tai nullin valinnan mukaan', () => {
    const cat = viewUnit('catapult');
    const wagon = viewUnit('flyingWagon');
    const sword = viewUnit('swordsman');
    const worker = viewUnit('worker');

    expect(groundSplashOf([cat])).toBe(GROUND_SPLASH.catapult);
    expect(groundSplashOf([cat])).toBe(1.25);
    expect(groundSplashOf([wagon])).toBe(GROUND_SPLASH.flyingWagon);
    expect(groundSplashOf([wagon])).toBe(1.25);
    expect(groundSplashOf([cat, wagon])).toBe(1.25);
    expect(groundSplashOf([cat, sword])).toBeNull();
    expect(groundSplashOf([cat, worker])).toBe(1.25);
    expect(groundSplashOf([worker])).toBeNull();
    expect(groundSplashOf([])).toBeNull();
  });

  it('buildSpecs säilyttää ground: true yksittäisissä ja Shift-jonotetuissa käskyissä', () => {
    const cat = viewUnit('catapult');
    const a = p(12.5, 13.5), b = p(18.5, 19.5);

    expect(buildSpecs([cat], [uiStep({ type: 'attack', at: a, ground: true }, 2)], false)).toEqual([
      { unitIds: [cat.id], kind: 'attack', points: [a], strength: 2, ground: true },
    ]);

    expect(buildSpecs([cat], [uiStep({ type: 'attack', at: a }, 1)], false)).toEqual([
      { unitIds: [cat.id], kind: 'attack', points: [a], strength: 1 },
    ]);

    expect(buildSpecs([cat], [
      uiStep({ type: 'attack', at: a, ground: true }, 1),
      uiStep({ type: 'attack', at: b, ground: true }, 3),
      uiStep({ type: 'attack', at: a }, 2),
    ], true)).toEqual([{
      unitIds: [cat.id], kind: 'attack', points: [a], strength: 1, ground: true, append: true,
      then: [
        { kind: 'attack', points: [b], strength: 3, ground: true },
        { kind: 'attack', points: [a], strength: 2 },
      ],
    }]);
  });

  it('stepLabel ja knownQueue erottavat maapisteeseen ampumisen tavallisesta hyökkäyksestä', () => {
    const a = p(10.5, 10.5), b = p(20.5, 20.5);
    expect(stepLabel({ type: 'attack', at: a, ground: true })).toBe('Ammu kohtaan');
    expect(stepLabel({ type: 'attack', at: a })).toBe('Hyökkää alueelle');

    const empty = { resource: () => null, building: () => null };
    const cat = viewUnit('catapult', {
      queue: [
        { kind: 'attack', at: b, ground: true },
        { kind: 'attack', at: a },
      ],
    });
    const route = {
      kind: 'attack' as const, path: [], unitIds: [cat.id], confirmed: true,
      stops: [{ at: a, kind: 'attack' as const, ground: true }, ...cat.queue],
    };
    expect(knownQueue([cat], [route], empty)).toEqual({
      count: 1,
      labels: ['Ammu kohtaan', 'Ammu kohtaan', 'Hyökkää alueelle'],
    });
  });
});

describe('verkkoprotokolla (ground)', () => {
  const parse = (m: unknown): ClientMessage | null => parseClientMessage(JSON.stringify(m));
  const pt = p(5.5, 6.5);

  it('parseClientMessage säilyttää ground-kentän ylimmällä tasolla ja then-vaiheissa', () => {
    const msg: ClientMessage = {
      t: 'cmd',
      spec: {
        unitIds: [1, 2],
        kind: 'attack',
        points: [pt],
        strength: 1,
        ground: true,
        then: [
          { kind: 'attack', points: [p(8.5, 9.5)], strength: 2, ground: true },
          { kind: 'attack', points: [p(12.5, 12.5)], strength: 1 },
        ],
      },
    };
    expect(parse(msg)).toEqual(msg);
  });

  it('parseClientMessage hylkää ei-boolean ground-arvot sekä ylimmällä tasolla että then-vaiheessa', () => {
    const bad = [
      { t: 'cmd', spec: { unitIds: [1], kind: 'attack', points: [pt], strength: 1, ground: 'yes' } },
      { t: 'cmd', spec: { unitIds: [1], kind: 'attack', points: [pt], strength: 1, ground: 1 } },
      { t: 'cmd', spec: { unitIds: [1], kind: 'attack', points: [pt], strength: 1, ground: null } },
      { t: 'cmd', spec: { unitIds: [1], kind: 'attack', points: [pt], strength: 1, then: [{ kind: 'attack', points: [pt], strength: 1, ground: 'yes' }] } },
      { t: 'cmd', spec: { unitIds: [1], kind: 'attack', points: [pt], strength: 1, then: [{ kind: 'attack', points: [pt], strength: 1, ground: 0 }] } },
    ];
    for (const m of bad) expect(parse(m), JSON.stringify(m)).toBeNull();
  });
});

describe('G-käsky: vain räjähtävät ampujat ampuvat kohtaan', () => {
  it('sekavalinnassa ground-käsky menee vain katapultille, pommittajalle, lentävälle vaunulle ja taistelulaivalle', () => {
    const cat = viewUnit('catapult'), bomber = viewUnit('bomber'), ship = viewUnit('battleship');
    const archer = viewUnit('archer'), sorcerer = viewUnit('sorcerer'), sword = viewUnit('swordsman');
    const at = p(30.5, 30.5);
    const specs = buildSpecs([cat, bomber, ship, archer, sorcerer, sword], [uiStep({ type: 'attack', at, ground: true })], false);
    expect(specs).toEqual([{ unitIds: [cat.id, bomber.id, ship.id], kind: 'attack', points: [at], strength: 1, ground: true }]);
    // Pelkät jousiampujat ja velhot eivät saa käskyä lainkaan.
    expect(buildSpecs([archer, sorcerer], [uiStep({ type: 'attack', at, ground: true })], false)).toEqual([]);
    // A tyhjään kohtaan on tavallinen aluehyökkäys kaikille aseellisille, myös katapultille.
    expect(buildSpecs([cat, archer], [uiStep({ type: 'attack', at })], false)).toEqual([
      { unitIds: [cat.id, archer.id], kind: 'attack', points: [at], strength: 1 },
    ]);
  });

  it('groundAimSplash antaa G-tähtäyksen ympyrän sekavalinnastakin, fellsTrees vain katapultille ja pommittajalle', () => {
    expect(groundAimSplash([viewUnit('catapult'), viewUnit('swordsman')])).toBe(GROUND_SPLASH.catapult);
    expect(groundAimSplash([viewUnit('bomber'), viewUnit('catapult')])).toBe(GROUND_SPLASH.bomber);
    expect(groundAimSplash([viewUnit('archer'), viewUnit('sorcerer')])).toBeNull();
    const fellers = (['catapult', 'bomber', 'flyingWagon', 'battleship', 'archer', 'sorcerer'] as UnitKind[]).filter(fellsTrees);
    expect(fellers).toEqual(['catapult', 'bomber']);
    expect(TOWERS.cannonTower!.fells).toBe(true);
    expect(TOWERS.archerTower!.fells).toBe(false);
  });

  it('stepLabel nimeää alueen puunraivauksen', () => {
    expect(stepLabel({ type: 'attack', at: p(1, 1), ground: true, areaRadius: 3 })).toBe('Raivaa puut alueelta');
  });
});

describe('pommittajan puiden kaato', () => {
  it('pommittaja kaataa puun G-käskyllä ja lopettaa sitten', () => {
    const tree = idx(44, 40);
    const a = arena('true', (t) => { t[tree] = T.FOREST; });
    near(a, 38.5, 40.5);
    const bomber = a.put(0, 'bomber', 40.5, 40.5);
    a.command({ unitIds: [bomber.id], kind: 'attack', ground: true, points: [p(44.5, 40.5)] });
    a.run(1);
    expect(bomber.active?.groundTree).toBe(true);

    let bombs = 0;
    a.until(() => {
      bombs += a.w.hits.filter((h) => h.kind === 'bomb').length;
      return !bomber.active && a.w.shots.length === 0;
    }, 1200);
    a.run(6 * TPS, () => { bombs += a.w.hits.filter((h) => h.kind === 'bomb').length; });

    expect(a.w.ground[0][tree]).toBe(T.GRASS);
    expect(bombs).toBe(CATAPULT_TREE_HITS);
  });

  it('pommittaja raivaa aluehyökkäyksellä (ground) metsäruudut ympyrän sisältä', () => {
    const a = arena('true', (t) => { for (const x of [43, 44, 45]) t[idx(x, 40)] = T.FOREST; t[idx(52, 40)] = T.FOREST; });
    near(a, 38.5, 40.5);
    const bomber = a.put(0, 'bomber', 40.5, 40.5);
    a.command({ unitIds: [bomber.id], kind: 'attack', ground: true, points: [p(44.5, 40.5)], areaRadius: 2 });
    a.until(() => [43, 44, 45].every((x) => a.w.ground[0][idx(x, 40)] === T.GRASS), 60 * TPS);
    expect(a.w.ground[0][idx(52, 40)]).toBe(T.FOREST);
  });
});

describe('tykkitornin G-käsky', () => {
  function towerArena(shape?: (t: Uint8Array) => void): { a: Arena; tower: ReturnType<Arena['raise']> } {
    const a = arena('true', shape);
    const tower = a.raise('cannonTower', 40, 40); // keskikohta (41, 41), kantama 7
    return { a, tower };
  }
  const cannonHits = (a: Arena): number => a.w.hits.filter((h) => h.kind === 'cannon').length;

  it('ampuu käskettyä maapistettä vihollisten sijaan ja palaa Seis-käskyllä automaattiin', () => {
    const { a, tower } = towerArena();
    const foe = a.put(1, 'swordsman', 37.5, 41.5);
    foe.stance = 'dontAttack'; foe.rooted = true;
    const spot = p(46.5, 41.5);
    expect(aimTower(a.w, 0, tower.id, spot)).toBe(true);
    a.run(1);
    expect(a.view().buildings.find((b) => b.id === tower.id)?.aim).toEqual(spot);

    const hp = foe.hp;
    let shots = 0;
    a.run(10 * TPS, () => { shots += cannonHits(a); });
    expect(shots).toBeGreaterThanOrEqual(3);
    expect(foe.hp).toBe(hp); // vihollinen saa olla rauhassa
    expect(tower.target).toBe(0);

    expect(aimTower(a.w, 0, tower.id, null)).toBe(true);
    expect(tower.aim).toBeUndefined();
    a.until(() => foe.hp < hp, 10 * TPS);
  });

  it('hylkää kantaman ulkopuolisen pisteen, vieraan tornin ja muut tornit', () => {
    const { a, tower } = towerArena();
    expect(aimTower(a.w, 0, tower.id, p(41, 49))).toBe(false); // 8 ruutua keskeltä
    expect(aimTower(a.w, 1, tower.id, p(44, 41))).toBe(false); // ei omistaja
    const archers = a.raise('archerTower', 30, 30);
    expect(aimTower(a.w, 0, archers.id, p(31, 33))).toBe(false);
    expect(tower.aim).toBeUndefined();
  });

  it('kaataa puun kuten katapultti ja palaa sitten ampumaan itse', () => {
    const tree = idx(45, 41);
    const { a, tower } = towerArena((t) => { t[tree] = T.FOREST; });
    expect(aimTower(a.w, 0, tower.id, p(45.5, 41.5))).toBe(true);
    expect(tower.aim?.tree).toBe(true);
    a.until(() => a.w.ground[0][tree] === T.GRASS, 30 * TPS);
    a.run(1);
    expect(tower.aim).toBeUndefined();
    let more = 0;
    a.run(6 * TPS, () => { more += cannonHits(a); });
    expect(more).toBe(0); // ei vihollisia: torni ei enää ammu
  });

  it('Game-rajapinta: aimTower näkyy rakennuksen näkymässä ja null poistaa sen', () => {
    const game = createGame('tykkitorni');
    const v = game.view();
    expect(v.buildings.every((b) => b.aim === undefined)).toBe(true);
    game.aimTower(123456, { x: 1, y: 1 }); // tuntematon rakennus ei kaada mitään
    expect(game.view().buildings.every((b) => b.aim === undefined)).toBe(true);
  });

  it('kaikki maasta ammutut kuulat kaatavat puita: tavallinen laukaus vihollisen vieressä olevaan metsään', () => {
    const tree = idx(45, 41);
    const { a } = towerArena((t) => { t[tree] = T.FOREST; });
    const foe = a.put(1, 'swordsman', 45.5, 42.5);
    foe.stance = 'dontAttack'; foe.rooted = true;
    a.until(() => (a.w.chopped.get(tree) ?? 0) > 0 || a.w.ground[0][tree] === T.GRASS, 20 * TPS);
  });
});
