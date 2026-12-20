// Saaristotutoriaalin lopputaistelun vihollinen: hyökkäysaallot, täydennys, varajoukot ja se, ettei alun armeijalla voi voittaa suoraan.
// Taitavan pelaajan voitto kummallakin puolella on tiedostoissa tutorial-sea-play*.test.ts.
import { describe, expect, it } from 'vitest';
import { formatLogMsg, setLang } from '../src/i18n';
import { isShip } from '../src/sim/data';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { stepScenario } from '../src/sim/sim';
import { embark } from '../src/sim/transport';
import { createSeaDirector, SEA_FINALE } from '../src/sim/tutorial-sea';
import { CALM, RAID_EVERY, RAID_WARNING, type FoeWork, type RaidKind } from '../src/sim/tutorial-sea-foe';
import { ISLANDS, STRONG_BEACH, STRONG_SEA, WEAK_BEACH, WEAK_SEA } from '../src/sim/tutorial-sea-map';
import { TPS, type CommandSpec, type Faction, type UnitKind, type Vec } from '../src/sim/types';
import { flies } from '../src/sim/units';
import { dist, maxHpOf, resultFor, type Unit } from '../src/sim/world';

const FACTIONS: readonly Faction[] = ['noble', 'brute'];
const MINUTE = 60 * TPS;

class Finale {
  readonly sea; readonly k; readonly w;
  over = false;
  ticks = 0;
  /** Varoitukset ja lähteneet aallot askelineen. */
  warnings: { raid: RaidKind; gold: boolean; at: number }[] = [];
  constructor(f: Faction) {
    this.sea = createSeaDirector(f, SEA_FINALE);
    this.k = this.sea.director.kit;
    this.w = this.k.w;
    this.seen = Math.max(0, ...this.k.me.belief!.log.map((e) => e.id));
  }
  private seen: number;
  step(): void {
    if (this.over) return;
    this.ticks++;
    this.over = stepScenario(this.sea.scenario);
    if (!this.over) this.sea.director.afterStep();
    for (const e of this.k.me.belief!.log) {
      if (e.id <= this.seen) continue;
      this.seen = e.id;
      if (e.msg?.k === 'seaRaid') this.warnings.push({ raid: e.msg.raid, gold: e.msg.gold, at: this.ticks });
    }
  }
  run(ticks: number, done: () => boolean = () => false): void { for (let i = 0; i < ticks && !this.over && !done(); i++) this.step(); }
  foes(): Unit[] { return this.w.units.filter((u) => u.owner === 1 && !u.dead); }
  garrison(): { land: number; sea: number; air: number } {
    const n = { land: 0, sea: 0, air: 0 };
    for (const u of this.foes()) if (u.kind !== 'commander') n[isShip(u.kind) ? 'sea' : flies(u.kind) ? 'air' : 'land']++;
    return n;
  }
  raze(kind: FoeWork): void { for (const b of this.k.foeBuildings('foe')) if (b.kind === kind) this.k.raze(b); }
  /** Vie aallon pois heti, kun se on lähtenyt: pelaajan saaret eivät vaikuta mittaukseen. Palauttaa aallon koon ilman kuljetuslaivoja. */
  wave(): number {
    const before = new Set(this.foes().map((u) => u.id)), n = this.warnings.length;
    this.run(3 * MINUTE, () => this.warnings.length > n);
    this.run(RAID_WARNING + 2 * TPS, () => this.foes().some((u) => !before.has(u.id)));
    const raid = this.foes().filter((u) => !before.has(u.id));
    this.k.remove(raid.map((u) => u.id));
    return raid.filter((u) => u.kind !== 'transportShip').length;
  }
  /** Käsky heti perille, kuten komentajan vieressä. */
  order(units: readonly Unit[], spec: Omit<CommandSpec, 'unitIds'>): void {
    const live = units.filter((u) => !u.dead);
    if (live.length === 0) return;
    const o = makeOrder(this.w, 0, { ...spec, unitIds: live.map((u) => u.id) }, live, this.w.ground[0]!);
    for (const u of live) receiveOrder(this.w, u, o);
  }
}

/** Alun armeija suoraan rannalle ja kuninkaan kimppuun, kaikki laivat ja lentävät mukana. */
function rush(f: Faction, beach: Vec, off: Vec): Finale {
  const g = new Finale(f), { k, w } = g, king = k.foe.king;
  const troops = k.own('swordsman', 'spearman', 'archer', 'cavalry', 'catapult', 'sorcerer', 'giant'), ships = k.own('transportShip');
  troops.forEach((u, i) => { const c = ships[Math.floor(i / 10)]; if (c) embark(c, u); });
  const guns = (): Unit[] => k.own('battleship');
  g.order(k.own('battleship', 'fighterShip'), { kind: 'attack', points: [off], areaRadius: 10 });
  g.order(k.own('fighter'), { kind: 'move', points: [off], fight: true });
  g.run(3 * MINUTE, () => guns().some((u) => dist(u, off) < 8) && !w.units.some((u) => u.owner === 1 && !u.dead && isShip(u.kind) && dist(u, off) < 12));
  g.order(ships, { kind: 'move', points: [off] });
  g.run(30 * TPS);
  for (let i = 0; i < 15 && ships.some((c) => !c.dead && c.cargo.length > 0); i++) {
    for (const c of ships) if (c.cargo.length > 0) g.order([c], { kind: 'unload', points: [{ x: beach.x, y: beach.y + ((c.id + i) % 3) - 1 }] });
    g.run(8 * TPS);
  }
  const target = { points: [{ x: king.x, y: king.y }], targetId: king.id }, ashore = (): Unit[] => troops.filter((u) => !u.dead && u.aboard === 0);
  g.order(k.own('fighter', 'bomber'), { kind: 'attack', ...target });
  for (let i = 0; i < 12 && ashore().length > 0; i++) { g.order(ashore(), { kind: 'attack', ...target }); g.run(10 * TPS); }
  return g;
}

describe('Saariston lopputaistelu: hyökkäysaallot', { timeout: 60_000 }, () => {
  for (const f of FACTIONS) {
    it(`${f}: alku on rauhallinen, jokaisesta aallosta varoitetaan ajoissa ja aallot kovenevat kattoon asti`, () => {
      const g = new Finale(f), start = g.foes().length;
      g.run(CALM - RAID_WARNING - TPS);
      expect(g.warnings).toHaveLength(0);
      expect(g.foes()).toHaveLength(start);
      g.run(2 * TPS);
      expect(g.warnings).toHaveLength(1);
      g.run(RAID_WARNING - 2 * TPS);
      expect(g.foes()).toHaveLength(start); // varoituksen jälkeen on vielä aikaa
      g.run(3 * TPS);
      const first = g.foes().slice(start);
      expect(first.length).toBeGreaterThan(0);
      g.k.remove(first.map((u) => u.id));

      const sizes = [first.length];
      for (let i = 1; i < 15; i++) sizes.push(g.wave());
      expect(g.warnings.map((x) => x.raid).slice(0, 6)).toEqual(['ships', 'air', 'landing', 'ships', 'air', 'landing']);
      for (let i = 1; i < g.warnings.length; i++) expect(g.warnings[i]!.at - g.warnings[i - 1]!.at).toBeGreaterThanOrEqual(RAID_EVERY - TPS);
      for (let i = 3; i < 9; i++) expect(sizes[i]!, `aalto ${i}`).toBeGreaterThan(sizes[i - 3]!); // joka kierros on edellistä kovempi
      for (let i = 9; i < 15; i++) expect(sizes[i], `aalto ${i}`).toBe(sizes[i - 3]); // katto
      expect(g.warnings.filter((x) => x.gold).length).toBeGreaterThan(0); // osa maihinnousuista kultasaarelle
    });

    it(`${f}: kotiin jäänyt lähtöarmeija kestää aaltoja 10 minuuttia ilman pelaajaa`, () => {
      const g = new Finale(f);
      g.run(10 * MINUTE);
      expect(g.over).toBe(false);
      expect(g.k.king.hp).toBe(maxHpOf(g.w, g.k.king));
      expect(g.warnings.length).toBeGreaterThanOrEqual(5);
    });
  }

  it('varoitus on suomeksi ja englanniksi, ja kultasaaren maihinnousu mainitaan erikseen', () => {
    const texts = (): string[] => (['ships', 'air', 'landing'] as const).flatMap((raid) => [false, true].map((gold) => formatLogMsg({ k: 'seaRaid', raid, gold })));
    setLang('fi');
    const fi = texts();
    setLang('en');
    const en = texts();
    for (const t of fi) expect(t).toMatch(/^Varoitus: /);
    for (const t of en) expect(t).toMatch(/^Warning: /);
    expect(fi[5]).toContain('kultasaar');
    expect(fi[4]).not.toBe(fi[5]);
    expect(en[5]).toContain('gold island');
  });
});

describe('Saariston lopputaistelu: rakennusten merkitys', { timeout: 60_000 }, () => {
  const LOSS: readonly UnitKind[] = ['swordsman', 'fighterShip', 'fighter'];
  /** Yksi sotilas, laiva ja hävittäjä kaatuu. Kuinka moni on korvattu kahdessa minuutissa (ennen ensimmäistä aaltoa). */
  function refilled(razed: readonly FoeWork[]): { land: number; sea: number; air: number } {
    const g = new Finale('noble');
    for (const kind of razed) g.raze(kind);
    for (const kind of LOSS) g.k.remove([g.foes().find((u) => u.kind === kind)!.id]);
    const before = g.garrison();
    g.run(2 * MINUTE);
    const now = g.garrison();
    return { land: now.land - before.land, sea: now.sea - before.sea, air: now.air - before.air };
  }
  it('kaatuneet korvataan, kunnes niiden rakennus on tuhottu. Linnoituksen kaaduttua mitään ei korvata', () => {
    expect(refilled([])).toEqual({ land: 1, sea: 1, air: 1 });
    expect(refilled(['barracks'])).toEqual({ land: 0, sea: 1, air: 1 });
    expect(refilled(['shipyard'])).toEqual({ land: 1, sea: 0, air: 1 });
    expect(refilled(['airComplex'])).toEqual({ land: 1, sea: 1, air: 0 });
    expect(refilled(['fortress'])).toEqual({ land: 0, sea: 0, air: 0 });
  });

  it('telakan tuhouduttua tulee vain ilmahyökkäyksiä, ja linnoituksen tuhouduttua aallot loppuvat', () => {
    const g = new Finale('brute');
    g.raze('shipyard');
    for (let i = 0; i < 3; i++) g.wave();
    expect(g.warnings.map((x) => x.raid)).toEqual(['air', 'air', 'air']);
    g.run(3 * MINUTE, () => g.warnings.length === 4);
    g.raze('fortress'); // varoitettukin aalto jää lähtemättä
    const n = g.foes().length;
    g.run(5 * MINUTE);
    expect(g.warnings).toHaveLength(4);
    expect(g.foes()).toHaveLength(n);
  });

  it('kortin valinnaiset kohdat täyttyvät, kun rakennus tuhotaan', () => {
    const g = new Finale('noble'), items = (): Record<string, boolean> => Object.fromEntries(g.sea.director.state().checklist.map((c) => [c.id, c.done]));
    expect(items()).toEqual({ king: false, 'foe-barracks': false, 'foe-shipyard': false, 'foe-air': false, 'foe-fortress': false });
    expect(g.sea.director.state().checklist.filter((c) => !c.optional).map((c) => c.id)).toEqual(['king']);
    g.raze('barracks'); g.raze('airComplex');
    g.run(5);
    expect(items()).toEqual({ king: false, 'foe-barracks': true, 'foe-shipyard': false, 'foe-air': true, 'foe-fortress': false });
  });
});

describe('Saariston lopputaistelu: puolustus', { timeout: 60_000 }, () => {
  it('varajoukot lähtevät maihin nousseita vastaan ja palaavat, kun saari on tyhjä', () => {
    const g = new Finale('noble'), camp = { x: 77.5, y: 28.5 };
    const reserve = g.foes().filter((u) => !isShip(u.kind) && !flies(u.kind) && dist(u, camp) < 3);
    expect(reserve.length).toBeGreaterThanOrEqual(8);
    const near = (p: Vec, r: number): number => reserve.filter((u) => !u.dead && dist(u, p) < r).length;
    const scouts = g.k.ensureUnits('swordsman', 12, WEAK_BEACH).slice(0, 4);
    for (const u of scouts) { g.k.place(u, WEAK_BEACH); u.stance = 'dontAttack'; }
    g.run(MINUTE, () => { for (const u of scouts) if (!u.dead) u.hp = maxHpOf(g.w, u); return near(WEAK_BEACH, 9) >= 5; });
    expect(near(WEAK_BEACH, 9)).toBeGreaterThanOrEqual(5);
    g.k.remove(scouts.map((u) => u.id));
    g.run(MINUTE);
    expect(near(camp, 5)).toBeGreaterThanOrEqual(reserve.filter((u) => !u.dead).length - 1);
  });

  for (const f of FACTIONS) for (const [name, beach, off] of [['lounaisrannalta', STRONG_BEACH, STRONG_SEA], ['luoteisrannalta', WEAK_BEACH, WEAK_SEA]] as const) {
    it(`${f}: alun armeijan suora rynnäkkö ${name} ei riitä`, () => {
      const g = rush(f, beach, off), king = g.k.foe.king;
      expect(king.dead).toBe(false);
      expect(king.hp).toBeGreaterThan(maxHpOf(g.w, king) * 0.5);
      expect(g.k.own('swordsman', 'spearman', 'archer').filter((u) => dist(u, ISLANDS.foe.at) < ISLANDS.foe.r)).toHaveLength(0);
    });
  }
});

describe('Saariston lopputaistelu: häviö', { timeout: 60_000 }, () => {
  it('kuninkaan kaatuminen päättää ottelun häviöön, ja uusi yritys alkaa puhtaalta pöydältä', () => {
    const g = new Finale('brute');
    g.run(6 * MINUTE);
    const king = g.k.king;
    king.hp = 1;
    for (let i = 0; i < 4; i++) g.k.spawnFoe('swordsman', king, { hold: false, leash: null });
    g.run(MINUTE);
    expect(g.over).toBe(true);
    expect(resultFor(g.w, 0)).toBe('lost');

    const again = new Finale('brute'), fresh = new Finale('brute');
    expect(again.garrison()).toEqual(fresh.garrison());
    again.run(CALM - RAID_WARNING - TPS);
    expect(again.warnings).toHaveLength(0); // edellisen pelin aallot eivät jatku
    again.run(2 * TPS);
    expect(again.warnings.map((x) => x.raid)).toEqual(['ships']);
  });
});
