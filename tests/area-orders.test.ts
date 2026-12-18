// BAR-tyyliset dynaamiset ympyräaluekäskyt: korjaus, rakennusapu, keruu, hyökkäys, taistelu, UI ja protokolla.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { parseClientMessage } from '../src/net/protocol';
import { addBuilding } from '../src/sim/buildings';
import { T, TPS, idx, type OwnView } from '../src/sim/types';
import { maxHpOf } from '../src/sim/world';
import { areaCursorText, areaGuideText, areaStepIntent, scanAreaTargets } from '../src/ui/area';
import { buildSpecs, isEndless, stepLabel, type Step } from '../src/ui/queue';
import { arena, FOUR, gap } from './arena';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

describe('dynaaminen aluekorjaus (BAR-tyyli)', () => {
  it('korjaa ympyrän sisällä olevat rakennukset, huomaa uuden vaurion työn aikana ja jättää ulkopuolisen rauhaan', () => {
    const a = arena();
    a.me.gold = a.me.wood = 2000;
    const b1 = a.raise('farm', 22, 16);
    const b2 = a.raise('farm', 26, 16);
    const outside = a.raise('farm', 40, 16);
    b1.hp = b1.maxHp - 60;
    outside.hp = outside.maxHp - 60;
    const w = a.put(0, 'worker', 20.5, 16.5);
    a.run(1);

    a.command({
      unitIds: [w.id],
      kind: 'repair',
      points: [{ x: 25, y: 17 }],
      areaRadius: 6,
      then: [{ kind: 'move', points: [{ x: 18.5, y: 24.5 }], strength: 1 }],
    });

    expect(a.own(w)!.area).toMatchObject({ kind: 'repair', radius: 6 });

    // Työläinen aloittaa b1:n korjauksen; b2 vaurioituu vasta työn aikana
    a.until(() => b1.builders === 1, 200);
    b2.hp = b2.maxHp - 50;

    a.until(() => b1.hp === b1.maxHp && b2.hp === b2.maxHp, 1500);
    // Lopuksi työläinen etenee jonon seuraavaan vaiheeseen
    a.until(() => gap(w, { x: 18.5, y: 24.5 }) < 1.5, 400);
    expect(w.area).toBeNull();
    expect(outside.hp).toBe(outside.maxHp - 60);
  });

  it('jakaa useat työläiset eri vaurioituneille rakennuksille ympyrän sisällä', () => {
    const a = arena();
    a.me.gold = a.me.wood = 2000;
    const b1 = a.raise('barracks', 22, 16);
    const b2 = a.raise('barracks', 28, 16);
    b1.hp = b1.maxHp * 0.5;
    b2.hp = b2.maxHp * 0.5;
    const w1 = a.put(0, 'worker', 25.5, 20.5);
    const w2 = a.put(0, 'worker', 25.5, 21.5);
    a.run(1);

    a.command({ unitIds: [w1.id, w2.id], kind: 'repair', points: [{ x: 26, y: 17 }], areaRadius: 8 });
    expect(w1.build?.id).toBeDefined();
    expect(w2.build?.id).toBeDefined();
    expect(w1.build!.id).not.toBe(w2.build!.id);

    a.until(() => b1.hp === b1.maxHp && b2.hp === b2.maxHp, 1500);
    a.run(2);
    expect([w1.area, w2.area]).toEqual([null, null]);
  });

  it('korjaa ympyrässä sekä oman rakennuksen että oman ja liittolaisen koneet', () => {
    const a = arena('true', undefined, undefined, { seats: FOUR });
    const ally = a.w.players[2]!;
    a.me.gold = a.me.wood = 2000;
    ally.gold = ally.wood = 0;

    const b1 = a.raise('farm', 22, 16);
    b1.hp = b1.maxHp - 60;
    const cat = a.put(0, 'catapult', 24.5, 19.5);
    const allyMole = a.put(2, 'mole', 26.5, 17.5);
    const farCat = a.put(0, 'catapult', 44.5, 17.5);
    const catMax = maxHpOf(a.w, cat), moleMax = maxHpOf(a.w, allyMole), farMax = maxHpOf(a.w, farCat);
    cat.hp = catMax * 0.6;
    allyMole.hp = moleMax * 0.7;
    farCat.hp = farMax * 0.5;
    const w = a.put(0, 'worker', 20.5, 17.5);
    a.run(1);

    a.command({ unitIds: [w.id], kind: 'repair', points: [{ x: 24.5, y: 18 }], areaRadius: 6 });
    a.until(() => b1.hp === b1.maxHp && cat.hp === catMax && allyMole.hp === moleMax, 2500);
    a.run(2);

    expect(w.area).toBeNull();
    expect(farCat.hp).toBeLessThan(farMax);
    expect([ally.gold, ally.wood]).toEqual([0, 0]);
  });

  it('ohittaa veden päällä saavuttamattoman lentävän vaunun ja korjaa alueen toisen kohteen', () => {
    const a = arena('true', (t) => {
      for (let y = 14; y <= 24; y++) for (let x = 26; x <= 34; x++) t[idx(x, y)] = T.WATER;
    });
    a.me.gold = a.me.wood = 2000;
    const wagon = a.put(0, 'flyingWagon', 28.5, 19.5);
    const cat = a.put(0, 'catapult', 21.5, 19.5);
    const wagonMax = maxHpOf(a.w, wagon), catMax = maxHpOf(a.w, cat);
    wagon.hp = wagonMax * 0.7;
    cat.hp = catMax * 0.7;
    const w = a.put(0, 'worker', 25.5, 19.5); // lähempänä vaunua (3 ruutua) kuin katapulttia (4 ruutua)
    a.run(1);

    a.command({ unitIds: [w.id], kind: 'repair', points: [{ x: 25, y: 19.5 }], areaRadius: 6 });
    expect(w.build?.unitId).toBe(wagon.id);

    a.until(() => cat.hp === catMax, 1500);
    a.run(2);
    expect(w.area).toBeNull();
    expect(wagon.hp).toBeLessThan(wagonMax);
  });
});

describe('dynaaminen aluerakennus (auta rakentamaan)', () => {
  it('jakaa työläiset eri työmaille, huomaa uuden työmaan ja lopettaa kun alue on valmis', () => {
    const a = arena();
    a.me.gold = a.me.wood = 2000;
    const s1 = addBuilding(a.w, 0, 'farm', 22, 16);
    const s2 = addBuilding(a.w, 0, 'farm', 27, 16);
    const far = addBuilding(a.w, 0, 'farm', 44, 16);
    const w1 = a.put(0, 'worker', 24.5, 20.5);
    const w2 = a.put(0, 'worker', 25.5, 20.5);
    a.run(1);

    a.command({ unitIds: [w1.id, w2.id], kind: 'assist', points: [{ x: 25.5, y: 17 }], areaRadius: 7 });
    expect(w1.build?.id).toBeDefined();
    expect(w2.build?.id).toBeDefined();
    expect(w1.build!.id).not.toBe(w2.build!.id);

    // Lisätään kolmas työmaa alueelle kesken rakentamisen
    a.until(() => s1.progress > 0.2 || s2.progress > 0.2, 400);
    const s3 = addBuilding(a.w, 0, 'wall', 25, 16);

    a.until(() => s1.done && s2.done && s3.done, 2500);
    a.run(2);
    expect([w1.area, w2.area]).toEqual([null, null]);
    expect(far.done).toBe(false);
  });
});

describe('dynaaminen aluekeruu (puu ja kulta)', () => {
  it('hakee vain ympyrän sisällä olevat puut, jakaa työläiset ja siirtyy jonon seuraavaan vaiheeseen kun puut loppuvat', () => {
    const a = arena('true', (t) => {
      // Kaksi puuta ympyrän sisällä ja yksi ulkopuolella
      t[idx(22, 16)] = T.FOREST;
      t[idx(25, 16)] = T.FOREST;
      t[idx(36, 16)] = T.FOREST;
    });
    // Vähennetään puun määrää niin että 2 hakkuukertaa kaataa puun nopeasti
    a.w.chopped.set(idx(22, 16), 190);
    a.w.chopped.set(idx(25, 16), 190);
    const w1 = a.put(0, 'worker', 23.5, 18.5);
    const w2 = a.put(0, 'worker', 24.5, 18.5);
    a.run(1);

    a.command({
      unitIds: [w1.id, w2.id],
      kind: 'gather',
      resource: 'wood',
      points: [{ x: 23.5, y: 16.5 }],
      areaRadius: 4,
      then: [{ kind: 'move', points: [{ x: 18.5, y: 24.5 }], strength: 1 }],
    });

    // Työläiset jakautuvat eri puille
    expect(w1.gather?.tile).not.toBe(w2.gather?.tile);

    a.until(() => a.w.ground[0][idx(22, 16)] === T.GRASS && a.w.ground[0][idx(25, 16)] === T.GRASS, 1200);
    // Kaikki ympyrän puut kaadettu -> kuorma perille ja sitten siirtyminen jonon seuraavaan pisteeseen
    a.until(() => gap(w1, { x: 18.5, y: 24.5 }) < 2 && gap(w2, { x: 18.5, y: 24.5 }) < 2, 1200);
    expect(a.w.ground[0][idx(36, 16)]).toBe(T.FOREST);
    expect([w1.area, w2.area]).toEqual([null, null]);
  });

  it('jakaa työläiset alueen kultakaivoksille ja vaihtaa toiseen kaivokseen ensimmäisen ehtyessä', () => {
    const a = arena('true', undefined, undefined, {
      mines: [
        { x: 22, y: 15, gold: 10 },
        { x: 28, y: 15, gold: 20 },
        { x: 48, y: 15, gold: 500 },
      ],
    });
    const w1 = a.put(0, 'worker', 24.5, 18.5);
    const w2 = a.put(0, 'worker', 25.5, 18.5);
    a.run(1);

    a.command({
      unitIds: [w1.id, w2.id],
      kind: 'gather',
      resource: 'gold',
      points: [{ x: 26, y: 16 }],
      areaRadius: 7,
      then: [{ kind: 'move', points: [{ x: 18.5, y: 24.5 }], strength: 1 }],
    });

    expect(w1.gather?.tile).not.toBe(w2.gather?.tile);

    // Molemmat alueen kaivokset tyhjentyvät ja työläiset päättävät aluekeruun
    a.until(() => a.w.mines[0]!.gold === 0 && a.w.mines[1]!.gold === 0, 1500);
    a.until(() => w1.area === null && w2.area === null, 1000);
    expect(a.w.mines[2]!.gold).toBe(500);
  });
});

describe('dynaaminen aluehyökkäys ja aluetaistelu', () => {
  it('aluehyökkäys tuhoaa ympyrän viholliset ja rakennukset, jättää ulkopuoliset rauhaan ja päättyy puhtaana', () => {
    const a = arena();
    const s1 = a.put(0, 'swordsman', 20.5, 20.5);
    const s2 = a.put(0, 'swordsman', 20.5, 22.5);
    const e1 = a.put(1, 'worker', 28.5, 19.5);
    const e2 = a.put(1, 'worker', 34.5, 23.5);
    const eb = a.raise('farm', 31, 20, 1);
    eb.hp = 60;
    const farEnemy = a.put(1, 'worker', 55.5, 55.5);
    e1.rooted = e2.rooted = farEnemy.rooted = true;
    a.run(1);

    a.command({
      unitIds: [s1.id, s2.id],
      kind: 'attack',
      points: [{ x: 31, y: 21 }],
      areaRadius: 8,
      then: [{ kind: 'move', points: [{ x: 22.5, y: 30.5 }], strength: 1 }],
    });

    a.until(() => e1.dead && e2.dead && eb.hp <= 0, 2000);
    a.until(() => s1.area === null && s2.area === null, 1000);
    a.until(() => gap(s1, { x: 22.5, y: 30.5 }) < 2.5 && gap(s2, { x: 22.5, y: 30.5 }) < 2.5, 1000);
    expect(farEnemy.dead).toBe(false);
  });

  it('aluetaistelu (fight) kytkee taistelutilan, raivaa vihollisyksiköt ympyrästä ja päättyy', () => {
    const a = arena();
    const s1 = a.put(0, 'swordsman', 20.5, 20.5);
    const e1 = a.put(1, 'worker', 29.5, 20.5);
    const e2 = a.put(1, 'worker', 35.5, 20.5);
    e1.rooted = e2.rooted = true;
    a.run(1);

    a.command({ unitIds: [s1.id], kind: 'move', fight: true, points: [{ x: 32, y: 20.5 }], areaRadius: 7 });
    expect(s1.fight).toBe(true);
    a.until(() => e1.dead && e2.dead, 1500);
    a.until(() => s1.area === null && s1.active === null, 1000);
  });

  it('katapultti raivaa aluehyökkäyksellä (ground) metsäruudut ympyrän sisältä', () => {
    const a = arena('true', (t) => {
      t[idx(28, 20)] = T.FOREST;
      t[idx(30, 20)] = T.FOREST;
      t[idx(42, 20)] = T.FOREST;
    });
    const cat = a.put(0, 'catapult', 20.5, 20.5);
    a.run(1);

    a.command({ unitIds: [cat.id], kind: 'attack', ground: true, points: [{ x: 29.5, y: 20.5 }], areaRadius: 3 });
    a.until(() => a.w.ground[0][idx(28, 20)] === T.GRASS && a.w.ground[0][idx(30, 20)] === T.GRASS, 35 * TPS);
    a.until(() => cat.area === null && cat.active === null, 200);
    expect(a.w.ground[0][idx(42, 20)]).toBe(T.FOREST);
  });
});

describe('protokolla ja UI-logiikka aluekäskyille', () => {
  const unit = (id: number, kind: OwnView['kind']): OwnView => ({
    id, kind, x: 10, y: 10, px: 10, py: 10, hp: 100, maxHp: 100, state: 'idle', stance: 'fireAtWill', hold: false,
    fight: false, returnHome: false, repeat: false, job: null, carrying: null, followId: null, queue: [], burrowed: false,
    mana: null, hidden: null, looks: null, thrall: null, live: true, seenAt: 0, missing: false, awaiting: false,
  });

  it('parseClientMessage hyväksyy areaRadius- ja resource-kentät ja hylkää virheelliset', () => {
    const ok = parseClientMessage(JSON.stringify({
      t: 'cmd',
      spec: {
        unitIds: [1], kind: 'repair', points: [{ x: 20, y: 20 }], strength: 1, areaRadius: 7.5,
        then: [{ kind: 'gather', points: [{ x: 30, y: 30 }], strength: 1, areaRadius: 6, resource: 'wood' }],
      },
    }));
    expect(ok).toEqual({
      t: 'cmd',
      spec: {
        unitIds: [1], kind: 'repair', points: [{ x: 20, y: 20 }], strength: 1, areaRadius: 7.5,
        then: [{ kind: 'gather', points: [{ x: 30, y: 30 }], strength: 1, areaRadius: 6, resource: 'wood' }],
      },
    });
    expect(parseClientMessage(JSON.stringify({
      t: 'cmd', spec: { unitIds: [1], kind: 'repair', points: [{ x: 20, y: 20 }], strength: 1, areaRadius: 0 },
    }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({
      t: 'cmd', spec: { unitIds: [1], kind: 'gather', points: [{ x: 20, y: 20 }], strength: 1, areaRadius: 5, resource: 'stone' },
    }))).toBeNull();
  });

  it('buildSpecs, isEndless ja stepLabel käsittelevät aluekäskyt oikein', () => {
    const w = unit(1, 'worker'), s = unit(2, 'swordsman');
    const woodArea: Step = { intent: areaStepIntent('gatherWood', { x: 20, y: 20 }, 6), strength: 1 };
    const repairArea: Step = { intent: areaStepIntent('repair', { x: 25, y: 25 }, 8), strength: 1 };
    const attackArea: Step = { intent: areaStepIntent('attack', { x: 30, y: 30 }, 9), strength: 2 };
    const fightArea: Step = { intent: areaStepIntent('fight', { x: 35, y: 35 }, 7), strength: 1 };

    // Aluekeruu päättyy itsestään, joten sen jälkeen voi jonottaa uusia käskyjä
    expect(isEndless([woodArea])).toBe(false);
    expect(isEndless([{ intent: { type: 'gather', at: { x: 20, y: 20 }, what: 'wood' }, strength: 1 }])).toBe(true);

    expect(buildSpecs([w], [woodArea, repairArea], false)).toEqual([{
      unitIds: [1], kind: 'gather', points: [{ x: 20, y: 20 }], strength: 1, areaRadius: 6, resource: 'wood',
      then: [{ kind: 'repair', points: [{ x: 25, y: 25 }], strength: 1, areaRadius: 8 }],
    }]);
    expect(buildSpecs([s], [attackArea, fightArea], true)).toEqual([{
      unitIds: [2], kind: 'attack', points: [{ x: 30, y: 30 }], strength: 2, areaRadius: 9, append: true,
      then: [{ kind: 'move', points: [{ x: 35, y: 35 }], strength: 1, fight: true, areaRadius: 7 }],
    }]);

    expect(stepLabel(repairArea.intent)).toBe('Aluekorjaus');
    expect(stepLabel(woodArea.intent)).toContain('alue');
    expect(stepLabel(fightArea.intent)).toBe('Aluetaistelu');
  });

  it('scanAreaTargets laskee ympyrän kohteet oikein ja vihjeet kääntyvät suomeksi ja englanniksi', () => {
    const a = arena('true', (t) => {
      t[idx(22, 22)] = T.FOREST;
      t[idx(23, 22)] = T.FOREST;
      t[idx(40, 40)] = T.FOREST;
    }, undefined, { mines: [{ x: 22, y: 16 }] });
    const b1 = a.raise('farm', 20, 20);
    b1.hp = 50;
    a.raise('farm', 40, 40).hp = 50;
    addBuilding(a.w, 0, 'farm', 24, 20);
    a.run(1);
    const v = a.view();

    expect(scanAreaTargets(v, 'repair', { x: 21, y: 21 }, 5).count).toBe(1);
    expect(scanAreaTargets(v, 'assist', { x: 25, y: 21 }, 5).count).toBe(1);
    expect(scanAreaTargets(v, 'gatherWood', { x: 22.5, y: 22.5 }, 3).forestCount).toBe(2);
    expect(scanAreaTargets(v, 'gatherGold', { x: 23, y: 17 }, 4).count).toBe(1);

    setLang('fi');
    expect(areaGuideText('repair').title).toContain('Aluekorjaus');
    expect(areaCursorText('repair', scanAreaTargets(v, 'repair', { x: 21, y: 21 }, 5), 5, true)).toContain('1 rakennus');
    setLang('en');
    expect(areaGuideText('repair').title).toContain('Area repair');
    expect(areaCursorText('repair', scanAreaTargets(v, 'repair', { x: 21, y: 21 }, 5), 5, true)).toContain('1 building');
    setLang('fi');
  });

  it('scanAreaTargets ja areaCursorText tunnistavat omat ja liittolaisen koneet, ohittavat kaivautuneen M.O.L.E:n ja muotoilevat tekstit oikein', () => {
    const a = arena('true', undefined, undefined, { seats: FOUR });
    const b1 = a.raise('farm', 12, 20);
    b1.hp = 50;
    const ownCat = a.put(0, 'catapult', 21.5, 16.5);
    ownCat.hp = maxHpOf(a.w, ownCat) * 0.5;
    const allyWagon = a.put(2, 'flyingWagon', 22.5, 16.5);
    allyWagon.hp = maxHpOf(a.w, allyWagon) * 0.5;
    const burrowedMole = a.put(0, 'mole', 21.5, 17.5);
    burrowedMole.hp = maxHpOf(a.w, burrowedMole) * 0.5;
    burrowedMole.burrowed = true;
    burrowedMole.wantBurrow = true;
    a.put(0, 'catapult', 21.5, 15.5); // ehjä kone
    a.run(1);
    const v = a.view();

    const oneMachine = scanAreaTargets(v, 'repair', { x: 21.5, y: 16.5 }, 0.8);
    expect(oneMachine).toMatchObject({ count: 1, machines: 1 });

    const twoMachines = scanAreaTargets(v, 'repair', { x: 22, y: 16.5 }, 2.5);
    expect(twoMachines).toMatchObject({ count: 2, machines: 2 });

    const onlyBuilding = scanAreaTargets(v, 'repair', { x: 13, y: 21 }, 2.5);
    expect(onlyBuilding).toMatchObject({ count: 1, machines: 0 });

    const both = scanAreaTargets(v, 'repair', { x: 18, y: 18.5 }, 7);
    expect(both).toMatchObject({ count: 3, machines: 2 });

    const none = scanAreaTargets(v, 'repair', { x: 60, y: 60 }, 3);
    expect(none).toMatchObject({ count: 0, machines: 0 });

    setLang('fi');
    expect(areaCursorText('repair', oneMachine, 1, true)).toBe('Aluekorjaus: 1 kone (säde 1)');
    expect(areaCursorText('repair', twoMachines, 3, true)).toBe('Aluekorjaus: 2 konetta (säde 3)');
    expect(areaCursorText('repair', onlyBuilding, 3, true)).toBe('Aluekorjaus: 1 rakennus (säde 3)');
    expect(areaCursorText('repair', both, 7, true)).toBe('Aluekorjaus: 3 kohdetta (säde 7)');
    expect(areaCursorText('repair', none, 3, true)).toBe('Aluekorjaus: 0 kohdetta (säde 3)');

    setLang('en');
    expect(areaCursorText('repair', oneMachine, 1, true)).toBe('Area repair: 1 machine (radius 1)');
    expect(areaCursorText('repair', twoMachines, 3, true)).toBe('Area repair: 2 machines (radius 3)');
    expect(areaCursorText('repair', onlyBuilding, 3, true)).toBe('Area repair: 1 building (radius 3)');
    expect(areaCursorText('repair', both, 7, true)).toBe('Area repair: 3 targets (radius 7)');
    expect(areaCursorText('repair', none, 3, true)).toBe('Area repair: 0 targets (radius 3)');
    setLang('fi');
  });
});
