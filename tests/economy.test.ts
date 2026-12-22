import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { BIG_MINE_GOLD, BIG_MINE_SIZE, BIG_MINE_WORKERS, BUILDINGS, MINE_GOLD, MINE_WORKERS, QUEUE_MAX, TRAINING } from '../src/sim/data';
import { syncHoldings } from '../src/sim/belief';
import { cancelBuild, cancelTrain, canTrain, setRally, train } from '../src/sim/buildings';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { TREE_WOOD } from '../src/sim/workers';
import { createGame } from '../src/sim/game';
import { T, TPS, idx, passable, type CommandSpec, type ProductKind, type Vec } from '../src/sim/types';
import type { Building, Unit } from '../src/sim/world';
import { DUEL, arena, gap, river, type Arena } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
const MINE = { x: 20, y: 15 };
const withMine = (): Arena => arena('true', undefined, undefined, { mines: [MINE] });
const build = (building: 'main' | 'barracks' | 'farm', x: number, y: number): Partial<CommandSpec> => ({ kind: 'build', building, points: [p(x, y)] });
const rich = (a: Arena): void => { a.me.gold = 5000; a.me.wood = 5000; };
const order = (a: Arena, b: Building, kind: ProductKind) => { const r = train(a.w, 0, b.id, kind, a.b.resources.foodUsed); syncHoldings(a.w, a.b); return r; };
/** Vihollisen työläiset kaivokselle suoraan ilman lähettiä. */
const toMine = (a: Arena, us: Unit[]): void => {
  const o = makeOrder(a.w, us[0].owner, { unitIds: us.map((u) => u.id), kind: 'gather', points: [p(20.5, 15.5)] }, us, a.w.ground[us[0].team].slice());
  for (const u of us) receiveOrder(a.w, u, o);
};
const standsOk = (a: Arena): void => { for (const u of a.w.units) if (!passable(a.w.ground[0][idx(Math.floor(u.x), Math.floor(u.y))])) throw new Error(`${u.kind} esteessä`); };

describe('kulta ja puu', () => {
  it('työläinen kiertää itse kaivoksen ja päärakennuksen väliä', () => {
    const a = withMine();
    const u = a.put(0, 'worker', 18.5, 19.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [p(20.5, 15.5)] });
    expect(a.own(u)).toMatchObject({ job: 'gold', state: 'moving', carrying: null });
    const reached = a.until(() => !u.active);
    const worked = a.until(() => u.carrying === 'gold');
    expect(worked).toBeGreaterThanOrEqual(4 * TPS - 1);
    expect(a.me.gold).toBe(0);
    expect(reached).toBeGreaterThan(10);
    a.until(() => a.me.gold === 10);
    expect(a.own(u)!.carrying).toBeNull();
    a.run(60 * TPS);
    expect(a.me.gold).toBeGreaterThan(80);
    expect(a.view().resources.gold).toBe(a.me.gold);
  });

  it('viisi työläistä ei jumitu eikä seiso samassa paikassa, ja ylimääräiset jäävät jouten', () => {
    const a = withMine();
    const us = Array.from({ length: 8 }, (_, i) => a.put(0, 'worker', 18.5, 11.5 + i));
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [p(20.5, 15.5)] });
    expect(us.filter((u) => u.gather?.kind === 'gold')).toHaveLength(MINE_WORKERS);
    expect(us.filter((u) => u.gather === null)).toHaveLength(3);
    expect(a.view().mines[0]).toMatchObject({ gold: MINE_GOLD, maxGold: MINE_GOLD, workers: MINE_WORKERS, maxWorkers: MINE_WORKERS, live: true });
    expect(a.texts()).toContain(`Kultakaivoksessa on jo ${MINE_WORKERS} työläistä.`);
    let spread = 0;
    a.run(60 * TPS, () => { spread = Math.max(spread, new Set(us.filter((u) => u.worked > 0).map((u) => `${Math.floor(u.x)},${Math.floor(u.y)}`)).size); standsOk(a); });
    expect(a.me.gold).toBeGreaterThan(5 * 70);
    expect(spread).toBeGreaterThanOrEqual(4);
    // Kun yksi lopettaa, yksi vapaa mahtuu tilalle.
    const active = us.find((u) => u.gather?.kind === 'gold')!, idle = us.find((u) => u.gather === null)!;
    a.command({ unitIds: [active.id], kind: 'stop' });
    expect(a.view().mines[0].workers).toBe(MINE_WORKERS - 1);
    a.command({ unitIds: [idle.id], kind: 'gather', points: [p(20.5, 15.5)] });
    expect(idle.gather?.kind).toBe('gold');
    expect(a.view().mines[0].workers).toBe(MINE_WORKERS);
  });

  it('kaivokselle matkalla olevat viholliset eivät vie paikkoja, vaan kaivamaan ehtineet', () => {
    const a = arena('true', undefined, undefined, { mines: [MINE], seats: DUEL }), tile = idx(MINE.x, MINE.y);
    const foes = Array.from({ length: MINE_WORKERS }, (_, i) => a.put(1, 'worker', 60.5, 11.5 + i));
    toMine(a, foes);
    expect(foes.every((u) => u.gather?.tile === tile && !u.gather.held)).toBe(true);
    const us = Array.from({ length: MINE_WORKERS }, (_, i) => a.put(0, 'worker', 18.5, 11.5 + i));
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [p(20.5, 15.5)] });
    expect(us.every((u) => u.gather?.tile === tile)).toBe(true);
    expect(a.view(0).mines[0].workers).toBe(MINE_WORKERS);
    a.until(() => us.every((u) => u.gather?.held));
    // Perillä paikat ovat täynnä: viholliset jäävät jouten, omat kaivavat.
    a.until(() => foes.every((u) => u.gather === null), 2000);
    expect(foes.every((u) => gap(u, p(21, 16)) < 12)).toBe(true); // kävelivät perille asti
    a.run(30 * TPS);
    expect(us.every((u) => u.gather?.held)).toBe(true);
    expect(a.me.gold).toBeGreaterThan(0);
  });

  it('kaivamassa olevat viholliset vievät paikat', () => {
    const a = arena('true', undefined, undefined, { mines: [MINE], seats: DUEL }), tile = idx(MINE.x, MINE.y);
    const foes = Array.from({ length: MINE_WORKERS }, (_, i) => a.put(1, 'worker', 23.5, 11.5 + i));
    toMine(a, foes);
    a.until(() => foes.every((u) => u.gather?.held));
    expect(a.view(0).mines[0].workers).toBe(MINE_WORKERS);
    const u = a.put(0, 'worker', 18.5, 14.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [p(20.5, 15.5)] });
    expect(u.gather).toBeNull();
    expect(a.texts()).toContain(`Kultakaivoksessa on jo ${MINE_WORKERS} työläistä.`);
    // Yksi lopettaa: paikka vapautuu.
    foes[0].gather = null;
    a.command({ unitIds: [u.id], kind: 'gather', points: [p(20.5, 15.5)] });
    expect(u.gather?.tile).toBe(tile);
  });

  it('uusi työläinen ei lähde itse kaivokselle vaan odottaa päärakennuksen vieressä, kunnes kokoontumispiste lähettää sen', () => {
    const a = arena('true', undefined, undefined, { mines: [MINE, { x: 28, y: 15 }] });
    rich(a);
    const main = a.w.buildings[0];
    expect(order(a, main, 'worker')).toBe('ok');
    a.run(TRAINING.worker.seconds * TPS);
    const idle = a.w.units.find((u) => u.kind === 'worker')!;
    expect(idle.gather).toBeNull();
    a.run(10 * TPS);
    expect(a.own(idle)).toMatchObject({ job: null, state: 'idle' });
    expect(gap(idle, { x: main.x + main.size / 2, y: main.y + main.size / 2 })).toBeLessThan(main.size);
    expect(setRally(a.w, 0, main.id, { kind: 'gather', at: p(28.5, 15.5), resource: 'gold' })).toBe(true);
    expect(order(a, main, 'worker')).toBe('ok');
    a.run(TRAINING.worker.seconds * TPS);
    const sent = a.w.units.find((u) => u.kind === 'worker' && u !== idle)!;
    expect(sent.gather).toEqual({ kind: 'gold', tile: idx(28, 15) });
    expect(idle.gather).toBeNull();
  });

  it('kultakaivoksesta saa enintään 6500 kultaa, kaivos jää tyhjänä kartalle ja työläiset jäävät jouten', () => {
    const a = withMine();
    const mine = a.w.mines[0];
    expect(mine.gold).toBe(MINE_GOLD);
    mine.gold = 30;
    const us = Array.from({ length: 5 }, (_, i) => a.put(0, 'worker', 19.5, 14.5 + i * 0.5));
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [p(20.5, 15.5)] });
    a.until(() => mine.gold === 0 && us.every((u) => !u.gather && !u.carrying), 1000);
    expect(a.me.gold).toBe(30);
    expect(a.w.ground[0][idx(MINE.x, MINE.y)]).toBe(T.MINE); // jää kartalle esteeksi
    expect(a.view().mines[0]).toMatchObject({ gold: 0, workers: 0, live: true });
    expect(a.texts().filter((t) => t === 'Kultakaivos on ehtynyt.')).toHaveLength(1);
    // Tyhjään kaivokseen käskeminen hylätään.
    a.command({ unitIds: [us[0].id], kind: 'gather', points: [p(20.5, 15.5)] });
    expect(us[0].gather).toBeNull();
    expect(a.texts()).toContain('Kultakaivos on tyhjä.');
  });

  it('iso 3×3-kultakaivos sisältää 20 000 kultaa, mahtuu 8 työläistä ja toimii kaikista 9 ruudusta', () => {
    const bigMine = { x: 20, y: 14, size: BIG_MINE_SIZE, gold: BIG_MINE_GOLD, maxWorkers: BIG_MINE_WORKERS, big: true };
    const a = arena('true', undefined, undefined, { mines: [bigMine] });
    expect(a.w.mines[0]).toMatchObject({ size: 3, gold: 20000, maxGold: 20000, maxWorkers: 8, big: true });
    expect(a.view().mines[0]).toMatchObject({ size: 3, gold: 20000, maxGold: 20000, workers: 0, maxWorkers: 8, big: true, live: true });
    // Klikkaus 3×3-kaivoksen oikeasta alakulmasta (x+2, y+2) kohdistaa työläiset oikein.
    const us = Array.from({ length: 10 }, (_, i) => a.put(0, 'worker', 18.5, 10.5 + i));
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [p(22.5, 16.5)] });
    expect(us.filter((u) => u.gather?.kind === 'gold')).toHaveLength(BIG_MINE_WORKERS);
    expect(us.filter((u) => u.gather === null)).toHaveLength(2);
    expect(a.view().mines[0]).toMatchObject({ workers: 8, maxWorkers: 8 });
    expect(a.texts()).toContain('Isossa kultakaivoksessa on jo 8 työläistä.');

    // Ehtyminen antaa ison kultakaivoksen viestit.
    a.w.mines[0].gold = 20;
    a.until(() => a.w.mines[0].gold === 0 && us.every((u) => !u.gather && !u.carrying), 1200);
    expect(a.texts()).toContain('Iso kultakaivos on ehtynyt.');
    a.command({ unitIds: [us[0].id], kind: 'gather', points: [p(22.5, 16.5)] });
    expect(a.texts()).toContain('Iso kultakaivos on tyhjä.');
  });

  it('kaivoksen tila noudattaa sumun sääntöjä: pimeässä näkyy viimeksi nähty tilanne kunnes scout tuo uuden', () => {
    const far = { x: 55, y: 15 };
    const a = arena('true', undefined, undefined, { mines: [far] });
    const m = a.w.mines[0];
    // Aluksi kaivos ei ole valossa: näkyy kartalta alkuperäisellä tilalla.
    expect(a.view().mines[0]).toMatchObject({ gold: MINE_GOLD, workers: 0, live: false });
    // Vihollinen tyhjentää kaivoksen pimeässä: pelaaja ei näe muutosta vielä.
    m.gold = 0;
    a.run(5);
    expect(a.view().mines[0]).toMatchObject({ gold: MINE_GOLD, workers: 0, live: false });
    // Oma scout käy katsomassa kaivosta ja palaa tukikohtaan: tieto päivittyy.
    const scout = a.put(0, 'scout', 53.5, 15.5);
    a.run(10);
    scout.x = scout.post.x = a.me.base.x; scout.y = scout.post.y = a.me.base.y;
    a.run(15);
    expect(a.view().mines[0]).toMatchObject({ gold: 0, workers: 0, live: false });
  });

  it('puu loppuu sadan jälkeen, ruudusta tulee ruohoa ja työ jatkuu seuraavassa', () => {
    const a = arena('true', (t) => { for (let y = 12; y < 20; y++) t[idx(21, y)] = T.FOREST; });
    const us = [0, 1].map((i) => a.put(0, 'worker', 18.5, 18.5 + i));
    a.command({ unitIds: us.map((u) => u.id), kind: 'gather', points: [p(21.5, 15.5)] });
    expect(us[0].gather!.tile).not.toBe(us[1].gather!.tile); // kumpikin oman puunsa luo
    const first = us[0].gather!.tile;
    const version = a.view().liveTerrainVersion;
    a.until(() => a.w.ground[0][first] === T.GRASS, 10000);
    expect(a.view().liveTerrain[first]).toBe(T.GRASS);
    expect(a.view().liveTerrainVersion).toBeGreaterThan(version);
    expect(a.view().chart.terrain[first]).toBe(T.FOREST);
    a.until(() => us[0].gather!.tile !== first && us[0].worked > 0);
    expect(a.me.wood).toBeGreaterThanOrEqual(90);
    expect(a.me.wood % 10).toBe(0);
  });

  it('kun puut loppuvat, työläinen kertoo siitä ja jää jouten', () => {
    const a = arena('true', (t) => { t[idx(21, 15)] = T.FOREST; });
    const u = a.put(0, 'worker', 18.5, 18.5);
    a.w.chopped.set(idx(21, 15), TREE_WOOD - 10);
    a.command({ unitIds: [u.id], kind: 'gather', points: [p(21.5, 15.5)] });
    a.until(() => a.me.wood === 10);
    a.run(5);
    expect(a.own(u)!.job).toBeNull();
    expect(a.texts()).toContain('Työläinen ei löydä lisää puita.');
  });

  it('kierros jatkuu näkymättömissä, ja ilman päärakennusta kuorma odottaa', () => {
    const a = arena('true', undefined, undefined, { mines: [{ x: 45, y: 15 }] });
    const main = a.w.buildings[0];
    const u = a.put(0, 'worker', 20.5, 18.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [p(45.5, 15.5)] });
    a.until(() => !a.own(u)!.live);
    a.until(() => a.me.gold === 20);
    main.hp = 0;
    a.until(() => u.carrying === 'gold' && !u.goal);
    a.run(200);
    expect([a.me.gold, u.carrying]).toEqual([20, 'gold']);
    a.raise('main', 50, 20);
    a.until(() => a.me.gold === 30, 400);
  });

  it('kaukaiselle työläiselle työkäsky kulkee lähetin mukana', () => {
    const a = withMine();
    rich(a);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    a.put(0, 'messenger', a.me.king.x + 0.5, a.me.king.y);
    const u = a.put(0, 'worker', 45.5, 15.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [p(20.5, 15.5)] });
    expect(a.view().pending[0]).toMatchObject({ kind: 'gather', points: [p(21, 16)] });
    expect(u.gather).toBeNull();
    expect(a.view().routes[0]).toMatchObject({ confirmed: false, stops: [{ kind: 'gather', at: p(21, 16) }] });
    a.until(() => u.gather !== null);
    expect(gap(u, a.me.king)).toBeGreaterThan(20);
    const v = a.put(0, 'worker', 55.5, 40.5);
    a.command({ unitIds: [v.id], ...build('farm', 50, 40) });
    expect(a.view().pending.at(-1)).toMatchObject({ kind: 'build', points: [p(50, 40)] });
    a.until(() => a.w.buildings.length === 2);
    expect(a.view().buildings[1]).toMatchObject({ kind: 'farm', x: 50, y: 40 }); // työmaa näkyy aina
  });
});

describe('rakentaminen', () => {
  it('maksaa koko hinnan, kun työ alkaa paikalla, ja nopeudet lasketaan yhteen', () => {
    const seconds = (workers: number, king: boolean): number => {
      const a = arena('true', undefined, undefined, { main: false });
      rich(a);
      const us = Array.from({ length: workers }, (_, i) => a.put(0, 'worker', 22.5, 13.5 + i));
      const ids = [...us.map((u) => u.id), ...(king ? [a.me.king.id] : [])];
      a.command({ unitIds: ids, ...build('main', 18, 14) });
      expect(a.me.gold).toBe(5000);
      a.until(() => a.w.buildings.length === 1);
      expect([a.me.gold, a.me.wood]).toEqual([4600, 4800]); // koko hinta veloitetaan aloitettaessa
      const b = a.w.buildings[0];
      a.until(() => b.builders === ids.length);
      const [t, from] = [a.w.tick, b.progress];
      a.until(() => b.done);
      expect([a.me.gold, a.me.wood]).toEqual([4600, 4800]); // rakentaminen ei kuluta enempää
      expect(b.hp).toBeCloseTo(1500, 6);
      expect(b.hp).toBeLessThanOrEqual(1500);
      expect(a.texts()).toContain('Päärakennus valmistui.');
      return (a.w.tick - t) / TPS / (1 - from);
    };
    expect(seconds(1, false)).toBeCloseTo(90, 0);
    expect(seconds(3, false)).toBeCloseTo(90 / 2.2, 0);
    expect(seconds(0, true)).toBeCloseTo(30, 0);
    expect(seconds(2, true)).toBeCloseTo(90 / 4.6, 0);
  });

  it('valmiin rakennuksen pisteet eivät ylitä täyttä', () => {
    for (const kind of ['farm', 'barracks', 'main'] as const) for (const n of [1, 2, 3]) {
      const a = arena('true', undefined, undefined, { main: false });
      rich(a);
      const us = Array.from({ length: n }, (_, i) => a.put(0, 'worker', 22.5, 13.5 + i));
      a.command({ unitIds: us.map((u) => u.id), ...build(kind, 18, 14) });
      a.until(() => {
        const b = a.view().buildings[0];
        if (b) expect(b.hp).toBeLessThanOrEqual(b.maxHp);
        return b?.progress === 1;
      });
      expect(a.view().buildings[0].hp).toBe(BUILDINGS[kind].hp);
    }
  });

  it('työmaa estää kulun heti, sen alla seisovat väistyvät, ja keskeneräistä voi jatkaa', () => {
    const a = arena();
    rich(a);
    const u = a.put(0, 'worker', 18.5, 18.5);
    const idle = [0, 1, 2].map((i) => a.put(0, 'swordsman', 20.5 + i, 20.5));
    a.command({ unitIds: [u.id], ...build('barracks', 20, 19) });
    a.until(() => a.w.buildings.length === 2, 400);
    for (const s of idle) expect(a.w.ground[0][idx(Math.floor(s.x), Math.floor(s.y))]).toBe(T.GRASS);
    const b = a.w.buildings[1];
    a.until(() => b.progress > 0.3);
    expect(b.hp).toBeCloseTo(800 * (0.1 + 0.9 * b.progress), 3);
    a.command({ unitIds: [u.id], kind: 'stop' });
    a.run(20);
    const was = b.progress;
    a.run(60);
    expect(b.progress).toBe(was);
    expect(a.view().buildings[1]).toMatchObject({ builders: 0 });
    const king = a.me.king;
    a.command({ unitIds: [king.id], kind: 'assist', buildingId: b.id }); // kuningas auttaa myös parakeissa
    a.until(() => b.done);
    a.run(1);
    expect(king.build).toBeNull();
  });

  it('kuningas aloittaa vain päärakennuksen', () => {
    const a = arena();
    rich(a);
    const king = a.me.king;
    a.command({ unitIds: [king.id], ...build('farm', 20, 20) });
    expect(king.build).toBeNull();
    expect(a.texts()).toEqual(['Kuningas voi aloittaa vain päärakennuksen.']);
    const u = a.put(0, 'worker', 25.5, 18.5);
    a.command({ unitIds: [king.id, u.id], ...build('farm', 20, 20) }); // työläinen aloittaa, kuningas auttaa
    a.until(() => a.w.buildings[1]?.builders === 2);
  });

  it('rahan puute ja varattu paikka estävät aloituksen, ja loki kertoo syyn vain, jos rakentaja näkyy', () => {
    const a = arena();
    const u = a.put(0, 'worker', 18.5, 18.5);
    a.command({ unitIds: [u.id], ...build('farm', 20, 20) });
    a.until(() => !u.current);
    expect(a.texts()).toEqual(['Kulta ei riitä. Maatila maksaa 60 kultaa ja 60 puuta.']);
    a.me.gold = 60;
    a.command({ unitIds: [u.id], ...build('farm', 20, 20) });
    a.until(() => !u.current);
    expect(a.texts().at(-1)).toBe('Puu ei riitä. Maatila maksaa 60 kultaa ja 60 puuta.');
    rich(a);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    const v = a.put(0, 'worker', 25.5, 25.5);
    a.command({ unitIds: [u.id], ...build('farm', 20, 20) });
    a.command({ unitIds: [v.id], ...build('farm', 21, 21) }); // pelaaja tilasi päällekkäin
    a.until(() => !v.current && a.w.buildings.length === 2);
    a.until(() => !u.current && !v.current);
    expect(a.w.buildings).toHaveLength(2);
    expect(a.texts()).toContain('Rakennuspaikka ei ole vapaa.');
    const far = a.put(0, 'worker', 60.5, 60.5);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    a.me.gold = 0;
    const said = a.texts().filter((t) => t.startsWith('Kulta')).length;
    a.command({ unitIds: [far.id], ...build('farm', 64, 60) });
    a.until(() => far.received.size > 0 && !far.current);
    expect(a.texts().filter((t) => t.startsWith('Kulta'))).toHaveLength(said);
  });

  it('keskeneräisen työmaan voi perua: rakentamaton osuus ja jonoon maksetut palautetaan, ruudut vapautuvat ja rakentaja jatkaa', () => {
    const a = arena();
    a.me.gold = 1000; a.me.wood = 1000;
    const u = a.put(0, 'worker', 18.5, 18.5);
    a.command({ unitIds: [u.id], ...build('barracks', 20, 19) });
    a.until(() => a.w.buildings.length === 2);
    const { gold, wood } = BUILDINGS.barracks.cost;
    expect([a.me.gold, a.me.wood]).toEqual([1000 - gold, 1000 - wood]); // koko hinta heti
    const site = a.w.buildings[1]!;
    a.until(() => site.progress >= 0.25);
    expect([a.me.gold, a.me.wood]).toEqual([1000 - gold, 1000 - wood]); // rakentaminen ei kuluta lisää
    // Valmista päärakennusta ei voi perua.
    expect(cancelBuild(a.w, 0, a.w.buildings[0]!.id)).toBe(false);
    // Jonoon maksettu kohta palautetaan kokonaan, maksamattomasta ei mitään.
    site.queue.push({ kind: 'swordsman', left: 10, total: 10, cost: { gold: 60, wood: 0 } }, { kind: 'archer', left: 10, total: 10, cost: { gold: 0, wood: 0 }, unpaid: true });
    const progress = site.progress, before = [a.me.gold, a.me.wood];
    expect(cancelBuild(a.w, 0, site.id)).toBe(true);
    expect(a.w.buildings).toHaveLength(1);
    expect(a.w.ground[0][idx(20, 19)]).toBe(T.GRASS);
    expect([a.me.gold, a.me.wood]).toEqual([before[0] + Math.round(gold * (1 - progress)) + 60, before[1] + Math.round(wood * (1 - progress))]);
    a.run(5);
    expect(u.build).toBeNull();
  });

  it('canPlace tuntee esteet ja tuntemattoman alueen pelaajan kartalta', () => {
    const g = createGame('paikka');
    const b = g.view().base, at = { x: Math.floor(b.x) - 1, y: Math.floor(b.y) - 1 };
    expect(g.canPlace('main', at)).toBe('ok');
    expect(g.canPlace('main', { x: at.x + 0.5, y: at.y })).toBe('blocked');
    expect(g.canPlace('farm', { x: 95, y: 40 })).toBe('blocked');
    expect(g.canPlace('farm', { x: 48, y: 48 })).toBe('unknown');
    const mine = g.view().chart.terrain.indexOf(T.MINE);
    expect(g.canPlace('farm', { x: mine % 96, y: Math.floor(mine / 96) })).toBe('blocked');
  });

  it('joukko kiertää matkalleen nousseen rakennuksen eikä pysähdy siihen', () => {
    const a = arena('true', river);
    const us = [0, 1, 2].map((i) => a.put(0, i === 1 ? 'archer' : 'swordsman', 20.5, 38.5 + i));
    const chief = a.me.king;
    chief.x = chief.post.x = 20.5; chief.y = chief.post.y = 36.5;
    a.run(1);
    a.command({ unitIds: us.map((u) => u.id), points: [p(36.5, 39.5)] });
    a.run(20);
    a.raise('barracks', 27, 38);
    a.until(() => { standsOk(a); return us.every((u) => !u.active); });
    for (const u of us) { expect(u.blocked).toBe(false); expect(gap(u, p(36.5, 39.5))).toBeLessThan(2); }
  });
});

describe('kuorman palautus', () => {
  const loaded = (a: Arena): Unit => {
    const u = a.put(0, 'worker', 22.5, 18.5);
    a.command({ unitIds: [u.id], kind: 'gather', points: [p(20.5, 15.5)] });
    a.until(() => u.carrying === 'gold');
    return u;
  };

  it('liikekäskyn jälkeen työläinen jää perille kuorma olalla, ja palautuskäsky vie sen varastoon', () => {
    const a = withMine(), u = loaded(a), { gold } = a.me;
    a.command({ unitIds: [u.id], points: [p(28.5, 24.5)] });
    a.until(() => !u.current);
    a.run(5 * TPS);
    expect(u.carrying).toBe('gold');
    expect(gap(u, p(28.5, 24.5))).toBeLessThan(1);
    a.command({ unitIds: [u.id], kind: 'deliver', points: [p(28.5, 24.5)], resource: 'gold' });
    a.until(() => u.carrying === null);
    expect(a.me.gold).toBe(gold + 10);
    a.run(5 * TPS);
    expect([u.current, u.gather]).toEqual([null, null]);
  });

  it('rakentamisen jälkeen kuorma viedään itse, vaikka välissä olisi annettu liikekäsky', () => {
    const a = withMine(), u = loaded(a);
    a.command({ unitIds: [u.id], points: [p(26.5, 24.5)] });
    a.until(() => !u.current);
    rich(a);
    a.command({ unitIds: [u.id], ...build('farm', 28, 24) });
    a.until(() => a.w.buildings.some((b) => b.kind === 'farm' && b.done));
    expect(u.carrying).toBe('gold');
    const { gold } = a.me;
    a.until(() => u.carrying === null);
    expect(a.me.gold).toBe(gold + 10);
    a.until(() => !u.current);
  });

  it('haku, rakentaminen välissä: kuorma säilyy ja haku jatkuu', () => {
    const a = withMine(), u = loaded(a);
    rich(a);
    a.command({ unitIds: [u.id], ...build('farm', 24, 20) });
    a.until(() => a.w.buildings.some((b) => b.kind === 'farm' && b.done));
    expect(u.carrying).toBe('gold');
    const { gold } = a.me;
    a.until(() => a.me.gold === gold + 10);
    a.until(() => u.carrying === 'gold');
  });

  it('klikattu varasto on kohde, ja kultaa kantava vie kuormansa sahan sijaan päärakennukseen', () => {
    const a = withMine();
    const far = a.raise('main', 34, 14), mill = a.raise('lumberMill', 28, 22), u = loaded(a);
    a.command({ unitIds: [u.id], kind: 'deliver', points: [], buildingId: far.id });
    a.until(() => u.carrying === null);
    expect(u.x).toBeGreaterThan(32);
    const v = loaded(a);
    a.command({ unitIds: [v.id], kind: 'deliver', points: [], buildingId: mill.id });
    a.until(() => v.carrying === null);
    expect(gap(v, p(15.5, 15.5))).toBeLessThan(5);
  });

  it('hakeva työläinen jatkaa hakua palautuksen jälkeen, ja jono alkaa vasta kuorman jälkeen', () => {
    const a = withMine(), u = loaded(a);
    a.command({ unitIds: [u.id], kind: 'deliver', points: [p(20, 15)], resource: 'gold' });
    a.until(() => u.carrying === null);
    a.until(() => u.carrying === 'gold');
    a.command({ unitIds: [u.id], kind: 'deliver', points: [p(20, 15)], resource: 'gold', then: [{ kind: 'move', points: [p(26.5, 26.5)] }] });
    a.until(() => gap(u, p(26.5, 26.5)) < 1);
    expect(u.carrying).toBeNull();
  });

  it('ilman kuormaa tai varastoa palautus raukeaa', () => {
    const a = withMine(), u = a.put(0, 'worker', 22.5, 18.5);
    a.command({ unitIds: [u.id], kind: 'deliver', points: [p(20, 15)], resource: 'gold' });
    a.run(2);
    expect(u.current).toBeNull();
  });
});

describe('kouluttaminen', () => {
  it('hinta ja ruoka menevät vasta koulutuksen alkaessa, jono on QUEUE_MAX:n mittainen ja peruminen palauttaa jäljellä olevan osuuden', () => {
    const a = arena();
    a.me.gold = 1000;
    const main = a.w.buildings[0];
    expect(order(a, main, 'swordsman')).toBe('notPossible');
    for (let i = 0; i < QUEUE_MAX; i++) expect(order(a, main, 'worker')).toBe('ok');
    expect(a.me.gold).toBe(950); // vain jonon kärki on aloitettu ja maksettu
    expect(a.view().resources).toMatchObject({ foodUsed: 1, foodCap: 10 });
    expect(main.queue.map((q) => !!q.unpaid)).toEqual([false, ...Array<boolean>(QUEUE_MAX - 1).fill(true)]);
    expect(order(a, main, 'worker')).toBe('queueFull');
    // Maksamattoman paikan peruminen ei palauta mitään eikä kuluta mitään.
    cancelTrain(a.w, 0, main.id, 4);
    expect(a.me.gold).toBe(950);
    a.run(60); // 25 % valmiina (60 / 240)
    expect(a.view().buildings[0].queue[0].progress).toBeCloseTo(0.25, 2);
    cancelTrain(a.w, 0, main.id, 0);
    cancelTrain(a.w, 0, main.id, QUEUE_MAX + 5); // olematon paikka ei tee mitään
    syncHoldings(a.w, a.b);
    expect(a.me.gold).toBe(950 + Math.round(50 * 0.75)); // 75 % jäljellä -> 38 kultaa takaisin
    expect(a.view().resources.foodUsed).toBe(0);
    expect(a.view().buildings[0].queue[0]).toMatchObject({ progress: 0, unpaid: true });
    // Seuraavalla askeleella jonon seuraava paikka alkaa ja maksaa 50 kultaa.
    a.run(1);
    expect(a.me.gold).toBe(950 + Math.round(50 * 0.75) - 50);
    expect(a.view().resources.foodUsed).toBe(1);
    expect(a.view().buildings[0].queue[0].unpaid).toBeUndefined();
  });

  it('canTrain kertoo puutteet, jonoon saa lisätä vapaasti ja tuotanto odottaa kunnes varat ja ruoka riittävät', () => {
    const a = arena();
    const br = a.raise('barracks', 20, 20);
    expect(canTrain(a.w, 0, br.id, 'swordsman', a.b.resources.foodUsed)).toBe('gold');
    expect(order(a, br, 'swordsman')).toBe('ok'); // jonoon saa lisätä
    expect(br.queue[0]!.unpaid).toBe(true);
    a.me.gold = 5000;
    expect(canTrain(a.w, 0, br.id, 'archer', a.b.resources.foodUsed)).toBe('wood');
    a.run(1); // swordsman alkaa heti kun kultaa on
    expect(br.queue[0]!.unpaid).toBeUndefined();
    a.me.wood = 500;
    for (let i = 0; i < 4; i++) expect(order(a, br, 'archer')).toBe('ok');
    a.until(() => br.queue.length === 0, 5000);
    const br2 = a.raise('barracks', 24, 20);
    expect(a.view().resources).toMatchObject({ foodUsed: 10, foodCap: 10 }); // swordsman 2 + 4*archer 2
    expect(canTrain(a.w, 0, br2.id, 'archer', a.b.resources.foodUsed)).toBe('food');
    expect(order(a, br2, 'archer')).toBe('ok');
    expect(br2.queue[0]!.unpaid).toBe(true); // odottaa ruokaa
    a.raise('farm', 10, 20);
    a.run(1);
    expect(br2.queue[0]!.unpaid).toBeUndefined();
    expect(a.view().resources).toMatchObject({ foodUsed: 12, foodCap: 18 });
  });

  it('valmiit joukot tulevat vapaalle paikalle, ovat heti käskettävissä, ja työläinen alkaa hakea kultaa kokoontumispisteestä', () => {
    const a = withMine();
    rich(a);
    expect(setRally(a.w, 0, a.w.buildings[0].id, { kind: 'gather', at: p(20.5, 15.5), resource: 'gold' })).toBe(true);
    const br = a.raise('barracks', 10, 20), king = a.me.king;
    a.raise('farm', 8, 8); a.raise('farm', 8, 11);
    king.x = king.post.x = 70.5; // kouluttaminen toimii, vaikka kuningas on kaukana
    a.run(1);
    for (const k of ['swordsman', 'archer', 'scout', 'swordsman', 'archer'] as const) expect(order(a, br, k)).toBe('ok');
    for (let i = 0; i < 2; i++) expect(order(a, a.w.buildings[0], 'worker')).toBe('ok');
    a.run(TRAINING.worker.seconds * TPS);
    const w = a.w.units.find((u) => u.kind === 'worker')!;
    expect(a.own(w)).toMatchObject({ live: true, job: 'gold' });
    a.run(80 * TPS, () => standsOk(a));
    const troop = a.w.units.filter((u) => u.team === 0 && u.kind !== 'worker' && u !== king);
    expect(troop.map((u) => u.kind)).toEqual(['swordsman', 'archer', 'scout', 'swordsman', 'archer']);
    for (const u of troop) {
      expect(a.own(u)).toMatchObject({ live: true, returnHome: u.kind === 'scout' });
      for (const o of troop) if (o !== u) expect(gap(u, o)).toBeGreaterThan(0.7);
    }
    a.command({ unitIds: troop.map((u) => u.id), points: [p(25.5, 25.5)] });
    for (const u of troop) expect(u.active).not.toBeNull();
    expect(a.me.gold).toBeGreaterThan(4500);
  });

  it('ruoka vapautuu, kun lähetti ei löydä kaatunutta, ei aiemmin', () => {
    const a = arena();
    const u: Unit = a.put(0, 'swordsman', 50.5, 15.5);
    a.run(1);
    u.hp = 0; u.dead = true;
    a.run(50);
    expect(a.view().resources.foodUsed).toBe(2);
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    a.command({ unitIds: [u.id], kind: 'none' });
    a.until(() => !a.w.units.some((m) => m.kind === 'messenger' && m.courier !== null));
    expect(a.own(u)!.missing).toBe(true);
    expect(a.view().resources.foodUsed).toBe(0);
  });
});

it('ruoka vapautuu myös, kun viestinviejää ei kuulu takaisin, eikä näkymä erota kuollutta elävästä', () => {
  const [x, y] = [arena(), arena()];
  const us = [x, y].map((a) => {
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    const u = a.put(0, 'swordsman', 50.5, 15.5);
    a.command({ unitIds: [u.id], kind: 'none' });
    a.run(60);
    const m = a.w.units.find((o) => o.kind === 'messenger')!;
    m.hp = 0; m.dead = true;
    return u;
  });
  us[0].hp = 0; us[0].dead = true;
  let freed = 0;
  for (let i = 0; i < 1500; i++) {
    x.run(1); y.run(1);
    expect(x.view()).toEqual(y.view());
    if (x.view().resources.foodUsed === 0) { freed ||= x.w.tick; expect(x.texts()).toContain('Viestinviejää ei ole kuulunut takaisin.'); }
  }
  expect(freed).toBeGreaterThan(0);
  y.me.king.x = y.me.king.post.x = 45.5; // se olikin elossa
  y.run(1);
  expect(y.view().resources.foodUsed).toBe(2);
}, 20_000);

describe('palaa kotiin, kun valmis', () => {
  const HOME = 6;
  it('joukko kävelee käskyn jälkeen lähimmälle päärakennukselle, ja reitti näkyy', () => {
    const a = arena();
    const near = a.raise('main', 50, 14);
    const u = a.put(0, 'swordsman', 20.5, 18.5);
    a.command({ unitIds: [u.id], points: [p(38.5, 15.5)], returnHome: true });
    expect(a.own(u)!.returnHome).toBe(true);
    expect(a.view().routes[0].path.at(-1)).toEqual(p(38.5, 15.5));
    a.until(() => u.active?.home === true);
    a.run(1);
    a.until(() => a.own(u)!.live);
    expect(gap(a.view().routes[0].path.at(-1)!, p(51.5, 15.5))).toBeLessThan(HOME);
    a.until(() => !u.active);
    expect(gap(u, { x: near.x + 1.5, y: near.y + 1.5 })).toBeLessThan(HOME);
    a.run(1);
    expect(a.own(u)).toMatchObject({ state: 'idle', returnHome: true });
  });

  it('toimii hyökkäyksen jälkeen mutta ei seis-käskyn jälkeen', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 18.5);
    const foe = a.put(1, 'worker', 35.5, 15.5);
    a.command({ unitIds: [u.id], kind: 'attack', points: [p(35.5, 15.5)], returnHome: true });
    a.until(() => foe.dead && !u.active);
    expect(gap(u, a.me.base)).toBeLessThan(HOME);
    a.command({ unitIds: [u.id], points: [p(25.5, 15.5)] });
    a.run(60);
    a.command({ unitIds: [u.id], kind: 'stop' });
    const x = u.x;
    a.run(100);
    expect(u.x).toBeCloseTo(x, 1);
  });

  it('ilman päärakennusta palataan sinne, missä kuningas oli käskyn lähtiessä', () => {
    const a = arena('true', undefined, undefined, { main: false });
    const king = a.me.king;
    const u = a.put(0, 'scout', 20.5, 18.5);
    a.command({ unitIds: [u.id], points: [p(50.5, 15.5)] });
    const from = { x: king.x, y: king.y };
    a.command({ unitIds: [king.id], points: [p(17.5, 50.5)] });
    a.until(() => !u.active);
    expect(gap(u, from)).toBeLessThan(3.5);
  });

  it('asetuksen muutos vaikuttaa heti joukkoon, joka on jo täyttänyt käskynsä', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 18.5);
    a.command({ unitIds: [u.id], points: [p(25.5, 22.5)] });
    a.until(() => !u.current);
    a.command({ unitIds: [u.id], kind: 'none', returnHome: true });
    expect(u.active!.home).toBe(true);
    a.run(10);
    a.command({ unitIds: [u.id], kind: 'none', returnHome: false });
    expect(u.active).toBeNull();
    expect(a.own(u)).toMatchObject({ returnHome: false, state: 'idle' });
  });
});
