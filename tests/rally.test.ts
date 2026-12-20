// Kokoontumispisteet (rally point): kelpoisuus, asetus, toteutus koulutettaessa, päivitykset ja verkkoprotokolla.
import { describe, expect, it } from 'vitest';
import { parseClientMessage, type ClientMessage } from '../src/net/protocol';
import { addBuilding, setRally, train } from '../src/sim/buildings';
import { BUILDINGS, canRally } from '../src/sim/data';
import { createGame } from '../src/sim/game';
import { T, idx, type BuildingKind, type RallyPoint, type TrainableKind } from '../src/sim/types';
import { arena, gap } from './arena';

const parse = (m: unknown): ClientMessage | null => parseClientMessage(JSON.stringify(m));

describe('canRally', () => {
  const rallyable: BuildingKind[] = ['main', 'fortress', 'castle', 'barracks', 'stable', 'workshop', 'manaFountain', 'airComplex', 'shipyard'];
  const nonRallyable: BuildingKind[] = ['farm', 'lumberMill', 'blacksmith', 'futuristicTech', 'knowledgeTower', 'scoutTower', 'archerTower', 'cannonTower', 'rocketTower', 'wall', 'gate'];

  it('sallii kokoontumispisteen vain joukkoja kouluttaville rakennuksille', () => {
    for (const k of rallyable) expect(canRally(k), k).toBe(true);
    for (const k of nonRallyable) expect(canRally(k), k).toBe(false);
    // Kaikki rakennustyypit katettu
    expect(rallyable.length + nonRallyable.length).toBe(Object.keys(BUILDINGS).length);
  });
});

describe('Game.setRally julkinen rajapinta', () => {
  it('asettaa, rajaa kartan sisään, poistaa nullilla ja näkyy näkymässä', () => {
    const g = createGame('rally-api-test', 'noble');
    const v0 = g.view();
    const king = v0.own.find((u) => u.kind === 'commander')!;
    const site = { x: Math.floor(v0.base.x) - 1, y: Math.floor(v0.base.y) - 1 };
    g.command({ unitIds: [king.id], kind: 'build', building: 'main', points: [site] });
    for (let i = 0; i < 400 && !g.view().buildings.some((b) => b.kind === 'main'); i++) g.step();
    const main = g.view().buildings.find((b) => b.kind === 'main')!;
    expect(main).toBeDefined();
    expect(main.rally).toBeUndefined();

    // Asetus normaaleilla koordinaateilla
    const r: RallyPoint = { kind: 'move', at: { x: 25.5, y: 30.5 } };
    g.setRally(main.id, r);
    expect(g.view().buildings.find((b) => b.id === main.id)?.rally).toEqual(r);

    // Kartan ulkopuoliset koordinaatit rajataan [0.5, mapSize - 0.5]
    const n = g.view().mapSize!;
    g.setRally(main.id, { kind: 'move', at: { x: -50, y: n + 40 } });
    expect(g.view().buildings.find((b) => b.id === main.id)?.rally).toEqual({
      kind: 'move',
      at: { x: 0.5, y: n - 0.5 },
    });

    // Epäkelvot (NaN / Infinity) koordinaatit jätetään huomiotta
    g.setRally(main.id, { kind: 'move', at: { x: Number.NaN, y: 10 } });
    expect(g.view().buildings.find((b) => b.id === main.id)?.rally).toEqual({
      kind: 'move',
      at: { x: 0.5, y: n - 0.5 },
    });
    g.setRally(main.id, { kind: 'move', at: { x: 10, y: Number.POSITIVE_INFINITY } });
    expect(g.view().buildings.find((b) => b.id === main.id)?.rally).toEqual({
      kind: 'move',
      at: { x: 0.5, y: n - 0.5 },
    });

    // Poisto nullilla
    g.setRally(main.id, null);
    expect(g.view().buildings.find((b) => b.id === main.id)?.rally).toBeUndefined();
  });

  it('ohittaa ei-kouluttavat, vihollisen ja olemattomat rakennukset', () => {
    const a = arena();
    const farm = a.raise('farm', 22, 14, 0);
    const enemyBarracks = a.raise('barracks', 60, 60, 1);

    expect(setRally(a.w, 0, farm.id, { kind: 'move', at: { x: 30, y: 30 } })).toBe(false);
    expect(farm.rally).toBeUndefined();

    expect(setRally(a.w, 0, enemyBarracks.id, { kind: 'move', at: { x: 30, y: 30 } })).toBe(false);
    expect(enemyBarracks.rally).toBeUndefined();

    expect(setRally(a.w, 0, 999_999, { kind: 'move', at: { x: 30, y: 30 } })).toBe(false);
  });
});

describe('kokoontumispisteen toteutus koulutettaessa', () => {
  const trainOne = (a: ReturnType<typeof arena>, buildingId: number, kind: TrainableKind) => {
    a.me.gold = 20000;
    a.me.wood = 20000;
    const before = new Set(a.w.units.map((u) => u.id));
    expect(train(a.w, 0, buildingId, kind, 0)).toBe('ok');
    let spawned: (typeof a.w.units)[number] | undefined;
    a.until(() => {
      spawned = a.w.units.find((u) => u.owner === 0 && u.kind === kind && !before.has(u.id));
      return !!spawned;
    }, 800);
    return spawned!;
  };

  it('ilman kokoontumispistettä työläinen ja sotilas jäävät odottamaan rakennuksen viereen', () => {
    const a = arena('true', undefined, undefined, { mines: [{ x: 22, y: 14 }] });
    a.raise('farm', 8, 8);
    a.raise('farm', 8, 12);
    const main = a.w.buildings.find((b) => b.kind === 'main' && b.owner === 0)!;
    const barracks = a.raise('barracks', 14, 22);

    const worker = trainOne(a, main.id, 'worker');
    const workerSpawn = { x: worker.x, y: worker.y };
    expect(worker.gather).toBeNull();
    expect(worker.active).toBeNull();
    a.run(40);
    expect(worker.gather).toBeNull();
    expect(gap(worker, workerSpawn)).toBeLessThan(1.5);

    const soldier = trainOne(a, barracks.id, 'swordsman');
    const spawnPos = { x: soldier.x, y: soldier.y };
    expect(soldier.active).toBeNull();
    a.run(40);
    expect(gap(soldier, spawnPos)).toBeLessThan(1.5);
  });

  it('move-rally ohjaa koulutetun sotilaan kohteeseen', () => {
    const a = arena();
    a.raise('farm', 8, 8);
    const barracks = a.raise('barracks', 14, 22);
    const dest = { x: 34.5, y: 24.5 };
    expect(setRally(a.w, 0, barracks.id, { kind: 'move', at: dest })).toBe(true);

    const soldier = trainOne(a, barracks.id, 'swordsman');
    expect(soldier.active?.kind).toBe('move');
    expect(soldier.current?.fight).toBeUndefined();
    a.until(() => gap(soldier, dest) < 2, 600);
    expect(gap(soldier, dest)).toBeLessThan(2);
  });

  it('fight-rally antaa aseistetulle Taistele-käskyn kohteeseen', () => {
    const a = arena();
    a.raise('farm', 8, 8);
    const barracks = a.raise('barracks', 14, 22);
    const main = a.w.buildings.find((b) => b.kind === 'main' && b.owner === 0)!;
    const dest = { x: 32.5, y: 22.5 };

    expect(setRally(a.w, 0, barracks.id, { kind: 'fight', at: dest })).toBe(true);
    const soldier = trainOne(a, barracks.id, 'swordsman');
    expect(soldier.current?.fight).toBe(true);
    expect(soldier.active?.kind).toBe('move');
    a.until(() => gap(soldier, dest) < 2, 600);

    // Aseeton työläinen ei saa Taistele-käskyä vaan tavallisen liikkumisen
    expect(setRally(a.w, 0, main.id, { kind: 'fight', at: dest })).toBe(true);
    const worker = trainOne(a, main.id, 'worker');
    expect(worker.current?.fight).toBeUndefined();
    expect(worker.active?.kind).toBe('move');
  });

  it('attack-rally lähettää aseistetun hyökkäämään kohteeseen ja aseettoman liikkumaan', () => {
    const a = arena();
    a.raise('farm', 8, 8);
    const barracks = a.raise('barracks', 14, 22);
    const main = a.w.buildings.find((b) => b.kind === 'main' && b.owner === 0)!;
    const foe = a.put(1, 'swordsman', 34.5, 22.5);
    const rally: RallyPoint = { kind: 'attack', at: { x: foe.x, y: foe.y }, targetId: foe.id };

    expect(setRally(a.w, 0, barracks.id, rally)).toBe(true);
    const soldier = trainOne(a, barracks.id, 'swordsman');
    expect(soldier.active?.kind).toBe('attack');
    expect(soldier.active?.targetId).toBe(foe.id);

    // Aseeton työläinen palaa tavalliseen liikkeeseen
    expect(setRally(a.w, 0, main.id, rally)).toBe(true);
    const worker = trainOne(a, main.id, 'worker');
    expect(worker.active?.kind).toBe('move');
  });

  it('gather-rally (kulta ja puu) käskee työläiset kohteeseen ja muut joukot liikkumaan', () => {
    const a = arena('true', (t) => {
      for (let y = 26; y <= 28; y++) for (let x = 26; x <= 28; x++) t[idx(x, y)] = T.FOREST;
    }, undefined, {
      mines: [{ x: 20, y: 14 }, { x: 34, y: 14 }],
    });
    a.raise('farm', 8, 8);
    a.raise('farm', 8, 12);
    const main = a.w.buildings.find((b) => b.kind === 'main' && b.owner === 0)!;

    // Kauempi kultakaivos: rally ohjaa juuri sinne eikä lähempään kaivokseen
    expect(setRally(a.w, 0, main.id, { kind: 'gather', at: { x: 35, y: 15 }, resource: 'gold' })).toBe(true);
    const goldWorker = trainOne(a, main.id, 'worker');
    expect(goldWorker.gather?.kind).toBe('gold');
    expect(goldWorker.gather?.tile).toBe(idx(34, 14));

    // Ei-työläinen (viestinviejä) gather-rallylla liikkuu pisteeseen
    const messenger = trainOne(a, main.id, 'messenger');
    expect(messenger.gather).toBeNull();
    expect(messenger.active?.kind).toBe('move');

    // Metsä-rally: työläinen menee hakkaamaan puuta
    expect(setRally(a.w, 0, main.id, { kind: 'gather', at: { x: 27.5, y: 27.5 }, resource: 'wood' })).toBe(true);
    const woodWorker = trainOne(a, main.id, 'worker');
    expect(woodWorker.gather?.kind).toBe('wood');
  });

  it('assist-rally auttaa keskeneräistä rakennusta ja palaa liikkeeseen, jos rakennus on jo valmis', () => {
    const a = arena();
    a.raise('farm', 8, 8);
    a.raise('farm', 8, 12);
    const main = a.w.buildings.find((b) => b.kind === 'main' && b.owner === 0)!;
    const site = addBuilding(a.w, 0, 'barracks', 26, 16);
    const siteCenter = { x: site.x + site.size / 2, y: site.y + site.size / 2 };

    expect(setRally(a.w, 0, main.id, { kind: 'assist', at: siteCenter, buildingId: site.id })).toBe(true);
    const helper = trainOne(a, main.id, 'worker');
    expect(helper.build?.id).toBe(site.id);
    expect(helper.build?.repair).toBeFalsy();

    // Kun rakennus on jo valmis, uusi työläinen vain liikkuu kohtaan
    const doneFarm = a.raise('farm', 32, 16);
    const doneCenter = { x: doneFarm.x + doneFarm.size / 2, y: doneFarm.y + doneFarm.size / 2 };
    expect(setRally(a.w, 0, main.id, { kind: 'assist', at: doneCenter, buildingId: doneFarm.id })).toBe(true);
    const mover = trainOne(a, main.id, 'worker');
    expect(mover.build).toBeNull();
    expect(mover.active?.kind).toBe('move');
  });

  it('repair-rally korjaa vaurioitunutta rakennusta ja palaa liikkeeseen täydellä kunnolla', () => {
    const a = arena();
    a.raise('farm', 8, 8);
    a.raise('farm', 8, 12);
    const main = a.w.buildings.find((b) => b.kind === 'main' && b.owner === 0)!;
    const target = a.raise('farm', 26, 16);
    const center = { x: target.x + target.size / 2, y: target.y + target.size / 2 };
    target.hp = Math.floor(target.maxHp * 0.5);

    expect(setRally(a.w, 0, main.id, { kind: 'repair', at: center, buildingId: target.id })).toBe(true);
    const fixer = trainOne(a, main.id, 'worker');
    expect(fixer.build?.id).toBe(target.id);
    expect(fixer.build?.repair).toBe(true);

    // Täysikuntoinen rakennus -> liikekäsky
    target.hp = target.maxHp;
    const mover = trainOne(a, main.id, 'worker');
    expect(mover.build).toBeNull();
    expect(mover.active?.kind).toBe('move');
  });

  it('follow-rally seuraa elossa olevaa omaa joukkoa ja palaa liikkeeseen, jos kohde on kuollut', () => {
    const a = arena();
    a.raise('farm', 8, 8);
    a.raise('farm', 8, 12);
    const barracks = a.raise('barracks', 14, 22);
    const leader = a.put(0, 'swordsman', 30.5, 22.5);

    expect(setRally(a.w, 0, barracks.id, { kind: 'follow', at: { x: leader.x, y: leader.y }, targetId: leader.id })).toBe(true);
    const follower = trainOne(a, barracks.id, 'archer');
    expect(follower.followId).toBe(leader.id);

    // Kohde kuolee -> uusi koulutettu liikkuu viimeiseen rally-pisteeseen
    leader.hp = 0;
    leader.dead = true;
    a.run(2);

    const fallback = trainOne(a, barracks.id, 'archer');
    expect(fallback.followId).toBe(0);
    expect(fallback.active?.kind).toBe('move');
  });

  it('päärakennuksen päivitys (main -> fortress) säilyttää kokoontumispisteen', () => {
    const a = arena();
    a.raise('barracks', 22, 14);
    const main = a.w.buildings.find((b) => b.kind === 'main' && b.owner === 0)!;
    const rally: RallyPoint = { kind: 'move', at: { x: 40.5, y: 20.5 } };
    expect(setRally(a.w, 0, main.id, rally)).toBe(true);

    a.me.gold = 20000;
    a.me.wood = 20000;
    expect(train(a.w, 0, main.id, 'fortress', 0)).toBe('ok');
    a.until(() => main.kind === 'fortress', 2000);

    expect(main.kind).toBe('fortress');
    expect(main.rally).toEqual(rally);
    expect(a.view().buildings.find((b) => b.id === main.id)?.rally).toEqual(rally);
  });
});

describe('verkkoprotokolla (rally)', () => {
  it('hyväksyy kelvolliset rally-viestit (kaikki lajit sekä null)', () => {
    const valid: ClientMessage[] = [
      { t: 'rally', buildingId: 5, rally: null },
      { t: 'rally', buildingId: 5, rally: { kind: 'move', at: { x: 12.5, y: 20 } } },
      { t: 'rally', buildingId: 5, rally: { kind: 'fight', at: { x: 12, y: 20 } } },
      { t: 'rally', buildingId: 5, rally: { kind: 'attack', at: { x: 12, y: 20 }, targetId: 99 } },
      { t: 'rally', buildingId: 5, rally: { kind: 'attack', at: { x: 12, y: 20 }, buildingId: 42 } },
      { t: 'rally', buildingId: 5, rally: { kind: 'gather', at: { x: 12, y: 20 }, resource: 'gold' } },
      { t: 'rally', buildingId: 5, rally: { kind: 'gather', at: { x: 12, y: 20 }, resource: 'wood' } },
      { t: 'rally', buildingId: 5, rally: { kind: 'assist', at: { x: 12, y: 20 }, buildingId: 7 } },
      { t: 'rally', buildingId: 5, rally: { kind: 'repair', at: { x: 12, y: 20 }, buildingId: 7 } },
      { t: 'rally', buildingId: 5, rally: { kind: 'follow', at: { x: 12, y: 20 }, targetId: 11 } },
    ];
    for (const m of valid) expect(parse(m)).toEqual(m);
  });

  it('hylkää virheelliset rally-viestit', () => {
    const invalid: unknown[] = [
      { t: 'rally', rally: null }, // puuttuva buildingId
      { t: 'rally', buildingId: '5', rally: null }, // vääräntyyppinen buildingId
      { t: 'rally', buildingId: -1, rally: null }, // negatiivinen buildingId
      { t: 'rally', buildingId: 5 }, // puuttuva rally
      { t: 'rally', buildingId: 5, rally: 'move' }, // ei olio
      { t: 'rally', buildingId: 5, rally: { kind: 'teleport', at: { x: 5, y: 5 } } }, // tuntematon kind
      { t: 'rally', buildingId: 5, rally: { kind: 'move' } }, // puuttuva at
      { t: 'rally', buildingId: 5, rally: { kind: 'move', at: { x: '5', y: 5 } } }, // virheellinen x
      { t: 'rally', buildingId: 5, rally: { kind: 'move', at: { x: 1e9, y: 5 } } }, // rajojen ulkopuolella
      { t: 'rally', buildingId: 5, rally: { kind: 'gather', at: { x: 5, y: 5 }, resource: 'stone' } }, // väärä resource
      { t: 'rally', buildingId: 5, rally: { kind: 'follow', at: { x: 5, y: 5 }, targetId: 1.5 } }, // ei kokonaisluku
    ];
    for (const m of invalid) expect(parse(m), JSON.stringify(m)).toBeNull();
    // JSON-raaka non-finite
    expect(parseClientMessage('{"t":"rally","buildingId":5,"rally":{"kind":"move","at":{"x":1e999,"y":5}}}')).toBeNull();
  });
});
