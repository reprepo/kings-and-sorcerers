// Rakentamisen alkumaksu, parannusloitsu, yksikön käskyjonon toisto sekä tuotannon määrä-, peru- ja kiintiötila.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { syncHoldings } from '../src/sim/belief';
import { cancelTrainKind, setProdMode, setQuota, setRepeat, train } from '../src/sim/buildings';
import { BUILDINGS, HEAL_AMOUNT, SPELLS, trainInfo } from '../src/sim/data';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { TPS, type ProductKind, type UnitKind, type Vec } from '../src/sim/types';
import { maxHpOf, type Building, type Unit } from '../src/sim/world';
import { FOUR, arena, gap, type Arena } from './arena';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

const rich = (a: Arena): void => { a.me.gold = 20000; a.me.wood = 20000; };
const p = (x: number, y: number): Vec => ({ x, y });
const count = (a: Arena, kind: UnitKind): number => a.w.units.filter((u) => u.owner === 0 && !u.dead && u.kind === kind).length;
const buy = (a: Arena, b: Building, kind: ProductKind, n?: number) => { const r = train(a.w, 0, b.id, kind, a.b.resources.foodUsed, n); syncHoldings(a.w, a.b); return r; };
/** Loitsu suoraan sorcererille ilman pelaajan tiedon tarkistusta. */
const zap = (a: Arena, u: Unit, t: Unit): void =>
  receiveOrder(a.w, u, makeOrder(a.w, u.owner, { unitIds: [u.id], kind: 'cast', spell: 'heal', targetId: t.id, points: [{ x: t.x, y: t.y }], strength: 1 }, [u], a.w.ground[u.team].slice()));

describe('rakentamisen alkumaksu', () => {
  it('koko hinta veloitetaan aloitettaessa, eikä rakentaminen kuluta lisää vaikka varat loppuvat', () => {
    const a = arena();
    a.me.gold = 500; a.me.wood = 500;
    const u = a.put(0, 'worker', 18.5, 18.5);
    a.command({ unitIds: [u.id], kind: 'build', building: 'farm', points: [p(20, 20)] });
    a.until(() => a.w.buildings.length === 2);
    const { gold, wood } = BUILDINGS.farm.cost;
    expect([a.me.gold, a.me.wood]).toEqual([500 - gold, 500 - wood]);
    a.me.gold = 0; a.me.wood = 0;
    a.until(() => a.w.buildings[1]!.done);
    expect([a.me.gold, a.me.wood]).toEqual([0, 0]);
  });

  it('pula rakentajan saapuessa perii käskyn ja kertoo syyn', () => {
    const a = arena();
    a.me.gold = 0; a.me.wood = 1000;
    const u = a.put(0, 'worker', 18.5, 18.5);
    a.command({ unitIds: [u.id], kind: 'build', building: 'farm', points: [p(20, 20)] });
    a.until(() => !u.current && !u.build);
    expect(a.w.buildings).toHaveLength(1);
    expect(a.me.wood).toBe(1000);
    expect(a.texts().at(-1)).toMatch(/^Kulta ei riitä/);
  });
});

describe('parannusloitsu', () => {
  it('parantaa omaa elävää joukkoa enintään täyteen, maksaa 30 manaa ja näkyy osumana', () => {
    const a = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const m = a.put(0, 'sorcerer', 20.5, 20.5), t = a.put(0, 'swordsman', 23.5, 20.5);
    t.stance = 'dontAttack';
    const max = maxHpOf(a.w, t);
    t.hp = max - 20;
    m.mana = 100;
    let sawHit = false;
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'heal', targetId: t.id });
    a.until(() => { sawHit ||= a.w.hits.some((h) => h.kind === 'heal'); return m.mana < 80; }, 3 * TPS);
    a.run(1);
    expect(t.hp).toBe(max);
    expect(m.mana).toBeGreaterThanOrEqual(100 - SPELLS.heal.mana);
    expect(m.mana).toBeLessThan(100 - SPELLS.heal.mana + 2);
    expect(sawHit).toBe(true);
    expect(m.foughtAt).toBeLessThan(0); // ei nollaa loitsijan passiivista parantumista
  });

  it('parantaa HEAL_AMOUNT verran, myös loitsijaa itseään, ja paljastaa näkymättömän loitsijan', () => {
    const a = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const m = a.put(0, 'sorcerer', 20.5, 20.5);
    m.hp = 5; m.mana = 100; m.cloakUntil = 1e6;
    zap(a, m, m);
    a.until(() => m.mana < 80, 3 * TPS);
    expect(m.hp).toBeCloseTo(Math.min(maxHpOf(a.w, m), 5 + HEAL_AMOUNT), 0);
    expect(m.cloakUntil).toBe(0);
  });

  it('täydessä kunnossa olevaa ei paranneta eikä manaa kulu', () => {
    const a = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const m = a.put(0, 'sorcerer', 20.5, 20.5), t = a.put(0, 'archer', 22.5, 20.5);
    m.mana = 60;
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'heal', targetId: t.id });
    a.until(() => m.current === null && m.queue.length === 0, 3 * TPS);
    expect(m.mana).toBeGreaterThanOrEqual(60);
    expect(t.hp).toBe(maxHpOf(a.w, t));
  });

  it('koneita ja valejoukkoja ei paranneta', () => {
    const a = arena('true', undefined, undefined, { seasons: false, dayNight: false });
    const m = a.put(0, 'sorcerer', 20.5, 20.5), cat = a.put(0, 'catapult', 22.5, 20.5), decoy = a.put(0, 'decoy', 20.5, 22.5);
    for (const t of [cat, decoy]) { t.hp = 5; t.stance = 'dontAttack'; }
    m.mana = 100;
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'heal', targetId: cat.id });
    expect(m.current).toBeNull(); // pelaajan tiedon mukaan mahdoton käsky ei lähde
    zap(a, m, decoy);
    a.run(2 * TPS);
    expect([cat.hp, decoy.hp]).toEqual([5, 5]);
    expect(m.mana).toBeGreaterThanOrEqual(100);
  });

  it('liittolaisen elävää joukkoa voi parantaa, vihollista ei', () => {
    const a = arena('true', undefined, undefined, { seats: FOUR, seasons: false, dayNight: false });
    const m = a.put(0, 'sorcerer', 20.5, 40.5), friend = a.put(2, 'swordsman', 22.5, 40.5), foe = a.put(1, 'swordsman', 20.5, 43.5);
    friend.stance = 'dontAttack'; foe.stance = 'dontAttack'; m.stance = 'dontAttack';
    friend.hp = 10; foe.hp = 10;
    m.mana = 100;
    a.run(1);
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'heal', targetId: friend.id });
    a.until(() => m.mana < 80, 3 * TPS);
    expect(friend.hp).toBeGreaterThanOrEqual(Math.min(maxHpOf(a.w, friend), 10 + HEAL_AMOUNT));
    m.mana = 100;
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'heal', targetId: foe.id });
    zap(a, m, foe);
    a.run(2 * TPS);
    expect(foe.hp).toBeLessThan(15); // vain passiivista parantumista
    expect(m.mana).toBeGreaterThan(95);
  });
});

describe('yksikön käskyjonon toisto', () => {
  it('toistossa valmis vaihe palaa jonon perään ja jono kiertää ilman kotiinpaluuta', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 20.5);
    u.stance = 'dontAttack';
    const A = p(26.5, 20.5), B = p(26.5, 26.5);
    a.command({ unitIds: [u.id], kind: 'move', points: [A], returnHome: true, repeat: true, then: [{ kind: 'move', points: [B], strength: 1 }] });
    expect(u.repeat).toBe(true);
    expect(a.own(u)!.repeat).toBe(true);
    const visits: string[] = [];
    let wentHome = false;
    a.run(40 * TPS, () => {
      const at = gap(u, A) < 1 ? 'A' : gap(u, B) < 1 ? 'B' : null;
      if (at && visits.at(-1) !== at) visits.push(at);
      if (u.active?.home) wentHome = true;
    });
    expect(visits.slice(0, 4)).toEqual(['A', 'B', 'A', 'B']);
    expect(wentHome).toBe(false);
    expect(u.queue.length).toBe(1);
    // Toiston voi kytkeä pois: jono loppuu ja joukko palaa kotiin.
    a.command({ unitIds: [u.id], kind: 'none', points: [], repeat: false });
    expect(u.repeat).toBe(false);
    a.until(() => u.current === null && u.queue.length === 0, 40 * TPS);
  });

  it('kuolleeseen kohteeseen osoittavaa vaihetta ei toisteta, eikä alkuperäistä vaihetta muuteta', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 20.5), v = a.put(0, 'archer', 24.5, 20.5);
    v.stance = 'dontAttack';
    a.command({ unitIds: [u.id], kind: 'follow', targetId: v.id, points: [], repeat: true, then: [{ kind: 'move', points: [p(20.5, 24.5)], strength: 1 }] });
    const first = u.current!;
    const points = JSON.stringify(first.points);
    v.hp = 0; v.dead = true;
    a.run(10 * TPS);
    expect(JSON.stringify(first.points)).toBe(points);
    expect([u.current, ...u.queue].some((s) => s?.kind === 'follow')).toBe(false);
  });

  it('kaukaiselle joukolle toisto kulkee lähetin mukana ja näkyy odottavana', () => {
    const a = arena('blank');
    const u = a.put(0, 'swordsman', 60.5, 60.5);
    u.stance = 'dontAttack';
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    a.run(1);
    a.command({ unitIds: [u.id], kind: 'none', points: [], repeat: true });
    expect(u.repeat).toBe(false);
    expect(a.own(u)!.pendingRepeat).toBe(true);
    a.until(() => u.repeat, 2000);
  });
});

describe('tuotannon määrä, peruminen ja kiintiö', () => {
  it('train lisää monta kerralla ja cancelTrainKind peruu lopusta, maksamattomat ensin', () => {
    const a = arena();
    a.me.gold = 1000;
    const main = a.w.buildings[0]!;
    expect(buy(a, main, 'worker', 4)).toBe('ok');
    expect(main.queue.map((q) => !!q.unpaid)).toEqual([false, true, true, true]);
    const gold = a.me.gold;
    expect(cancelTrainKind(a.w, 0, main.id, 'worker', 2)).toBe(true);
    expect(main.queue.map((q) => !!q.unpaid)).toEqual([false, true]);
    expect(a.me.gold).toBe(gold);
    expect(cancelTrainKind(a.w, 0, main.id, 'worker', 5)).toBe(true);
    expect(main.queue).toEqual([]);
    expect(a.me.gold).toBe(gold + 50); // aloittamattoman maksetun koko hinta takaisin
    expect(cancelTrainKind(a.w, 0, main.id, 'worker')).toBe(false);
  });

  it('kiintiö täyttää armeijan tavoitteeseen asti kummassakin tilassa ja näkyy rakennuksessa', () => {
    const a = arena();
    rich(a);
    a.raise('farm', 24, 14); a.raise('farm', 28, 14);
    const br = a.raise('barracks', 20, 20);
    a.put(0, 'swordsman', 30.5, 30.5); // olemassa oleva lasketaan mukaan
    expect(setQuota(a.w, 0, br.id, 'swordsman', 3)).toBe(true);
    expect(setQuota(a.w, 0, br.id, 'archer', 1)).toBe(true);
    a.run(1);
    expect(br.queue[0]?.fromQuota).toBe(true); // kiintiö on voimassa myös jonotilassa
    expect(setProdMode(a.w, 0, br.id, 'quota')).toBe(true);
    a.until(() => count(a, 'swordsman') === 3 && count(a, 'archer') === 1 && br.queue.length === 0, 400 * TPS);
    a.run(60 * TPS);
    expect([count(a, 'swordsman'), count(a, 'archer')]).toEqual([3, 1]);
    syncHoldings(a.w, a.b);
    expect(a.view().buildings.find((o) => o.id === br.id)).toMatchObject({ prodMode: 'quota', quota: { swordsman: 3, archer: 1 } });
  });

  it('kaksi kiintiörakennusta ei ylitä yhteistä tavoitetta, vaikka toinen on tyhjänä toisen valmistuessa', () => {
    const a = arena();
    rich(a);
    a.raise('farm', 24, 14); a.raise('farm', 28, 14);
    const brs = [a.raise('barracks', 20, 20), a.raise('barracks', 26, 20)];
    a.put(0, 'swordsman', 30.5, 30.5); a.put(0, 'swordsman', 31.5, 30.5);
    a.run(2);
    for (const br of brs) { setProdMode(a.w, 0, br.id, 'quota'); setQuota(a.w, 0, br.id, 'swordsman', 3); }
    a.run(1);
    expect(brs.map((br) => br.queue.length)).toEqual([1, 0]); // puuttuva yksi varataan vain kerran
    a.until(() => count(a, 'swordsman') === 3, 400 * TPS);
    a.run(60 * TPS);
    expect(count(a, 'swordsman')).toBe(3);
    expect(brs.map((br) => br.queue.length)).toEqual([0, 0]);
  });

  it('kiintiö ei jää odottamaan lajia, johon ei ole varaa, kun toiseen tarvittavaan on', () => {
    const a = arena();
    a.raise('farm', 24, 14); a.raise('farm', 28, 14);
    const br = a.raise('barracks', 20, 20);
    a.put(0, 'swordsman', 30.5, 30.5);
    a.run(2);
    a.me.gold = 0; a.me.wood = 0;
    setProdMode(a.w, 0, br.id, 'quota');
    setQuota(a.w, 0, br.id, 'swordsman', 2); // 1/2
    setQuota(a.w, 0, br.id, 'archer', 1);    // 0/1: vajain, mutta vaatii puuta
    a.run(1);
    // Mihinkään ei ole varaa: odotetaan suhteessa vajainta.
    expect(br.queue.map((q) => [q.kind, q.unpaid])).toEqual([['archer', true]]);
    const sword = trainInfo('swordsman', a.me.faction).cost;
    expect(sword.wood).toBe(0);
    a.me.gold = sword.gold; // miekkamieheen riittää, jousimieheen ei (puu puuttuu)
    a.run(1);
    expect(br.queue.map((q) => [q.kind, q.unpaid ?? false, q.fromQuota])).toEqual([['swordsman', false, true]]);
    expect(a.me.gold).toBe(0);
    a.until(() => count(a, 'swordsman') === 2, 60 * TPS);
    a.run(2);
    // Miekkamiehiä on tarpeeksi: jousimies jää taas odottamaan puuta eikä miekkamiehiä tule lisää.
    expect(br.queue.map((q) => [q.kind, q.unpaid])).toEqual([['archer', true]]);
    a.me.wood = 1000; a.me.gold = 1000;
    a.until(() => count(a, 'archer') === 1, 60 * TPS);
    a.run(30);
    expect([count(a, 'swordsman'), count(a, 'archer'), br.queue.length]).toEqual([2, 1, 0]);
  });

  it('puuttuva kiintiöjoukko koulutetaan seuraavana jonossa olevien edellä, kesken oleva saa valmistua (BAR)', () => {
    const a = arena();
    rich(a);
    a.raise('farm', 24, 14); a.raise('farm', 28, 14);
    const br = a.raise('barracks', 20, 20);
    a.put(0, 'swordsman', 30.5, 30.5);
    a.run(2);
    expect(buy(a, br, 'archer', 3)).toBe('ok');
    a.run(TPS);
    expect(br.queue[0]?.unpaid).toBeUndefined(); // ensimmäinen jousimies on jo työn alla
    setProdMode(a.w, 0, br.id, 'quota');
    setQuota(a.w, 0, br.id, 'swordsman', 2); // 1/2: yksi puuttuu
    setProdMode(a.w, 0, br.id, 'queue');
    a.run(1);
    expect(br.queue.map((q) => [q.kind, q.fromQuota ?? false])).toEqual([['archer', false], ['swordsman', true], ['archer', false], ['archer', false]]);
    a.until(() => count(a, 'archer') === 1, 60 * TPS);
    a.run(1);
    expect(br.queue.map((q) => [q.kind, q.unpaid ?? false])).toEqual([['swordsman', false], ['archer', true], ['archer', true]]);
    a.until(() => count(a, 'swordsman') === 2, 60 * TPS);
    // Menetetty joukko täydennetään taas ennen jonossa odottavia: aloitettu jousimies saa valmistua.
    const sword = a.w.units.find((u) => u.owner === 0 && u.kind === 'swordsman' && !u.dead)!;
    a.run(TPS);
    expect(br.queue[0]?.kind).toBe('archer');
    a.b.ghosts.get(sword.id)!.lost = true; // pelaaja tietää joukon menetetyksi
    a.run(1);
    expect(br.queue.map((q) => q.kind)).toEqual(['archer', 'swordsman', 'archer']);
    expect(br.queue[1]?.fromQuota).toBe(true);
  });

  it('kiintiön kohta, johon ei ole varaa, päästää maksettavissa olevan jonon kohdan ohi ja yrittää sen jälkeen uudelleen', () => {
    const a = arena();
    a.raise('farm', 24, 14); a.raise('farm', 28, 14);
    const br = a.raise('barracks', 20, 20);
    a.run(2);
    a.me.gold = 0; a.me.wood = 0;
    buy(a, br, 'swordsman'); // odottaa varoja
    setQuota(a.w, 0, br.id, 'archer', 1); // jousimies vaatii puuta
    a.run(1);
    expect(br.queue.map((q) => [q.kind, q.fromQuota ?? false, q.unpaid])).toEqual([['archer', true, true], ['swordsman', false, true]]);
    const sword = trainInfo('swordsman', a.me.faction).cost;
    a.me.gold = sword.gold; // miekkamieheen riittää, jousimieheen ei
    a.run(1);
    expect(br.queue.map((q) => [q.kind, q.fromQuota ?? false, q.unpaid ?? false])).toEqual([['swordsman', false, false], ['archer', true, true]]);
    a.until(() => count(a, 'swordsman') === 1, 60 * TPS);
    a.run(2);
    expect(br.queue.map((q) => [q.kind, q.unpaid])).toEqual([['archer', true]]); // kiintiö odottaa taas kärjessä
    a.me.wood = 1000; a.me.gold = 1000;
    a.until(() => count(a, 'archer') === 1, 60 * TPS);
    a.run(30);
    expect(br.queue.length).toBe(0);
  });

  it('jonon toisto ei toista kiintiön joukkoja', () => {
    const a = arena();
    rich(a);
    a.raise('farm', 24, 14);
    const br = a.raise('barracks', 20, 20);
    a.run(2);
    setRepeat(a.w, 0, br.id, true);
    setQuota(a.w, 0, br.id, 'swordsman', 1);
    a.until(() => count(a, 'swordsman') === 1, 60 * TPS);
    a.run(30);
    expect(br.queue).toEqual([]);
  });

  it('menetetyksi tiedetty joukko ei täytä kiintiötä, ja sama tieto näkyy pelaajan näkymässä', () => {
    const a = arena();
    rich(a);
    a.raise('farm', 24, 14);
    const br = a.raise('barracks', 20, 20), u = a.put(0, 'swordsman', 30.5, 30.5);
    a.run(2);
    expect(a.own(u)!.lost).toBeUndefined();
    setProdMode(a.w, 0, br.id, 'quota'); setQuota(a.w, 0, br.id, 'swordsman', 1);
    a.run(2);
    expect(br.queue).toEqual([]);
    a.b.ghosts.get(u.id)!.lost = true;
    expect(a.view().own.find((o) => o.id === u.id)!.lost).toBe(true);
    a.run(1);
    expect(br.queue.map((q) => q.kind)).toEqual(['swordsman']);
  });

  it('kiintiön pienentäminen poistaa kiintiön maksamattomat kohdat, jonotilaan palaaminen ei', () => {
    const a = arena();
    const br = a.raise('barracks', 20, 20);
    a.me.gold = 0; a.me.wood = 0; // kohdat jäävät odottamaan maksamattomina
    setProdMode(a.w, 0, br.id, 'quota');
    setQuota(a.w, 0, br.id, 'swordsman', 2);
    a.run(2);
    expect(br.queue.map((q) => [q.kind, q.fromQuota, q.unpaid])).toEqual([['swordsman', true, true]]);
    buy(a, br, 'archer'); // käsin jonotettu jää
    setQuota(a.w, 0, br.id, 'swordsman', 0);
    expect(br.queue.map((q) => q.kind)).toEqual(['archer']);
    setQuota(a.w, 0, br.id, 'spearman', 1);
    br.queue.push({ kind: 'spearman', left: 1, total: 1, cost: { gold: 0, wood: 0 }, unpaid: true, fromQuota: true });
    expect(setProdMode(a.w, 0, br.id, 'queue')).toBe(true);
    expect(br.queue.map((q) => q.kind)).toEqual(['archer', 'spearman']);
    // Käsin peruminen ei koske kiintiön kohtiin.
    expect(cancelTrainKind(a.w, 0, br.id, 'spearman')).toBe(false);
    // Väärät arvot hylätään.
    expect(setQuota(a.w, 0, br.id, 'worker', 1)).toBe(false); // ei tehdä parakeissa
    expect(setQuota(a.w, 0, br.id, 'swordsman', NaN)).toBe(false);
    expect(setProdMode(a.w, 0, br.id, 'bogus' as never)).toBe(false);
    expect(setProdMode(a.w, 0, a.raise('farm', 30, 30).id, 'quota')).toBe(false);
  });
});
