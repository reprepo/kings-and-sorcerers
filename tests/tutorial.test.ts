import { describe, expect, it } from 'vitest';
import { createTutorial } from '../src/sim/game';
import {
  permissionsForStep, STEP_CLIMATE, STEP_FACTION_MACHINE, STEP_FACTION_UNIT, STEP_FINALE,
  TUTORIAL_MAP_SIZE, TUTORIAL_STEP_COUNT,
} from '../src/sim/tutorial';
import { idx, T, type ProductKind, type TutorialGame, type UnitKind } from '../src/sim/types';

const SPECIALS: readonly ProductKind[] = ['giant', 'flyingWagon', 'spy', 'mole'];

function stepMany(g: TutorialGame, ticks: number): void {
  for (let i = 0; i < ticks && !g.view().result; i++) g.step();
}

describe('Unified interactive tutorial', () => {
  it('starts at step 0 with strict progressive locks', () => {
    const g = createTutorial('brute');
    const st = g.tutorialState();
    expect(st.stepIndex).toBe(0);
    expect(st.stepCount).toBe(TUTORIAL_STEP_COUNT);
    expect(st.permissions.commands.move).toBe(true);
    expect(st.permissions.commands.attack).toBe(false);
    expect(st.permissions.commands.gather).toBe(false);
    expect(st.permissions.commands.formation).toBe(false);
    expect(st.permissions.commands.burrow).toBe(false);
    expect(st.permissions.buildings).toEqual([]);
    expect(st.permissions.products).toEqual([]);
    expect(st.permissions.spells).toEqual([]);
  });

  it('unlocks only the chosen faction\'s special units in their own steps and keeps them in the finale', () => {
    for (let s = 0; s < STEP_FACTION_UNIT; s++) {
      for (const f of ['brute', 'noble'] as const) {
        const p = permissionsForStep(s, f);
        for (const sp of SPECIALS) expect(p.products).not.toContain(sp);
        expect(p.commands.burrow).toBe(false);
      }
    }
    const brute = (s: number) => permissionsForStep(s, 'brute');
    const noble = (s: number) => permissionsForStep(s, 'noble');
    expect(brute(STEP_FACTION_UNIT).products).toContain('giant');
    expect(brute(STEP_FACTION_UNIT).products).not.toContain('flyingWagon');
    expect(brute(STEP_FACTION_MACHINE).products).toContain('flyingWagon');
    expect(noble(STEP_FACTION_UNIT).products).toContain('spy');
    expect(noble(STEP_FACTION_UNIT).products).not.toContain('mole');
    expect(noble(STEP_FACTION_MACHINE).products).toContain('mole');
    expect(noble(STEP_FACTION_MACHINE).commands.burrow).toBe(true);
    for (let s = 0; s < TUTORIAL_STEP_COUNT; s++) {
      expect(brute(s).products).not.toContain('spy');
      expect(brute(s).products).not.toContain('mole');
      expect(noble(s).products).not.toContain('giant');
      expect(noble(s).products).not.toContain('flyingWagon');
    }
    expect(brute(STEP_FINALE).products).toEqual(expect.arrayContaining(['giant', 'flyingWagon']));
    expect(noble(STEP_FINALE).products).toEqual(expect.arrayContaining(['spy', 'mole']));
    expect(noble(STEP_FINALE).commands.burrow).toBe(true);
  });

  it('teaches Invisibility, Heal and Fireball in step 12 (no veil)', () => {
    const p = permissionsForStep(12);
    expect(p.spells).toEqual(expect.arrayContaining(['cloak', 'heal', 'fireball']));
    expect(p.spells).not.toContain('veil' as never);

    const g = createTutorial('noble');
    for (let i = 0; i < 12; i++) { g.notifyTutorial('skip'); g.step(); }
    g.step();
    expect(g.tutorialState().stepIndex).toBe(12);
    expect(g.tutorialState().checklist.map((c) => c.id)).toEqual(['stealth', 'heal', 'fireball']);
    // Haavoittunut sotilas on valmiina parannettavaksi
    const own = g.view().own;
    expect(own.some((u) => u.kind !== 'commander' && u.hp < u.maxHp)).toBe(true);

    const sorc = own.find((u) => u.kind === 'sorcerer')!;
    const ally = own.find((u) => u.kind === 'swordsman')!;
    g.command({ unitIds: [sorc.id], kind: 'cast', spell: 'cloak', targetId: ally.id, points: [], strength: 1 });
    g.command({ unitIds: [sorc.id], kind: 'cast', spell: 'fireball', points: [{ x: 40.5, y: 40.5 }], strength: 1 });
    g.step();
    expect(g.tutorialState().stepIndex).toBe(12); // parannus puuttuu vielä
    g.command({ unitIds: [sorc.id], kind: 'cast', spell: 'heal', targetId: ally.id, points: [], strength: 1 });
    g.step();
    expect(g.tutorialState().stepIndex).toBe(13);
  });

  it('provides complete bilingual fi + en text and valid in-bounds spotlights for every step', () => {
    const g = createTutorial('noble');
    for (let i = 0; i < TUTORIAL_STEP_COUNT; i++) {
      const st = g.tutorialState();
      expect(st.stepIndex).toBe(i);
      expect(st.titleEn.length).toBeGreaterThan(3);
      expect(st.titleFi.length).toBeGreaterThan(3);
      expect(st.bodyEn.length).toBeGreaterThan(10);
      expect(st.bodyFi.length).toBeGreaterThan(10);
      expect(st.chapterTitleEn.length).toBeGreaterThan(2);
      expect(st.chapterTitleFi.length).toBeGreaterThan(2);
      const texts = [
        st.titleEn, st.titleFi, st.bodyEn, st.bodyFi,
        st.chapterTitleEn, st.chapterTitleFi, st.tipEn ?? '', st.tipFi ?? '',
        ...st.checklist.flatMap((item) => [item.labelEn, item.labelFi]),
      ];
      for (const text of texts) {
        expect(text).not.toMatch(/mini.?commander|mini.?komentaja/i);
      }
      expect(st.checklist.length).toBeGreaterThan(0);
      for (const item of st.checklist) {
        expect(item.labelEn.length).toBeGreaterThan(2);
        expect(item.labelFi.length).toBeGreaterThan(2);
      }
      expect(st.spotlight).not.toBeNull();
      expect(st.spotlight!.at.x).toBeGreaterThan(0);
      expect(st.spotlight!.at.x).toBeLessThan(TUTORIAL_MAP_SIZE);
      expect(st.spotlight!.at.y).toBeGreaterThan(0);
      expect(st.spotlight!.at.y).toBeLessThan(TUTORIAL_MAP_SIZE);
      if (i < TUTORIAL_STEP_COUNT - 1) {
        g.notifyTutorial('skip');
        g.step();
      }
    }
  });

  it('keeps the enemy strictly passive before permission is granted', () => {
    const g = createTutorial('brute');
    const startHp = g.view().own[0]!.hp;
    stepMany(g, 800);
    const v = g.view();
    expect(v.result).toBeNull();
    expect(v.own[0]!.hp).toBe(startHp);
    expect(v.enemies.some((e) => e.x < 38)).toBe(false);
  });

  it('progresses naturally through moving the king, building town hall, and training workers + wood', () => {
    const g = createTutorial('brute');
    const king = g.view().own[0]!;

    // Vaihe 0: siirrä kuningas
    g.command({ unitIds: [king.id], kind: 'move', points: [{ x: 13.5, y: 41.5 }], strength: 1 });
    stepMany(g, 120);
    expect(g.tutorialState().stepIndex).toBe(1);

    // Vaihe 1: rakenna päärakennus
    g.command({ unitIds: [king.id], kind: 'build', building: 'main', points: [{ x: 13, y: 40 }], strength: 1 });
    stepMany(g, 1000);
    expect(g.tutorialState().stepIndex).toBe(2);

    // Vaihe 2: kouluta 2 työläistä ja hae puuta
    const main = g.view().buildings.find((b) => b.kind === 'main')!;
    expect(g.train(main.id, 'worker')).toBe('ok');
    expect(g.train(main.id, 'worker')).toBe('ok');
    stepMany(g, 350);
    const workers = g.view().own.filter((u) => u.kind === 'worker');
    expect(workers.length).toBeGreaterThanOrEqual(2);
    // Lähetetään työläinen hakemaan puuta pohjoisen metsästä
    g.command({ unitIds: [workers[0]!.id], kind: 'gather', points: [{ x: 16.5, y: 26.5 }], strength: 1 });
    stepMany(g, 400);
    expect(g.tutorialState().stepIndex).toBe(3);
  });

  it('requires 2 farms and barracks in step 3 and creates 2 farms when skipped', () => {
    const g = createTutorial('brute');
    for (let i = 0; i < 3; i++) { g.notifyTutorial('skip'); g.step(); }
    expect(g.tutorialState().stepIndex).toBe(3);

    const workers = g.view().own.filter((u) => u.kind === 'worker');
    expect(workers.length).toBeGreaterThanOrEqual(2);

    // 1 maatila + parakit eivät vielä riitä etenemiseen
    g.command({ unitIds: [workers[0]!.id], kind: 'build', building: 'farm', points: [{ x: 18, y: 45 }], strength: 1 });
    g.command({ unitIds: [workers[1]!.id], kind: 'build', building: 'barracks', points: [{ x: 21, y: 45 }], strength: 1 });
    stepMany(g, 500);
    expect(g.tutorialState().stepIndex).toBe(3);
    expect(g.tutorialState().checklist.find((c) => c.id === 'farm')?.done).toBe(false);
    expect(g.tutorialState().checklist.find((c) => c.id === 'barracks')?.done).toBe(true);

    // Toinen maatila vie vaiheeseen 4 ja ruokakapasiteetti on 26 (10 + 2×8)
    g.command({ unitIds: [workers[0]!.id], kind: 'build', building: 'farm', points: [{ x: 18, y: 48 }], strength: 1 });
    stepMany(g, 500);
    expect(g.tutorialState().stepIndex).toBe(4);
    expect(g.view().buildings.filter((b) => b.kind === 'farm' && b.progress >= 1)).toHaveLength(2);
    expect(g.view().resources.foodCap).toBe(26);

    // Myös ohitus vaiheesta 3 luo 2 valmista maatilaa
    const g2 = createTutorial('noble');
    for (let i = 0; i < 4; i++) { g2.notifyTutorial('skip'); g2.step(); }
    expect(g2.tutorialState().stepIndex).toBe(4);
    expect(g2.view().buildings.filter((b) => b.kind === 'farm' && b.progress >= 1)).toHaveLength(2);
    expect(g2.view().resources.foodCap).toBe(26);
  });

  it('allows choosing any soldier type in step 4 (e.g. spearmen instead of swordsmen)', () => {
    const g = createTutorial('noble');
    for (let i = 0; i < 4; i++) { g.notifyTutorial('skip'); g.step(); }
    expect(g.tutorialState().stepIndex).toBe(4);
    const barracks = g.view().buildings.find((b) => b.kind === 'barracks')!;
    expect(g.train(barracks.id, 'spearman')).toBe('ok');
    expect(g.train(barracks.id, 'spearman')).toBe('ok');
    expect(g.train(barracks.id, 'spearman')).toBe('ok');
    stepMany(g, 500);
    expect(g.tutorialState().stepIndex).toBe(5);
  });

  it.each(['swordsman', 'spearman', 'archer'] as UnitKind[])(
    'always wins the scripted step 7 defense raid regardless of which soldier kind (%s) was trained',
    (kind) => {
      const g = createTutorial('brute');
      // Ohitetaan vaiheeseen 4, koulutetaan 3 valittua sotilasta, sitten edetään puolustusvaiheeseen 7
      for (let i = 0; i < 4; i++) { g.notifyTutorial('skip'); g.step(); }
      const bar = g.view().buildings.find((b) => b.kind === 'barracks')!;
      for (let i = 0; i < 3; i++) g.train(bar.id, kind as ProductKind);
      stepMany(g, 600);
      expect(g.tutorialState().stepIndex).toBe(5);
      // Ohitetaan linnoitus+sepän paja ja puolustusrakennus (luo jousitornin & muurin)
      g.notifyTutorial('skip'); g.step();
      g.notifyTutorial('skip'); g.step();
      expect(g.tutorialState().stepIndex).toBe(7);

      // Siirretään sotilaat puolustuslinjalle sillan eteen
      const soldiers = g.view().own.filter((u) => u.kind === kind);
      expect(soldiers.length).toBeGreaterThanOrEqual(3);
      g.command({ unitIds: soldiers.map((u) => u.id), kind: 'attack', points: [{ x: 32.5, y: 41.5 }], strength: 1 });
      stepMany(g, 600);

      const st = g.tutorialState();
      // Kaikki hyökkääjät on torjuttu ja kuningas on elossa
      expect(g.view().result).toBeNull();
      expect(st.checklist.find((c) => c.id === 'defend')?.done).toBe(true);
    },
  );

  it('supports deception steps: mind-controlling & forging enemy scout map and enemy messenger order', () => {
    const g = createTutorial('brute');
    // Edetään vaiheeseen 13 (tiedustelijan kartan väärentäminen)
    for (let i = 0; i < 13; i++) { g.notifyTutorial('skip'); g.step(); }
    expect(g.tutorialState().stepIndex).toBe(13);

    // Siirretään velho sillan länsipäähän ja annetaan vihollisen tiedustelijan saapua näkyviin
    const sorc = g.view().own.find((u) => u.kind === 'sorcerer')!;
    g.command({ unitIds: [sorc.id], kind: 'move', points: [{ x: 32.5, y: 41.5 }], strength: 1 });
    stepMany(g, 240);

    const enemyScout = g.view().enemies.find((e) => e.kind === 'scout');
    expect(enemyScout).toBeDefined();

    // Loitsitaan mielenhallinta vihollisen tiedustelijaan
    g.command({ unitIds: [sorc.id], kind: 'cast', spell: 'mindControl', targetId: enemyScout!.id, points: [], strength: 1 });
    stepMany(g, 140);

    const thrallScout = g.view().own.find((u) => u.thrall && u.kind === 'scout');
    expect(thrallScout).toBeDefined();
    expect(thrallScout!.thrall?.edit?.what).toBe('sketch');

    // Avataan ja väärennetään piirros, sitten vapautetaan
    const sketch = g.openSketch(thrallScout!.id);
    expect(sketch).not.toBeNull();
    const res = g.forgeSketch(thrallScout!.id, [{ type: 'terrain', tile: idx(35, 41, TUTORIAL_MAP_SIZE), value: T.WATER }]);
    expect(res).toBe('ok');
    g.release(thrallScout!.id);
    stepMany(g, 5);

    // Eteni automaattisesti vaiheeseen 14 (viestinviejän käskyn väärentäminen)!
    expect(g.tutorialState().stepIndex).toBe(14);

    // Annetaan vihollisen viestinviejän ilmestyä sillan länsipäähän
    stepMany(g, 20);
    const enemyMsg = g.view().enemies.find((e) => e.kind === 'messenger');
    expect(enemyMsg).toBeDefined();

    g.command({ unitIds: [sorc.id], kind: 'cast', spell: 'mindControl', targetId: enemyMsg!.id, points: [], strength: 1 });
    stepMany(g, 80);

    const thrallMsg = g.view().own.find((u) => u.thrall && u.kind === 'messenger');
    expect(thrallMsg).toBeDefined();
    expect(thrallMsg!.thrall?.edit?.what).toBe('order');

    const letter = g.openLetter(thrallMsg!.id);
    expect(letter).not.toBeNull();
    expect(g.forgeLetter(thrallMsg!.id, { kind: 'stop', at: null, strength: 1 })).toBe('ok');
    stepMany(g, 5);

    // Eteni automaattisesti vaiheeseen 15!
    expect(g.tutorialState().stepIndex).toBe(15);
  });

  it('triggers winter night with frozen river in the climate step and advances to final battle on ice crossing', () => {
    const g = createTutorial('brute');
    for (let i = 0; i < STEP_CLIMATE; i++) { g.notifyTutorial('skip'); g.step(); }
    stepMany(g, 55); // pehmeä iltahämäräsiirtymä (~2,5 s) yöksi
    expect(g.tutorialState().stepIndex).toBe(STEP_CLIMATE);

    const v = g.view();
    expect(v.climate?.season).toBe('winter');
    expect(v.climate?.isNight).toBe(true);
    expect(v.climate?.nightFactor).toBeGreaterThan(0.9);
    // Pohjoinen joki on jäätynyt (x=35, y=21)
    expect(v.chart.terrain[idx(35, 21, TUTORIAL_MAP_SIZE)]).toBe(T.ICE);

    // Jatka-nappi (continue) vie lopputaisteluun (viimeinen vaihe)
    g.notifyTutorial('continue');
    stepMany(g, 5);
    expect(g.tutorialState().stepIndex).toBe(STEP_FINALE);
    expect(g.view().climate?.season).toBe('summer');
  });

  it('waits until crossing units leave the ice before advancing to summer, so units never drown', () => {
    const g = createTutorial('brute');
    for (let i = 0; i < STEP_CLIMATE; i++) { g.notifyTutorial('skip'); g.step(); }
    stepMany(g, 5);
    expect(g.tutorialState().stepIndex).toBe(STEP_CLIMATE);

    // Käytetään komentajaa (aina live-näkymässä) ja käsketään se jään yli itärannalle
    const mini = g.view().own.find((u) => u.kind === 'minicommander')!;
    expect(mini).toBeDefined();
    g.command({
      unitIds: [mini.id],
      kind: 'move',
      points: [{ x: 31.5, y: 21.5 }],
      then: [{ kind: 'move', points: [{ x: 40.5, y: 21.5 }], strength: 1 }],
      strength: 1,
    });

    let sawOnIce = false;
    for (let t = 0; t < 800 && g.tutorialState().stepIndex === STEP_CLIMATE; t++) {
      g.step();
      const m = g.view().own.find((u) => u.id === mini.id);
      if (m && m.x >= 34 && m.x < 38 && m.y >= 18 && m.y <= 25) {
        sawOnIce = true;
        // Jäällä ollessa ei saa siirtyä vielä lopputaisteluun eikä kesä saa sulattaa jäätä alta
        expect(g.tutorialState().stepIndex).toBe(STEP_CLIMATE);
        expect(g.view().climate?.season).toBe('winter');
        expect(g.tutorialState().checklist.find((c) => c.id === 'ice')?.done).toBe(true);
        expect(g.tutorialState().checklist.find((c) => c.id === 'shore')?.done).toBe(false);
      }
    }

    expect(sawOnIce).toBe(true);
    expect(g.tutorialState().stepIndex).toBe(STEP_FINALE);
    stepMany(g, 5);
    expect(g.view().climate?.season).toBe('summer');
    // Komentaja selvisi elossa itärannalle eikä hukkunut!
    const survivor = g.view().own.find((u) => u.id === mini.id);
    expect(survivor).toBeDefined();
    expect(survivor!.x).toBeGreaterThanOrEqual(38);
  });

  it('rescues a unit standing on ice if the player clicks Continue during the climate step', () => {
    const g = createTutorial('brute');
    for (let i = 0; i < STEP_CLIMATE; i++) { g.notifyTutorial('skip'); g.step(); }
    stepMany(g, 5);

    const mini = g.view().own.find((u) => u.kind === 'minicommander')!;
    // Lähetetään komentaja keskelle jäätä ja pysäytetään siihen
    g.command({
      unitIds: [mini.id],
      kind: 'move',
      points: [{ x: 31.5, y: 21.5 }],
      then: [{ kind: 'move', points: [{ x: 35.5, y: 21.5 }], strength: 1 }],
      strength: 1,
    });
    let reachedIce = false;
    for (let t = 0; t < 800; t++) {
      g.step();
      const m = g.view().own.find((u) => u.id === mini.id);
      if (m && m.x >= 34.5 && m.x <= 36.5 && m.y >= 20.5 && m.y <= 22.5) { reachedIce = true; break; }
    }
    expect(reachedIce).toBe(true);
    expect(g.tutorialState().stepIndex).toBe(STEP_CLIMATE);

    // Painetaan Jatka-nappia joukon seistessä jäällä -> joukko pelastetaan rannalle eikä huku
    g.notifyTutorial('continue');
    stepMany(g, 10);
    expect(g.tutorialState().stepIndex).toBe(STEP_FINALE);
    expect(g.view().climate?.season).toBe('summer');
    const survivor = g.view().own.find((u) => u.id === mini.id);
    expect(survivor).toBeDefined();
  });

  it('teaches the Brute specials: Giant, then Lumber mill + Air complex + Flying wagon', () => {
    const g = createTutorial('brute');
    for (let i = 0; i < STEP_FACTION_UNIT; i++) { g.notifyTutorial('skip'); g.step(); }
    expect(g.tutorialState().stepIndex).toBe(STEP_FACTION_UNIT);
    expect(g.tutorialState().stepId).toBe('faction_giant');
    const bar = g.view().buildings.find((b) => b.kind === 'barracks')!;
    expect(g.train(bar.id, 'spy')).not.toBe('ok');
    expect(g.train(bar.id, 'giant')).toBe('ok');
    stepMany(g, 700);
    expect(g.tutorialState().stepIndex).toBe(STEP_FACTION_MACHINE);
    expect(g.tutorialState().stepId).toBe('faction_flying_wagon');

    const ws = g.view().buildings.find((b) => b.kind === 'workshop')!;
    // Lentävä vaunu ei enää tule työpajasta.
    expect(g.train(ws.id, 'flyingWagon')).toBe('notPossible');
    expect(g.tutorialState().permissions.buildings).toContain('airComplex');
    if (!g.view().buildings.some((b) => b.kind === 'lumberMill' && b.progress >= 1)) {
      const worker = g.view().own.find((u) => u.kind === 'worker')!;
      g.command({ unitIds: [worker.id], kind: 'build', building: 'lumberMill', points: [{ x: 18, y: 30 }], strength: 1 });
      stepMany(g, 900);
      expect(g.view().buildings.some((b) => b.kind === 'lumberMill' && b.progress >= 1)).toBe(true);
    }
    expect(g.tutorialState().checklist.find((c) => c.id === 'air')?.done).toBe(false);
    const builders = g.view().own.filter((u) => u.kind === 'worker').slice(0, 3).map((u) => u.id);
    const near = [] as { x: number; y: number }[];
    for (let r = 0; r <= 12 && near.length === 0; r++) {
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        const p = { x: 24 + dx, y: 36 + dy };
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && g.canPlace('airComplex', p) === 'ok') near.push(p);
      }
    }
    const spot = near[0]!;
    expect(spot).toBeDefined();
    g.command({ unitIds: builders, kind: 'build', building: 'airComplex', points: [spot], strength: 1 });
    stepMany(g, 1500);
    const air = g.view().buildings.find((b) => b.kind === 'airComplex' && b.progress >= 1)!;
    expect(air).toBeDefined();
    expect(g.train(air.id, 'mole')).not.toBe('ok');
    expect(g.train(air.id, 'flyingWagon')).toBe('ok');
    stepMany(g, 1700);
    expect(g.view().own.some((u) => u.kind === 'flyingWagon')).toBe(true);
    expect(g.tutorialState().stepIndex).toBe(STEP_CLIMATE);
  });

  it('teaches the Noble specials: Spy across the bridge, then Lumber mill + M.O.L.E with burrow', () => {
    const g = createTutorial('noble');
    for (let i = 0; i < STEP_FACTION_UNIT; i++) { g.notifyTutorial('skip'); g.step(); }
    expect(g.tutorialState().stepId).toBe('faction_spy');
    const bar = g.view().buildings.find((b) => b.kind === 'barracks')!;
    expect(g.train(bar.id, 'giant')).not.toBe('ok');
    expect(g.train(bar.id, 'spy')).toBe('ok');
    stepMany(g, 400);
    const spy = g.view().own.find((u) => u.kind === 'spy')!;
    expect(spy).toBeDefined();
    expect(g.tutorialState().stepIndex).toBe(STEP_FACTION_UNIT);
    g.command({ unitIds: [spy.id], kind: 'move', points: [{ x: 41.5, y: 41.5 }], strength: 1 });
    stepMany(g, 900);
    expect(g.tutorialState().stepIndex).toBe(STEP_FACTION_MACHINE);
    expect(g.tutorialState().stepId).toBe('faction_mole');

    // Skip luo sahan ja M.O.L.E:n tarvittaessa; tässä koulutetaan itse ja kaivaudutaan
    if (!g.view().buildings.some((b) => b.kind === 'lumberMill' && b.progress >= 1)) {
      const worker = g.view().own.find((u) => u.kind === 'worker')!;
      g.command({ unitIds: [worker.id], kind: 'build', building: 'lumberMill', points: [{ x: 18, y: 30 }], strength: 1 });
      stepMany(g, 900);
    }
    const ws = g.view().buildings.find((b) => b.kind === 'workshop')!;
    expect(g.train(ws.id, 'mole')).toBe('ok');
    stepMany(g, 900);
    const mole = g.view().own.find((u) => u.kind === 'mole')!;
    expect(mole).toBeDefined();
    expect(g.tutorialState().stepIndex).toBe(STEP_FACTION_MACHINE);
    expect(g.tutorialState().checklist.find((c) => c.id === 'burrow')?.done).toBe(false);
    g.command({ unitIds: [mole.id], kind: 'none', burrow: true, points: [], strength: 1 });
    stepMany(g, 60);
    expect(g.tutorialState().stepIndex).toBe(STEP_CLIMATE);
  });

  it('skipping the faction steps provides the special units for the finale', () => {
    for (const [f, kinds] of [['brute', ['giant', 'flyingWagon']], ['noble', ['spy', 'mole']]] as const) {
      const g = createTutorial(f);
      for (let i = 0; i < STEP_FINALE; i++) { g.notifyTutorial('skip'); g.step(); }
      expect(g.tutorialState().stepIndex).toBe(STEP_FINALE);
      for (const k of kinds) expect(g.view().own.some((u) => u.kind === k)).toBe(true);
      expect(g.tutorialState().permissions.products).toEqual(expect.arrayContaining([...kinds]));
    }
  });
});
