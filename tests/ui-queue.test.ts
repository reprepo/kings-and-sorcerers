import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import type { OwnView, UnitKind } from '../src/sim/types';
import type { StepIntent } from '../src/ui/logic';
import { buildSpecs, gateFirstSteps, isEndless, knownQueue, overlapsQueued, pathFrom, queuedBuildGhosts, stepLabel, stepPlace, unreserved, type Step } from '../src/ui/queue';

let id = 0;
const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false, fight: false, returnHome: false, repeat: false,
  job: null, carrying: null, followId: null, queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: null, hidden: null, looks: null, thrall: null, ...o,
});
const sword = unit('swordsman'), far = unit('archer', { live: false }), scout = unit('scout'), boss = unit('commander'), worker = unit('worker'), mess = unit('messenger'), busyMess = unit('messenger', { busy: true });
const p = { x: 5.5, y: 6.5 }, q = { x: 20.5, y: 21.5 };
const step = (intent: StepIntent, strength: Step['strength'] = 1, othersMove = false): Step => ({ intent, strength, othersMove });
const one = (units: OwnView[], intent: StepIntent, strength: Step['strength'] = 1) => buildSpecs(units, [step(intent, strength)], false);

describe('yksi käsky', () => {
  it('liike koskee kaikkia paitsi matkalla olevaa viestinviejää eikä muuta fightia', () => {
    expect(one([sword, scout, boss, mess, busyMess, far], { type: 'move', at: p }, 2))
      .toEqual([{ unitIds: [sword.id, scout.id, boss.id, mess.id, far.id], kind: 'move', points: [p], strength: 2 }]);
    expect(one([busyMess], { type: 'move', at: p })).toEqual([]);
  });
  it('Fight on liike, joka kytkee fightin', () => {
    expect(one([sword, scout], { type: 'fight', at: p }, 3)).toEqual([{ unitIds: [sword.id, scout.id], kind: 'move', points: [p], strength: 3, fight: true }]);
    expect(one([scout], { type: 'fight', at: p }, 3)).toEqual([{ unitIds: [scout.id], kind: 'move', points: [p], strength: 1 }]);
  });
  it('hyökkäykseen lähtevät vain aseelliset, ja kohde kulkee mukana', () => {
    expect(one([sword, scout, boss], { type: 'attack', at: p, targetId: 77 })).toEqual([{ unitIds: [sword.id, boss.id], kind: 'attack', points: [p], strength: 1, targetId: 77 }]);
    expect(one([scout], { type: 'attack', at: p })).toEqual([]);
  });
  it('hakeminen koskee työläisiä, ja kuningas auttaa vain työläisen aloittamaa rakennusta', () => {
    const units = [worker, boss, sword];
    expect(one(units, { type: 'gather', at: p, what: 'gold' }, 3)).toEqual([{ unitIds: [worker.id], kind: 'gather', points: [p], strength: 1 }]);
    expect(one(units, { type: 'build', building: 'farm', at: { x: 3, y: 4 } })).toMatchObject([{ unitIds: [worker.id, boss.id], kind: 'build', points: [{ x: 3, y: 4 }], building: 'farm' }]);
    expect(one([boss], { type: 'build', building: 'farm', at: p })).toEqual([]);
    expect(one([boss], { type: 'build', building: 'main', at: p })).toHaveLength(1);
    expect(one(units, { type: 'assist', buildingId: 4, at: p })).toMatchObject([{ unitIds: [worker.id, boss.id], kind: 'assist', points: [], buildingId: 4 }]);
  });
  it('pisteet pysyvät kartalla, ja pelkkien scoutien voimakkuus on normaali', () => {
    expect(one([scout], { type: 'move', at: { x: -4, y: 200 } }, 3)).toMatchObject([{ strength: 1, points: [{ x: 0.5, y: 95.5 }] }]);
  });
  it('muodostelmaviiva säilyy liikkeessä, fightissa ja hyökkäyksessä, ja stepLabel nimeää linjat', () => {
    const line = [{ x: 10, y: 20 }, { x: 20, y: 20 }];
    expect(one([sword, scout], { type: 'move', at: p, line }, 2)).toEqual([
      { unitIds: [sword.id, scout.id], kind: 'move', points: [p], strength: 2, line },
    ]);
    expect(one([sword, scout], { type: 'fight', at: p, line }, 3)).toEqual([
      { unitIds: [sword.id, scout.id], kind: 'move', points: [p], strength: 3, fight: true, line },
    ]);
    expect(one([sword, boss], { type: 'attack', at: p, line }, 2)).toEqual([
      { unitIds: [sword.id, boss.id], kind: 'attack', points: [p], strength: 2, line },
    ]);
    // Linja säilyy myös käskyjonon then-vaiheissa ja pisteet rajataan kartalle.
    const rawLine = [{ x: -5, y: 10 }, { x: 150, y: 10 }];
    expect(buildSpecs([sword], [step({ type: 'move', at: p }), step({ type: 'attack', at: q, line: rawLine }, 2)], true)).toEqual([{
      unitIds: [sword.id], kind: 'move', points: [p], strength: 1, append: true,
      then: [{ kind: 'attack', points: [q], strength: 2, line: [{ x: 0.5, y: 10 }, { x: 95.5, y: 10 }] }],
    }]);
    expect([
      stepLabel({ type: 'move', at: p, line }),
      stepLabel({ type: 'fight', at: p, line }),
      stepLabel({ type: 'attack', at: p, line }),
    ]).toEqual(['Liiku linjaan', 'Taistelulinjaan', 'Hyökkää linjaan']);
  });
});

describe('käskyjono', () => {
  it('kerätyt käskyt lähtevät yhtenä, ja jokaisella on oma voimakkuutensa', () => {
    expect(buildSpecs([sword, far], [step({ type: 'fight', at: p }, 1), step({ type: 'move', at: q }, 3), step({ type: 'attack', at: p }, 2)], true)).toEqual([{
      unitIds: [sword.id, far.id], kind: 'move', points: [p], strength: 1, fight: true, append: true,
      then: [{ kind: 'move', points: [q], strength: 3 }, { kind: 'attack', points: [p], strength: 2 }],
    }]);
  });
  it('jokainen joukko saa vain sille sopivat vaiheet', () => {
    const specs = buildSpecs([sword, scout], [step({ type: 'move', at: p }), step({ type: 'attack', at: q })], true);
    expect(specs.map((s) => [s.unitIds, 1 + (s.then?.length ?? 0)])).toEqual([[[sword.id], 2], [[scout.id], 1]]);
    expect(buildSpecs([scout], [step({ type: 'attack', at: q })], true)).toEqual([]);
  });
  it('oikea klikkaus kaivokseen vie muut samaan paikkaan', () => {
    expect(buildSpecs([worker, sword], [step({ type: 'gather', at: p, what: 'gold' }, 2, true)], false)).toMatchObject([
      { unitIds: [worker.id], kind: 'gather', strength: 1 }, { unitIds: [sword.id], kind: 'move', points: [p], strength: 2 },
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
    expect(specs).toEqual([{ unitIds: [sword.id], kind: 'follow', points: [], strength: 1, targetId: worker.id }]);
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
    expect(buildSpecs([worker], [step(wall)], false)).toEqual([{ unitIds: [worker.id], kind: 'build', building: 'wall', points: tiles, strength: 1 }]);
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
      unitIds: [worker.id], kind: 'assist', points: [], strength: 1, buildingId: 9, then: [
        { kind: 'build', points: [{ x: 6, y: 5 }], strength: 1, building: 'gate' },
        { kind: 'build', points: [{ x: 2, y: 5 }, { x: 3, y: 5 }], strength: 1, building: 'wall' }],
    }]);
  });
  it('aiemmin käsketty portti ei unohdu, ja valmiiseen muuriin ei jää tyhjää vaihetta', () => {
    expect(gateFirstSteps(gate, [], [{ x: 4, y: 5 }], []).map((s) => stepPlace(s.intent))).toEqual([{ x: 4.5, y: 5.5 }, { x: 6.5, y: 5.5 }]);
  });
});

describe('jonossa olevat haamurakennukset ja päällekkäisyydet', () => {
  it('overlapsQueued havaitsee päällekkäisyydet sekä kerätyistä että plannedBuilds-listasta', () => {
    const planned = [{ kind: 'farm' as const, x: 20, y: 20 }, { kind: 'wall' as const, x: 30, y: 30 }];
    const collected = [step({ type: 'build', building: 'barracks', at: { x: 10, y: 10 } })];
    // Osuu planned farmiin (20..21, 20..21)
    expect(overlapsQueued(collected, 'farm', { x: 21, y: 21 }, 'ok', planned)).toBe('blocked');
    // Osuu planned muuriin (30, 30)
    expect(overlapsQueued([], 'main', { x: 28, y: 28 }, 'ok', planned)).toBe('blocked');
    // Osuu collected barracksiin (10..12, 10..12)
    expect(overlapsQueued(collected, 'wall', { x: 12, y: 12 }, 'ok', planned)).toBe('blocked');
    // Ei osu mihinkään
    expect(overlapsQueued(collected, 'farm', { x: 22, y: 20 }, 'ok', planned)).toBe('ok');
    expect(overlapsQueued(collected, 'farm', { x: 22, y: 20 }, 'unknown', planned)).toBe('unknown');
  });

  it('queuedBuildGhosts yhdistää planned + collected, poistaa duplikaatit ja laskee varat kumulatiivisesti', () => {
    // farm = 60g 60w, barracks = 150g 100w, wall = 5g 10w
    const res = { gold: 130, wood: 140, foodUsed: 4, foodCap: 10 };
    const planned = [
      { kind: 'farm' as const, x: 10, y: 10 }, // 130/140 -> ok, jää 70/80
      { kind: 'farm' as const, x: 12, y: 10 }, // 70/80   -> ok, jää 10/20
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
      { kind: 'barracks' as const, x: 5, y: 5 },
      { kind: 'farm' as const, x: 10, y: 5 },
    ];
    const { ghosts, remaining } = queuedBuildGhosts(res, planned, []);
    expect(ghosts).toEqual([
      { kind: 'barracks', x: 5, y: 5, affordable: false },
      { kind: 'farm', x: 10, y: 5, affordable: false },
    ]);
    expect(remaining).toEqual({ gold: 0, wood: 40, foodUsed: 0, foodCap: 10 });
  });
});
