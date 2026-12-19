// Saaristotutoriaali, luku 1: soutuveneet, telakka, kuljetuslaiva ja käskyt merellä. Vaiheet pelataan pelaajan omilla käskyillä.
import { describe, expect, it } from 'vitest';
import { commandUnits } from '../src/sim/belief';
import { trainInfo } from '../src/sim/data';
import { train } from '../src/sim/buildings';
import { createTutorial } from '../src/sim/game';
import { stepScenario } from '../src/sim/sim';
import { usedSlots } from '../src/sim/transport';
import { COMBAT_SOLDIERS } from '../src/sim/tutorial-kit';
import { createSeaDirector, seaStep } from '../src/sim/tutorial-sea';
import { DRILL_LANDING, DRILL_POST, HARBOUR, HOME_LANDING, HOME_SEA, ISLANDS, PLAYER_BASE, SEA_MAP_SIZE } from '../src/sim/tutorial-sea-map';
import { T, type BuildingKind, type CommandSpec, type Faction, type GameView, type OwnView, type ProductKind, type TutorialGame, type UnitKind, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { isCommandable } from '../src/ui/logic';
import { unloadSpot } from '../src/ui/sea';

const FACTIONS: readonly Faction[] = ['noble', 'brute'];
const d = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const idsOf = (us: readonly { id: number }[]): number[] => us.map((u) => u.id);

/** Pelaaja: näkee vain näkymänsä ja antaa vain sellaisia käskyjä, jotka käyttöliittymä sallii. */
class Player {
  constructor(readonly g: TutorialGame) {}
  get view(): GameView { return this.g.view(); }
  get step(): string { return this.g.tutorialState().stepId; }
  done(id: string): boolean | undefined { return this.g.tutorialState().checklist.find((c) => c.id === id)?.done; }
  own(...kinds: UnitKind[]): OwnView[] { return this.view.own.filter((u) => kinds.includes(u.kind)); }
  get soldiers(): OwnView[] { return this.view.own.filter((u) => COMBAT_SOLDIERS.has(u.kind)); }
  get onDrill(): OwnView[] { return this.soldiers.filter((u) => !u.aboard && d(u, ISLANDS.drill.at) < ISLANDS.drill.r + 1); }
  run(ticks: number): void { for (let i = 0; i < ticks; i++) this.g.step(); }
  until(what: string, ok: () => boolean, limit = 3000): void {
    for (let i = 0; i < limit; i++) { if (ok()) return; this.g.step(); }
    throw new Error(`Ei tapahtunut ajoissa: ${what}`);
  }
  train(at: BuildingKind, kind: ProductKind, n = 1): void {
    const b = this.view.buildings.find((o) => o.kind === at && o.progress >= 1)!;
    expect(this.g.train(b.id, kind, n)).toBe('ok');
  }
  move(us: readonly OwnView[], to: Vec): void {
    expect(us.length).toBeGreaterThan(0);
    expect(us.every(isCommandable)).toBe(true);
    this.g.command({ unitIds: idsOf(us), kind: 'move', points: [to] });
  }
  board(us: readonly OwnView[], ship: OwnView): void {
    expect(us.every(isCommandable)).toBe(true);
    this.g.command({ unitIds: idsOf(us), kind: 'board', points: [], targetId: ship.id });
  }
  unload(ship: OwnView, to: Vec): void { this.g.command({ unitIds: [ship.id], kind: 'unload', points: [to] }); }

  playRow(): void {
    this.train('barracks', 'scout');
    this.until('tiedustelija koulutettu', () => this.own('scout').length > 0);
    expect(this.done('scout')).toBe(true);
    this.move(this.own('scout'), ISLANDS.drill.at);
    this.until('tiedustelija maissa', () => this.step !== 'row');
  }
  playShipyard(): void {
    expect(this.g.canPlace('shipyard', { x: 24, y: 57 })).toBe('ok');
    this.g.command({ unitIds: idsOf(this.own('worker').slice(0, 3)), kind: 'build', building: 'shipyard', points: [{ x: 24, y: 57 }] });
    this.until('telakka aloitettu', () => this.done('site') === true);
    this.until('telakka valmis', () => this.step !== 'shipyard');
  }
  playLoad(n: number): OwnView {
    this.train('shipyard', 'transportShip');
    this.until('laiva valmis', () => this.own('transportShip').length > 0);
    this.board(this.soldiers.slice(0, n), this.own('transportShip')[0]!);
    this.until('sotilaat kyydissä', () => (this.own('transportShip')[0]!.cargo?.length ?? 0) >= n);
    return this.own('transportShip')[0]!;
  }
  playTransport(n = 4): void {
    this.unload(this.playLoad(n), DRILL_LANDING);
    this.until('sotilaat saarella', () => this.step !== 'transport');
  }
  playOrders(): void {
    this.run(5);
    expect(this.onDrill.length).toBeGreaterThanOrEqual(4);
    this.move(this.onDrill, DRILL_POST);
    this.run(2);
    expect(this.done('order')).toBe(true);
    this.until('käsky perillä', () => this.step !== 'sea_orders');
  }
}
const start = (f: Faction, id: Parameters<typeof seaStep>[0] = 'row'): Player => new Player(createTutorial(f, 'sea', seaStep(id)));

describe('Saaristotutoriaali, luku 1: pelaaminen', () => {
  for (const f of FACTIONS) {
    it(`${f}: koko luku pelataan käskyillä`, () => {
      const p = start(f);
      p.run(20);
      expect(p.step).toBe('row');
      expect(p.done('scout')).toBe(false);
      p.playRow();
      expect(p.step).toBe('shipyard');
      // Saari on pelaajan kartalla, vaikka tiedustelija ei ole vielä palannut. Se palaa itse eikä vaihe peruunnu.
      expect(p.view.chart.terrain[42 * SEA_MAP_SIZE + 23]).toBe(T.GRASS);
      p.until('tiedustelija palannut kotiin', () => p.own('scout').some((u) => u.live && d(u, PLAYER_BASE) < 14));
      expect(p.step).toBe('shipyard');
      p.playShipyard();
      expect(p.step).toBe('transport');
      p.playTransport();
      expect(p.step).toBe('sea_orders');
      p.run(5);
      // Sotilaat purettiin yhteyden ulkopuolella, mutta pelaaja tietää heidän olevan maissa ja voi valita heidät.
      expect(p.onDrill.every((u) => !u.live && isCommandable(u))).toBe(true);
      p.playOrders();
      expect(p.step).toBe('convoy');
      expect(p.onDrill.length).toBeGreaterThanOrEqual(4);
    });

    it(`${f}: jokaisen vaiheen voi ohittaa, ja seuraava toimii sen jälkeen`, () => {
      const p = start(f, 'shipyard');
      p.run(10);
      expect(p.step).toBe('shipyard');
      p.playShipyard();
      const q = start(f, 'transport');
      q.run(10);
      expect(q.step).toBe('transport');
      q.playTransport();
      const r = start(f, 'sea_orders');
      r.run(10);
      expect(r.step).toBe('sea_orders');
      r.playOrders();
      const s = start(f, 'convoy');
      expect(s.onDrill.length).toBeGreaterThanOrEqual(4);
      expect(s.own('transportShip').length).toBeGreaterThanOrEqual(1);
      expect(s.own('messenger').length).toBeGreaterThanOrEqual(1);
      expect(s.own('scout').length).toBeGreaterThanOrEqual(1);
    });
  }
});

/** Sama ohjaaja suoralla pääsyllä maailmaan: menetykset voi järjestää. Käskyt kulkevat silti pelaajan käskyjen reittiä. */
function rig(f: Faction, id: Parameters<typeof seaStep>[0]) {
  const { scenario, director } = createSeaDirector(f, seaStep(id));
  const w = scenario.world, k = director.kit, b = w.players[0]!.belief!;
  const run = (n: number): void => { for (let i = 0; i < n; i++) { stepScenario(scenario); director.afterStep(); } };
  return {
    w, k, run,
    until(what: string, ok: () => boolean, limit = 3000): void {
      for (let i = 0; i < limit; i++) { if (ok()) return; run(1); }
      throw new Error(`Ei tapahtunut ajoissa: ${what}`);
    },
    squadAtHome: (): Unit[] => k.own().filter((u) => COMBAT_SOLDIERS.has(u.kind) && k.ashore(u, 'home')),
    cmd(us: readonly Unit[], spec: Omit<CommandSpec, 'unitIds'>): void {
      const full = { ...spec, unitIds: idsOf(us) };
      expect(director.onCommand(full)).toBe(true);
      commandUnits(w, b, full);
    },
    squad: (): Unit[] => k.own().filter((u) => COMBAT_SOLDIERS.has(u.kind) && k.ashore(u, 'drill')),
    state: () => director.state(),
    item: (id: string) => director.state().checklist.find((c) => c.id === id),
    kill(us: readonly Unit[]): void { for (const u of us) { u.hp = 0; u.dead = true; } },
  };
}

describe('Saaristotutoriaali, luku 1: säännöt ja menetykset', () => {
  it('kuningas ja sotilaat eivät pääse veden yli itse', () => {
    const p = start('noble', 'shipyard');
    p.move([...p.own('commander'), ...p.soldiers], DRILL_LANDING);
    p.run(1200);
    expect(p.onDrill.length).toBe(0);
    expect(d(p.own('commander')[0]!, ISLANDS.home.at)).toBeLessThan(ISLANDS.home.r + 2);
  });

  it('kuollut tiedustelija korvataan uudella', () => {
    const r = rig('noble', 'row');
    r.k.giveUnit('scout', HOME_LANDING);
    r.run(1);
    expect(r.item('scout')!.done).toBe(true);
    r.kill(r.k.own('scout'));
    r.k.me.gold = 0;
    r.run(2);
    expect(r.item('scout')!.done).toBe(false);
    expect(r.k.me.gold).toBeGreaterThanOrEqual(60);
    r.k.giveUnit('scout', HOME_LANDING);
    r.k.syncBelief();
    r.cmd(r.k.own('scout'), { kind: 'move', points: [DRILL_LANDING] });
    r.until('uusi tiedustelija maissa', () => r.state().stepId === 'shipyard');
  });

  it('telakka ei käy sisämaahan eikä kokonaan veteen', () => {
    const p = start('brute', 'shipyard');
    expect(p.g.canPlace('shipyard', { x: 25, y: 61 })).not.toBe('ok');
    expect(p.g.canPlace('shipyard', { x: Math.floor(HOME_SEA.x), y: Math.floor(HOME_SEA.y) - 1 })).not.toBe('ok');
  });

  it('suositeltu ranta ja purkupaikka kelpaavat käyttöliittymän sääntöjen mukaan', () => {
    const p = start('brute', 'transport'), chart = p.view.chart.terrain;
    expect(unloadSpot((x, y) => chart[y * SEA_MAP_SIZE + x]!, DRILL_LANDING)).toBe('ok');
    const q = start('brute', 'shipyard'), { x, y } = HARBOUR;
    const fits = [-2, -1, 0].flatMap((dy) => [-2, -1, 0].map((dx) => q.g.canPlace('shipyard', { x: Math.floor(x) + dx, y: Math.floor(y) + dy })));
    expect(fits).toContain('ok');
  });

  it('kuljetuslaivaan mahtuu 10 paikkaa, ja jätti vie kaksi', () => {
    const r = rig('brute', 'transport');
    const ship = r.k.giveUnit('transportShip', { x: HOME_LANDING.x, y: HOME_LANDING.y - 4 });
    const riders = [r.k.giveUnit('giant', HOME_LANDING), ...Array.from({ length: 11 }, () => r.k.giveUnit('swordsman', HOME_LANDING))];
    r.k.syncBelief();
    r.cmd(riders, { kind: 'board', points: [], targetId: ship.id });
    r.run(900);
    expect(usedSlots(r.w, ship)).toBe(10);
    expect(r.item('load')!.done).toBe(true);
    expect(r.item('land')!.done).toBe(false);
    r.cmd([ship], { kind: 'unload', points: [DRILL_LANDING] });
    r.until('purku', () => r.state().stepId === 'sea_orders');
    expect(ship.cargo).toEqual([]);
  });

  it('merelle ehtinyt laiva saa purkukäskyn viestinviejältä', () => {
    const p = start('noble', 'transport'), ship = p.playLoad(5);
    p.move([ship], { x: 24.5, y: 49.5 });
    p.until('laiva yhteyden ulkopuolella', () => !p.own('transportShip')[0]!.live);
    p.run(200);
    expect(p.onDrill.length).toBe(0);
    p.unload(p.own('transportShip')[0]!, DRILL_LANDING);
    p.until('purku', () => p.step === 'sea_orders');
    p.run(5);
    expect(p.onDrill.length).toBe(5);
  });

  it('uponnut kuljetus ja hukkuneet sotilaat voi korvata heti', () => {
    const r = rig('noble', 'transport');
    const ship = r.k.giveUnit('transportShip', HOME_SEA), riders = r.squadAtHome();
    for (const u of riders) { u.aboard = ship.id; ship.cargo.push(u.id); }
    r.run(1);
    expect(r.item('load')!.done).toBe(true);
    r.kill([ship]);
    r.k.me.gold = r.k.me.wood = 0;
    r.run(2);
    expect(riders.every((u) => u.dead)).toBe(true);
    expect(r.item('ship')!.done).toBe(false);
    const yard = r.k.building('shipyard')!, barracks = r.k.building('barracks')!;
    expect(train(r.w, 0, yard.id, 'transportShip', r.k.me.belief!.resources.foodUsed)).toBe('ok');
    expect(train(r.w, 0, barracks.id, 'swordsman', r.k.me.belief!.resources.foodUsed, 4)).toBe('ok');
    r.until('uusi laiva ja sotilaat', () => r.k.count('transportShip') === 1 && r.squadAtHome().length >= 4);
    const next = r.k.own('transportShip')[0]!;
    r.cmd(r.squadAtHome(), { kind: 'board', points: [], targetId: next.id });
    r.until('kyydissä', () => next.cargo.length >= 4);
    r.cmd([next], { kind: 'unload', points: [DRILL_LANDING] });
    r.until('purku', () => r.state().stepId === 'sea_orders');
  });

  it('käskyvaihe valmistuu vasta, kun soutanut viestinviejä on perillä; tilannekysely ei riitä', () => {
    const r = rig('brute', 'sea_orders'), squad = r.squad();
    r.cmd(squad, { kind: 'none', points: [] });
    r.until('viestinviejä matkalla', () => r.k.own('messenger')[0]!.courier !== null);
    r.until('viestinviejä palannut', () => r.k.own('messenger')[0]!.courier === null);
    expect(r.state().stepId).toBe('sea_orders');
    r.cmd(squad, { kind: 'move', points: [DRILL_LANDING] });
    r.run(1);
    expect(r.item('order')!.done).toBe(true);
    expect(r.item('deliver')!.done).toBe(false);
    r.until('käsky perillä', () => r.state().stepId === 'convoy');
    expect(squad.some((u) => d(u, r.k.own('messenger')[0]!) < 4)).toBe(true);
  });

  it('kaatunut viestinviejä ei jumita vaihetta', () => {
    const r = rig('noble', 'sea_orders');
    r.cmd(r.squad(), { kind: 'move', points: [DRILL_LANDING] });
    r.until('soutaa', () => r.k.own('messenger').some((u) => u.courier && u.rowing));
    r.kill(r.k.own('messenger'));
    r.k.me.gold = 0;
    r.run(2);
    expect(r.item('messenger')!.done).toBe(false);
    expect(r.state().spotlight!.key).toBe('sea-orders-messenger');
    expect(train(r.w, 0, r.k.building('fortress')!.id, 'messenger', r.k.me.belief!.resources.foodUsed)).toBe('ok');
    r.until('uusi viestinviejä', () => r.k.count('messenger') === 1);
    r.run(1);
    r.cmd(r.squad(), { kind: 'move', points: [DRILL_LANDING] });
    r.until('käsky perillä', () => r.state().stepId === 'convoy');
  });

  it('saarella oleva kuningas antaa käskyt heti: se ei riitä, ja kortti neuvoo viemään hänet kotiin', () => {
    const r = rig('brute', 'sea_orders');
    r.k.place(r.k.king, r.k.freeSpot('commander', DRILL_LANDING));
    r.run(2);
    expect(r.state().tipFi).toMatch(/takaisin kotisaarelle/);
    r.cmd(r.squad(), { kind: 'move', points: [DRILL_LANDING] });
    r.run(400);
    expect(r.state().stepId).toBe('sea_orders');
    // Kuningas pääsee pois samalla laivalla, jolla hän tuli.
    const ship = r.k.own('transportShip')[0]!;
    r.k.place(ship, r.k.seaNear({ x: DRILL_LANDING.x, y: DRILL_LANDING.y + 3 }));
    r.run(2);
    r.cmd([r.k.king], { kind: 'board', points: [], targetId: ship.id });
    r.until('kuningas kyydissä', () => r.k.king.aboard === ship.id);
    r.cmd([ship], { kind: 'unload', points: [HOME_LANDING] });
    r.until('kuningas kotona', () => r.k.ashore(r.k.king, 'home'));
    r.run(2);
    expect(r.state().tipFi).not.toMatch(/takaisin kotisaarelle/);
    r.cmd(r.squad(), { kind: 'move', points: [DRILL_POST] });
    r.until('käsky perillä', () => r.state().stepId === 'convoy');
  });

  it('kaatuneet tai kotiin viedyt sotilaat voi korvata, ja luku 2 alkaa aina neljällä saarella olevalla', () => {
    const r = rig('noble', 'sea_orders');
    r.kill(r.k.own().filter((u) => COMBAT_SOLDIERS.has(u.kind)));
    r.k.me.gold = r.k.me.wood = 0;
    r.run(2);
    expect(r.item('squad')!.labelFi).toContain('(0/4)');
    expect(r.k.me.gold).toBeGreaterThanOrEqual(4 * trainInfo('swordsman', 'noble').cost.gold);
    // Käsky kahdelle ehtii perille ennen kuin loput ovat saarella: vaihe odottaa neljää.
    for (let i = 0; i < 2; i++) r.k.giveUnit('swordsman', DRILL_POST);
    r.k.syncBelief();
    r.cmd(r.squad(), { kind: 'move', points: [DRILL_LANDING] });
    r.until('käsky perillä', () => r.item('deliver')!.done);
    r.run(20);
    expect(r.state().stepId).toBe('sea_orders');
    for (let i = 0; i < 2; i++) r.k.giveUnit('swordsman', DRILL_POST);
    r.run(1);
    expect(r.state().stepId).toBe('convoy');
  });

  it('kortit: lavavalon avain ei vaihdu liikkuvan laivan mukana, ja tekstit ovat molemmilla kielillä', () => {
    const p = start('brute', 'transport');
    const keys = new Set<string>();
    const look = (): void => {
      const st = p.g.tutorialState();
      keys.add(st.spotlight!.key);
      expect(st.bodyFi).not.toBe(st.bodyEn);
      expect(st.tipFi && st.tipEn).toBeTruthy();
    };
    const step = p.g.step.bind(p.g);
    p.g.step = () => { step(); if (p.step === 'transport') look(); };
    p.playTransport();
    expect([...keys]).toEqual(['sea-transport-build', 'sea-transport-load', 'sea-transport-land']);
  });
});
