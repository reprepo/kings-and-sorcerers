import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { NO_UPGRADES, DECOY_MAX, FIREBALL, SPELLS } from '../src/sim/data';
import { TPS } from '../src/sim/types';
import type { BuildingView, OwnView, ThrallView, UnitKind } from '../src/sim/types';
import { isDamaged, isDamagedMachine, machineRepairCost, productProblem, repairCost } from '../src/ui/economy';
import { GOAL_COUNT, goalIndex, goalText } from '../src/ui/goals';
import { allSoldiers, buildCommand, idleUnits, isCommandable, pickBox, recipients, summarize } from '../src/ui/logic';
import { castGuide, castLines, cloakLeft, closeCause, closeReason, commonLooks, decoyLooks, interruptText, manaNow, pickCaster, secondsLeft, spellCost, spellFail, spellPrice, thrallHelp, type SpellTarget } from '../src/ui/magic';
import { judgeCast, judgeRepair, reservedMana, type RepairMachineTarget } from '../src/ui/picking';
import { buildSpecs, stepLabel, type Step } from '../src/ui/queue';

let id = 0;
const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false, returnHome: false, repeat: false, job: null, carrying: null, followId: null,
  queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: kind === 'sorcerer' ? 50 : null, hidden: null, looks: null, thrall: null, ...o,
});
const held = (edit: ThrallView['edit'] = null, until = 200): ThrallView => ({ until, total: 1200, edit });
const foe = (kind: UnitKind, o: Partial<SpellTarget> = {}): SpellTarget => ({ id: 900, kind, at: { x: 12, y: 10 }, side: 'foe', ...o });
const rich = { gold: 999, wood: 999, foodUsed: 0, foodCap: 99 };

describe('loitsun kohde', () => {
  it('mind control ei tehoa kuninkaaseen, minikomentajaan, tunnistettuun valejoukkoon, lentävään eikä omiin', () => {
    for (const k of ['commander', 'minicommander', 'decoy', 'flyingWagon'] as const) expect(spellFail('mindControl', foe(k))).toMatch(/ei voi ottaa hallintaan/);
    expect(spellFail('mindControl', foe('swordsman'))).toBeNull();
    expect(spellFail('mindControl', foe('mole', { burrowed: true }))).toMatch(/Maan alla/);
    expect(spellFail('mindControl', foe('archer', { side: 'own' }))).toMatch(/oma joukkosi/);
    expect(spellFail('mindControl', foe('archer', { side: 'own', thrall: true }))).toMatch(/jo hallinnassasi/);
  });
  it('näkymättömyys on omille, myös kuninkaalle, mutta ei maan alla olevalle', () => {
    expect(spellFail('cloak', foe('archer'))).toMatch(/vihollisen/);
    expect(spellFail('cloak', foe('commander', { side: 'own' }))).toBeNull();
    expect(spellFail('cloak', foe('mole', { side: 'own', burrowed: true }))).toMatch(/Maan alla/);
    expect(spellFail('cloak', foe('archer', { side: 'ally' }))).toMatch(/liittolaisen/);
  });
  it('parannus kelpaa omille ja liittolaisen eläville joukoille, ei koneille, valejoukoille eikä maan alla oleville', () => {
    expect(spellFail('heal', foe('archer', { side: 'own', hp: 10, maxHp: 50 }))).toBeNull();
    expect(spellFail('heal', foe('sorcerer', { side: 'own' }))).toBeNull(); // velho voi parantaa itseään
    expect(spellFail('heal', foe('swordsman', { side: 'own', thrall: true, hp: 1, maxHp: 50 }))).toBeNull();
    expect(spellFail('heal', foe('giant', { side: 'ally', hp: 10, maxHp: 300 }))).toBeNull();
    expect(spellFail('heal', foe('archer'))).toMatch(/vihollisen/);
    expect(spellFail('heal', foe('catapult', { side: 'own' }))).toMatch(/eläviä/);
    expect(spellFail('heal', foe('flyingWagon', { side: 'ally' }))).toMatch(/eläviä/);
    expect(spellFail('heal', foe('decoy', { side: 'own' }))).toMatch(/eläviä/);
    expect(spellFail('heal', foe('spy', { side: 'own', burrowed: true }))).toMatch(/Maan alla/);
    expect(spellFail('heal', foe('archer', { side: 'own', hp: 50, maxHp: 50 }))).toMatch(/täynnä/);
  });
  it('mielenhallinta ei kelpaa liittolaiseen', () => {
    expect(spellFail('mindControl', foe('archer', { side: 'ally' }))).toMatch(/liittolaisen/);
  });
  it('scout ja lähetti ovat halpoja, vakooja ei', () => {
    expect([spellCost('mindControl', 'scout').mana, spellCost('mindControl', 'messenger').mana, spellCost('mindControl', 'spy').mana]).toEqual([25, 25, 75]);
    expect(spellCost('mindControl', 'scout').seconds).toBe(SPELLS.mindControl.cheapSeconds);
    expect([spellPrice('mindControl'), spellPrice('cloak'), spellPrice('heal')]).toEqual(['25/75', '50', '30']);
  });
});

describe('loitsun tekijä', () => {
  const near = unit('sorcerer', { x: 11, mana: 20 }), far = unit('sorcerer', { x: 30, mana: 80 }), mid = unit('sorcerer', { x: 20, mana: 90 });
  it('on lähin, jolla on tarpeeksi manaa', () => {
    expect(pickCaster([near, far, mid], { x: 10, y: 10 }, 15, 0)?.unit).toBe(near);
    expect(pickCaster([near, far, mid], { x: 10, y: 10 }, 75, 0)).toMatchObject({ unit: mid, enough: true });
    expect(pickCaster([near, far, mid], { x: 10, y: 10 }, 75, 0, new Map([[mid.id, 50]]))?.unit).toBe(far);
    expect(pickCaster([near], { x: 10, y: 10 }, 75, 0)).toMatchObject({ mana: 20, enough: false });
    expect(pickCaster([unit('swordsman')], { x: 10, y: 10 }, 15, 0)).toBeNull();
  });
  it('kaukaisen mana arvioidaan siitä, milloin se viimeksi tiedettiin', () => {
    const u = unit('sorcerer', { live: false, mana: 10, seenAt: 0 });
    expect(manaNow(u, 20 * TPS)).toBe(20);
    expect(manaNow(u, 9999 * TPS)).toBe(100);
    expect(manaNow({ ...u, live: true }, 20 * TPS)).toBe(10);
  });
  it('tungoksessa loitsu osuu lähimpään, johon se tehoaa', () => {
    const v = judgeCast('mindControl', [foe('commander', { id: 1 }), foe('scout', { id: 2 })], [far], 0, { x: 0, y: 0 });
    expect(v.intent).toMatchObject({ type: 'cast', targetId: 2, casterId: far.id, mana: 25 });
    expect(v.aim).toMatchObject({ ok: true, range: SPELLS.mindControl.range });
    expect(v.lines.map((l) => l.text).join()).toMatch(/kävelee/);
  });
  it('kelvoton kohde ja vähäinen mana kerrotaan, eikä käskyä synny', () => {
    const bad = judgeCast('mindControl', [foe('commander')], [far], 0, { x: 0, y: 0 }), poor = judgeCast('mindControl', [foe('archer')], [near], 0, { x: 0, y: 0 });
    expect([bad.intent, poor.intent, bad.aim!.ok]).toEqual([null, null, false]);
    expect(poor.lines).toContainEqual({ text: 'Mana ei riitä: tarvitaan 75, nyt 20', bad: true });
    expect(judgeCast('cloak', [], [near], 0, { x: 0, y: 0 }).lines).toEqual([{ text: 'Osoita omaa joukkoa', bad: false }]);
    expect(castLines('cloak', foe('archer', { side: 'own' }), null)[0]!.text).toBe('Jousimies: 50 manaa, kestää 20 s');
    expect(castLines('heal', foe('archer', { side: 'ally' }), null)[0]!.text).toBe('Jousimies: 30 manaa, +90 kestopistettä');
  });
  it('parannus osuu tungoksessa lähimpään liittolaiseen, johon se tehoaa', () => {
    const ready = unit('sorcerer', { mana: 60 });
    const v = judgeCast('heal', [foe('archer', { id: 1 }), foe('catapult', { id: 2, side: 'own' }), foe('swordsman', { id: 3, side: 'ally', hp: 5, maxHp: 60 })], [ready], 0, { x: 0, y: 0 });
    expect(v.intent).toMatchObject({ type: 'cast', spell: 'heal', targetId: 3, casterId: ready.id, mana: 30 });
    expect(v.aim).toMatchObject({ ok: true, range: SPELLS.heal.range });
  });
});

describe('loitsu käskynä', () => {
  const a = unit('sorcerer'), b = unit('sorcerer'), sword = unit('swordsman');
  const cast = (casterId: number, targetId: number): Step => ({ intent: { type: 'cast', spell: 'cloak', casterId, targetId, mana: 50, at: { x: 3, y: 4 } } });
  it('lähtee vain loitsun tekijälle ilman pisteitä', () => {
    expect(buildSpecs([a, b, sword], [cast(b.id, 7)], false)).toEqual([{ unitIds: [b.id], kind: 'cast', points: [], spell: 'cloak', targetId: 7 }]);
  });
  it('jonossa kukin sorcerer saa omat loitsunsa, ja mana varataan', () => {
    const steps = [cast(a.id, 7), cast(b.id, 8), cast(a.id, 9)];
    expect(buildSpecs([a, b, sword], steps, true)).toEqual([
      { unitIds: [a.id], kind: 'cast', points: [], spell: 'cloak', targetId: 7, then: [{ kind: 'cast', points: [], spell: 'cloak', targetId: 9 }], append: true },
      { unitIds: [b.id], kind: 'cast', points: [], spell: 'cloak', targetId: 8, append: true },
    ]);
    expect(reservedMana(steps)).toEqual(new Map([[a.id, 100], [b.id, 50]]));
    expect(stepLabel(steps[0]!.intent)).toBe('Näkymättömyys');
  });
  it('tulipallo kohdistuu mihin tahansa pisteeseen, näyttää räjähdyssäteen ja lähettää kohdepisteen', () => {
    const low = unit('sorcerer', { x: 10, y: 10, mana: 20 }), ready = unit('sorcerer', { x: 10, y: 10, mana: 50 });
    expect(spellPrice('fireball')).toBe('40');
    expect(castGuide('fireball')).toMatch(/omiin/);
    const v = judgeCast('fireball', [], [ready], 0, { x: 15, y: 10 });
    expect(v.intent).toEqual({ type: 'cast', spell: 'fireball', casterId: ready.id, mana: 40, at: { x: 15, y: 10 } });
    expect(v.aim).toEqual({ from: { x: 10, y: 10 }, range: SPELLS.fireball.range, target: { x: 15, y: 10 }, ok: true, splash: FIREBALL.splash });
    expect(v.lines).toEqual([{ text: 'Tulipallo: 40 manaa', bad: false }]);
    expect(buildSpecs([ready, sword], [{ intent: v.intent! }], false)).toEqual([
      { unitIds: [ready.id], kind: 'cast', points: [{ x: 15, y: 10 }], spell: 'fireball' },
    ]);
    expect(stepLabel(v.intent!)).toBe('Tulipallo');

    const farV = judgeCast('fireball', [], [ready], 0, { x: 25, y: 10 });
    expect(farV.lines.map((l) => l.text)).toContain('Velho kävelee ensin lähemmäs');

    const poorV = judgeCast('fireball', [], [low], 0, { x: 12, y: 10 });
    expect([poorV.intent, poorV.aim!.ok]).toEqual([null, false]);
    expect(poorV.lines).toContainEqual({ text: 'Mana ei riitä: tarvitaan 40, nyt 20', bad: true });

    // Jonossa toinen tulipallo siirtyy toiselle sorcererille, kun ensimmäisen mana varataan
    const ready2 = unit('sorcerer', { x: 12, y: 10, mana: 50 });
    const first: Step = { intent: v.intent! };
    const second = judgeCast('fireball', [], [ready, ready2], 0, { x: 15, y: 10 }, [first]);
    expect(second.intent).toMatchObject({ casterId: ready2.id, mana: 40 });
  });
});

describe('hallitut', () => {
  const scout = unit('scout', { thrall: held() }), mess = unit('messenger', { thrall: held() }), sword = unit('swordsman', { thrall: held() });
  it('voi käskeä hallittua ja vapaata viestinviejää, mutta ei matkalla olevaa omaa viestinviejää', () => {
    expect([isCommandable(mess), isCommandable(unit('messenger')), isCommandable(unit('messenger', { busy: true }))]).toEqual([true, true, false]);
    expect(buildSpecs([mess], [{ intent: { type: 'move', at: { x: 5, y: 5 } } }], false)[0]?.unitIds).toEqual([mess.id]);
  });
  it('eivät sekoitu omien valintoihin eivätkä laskureihin', () => {
    const mine = unit('swordsman');
    expect(allSoldiers([sword, mine])).toEqual([mine.id]);
    expect(idleUnits([scout], 'scout')).toEqual([]);
    const s = summarize([sword, mine, mess]);
    expect(s.kinds).toEqual([{ kind: 'swordsman', units: [mine] }]);
    expect([s.total, s.thralls.length]).toEqual([3, 2]);
    const at = (i: number, kind: UnitKind, thrall = false) => ({ id: i, kind, sx: 5, sy: 5, thrall }), box = { x0: 0, y0: 0, x1: 9, y1: 9 };
    expect(pickBox([at(1, 'swordsman'), at(2, 'scout', true)], box)).toEqual([1]);
    expect(pickBox([at(2, 'scout', true), at(3, 'messenger', true)], box)).toEqual([2, 3]);
    expect(goalIndex({ own: ['a', 'b', 'c'].map(() => unit('worker', { thrall: held() })), buildings: [], resources: rich }, 1)).toBe(1);
  });
  it('ohje kertoo, kenen luo yksikkö viedään, tai ettei käskyä voi enää muuttaa', () => {
    expect(thrallHelp(scout, [scout])).toMatch(/velhon lähelle/);
    expect(thrallHelp(mess, [mess, unit('commander')])).toMatch(/velhon lähelle/);
    expect(thrallHelp(mess, [mess, unit('sorcerer')])).toMatch(/palaamassa/);
    expect(thrallHelp(unit('spy', { thrall: held({ what: 'sketch' }) }), [])).toMatch(/ei maksa lisää manaa\.$/);
    expect(thrallHelp(unit('scout', { thrall: { ...held({ what: 'sketch' }), limit: { x: 5, y: 5 } } }), [])).toMatch(/50 ruudun.*70 ruudun/);
    expect(thrallHelp(unit('messenger', { thrall: held({ what: 'order' }) }), [])).toMatch(/15 manaa/);
    expect(thrallHelp(sword, [])).toMatch(/tottelee/);
  });
  it('muokkaustila kertoo, miksi se sulkeutuu', () => {
    const edit = { what: 'sketch' } as const, was = held(edit, 100);
    expect(closeReason('scout', was, { ...scout, thrall: was }, 50)).toBeNull();
    expect(closeReason('scout', was, undefined, 100)).toMatch(/Hallinta päättyi/);
    expect(closeReason('scout', was, undefined, 50)).toMatch(/ei ole enää hallinnassasi/);
    expect(closeReason('scout', was, { ...scout, thrall: held(null, 100) }, 50)).toMatch(/Velho ei ole enää tarpeeksi lähellä/);
    expect([secondsLeft(100, 61), secondsLeft(100, 200)]).toEqual([2, 0]);
  });
  it('keskeytynyt väärennös kertoo syyn ja sen, menikö se läpi', () => {
    const was = held({ what: 'order' }, 100);
    expect([closeCause(was, { ...scout, thrall: was }, 50), closeCause(was, undefined, 99), closeCause(was, undefined, 50), closeCause(was, { ...scout, thrall: held(null, 100) }, 50)]).toEqual([null, 'time', 'gone', 'far']);
    expect(interruptText('time', 'messenger', 'ok')).toBe('Aika loppui. Väärennös meni läpi sellaisenaan.');
    expect(interruptText('gone', 'scout', 'ok')).toBe('Loitsija kuoli. Väärennös meni läpi sellaisenaan.');
    expect(interruptText('far', 'messenger', 'ok')).toBe('Velho jäi liian kauas. Väärennös meni läpi sellaisenaan. Paina Vapauta, niin viestinviejä vie sen perille.');
    expect(interruptText('gone', 'scout', 'late')).toBe('Tiedustelija ei ole enää hallinnassasi. Väärennös ei mennyt läpi.');
    expect(interruptText('time', 'scout', { bad: 'mana ei riitä' })).toBe('Aika loppui. Väärennös ei mennyt läpi: mana ei riitä.');
  });
});

describe('valejoukot', () => {
  it('näyttävät vain oman factionin taistelujoukoilta', () => {
    expect(decoyLooks('brute')).toEqual(['swordsman', 'shieldBearer', 'spearman', 'archer', 'cavalry', 'centaur', 'catapult', 'giant', 'flyingWagon', 'fighter', 'bomber']);
    expect(decoyLooks('noble')).toEqual(['swordsman', 'shieldBearer', 'spearman', 'archer', 'cavalry', 'centaur', 'catapult', 'griffinRider', 'fighter', 'bomber', 'mole']);
  });
  it('ulkoasu vaihtuu vain yhteydessä olevilta', () => {
    const near = unit('decoy', { looks: 'archer' }), far = unit('decoy', { live: false, looks: 'cavalry' });
    expect(buildCommand([near, far, unit('archer')], { type: 'looks', looks: 'giant' })).toEqual({ unitIds: [near.id], kind: 'none', points: [], looks: 'giant' });
    expect(buildCommand([far], { type: 'looks', looks: 'giant' })).toBeNull();
    expect([commonLooks([near]), commonLooks([near, far])]).toEqual(['archer', null]);
  });
  it('raja kerrotaan lukuna', () => {
    const shop: BuildingView = { id: 1, kind: 'workshop', x: 0, y: 0, size: 3, hp: 1, maxHp: 1, progress: 1, builders: 0, queue: [] };
    expect(productProblem({ resources: rich, buildings: [shop], upgrades: { ...NO_UPGRADES }, faction: 'brute' }, shop, 'decoy', 'limit')?.text).toBe(`Valejoukkoja voi olla enintään ${DECOY_MAX}`);
  });
});

describe('korjaaminen', () => {
  const house = (o: Partial<BuildingView> = {}): BuildingView => ({ id: 4, kind: 'barracks', x: 2, y: 2, size: 3, hp: 400, maxHp: 800, progress: 1, builders: 0, queue: [], ...o });
  it('hinta on osuus rakentamisesta vaurion mukaan', () => {
    expect(repairCost(house())).toEqual({ gold: 23, wood: 15 });
    expect(repairCost(house({ hp: 800 }))).toEqual({ gold: 0, wood: 0 });
    expect(repairCost(house({ kind: 'cannonTower', hp: 0, maxHp: 750 }))).toEqual({ gold: 75, wood: 60 });
    expect(repairCost(house({ kind: 'fortress', hp: 0, maxHp: 2250 }))).toEqual({ gold: 300, wood: 150 });
    expect(repairCost(house({ kind: 'castle', hp: 0, maxHp: 3000 }))).toEqual({ gold: 570, wood: 300 });
  });
  it('vain valmis ja vaurioitunut kelpaa', () => {
    expect([isDamaged(house()), isDamaged(house({ progress: 0.5 })), isDamaged(house({ hp: 800 }))]).toEqual([true, false, false]);
    expect(judgeRepair(house(), rich).intent).toEqual({ type: 'repair', buildingId: 4, at: { x: 3.5, y: 3.5 } });
    expect(judgeRepair(house({ hp: 800 }), rich)).toMatchObject({ intent: null, lines: [{ text: 'Tämä rakennus on ehjä', bad: true }] });
    expect(judgeRepair(house({ progress: 0.5 }), rich).intent).toBeNull();
    expect(judgeRepair(house(), { ...rich, gold: 3 }).lines[1]).toEqual({ text: 'Puuttuu 20 kultaa', bad: true });
  });
  it('korjaavat työläiset ja kuningas, mutta eivät hallitut työläiset', () => {
    const w = unit('worker'), tw = unit('worker', { thrall: held() }), k = unit('commander'), s = unit('swordsman');
    const step: Step = { intent: { type: 'repair', buildingId: 4, at: { x: 3, y: 3 } } };
    expect(buildSpecs([w, tw, k, s], [step], false)).toEqual([{ unitIds: [w.id, k.id], kind: 'repair', points: [], buildingId: 4 }]);
    expect(recipients([tw], 'gather')).toEqual([]);
    expect(recipients([tw], 'build', 'farm')).toEqual([]);
    expect(recipients([tw], 'assist')).toEqual([]);
    expect(recipients([tw], 'repair')).toEqual([]);
  });
  it('isDamagedMachine ja machineRepairCost tunnistavat koneet ja laskevat hinnan oikein', () => {
    expect(isDamagedMachine(unit('catapult', { hp: 50, maxHp: 130 }))).toBe(true);
    expect(isDamagedMachine(unit('flyingWagon', { hp: 300, maxHp: 600 }))).toBe(true);
    expect(isDamagedMachine(unit('mole', { hp: 200, maxHp: 420 }))).toBe(true);
    expect(isDamagedMachine(unit('catapult', { hp: 130, maxHp: 130 }))).toBe(false);
    expect(isDamagedMachine(unit('catapult', { hp: 0, maxHp: 130 }))).toBe(false);
    expect(isDamagedMachine(unit('mole', { hp: 200, maxHp: 420, burrowed: true }))).toBe(false);
    expect(isDamagedMachine(unit('catapult', { hp: 50, maxHp: 130, thrall: held() }))).toBe(false);
    for (const k of ['swordsman', 'worker', 'commander', 'giant'] as const) {
      expect(isDamagedMachine(unit(k, { hp: 10, maxHp: 100 }))).toBe(false);
    }

    expect(machineRepairCost({ kind: 'catapult', hp: 65, maxHp: 130 }, 'brute')).toEqual({ gold: 23, wood: 20 });
    expect(machineRepairCost({ kind: 'catapult', hp: 0, maxHp: 130 }, 'brute')).toEqual({ gold: 45, wood: 39 });
    expect(machineRepairCost({ kind: 'catapult', hp: 130, maxHp: 130 }, 'brute')).toEqual({ gold: 0, wood: 0 });
    expect(machineRepairCost({ kind: 'catapult', hp: 65, maxHp: 130 }, 'noble')).toEqual({ gold: 21, wood: 18 });
    expect(machineRepairCost({ kind: 'catapult', hp: 0, maxHp: 130 }, 'noble')).toEqual({ gold: 41, wood: 36 });
    expect(machineRepairCost({ kind: 'flyingWagon', hp: 300, maxHp: 600 }, 'brute')).toEqual({ gold: 53, wood: 38 });
    expect(machineRepairCost({ kind: 'mole', hp: 210, maxHp: 420 }, 'noble')).toEqual({ gold: 39, wood: 24 });
    expect(machineRepairCost({ kind: 'swordsman', hp: 50, maxHp: 120 }, 'brute')).toEqual({ gold: 0, wood: 0 });
  });
  it('judgeRepair käsittelee omat ja liittolaisen koneet, ehjät ja maan alla olevan M.O.L.E:n', () => {
    const machine = (o: Partial<RepairMachineTarget> = {}): RepairMachineTarget => ({
      id: 77, kind: 'catapult', x: 12, y: 14, hp: 65, maxHp: 130, burrowed: false, faction: 'brute', ...o,
    });
    const ownOk = judgeRepair(machine(), rich);
    expect(ownOk.intent).toEqual({ type: 'repair', targetId: 77, at: { x: 12, y: 14 } });
    expect(ownOk.lines).toEqual([{ text: 'Korjaa katapultti: noin 23 kultaa ja 20 puuta', bad: false }]);

    const ownShort = judgeRepair(machine(), { ...rich, gold: 10 });
    expect(ownShort.intent).toEqual({ type: 'repair', targetId: 77, at: { x: 12, y: 14 } });
    expect(ownShort.lines[1]).toEqual({ text: 'Puuttuu 13 kultaa', bad: true });

    const allyOk = judgeRepair(machine({ id: 88, kind: 'mole', x: 20, y: 15, hp: 210, maxHp: 420, faction: 'noble', ally: true }), rich);
    expect(allyOk.intent).toEqual({ type: 'repair', targetId: 88, at: { x: 20, y: 15 } });
    expect(allyOk.lines).toEqual([{ text: 'Korjaa liittolaisen M.O.L.E: noin 39 kultaa ja 24 puuta', bad: false }]);

    const allyShort = judgeRepair(machine({ id: 88, kind: 'mole', x: 20, y: 15, hp: 210, maxHp: 420, faction: 'noble', ally: true }), { ...rich, wood: 4 });
    expect(allyShort.lines[1]).toEqual({ text: 'Puuttuu 20 puuta', bad: true });

    expect(judgeRepair(machine({ hp: 130 }), rich)).toMatchObject({ intent: null, lines: [{ text: 'Tämä kone on ehjä', bad: true }] });
    expect(judgeRepair(machine({ kind: 'mole', hp: 200, maxHp: 420, burrowed: true }), rich)).toMatchObject({
      intent: null,
      lines: [{ text: 'Maan alla olevaa M.O.L.E:a ei voi korjata', bad: true }],
    });
  });
  it('toQueueStep tuottaa koneen korjaukselle targetId-vaiheen ilman pisteitä', () => {
    const w = unit('worker'), tw = unit('worker', { thrall: held() }), k = unit('commander'), s = unit('swordsman');
    const bStep: Step = { intent: { type: 'repair', buildingId: 4, at: { x: 3, y: 3 } } };
    const mStep: Step = { intent: { type: 'repair', targetId: 77, at: { x: 12, y: 14 } } };
    expect(buildSpecs([w, tw, k, s], [mStep], false)).toEqual([
      { unitIds: [w.id, k.id], kind: 'repair', points: [], targetId: 77 },
    ]);
    expect(buildSpecs([w, k], [bStep, mStep], false)).toEqual([
      { unitIds: [w.id, k.id], kind: 'repair', points: [], buildingId: 4, then: [{ kind: 'repair', points: [], targetId: 77 }] },
    ]);
    expect(stepLabel(mStep.intent)).toBe('Korjaa');
  });
});

describe('tavoite sorcererista', () => {
  it('on vapaaehtoinen ja neuvoo seuraavan askeleen', () => {
    const info = { own: [unit('commander')], buildings: [] as BuildingView[], resources: rich };
    expect(goalText(info, 5)).toMatchObject({ optional: true, how: expect.stringMatching(/ensin sepän paja/) });
    expect(goalIndex({ ...info, own: [unit('sorcerer')] }, 5)).toBe(GOAL_COUNT - 1);
  });
});

describe('näkymättömyyden jäljellä oleva aika', () => {
  it('kertoo lyhimmän ajan sekunteina ja osuuden koko kestosta', () => {
    const full = SPELLS.cloak.seconds * TPS;
    expect(cloakLeft([{ hiddenUntil: 100 + full }], 100)).toEqual({ seconds: SPELLS.cloak.seconds, part: 1 });
    expect(cloakLeft([{ hiddenUntil: 100 + full }, {}, { hiddenUntil: 100 + full / 4 }], 100)).toEqual({ seconds: SPELLS.cloak.seconds / 4, part: 0.25 });
    expect(cloakLeft([{ hiddenUntil: 101 }], 100)!.seconds).toBe(1); // ylöspäin: nolla vasta lopussa
  });
  it('puuttuu, kun loppuaikaa ei ole (yö) tai se meni jo', () => {
    expect(cloakLeft([{}], 100)).toBeNull();
    expect(cloakLeft([{ hiddenUntil: 100 }], 100)).toBeNull();
  });
});
