import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import type { CommandSpec, OwnView, UnitKind } from '../src/sim/types';
import { returnsLoad, type StepIntent } from '../src/ui/logic';
import { buildSpecs, carriersLast, clickMates, gateFirstSteps, isEndless, knownQueue, overlapsQueued, plannedAt, plannedBeside, uncollect, pathFrom, queuedBuildGhosts, stepLabel, stepPlace, unreserved, type Step } from '../src/ui/queue';

let id = 0;
const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false, returnHome: false, repeat: false,
  job: null, carrying: null, followId: null, queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: null, hidden: null, looks: null, thrall: null, ...o,
});
const sword = unit('swordsman'), far = unit('archer', { live: false }), scout = unit('scout'), boss = unit('commander'), worker = unit('worker'), mess = unit('messenger'), busyMess = unit('messenger', { busy: true });
const p = { x: 5.5, y: 6.5 }, q = { x: 20.5, y: 21.5 };
const step = (intent: StepIntent, othersMove = false): Step => ({ intent, othersMove });
const one = (units: OwnView[], intent: StepIntent) => buildSpecs(units, [step(intent)], false);

describe('kuorman palautus', () => {
  const gold = unit('worker', { carrying: 'gold' }), wood = unit('worker', { carrying: 'wood' });
  it('hakunappi palauttaa kuorman vain, kun kaikki valitut työläiset kantavat ja joku juuri tätä', () => {
    expect([returnsLoad([gold], 'gold'), returnsLoad([gold], 'wood'), returnsLoad([gold, wood, sword], 'wood')]).toEqual([true, false, true]);
    expect([returnsLoad([gold, worker], 'gold'), returnsLoad([worker], 'gold'), returnsLoad([sword], 'gold')]).toEqual([false, false, false]);
  });
  it('käsky koskee vain tätä kantavia, ja klikattu rakennus koskee kaikkia kantavia', () => {
    expect(one([gold, wood, worker], { type: 'deliver', at: p, what: 'gold' })).toEqual([{ unitIds: [gold.id], kind: 'deliver', points: [p], resource: 'gold' }]);
    expect(one([gold, wood, worker], { type: 'deliver', at: p, buildingId: 9 })).toEqual([{ unitIds: [gold.id, wood.id], kind: 'deliver', points: [p], buildingId: 9 }]);
  });
  it('vaurioitunut varasto: kantavat vievät ensin kuorman ja korjaavat sitten, muut rakentajat korjaavat heti', () => {
    const specs = buildSpecs([gold, worker, sword], [step({ type: 'deliver', buildingId: 9, at: p }), step({ type: 'repair', buildingId: 9, at: p }, true)], false);
    expect(specs).toMatchObject([
      { unitIds: [gold.id], kind: 'deliver', then: [{ kind: 'repair', buildingId: 9 }] }, { unitIds: [worker.id], kind: 'repair' }, { unitIds: [sword.id], kind: 'move' },
    ]);
  });
});

describe('yksi käsky', () => {
  it('liike koskee kaikkia paitsi matkalla olevaa viestinviejää eikä muuta fightia', () => {
    expect(one([sword, scout, boss, mess, busyMess, far], { type: 'move', at: p }))
      .toEqual([{ unitIds: [sword.id, scout.id, boss.id, mess.id, far.id], kind: 'move', points: [p] }]);
    expect(one([busyMess], { type: 'move', at: p })).toEqual([]);
  });
  it('Fight on liike, joka kytkee fightin', () => {
    expect(one([sword, scout], { type: 'fight', at: p })).toEqual([{ unitIds: [sword.id, scout.id], kind: 'move', points: [p], fight: true }]);
    expect(one([scout], { type: 'fight', at: p })).toEqual([{ unitIds: [scout.id], kind: 'move', points: [p] }]);
  });
  it('hyökkäykseen lähtevät vain aseelliset, ja kohde kulkee mukana', () => {
    expect(one([sword, scout, boss], { type: 'attack', at: p, targetId: 77 })).toEqual([{ unitIds: [sword.id, boss.id], kind: 'attack', points: [p], targetId: 77 }]);
    expect(one([scout], { type: 'attack', at: p })).toEqual([]);
  });
  it('hakeminen koskee työläisiä, ja kuningas auttaa vain työläisen aloittamaa rakennusta', () => {
    const units = [worker, boss, sword];
    expect(one(units, { type: 'gather', at: p, what: 'gold' })).toEqual([{ unitIds: [worker.id], kind: 'gather', points: [p] }]);
    expect(one(units, { type: 'build', building: 'farm', at: { x: 3, y: 4 } })).toMatchObject([{ unitIds: [worker.id, boss.id], kind: 'build', points: [{ x: 3, y: 4 }], building: 'farm' }]);
    expect(one([boss], { type: 'build', building: 'farm', at: p })).toEqual([]);
    expect(one([boss], { type: 'build', building: 'main', at: p })).toHaveLength(1);
    expect(one(units, { type: 'assist', buildingId: 4, at: p })).toMatchObject([{ unitIds: [worker.id, boss.id], kind: 'assist', points: [], buildingId: 4 }]);
  });
  it('pisteet pysyvät kartalla', () => {
    expect(one([scout], { type: 'move', at: { x: -4, y: 200 } })).toMatchObject([{ points: [{ x: 0.5, y: 95.5 }] }]);
  });
  it('muodostelmaviiva säilyy liikkeessä, fightissa ja hyökkäyksessä, ja stepLabel nimeää linjat', () => {
    const line = [{ x: 10, y: 20 }, { x: 20, y: 20 }];
    expect(one([sword, scout], { type: 'move', at: p, line })).toEqual([
      { unitIds: [sword.id, scout.id], kind: 'move', points: [p], line },
    ]);
    expect(one([sword, scout], { type: 'fight', at: p, line })).toEqual([
      { unitIds: [sword.id, scout.id], kind: 'move', points: [p], fight: true, line },
    ]);
    expect(one([sword, boss], { type: 'attack', at: p, line })).toEqual([
      { unitIds: [sword.id, boss.id], kind: 'attack', points: [p], line },
    ]);
    // Linja säilyy myös käskyjonon then-vaiheissa ja pisteet rajataan kartalle.
    const rawLine = [{ x: -5, y: 10 }, { x: 150, y: 10 }];
    expect(buildSpecs([sword], [step({ type: 'move', at: p }), step({ type: 'attack', at: q, line: rawLine })], true)).toEqual([{
      unitIds: [sword.id], kind: 'move', points: [p], append: true,
      then: [{ kind: 'attack', points: [q], line: [{ x: 0.5, y: 10 }, { x: 95.5, y: 10 }] }],
    }]);
    expect([
      stepLabel({ type: 'move', at: p, line }),
      stepLabel({ type: 'fight', at: p, line }),
      stepLabel({ type: 'attack', at: p, line }),
    ]).toEqual(['Liiku linjaan', 'Taistelulinjaan', 'Hyökkää linjaan']);
  });
});

describe('käskyjono', () => {
  it('kerätyt käskyt lähtevät yhtenä', () => {
    expect(buildSpecs([sword, far], [step({ type: 'fight', at: p }), step({ type: 'move', at: q }), step({ type: 'attack', at: p })], true)).toEqual([{
      unitIds: [sword.id, far.id], kind: 'move', points: [p], fight: true, append: true,
      then: [{ kind: 'move', points: [q] }, { kind: 'attack', points: [p] }],
    }]);
  });
  it('jokainen joukko saa vain sille sopivat vaiheet', () => {
    const specs = buildSpecs([sword, scout], [step({ type: 'move', at: p }), step({ type: 'attack', at: q })], true);
    expect(specs.map((s) => [s.unitIds, 1 + (s.then?.length ?? 0)])).toEqual([[[sword.id], 2], [[scout.id], 1]]);
    expect(buildSpecs([scout], [step({ type: 'attack', at: q })], true)).toEqual([]);
  });
  it('oikea klikkaus kaivokseen vie muut samaan paikkaan', () => {
    expect(buildSpecs([worker, sword], [step({ type: 'gather', at: p, what: 'gold' }, true)], false)).toMatchObject([
      { unitIds: [worker.id], kind: 'gather' }, { unitIds: [sword.id], kind: 'move', points: [p] },
    ]);
  });
  it('haku ja seuranta ovat aina viimeisiä, ja seuranta jättää kohteen itsensä pois', () => {
    expect(isEndless([step({ type: 'move', at: p })])).toBe(false);
    expect(isEndless([step({ type: 'move', at: p }), step({ type: 'gather', at: p, what: 'wood' })])).toBe(true);
    const followStep = step({ type: 'follow', targetId: worker.id, targetKind: 'worker', at: p });
    expect(isEndless([step({ type: 'move', at: p }), followStep])).toBe(true);
    expect(stepLabel(followStep.intent)).toBe('Seuraa työläistä');
    expect(stepLabel({ type: 'follow', targetId: 9, targetKind: 'commander', ally: true, at: p })).toBe('Seuraa liittolaisen kuningasta');
    const specs = buildSpecs([worker, sword], [followStep], false);
    expect(specs).toEqual([{ unitIds: [sword.id], kind: 'follow', points: [], targetId: worker.id }]);
  });
  it('kerätyt rakennukset varaavat hintansa ja paikkansa', () => {
    const farm = step({ type: 'build', building: 'farm', at: { x: 10, y: 10 } });
    expect(unreserved({ gold: 100, wood: 70, foodUsed: 1, foodCap: 2 }, [farm, step({ type: 'move', at: p })])).toEqual({ gold: 40, wood: 10, foodUsed: 1, foodCap: 2 });
    expect(overlapsQueued([farm], 'main', { x: 8, y: 8 }, 'ok')).toBe('blocked');
    expect(overlapsQueued([farm], 'main', { x: 7, y: 8 }, 'ok')).toBe('ok');
    expect(overlapsQueued([], 'main', { x: 8, y: 8 }, 'unknown')).toBe('unknown');
    expect(stepPlace(farm.intent)).toEqual({ x: 11, y: 11 });
  });
  it('muurilinja on yksi käsky, jossa on monta ruutua, ja sen hinta lasketaan paloista', () => {
    const tiles = [{ x: 3, y: 4 }, { x: 4, y: 4 }, { x: 5, y: 4 }], wall: StepIntent = { type: 'build', building: 'wall', at: tiles[0]!, tiles };
    expect(buildSpecs([worker], [step(wall)], false)).toEqual([{ unitIds: [worker.id], kind: 'build', building: 'wall', points: tiles }]);
    expect(unreserved({ gold: 100, wood: 100, foodUsed: 0, foodCap: 0 }, [step(wall)])).toMatchObject({ gold: 85, wood: 70 });
    expect(overlapsQueued([step(wall)], 'farm', { x: 5, y: 3 }, 'ok')).toBe('blocked');
    expect(overlapsQueued([step(wall)], 'farm', { x: 6, y: 3 }, 'ok')).toBe('ok');
    expect(stepLabel(wall)).toBe('Rakenna muuri × 3');
  });
  it('nimet ja valittujen tiedetty jono', () => {
    expect([stepLabel({ type: 'fight', at: p }), stepLabel({ type: 'gather', at: p, what: 'wood' }), stepLabel({ type: 'build', building: 'barracks', at: p })])
      .toEqual(['Taistele', 'Hae puuta', 'Rakenna parakit']);
    const gold = { resource: () => 'gold' as const, building: () => null };
    const queue: OwnView['queue'] = [{ kind: 'build', at: p, building: 'farm' }, { kind: 'gather', at: q }];
    const units = [unit('worker', { queue }), unit('worker', { queue }), unit('worker', { queue: [{ kind: 'move', at: p }] }), unit('worker')];
    expect(knownQueue(units, [], gold)).toEqual({ count: 2, labels: ['Rakenna maatila', 'Hae kultaa'] });
    expect(knownQueue([unit('worker')], [], gold)).toBeNull();
    // Nykyinen käsky on ensimmäisenä, kuten kartalla.
    const route = { kind: 'move' as const, path: [], unitIds: [units[0]!.id], confirmed: true, stops: [{ at: p, kind: 'build' as const }, ...queue] };
    expect(knownQueue(units, [route], { resource: () => 'wood', building: () => 'barracks' })).toEqual({ count: 1, labels: ['Rakenna parakit', 'Rakenna maatila', 'Hae puuta'] });
  });
  it('fight-vaihe näkyy listassa nimellä Fight, sekä nykyisenä että jonossa', () => {
    const u = unit('swordsman', { queue: [{ kind: 'move', at: q }, { kind: 'move', at: p, fight: true }] });
    const route = { kind: 'move' as const, path: [], unitIds: [u.id], confirmed: true, stops: [{ at: p, kind: 'move' as const, fight: true }, ...u.queue] };
    expect(knownQueue([u], [route], { resource: () => null, building: () => null })!.labels).toEqual(['Taistele', 'Liiku', 'Taistele']);
  });
  it('esikatselu alkaa siitä, mihin nykyiset käskyt päättyvät', () => {
    const path = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
    expect(pathFrom(path, { x: 4, y: 0.5 })).toEqual([{ x: 4, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
    expect(pathFrom(path, { x: 10, y: 0 })).toEqual([{ x: 10, y: 0 }, { x: 10, y: 10 }]);
    expect(pathFrom([], p)).toEqual([]);
  });
});

describe('portti kesken olevaan muuriin', () => {
  const gate = step({ type: 'build', building: 'gate', at: { x: 6, y: 5 } });
  it('aloitettu pala tehdään valmiiksi ennen porttia, ja loput muurista vasta portin jälkeen', () => {
    const steps = gateFirstSteps(gate, [{ id: 9, x: 1, y: 5, size: 1 }], [], [{ x: 2, y: 5 }, { x: 3, y: 5 }]);
    expect(buildSpecs([worker], steps, false)).toEqual([{
      unitIds: [worker.id], kind: 'assist', points: [], buildingId: 9, then: [
        { kind: 'build', points: [{ x: 6, y: 5 }], building: 'gate' },
        { kind: 'build', points: [{ x: 2, y: 5 }, { x: 3, y: 5 }], building: 'wall' }],
    }]);
  });
  it('aiemmin käsketty portti ei unohdu, ja valmiiseen muuriin ei jää tyhjää vaihetta', () => {
    expect(gateFirstSteps(gate, [], [{ x: 4, y: 5 }], []).map((s) => stepPlace(s.intent))).toEqual([{ x: 4.5, y: 5.5 }, { x: 6.5, y: 5.5 }]);
  });
});

describe('jonossa olevat haamurakennukset ja päällekkäisyydet', () => {
  it('overlapsQueued havaitsee päällekkäisyydet sekä kerätyistä että plannedBuilds-listasta', () => {
    const planned = [{ kind: 'farm' as const, x: 20, y: 20, by: [1] }, { kind: 'wall' as const, x: 30, y: 30, by: [1, 2] }], own = new Set([1]);
    const collected = [step({ type: 'build', building: 'barracks', at: { x: 10, y: 10 } })];
    // Osuu planned farmiin (20..21, 20..21)
    expect(overlapsQueued(collected, 'farm', { x: 21, y: 21 }, 'ok', planned, own)).toBe('blocked');
    // Osuu planned muuriin (30, 30)
    expect(overlapsQueued([], 'main', { x: 28, y: 28 }, 'ok', planned, own)).toBe('blocked');
    // Osuu collected barracksiin (10..12, 10..12)
    expect(overlapsQueued(collected, 'wall', { x: 12, y: 12 }, 'ok', planned, own)).toBe('blocked');
    // Ei osu mihinkään
    expect(overlapsQueued(collected, 'farm', { x: 22, y: 20 }, 'ok', planned, own)).toBe('ok');
    expect(overlapsQueued(collected, 'farm', { x: 22, y: 20 }, 'unknown', planned, own)).toBe('unknown');
    // Toisen työläisen jono ei varaa paikkaa
    expect(overlapsQueued([], 'farm', { x: 21, y: 21 }, 'ok', planned, new Set([2]))).toBe('ok');
    expect(overlapsQueued([], 'farm', { x: 30, y: 30 }, 'ok', planned, new Set([2]))).toBe('blocked');
    expect(overlapsQueued([], 'farm', { x: 21, y: 21 }, 'ok', planned)).toBe('ok');
  });

  it('alle jäävä toisen työläisen rakennus ei varaa kultaa eikä näy kerätyn alla', () => {
    const planned = [{ kind: 'barracks' as const, x: 10, y: 10, by: [1] }, { kind: 'farm' as const, x: 20, y: 20, by: [1] }];
    expect(plannedBeside(planned, 'farm', [{ x: 12, y: 12 }])).toEqual([planned[1]]);
    const { ghosts } = queuedBuildGhosts({ gold: 900, wood: 900, foodUsed: 0, foodCap: 10 }, planned, [step({ type: 'build', building: 'farm', at: { x: 12, y: 12 } })]);
    expect(ghosts.map((g) => `${g.kind} ${g.x},${g.y}`)).toEqual(['farm 20,20', 'farm 12,12']);
  });

  it('plannedAt löytää vain valittujen omassa jonossa olevan rakennuksen', () => {
    const planned = [{ kind: 'barracks' as const, x: 10, y: 10, by: [1] }, { kind: 'farm' as const, x: 11, y: 11, by: [2, 3] }];
    expect(plannedAt(planned, { x: 11.5, y: 11.5 }, new Set([3]))).toEqual({ building: 'farm', x: 11, y: 11, by: [3] });
    expect(plannedAt(planned, { x: 10.5, y: 10.5 }, new Set([3]))).toBeNull();
    expect(plannedAt(planned, { x: 13, y: 13 }, new Set([1]))).toBeNull();
  });

  it('uncollect ottaa kerätyn rakennuksen pois, ja rivistä lähtee vain osoitettu pala', () => {
    const line = step({ type: 'build', building: 'wall', at: { x: 5, y: 5 }, tiles: [{ x: 5, y: 5 }, { x: 6, y: 5 }, { x: 7, y: 5 }] }), farm = step({ type: 'build', building: 'farm', at: { x: 10, y: 10 } });
    expect(uncollect([line, farm], { x: 11.5, y: 11.5 })).toEqual([line]);
    expect(uncollect([line, farm], { x: 5.5, y: 5.5 })).toEqual([step({ type: 'build', building: 'wall', at: { x: 6, y: 5 }, tiles: [{ x: 6, y: 5 }, { x: 7, y: 5 }] }), farm]);
    expect(uncollect([line, farm], { x: 30, y: 30 })).toBeNull();
  });

  it("where 'first' vie käskyn jonon edelle", () => {
    expect(buildSpecs([worker], [step({ type: 'move', at: p })], 'first')).toEqual([{ unitIds: [worker.id], kind: 'move', points: [p], first: true }]);
  });

  it('queuedBuildGhosts yhdistää planned + collected, poistaa duplikaatit ja laskee varat kumulatiivisesti', () => {
    // farm = 60g 60w, barracks = 150g 100w, wall = 5g 10w
    const res = { gold: 130, wood: 140, foodUsed: 4, foodCap: 10 };
    const planned = [
      { kind: 'farm' as const, x: 10, y: 10, by: [1] }, // 130/140 -> ok, jää 70/80
      { kind: 'farm' as const, x: 12, y: 10, by: [1] }, // 70/80   -> ok, jää 10/20
    ];
    const collected: Step[] = [
      step({ type: 'move', at: p }),
      step({ type: 'build', building: 'farm', at: { x: 12, y: 10 } }), // duplikaatti plannedin kanssa -> ohitetaan
      step({ type: 'build', building: 'wall', at: { x: 14, y: 10 }, tiles: [{ x: 14, y: 10 }, { x: 15, y: 10 }, { x: 16, y: 10 }] }),
      // wall #1: 10/20 -> ok, jää 5/10
      // wall #2: 5/10  -> ok, jää 0/0
      // wall #3: 0/0   -> false, jää -5/-10
    ];
    const { ghosts, remaining } = queuedBuildGhosts(res, planned, collected);
    expect(ghosts).toEqual([
      { kind: 'farm', x: 10, y: 10, affordable: true },
      { kind: 'farm', x: 12, y: 10, affordable: true },
      { kind: 'wall', x: 14, y: 10, affordable: true },
      { kind: 'wall', x: 15, y: 10, affordable: true },
      { kind: 'wall', x: 16, y: 10, affordable: false },
    ]);
    expect(remaining).toEqual({ gold: 0, wood: 0, foodUsed: 4, foodCap: 10 });
  });

  it('queuedBuildGhosts pitää myöhemmän halvemman rakennuksen ei-varallisena, jos aiempi ylitti varat', () => {
    // gold = 100, wood = 200. barracks maksaa 150g 100w (ei riitä -> remGold = -50).
    // Sen jälkeen farm (60g 60w) EI myöskään ole affordable, vaikka 60 <= 100!
    const res = { gold: 100, wood: 200, foodUsed: 0, foodCap: 10 };
    const planned = [
      { kind: 'barracks' as const, x: 5, y: 5, by: [1] },
      { kind: 'farm' as const, x: 10, y: 5, by: [1] },
    ];
    const { ghosts, remaining } = queuedBuildGhosts(res, planned, []);
    expect(ghosts).toEqual([
      { kind: 'barracks', x: 5, y: 5, affordable: false },
      { kind: 'farm', x: 10, y: 5, affordable: false },
    ]);
    expect(remaining).toEqual({ gold: 0, wood: 40, foodUsed: 0, foodCap: 10 });
  });
});

describe('saman klikkauksen joukot', () => {
  const home = { id: 40, x: 20, y: 20, size: 4 }, far = { id: 41, x: 60, y: 60, size: 4 };
  const go = (ids: number[], x: number, y: number): CommandSpec => ({ unitIds: ids, kind: 'move', points: [{ x, y }] });
  it('samaan paikkaan vievät käskyt kuuluvat yhteen, muualle vievät eivät', () => {
    const a = go([1], 22, 22), b = go([2, 3], 24, 22), c = go([4], 50, 50);
    expect([clickMates(a, [a, b, c], []), clickMates(c, [a, b, c], [])]).toEqual([[2, 3], []]);
  });
  it('rakennuksen korjaus ja jatkaminen kuuluvat yhteen sen luo kulkevien kanssa, vaikka käskyssä ei ole pistettä', () => {
    for (const kind of ['repair', 'assist'] as const) {
      const fix: CommandSpec = { unitIds: [1], kind, points: [], buildingId: home.id }, rest = go([2, 9], 22, 22);
      expect([clickMates(fix, [fix, rest], [home, far]), clickMates(rest, [fix, rest], [home, far])]).toEqual([[2, 9], [1]]);
      const other: CommandSpec = { ...fix, buildingId: far.id };
      expect(clickMates(rest, [other, rest], [home, far])).toEqual([]);
    }
  });
  it('kuljetuksen käsky lähtee saman klikkauksen viimeisenä, muiden järjestys säilyy', () => {
    const ship: CommandSpec = { ...go([7], 22, 22), party: [1, 2] }, one: CommandSpec = { ...go([1], 22, 22), party: [7, 2] }, two: CommandSpec = { ...go([2], 22, 22), party: [7, 1] };
    expect(carriersLast([ship, one, two], new Set([7]))).toEqual([one, two, ship]);
    const alone = go([7], 50, 50); // eri paikkaan vievä käsky ei kuulu samaan lauttaan
    expect(carriersLast([alone, one], new Set([7]))).toEqual([alone, one]);
  });
  it('jonoon lisätty, pysäytys ja tuntematon rakennus eivät kuulu mihinkään', () => {
    const a = go([1], 22, 22), later: CommandSpec = { ...go([2], 22, 22), append: true }, stop: CommandSpec = { unitIds: [3], kind: 'stop', points: [] }, lost: CommandSpec = { unitIds: [4], kind: 'repair', points: [], buildingId: 99 };
    expect([a, later, stop, lost].map((s) => clickMates(s, [a, later, stop, lost], [home]))).toEqual([[], [], [], []]);
  });
});
