// A + klikkaus omaan tai liittolaisen kohteeseen: valitut tuhoavat sen (src/sim/raze.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WorldAudioTracker } from '../src/audio/world-tracker';
import { DEFAULT_LANG, formatLogMsg, setLang } from '../src/i18n';
import { parseClientMessage, type ClientMessage } from '../src/net/protocol';
import { addBuilding } from '../src/sim/buildings';
import { TPS, type AllyBuildingView, type BuildingView, type CommandSpec, type OwnView, type UnitKind, type Vec } from '../src/sim/types';
import type { Building, Unit } from '../src/sim/world';
import { razeableBuilding, razeableUnit } from '../src/ui/logic';
import { buildSpecs, stepLabel } from '../src/ui/queue';
import { FOUR, arena, gap, type Arena } from './arena';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

const p = (x: number, y: number): Vec => ({ x, y });
const raze = (a: Arena, us: Unit[], t: Unit | Building, more: Partial<CommandSpec> = {}): void =>
  a.command({ unitIds: us.map((u) => u.id), kind: 'attack', points: [p(t.x, t.y)], targetId: t.id, own: true, ...more });
const alive = (a: Arena, b: Building): boolean => a.w.buildings.includes(b);

describe('oman kohteen tuhoaminen', () => {
  it('valitut kävelevät oman maatilan luo, tuhoavat sen ja lopettavat. Muihin omiin ei kosketa eikä hyökkäyksestä varoiteta', () => {
    const a = arena(), farm = a.raise('farm', 24, 15), other = a.raise('farm', 27, 15);
    const us = [a.put(0, 'swordsman', 18.5, 19.5), a.put(0, 'swordsman', 19.5, 19.5)], idle = a.put(0, 'swordsman', 25, 19.5);
    const idleHp = idle.hp, gold = a.me.gold, wood = a.me.wood;
    raze(a, us, farm);
    let seen = false;
    a.until(() => { seen ||= a.view().razed?.includes(farm.id) ?? false; return !alive(a, farm); });
    expect(seen).toBe(true);
    a.run(2);
    expect(a.view().razed).toBeUndefined();
    expect([a.me.gold, a.me.wood]).toEqual([gold, wood]); // mitään ei palaudu
    expect(us.every((u) => !u.active && !u.current && u.siege === 0 && u.target === 0)).toBe(true);
    expect(other.hp).toBe(other.maxHp);
    expect(idle.hp).toBe(idleHp);
    expect(a.texts().some((t) => t.includes('hyökkää'))).toBe(false);
  });

  it.each<UnitKind>(['swordsman', 'archer', 'catapult', 'cavalry'])('%s tappaa oman joukon, joka ei lyö takaisin eikä pakene', (kind) => {
    const a = arena(), killer = a.put(0, kind, 20.5, 25.5), victim = a.put(0, 'giant', 27.5, 25.5), friend = a.put(0, 'swordsman', 27.5, 32.5);
    const hp = killer.hp, post = p(victim.x, victim.y);
    raze(a, [killer], victim);
    a.until(() => victim.dead, 12000);
    expect(killer.hp).toBe(hp);
    expect(friend.target).toBe(0);
    expect(gap(victim, post)).toBeLessThan(1.5);
  });

  it('työläinen jatkaa työtään eikä lähde pakoon', () => {
    const a = arena(), archer = a.put(0, 'archer', 20.5, 25.5), worker = a.put(0, 'worker', 23.5, 25.5);
    let fled = false;
    raze(a, [archer], worker);
    a.until(() => { fled ||= worker.fleeUntil > 0; return worker.dead; });
    expect(fled).toBe(false);
  });

  it('kohde ei hyökkää itseensä, ja aseeton ei lähde mukaan', () => {
    const a = arena(), us = [a.put(0, 'swordsman', 20.5, 25.5), a.put(0, 'swordsman', 23.5, 25.5)], worker = a.put(0, 'worker', 18.5, 25.5);
    raze(a, [...us, worker], us[1]);
    expect(us[0].active?.own).toBe(true);
    expect(us[1].active).toBeNull();
    expect(worker.active).toBeNull();
    const alone = us[0];
    a.until(() => us[1].dead);
    a.run(2);
    raze(a, [alone], alone);
    expect(alone.active?.own).toBeFalsy();
  });

  it('kuningasta, hänen kuljetustaan ja viimeistä valmista päärakennusta ei voi tuhota', () => {
    const a = arena(), sword = a.put(0, 'swordsman', 19.5, 15.5), main = a.w.buildings.find((b) => b.kind === 'main' && b.owner === 0)!;
    const carrier = a.put(0, 'airTransport', 20.5, 18.5);
    raze(a, [sword], a.me.king);
    expect(sword.active).toBeNull();
    raze(a, [sword], main);
    expect(sword.active).toBeNull();
    a.me.king.aboard = carrier.id; carrier.cargo = [a.me.king.id];
    raze(a, [a.put(0, 'archer', 21.5, 18.5)], carrier);
    expect(carrier.hp).toBeGreaterThan(0);
    expect(a.texts()).toContain(formatLogMsg({ k: 'cantRaze' }, 'fi'));
  });

  it('kun kaksi päärakennusta on käsketty tuhota, jälkimmäinen jää', () => {
    const a = arena(), first = a.w.buildings.find((b) => b.kind === 'main' && b.owner === 0)!, second = a.raise('main', 22, 14);
    const us = [a.put(0, 'giant', 20.5, 20.5), a.put(0, 'giant', 21.5, 20.5)];
    raze(a, us, second, { then: [{ kind: 'attack', points: [p(first.x, first.y)], strength: 1, targetId: first.id, own: true }] });
    a.until(() => !alive(a, second), 20000);
    a.run(20 * TPS);
    expect(alive(a, first)).toBe(true);
    expect(first.hp).toBe(first.maxHp);
    expect(us.every((u) => !u.active)).toBe(true);
  });

  it('keskeneräisen työmaan voi hajottaa', () => {
    const a = arena(), site = addBuilding(a.w, 0, 'farm', 24, 15), sword = a.put(0, 'swordsman', 20.5, 19.5);
    a.run(1);
    raze(a, [sword], site);
    a.until(() => !alive(a, site));
  });

  it('ilman own-merkintää omaan kohteeseen ei kosketa, vaikka targetId osoittaisi siihen', () => {
    const a = arena(), farm = a.raise('farm', 24, 15), us = [a.put(0, 'swordsman', 20.5, 19.5), a.put(0, 'catapult', 18.5, 19.5)];
    a.command({ unitIds: us.map((u) => u.id), kind: 'attack', points: [p(25, 16)], targetId: farm.id });
    a.run(20 * TPS);
    expect(farm.hp).toBe(farm.maxHp);
  });

  it('omaa kohdetta tuhoava taistelee matkalla vihollista vastaan, ja jono jatkuu kohteen tuhouduttua', () => {
    const a = arena(), farm = a.raise('farm', 24, 15), sword = a.put(0, 'swordsman', 20.5, 19.5);
    raze(a, [sword], farm, { then: [{ kind: 'move', points: [p(20.5, 30.5)], strength: 1 }] });
    a.until(() => !alive(a, farm));
    a.until(() => gap(sword, p(20.5, 30.5)) < 1);
  });

  it('M.O.L.E nousee oman rakennuksen viereen ja tuhoaa sen', () => {
    const a = arena('true', undefined, undefined, { faction: 'noble' }), farm = a.raise('farm', 34, 15), mole = a.put(0, 'mole', 20.5, 22.5);
    raze(a, [mole], farm);
    a.until(() => !alive(a, farm), 20000);
  });
});

describe('liittolaisen kohde', () => {
  const four = (): Arena => arena('true', undefined, undefined, { seats: FOUR });

  it('liittolaisen rakennuksen ja joukon voi tuhota, ja hän saa kerran ilmoituksen hyökkääjän nimellä', () => {
    const a = four(), farm = a.raise('farm', 22, 30, 2), ally = a.put(2, 'giant', 20.5, 22.5), us = [a.put(0, 'swordsman', 19.5, 19.5), a.put(0, 'swordsman', 20.5, 19.5)];
    a.run(1);
    raze(a, us, ally);
    a.until(() => ally.dead, 12000);
    expect(us.every((u) => !u.dead)).toBe(true);
    raze(a, us, farm);
    a.until(() => !alive(a, farm));
    const told = a.w.players[2].belief!.log.filter((l) => l.msg?.k === 'allyAttacks');
    expect(told.length).toBeGreaterThanOrEqual(1);
    expect(told.length).toBeLessThanOrEqual(2);
    expect(told[0].text).toContain(a.me.name);
    expect(a.b.log.some((l) => l.msg?.k === 'allyAttacks')).toBe(false);
    expect(a.w.players[2].belief!.log.some((l) => l.msg?.k === 'buildingAttacked')).toBe(false);
  });

  it('liittolaisen kuningas ja viimeinen päärakennus on suojattu', () => {
    const a = four(), king = a.w.players[2].king, main = a.w.buildings.find((b) => b.kind === 'main' && b.owner === 2)!, sword = a.put(0, 'swordsman', 19.5, 48.5);
    sword.stance = 'dontAttack';
    a.run(1);
    for (const t of [king, main]) { raze(a, [sword], t); expect(sword.active?.own).toBeFalsy(); }
  });

  it('vihollista ei voi merkitä omaksi', () => {
    const a = four(), foe = a.put(1, 'worker', 22.5, 19.5), sword = a.put(0, 'swordsman', 19.5, 19.5);
    sword.stance = 'dontAttack';
    raze(a, [sword], foe);
    expect(sword.active).toBeNull();
  });
});

describe('käyttöliittymä ja verkko', () => {
  let id = 0;
  const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
    id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 100, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false, fight: false, returnHome: false, repeat: false,
    job: null, carrying: null, followId: null, queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: null, hidden: null, looks: null, thrall: null, ...o,
  });
  const house = (kind: BuildingView['kind'], o: Partial<AllyBuildingView> = {}): AllyBuildingView => ({ id: ++id, kind, x: 1, y: 1, size: 3, hp: 1, maxHp: 1, progress: 1, faction: 'brute', ...o });

  it('käsky lähtee own-merkinnällä kaikille aseistetuille paitsi kohteelle itselleen', () => {
    const us = [unit('swordsman'), unit('archer'), unit('worker')];
    const intent = { type: 'attack' as const, at: p(5, 5), targetId: us[1].id, own: 'own' as const };
    const specs = buildSpecs(us, [{ intent, strength: 1 }], false);
    expect(specs).toHaveLength(1);
    expect(specs[0]).toMatchObject({ unitIds: [us[0].id], kind: 'attack', targetId: us[1].id, own: true });
    expect(stepLabel(intent)).toBe('Tuhoa oma');
    const message = { t: 'cmd', spec: { ...specs[0], then: [{ kind: 'attack', points: [], strength: 1, targetId: 7, own: true }] } } as unknown as ClientMessage;
    expect(parseClientMessage(JSON.stringify(message))).toEqual(message);
  });

  it('suojattuja ei tarjota kohteeksi', () => {
    const king = unit('commander'), full = unit('airTransport', { cargo: [king.id] }), own = [king, full];
    expect(razeableUnit(king, own)).toBe(false);
    expect(razeableUnit(full, own)).toBe(false);
    expect(razeableUnit(unit('airTransport'), own)).toBe(true);
    expect(razeableUnit(unit('mole', { burrowed: true }), own)).toBe(false);
    expect(razeableUnit(unit('worker'), own)).toBe(true);
    const red = house('main', { color: 1 }), blue = house('castle', { color: 2 }), site = house('main', { color: 1, progress: 0.5 }), farm = house('farm', { color: 1 });
    expect(razeableBuilding(red, [red, blue, site, farm])).toBe(false); // toisen liittolaisen linna ei vapauta
    expect(razeableBuilding(site, [red, site])).toBe(true);
    expect(razeableBuilding(farm, [red, farm])).toBe(true);
    expect(razeableBuilding(red, [red, house('fortress', { color: 1 })])).toBe(true);
  });

  it('hyökkäystorvi soi vihollisen mutta ei omasta käskystä', () => {
    const played = (by: 'own' | 'foe'): string[] => {
      const a = arena(), farm = a.raise('farm', 24, 15), out: string[] = [];
      const tracker = new WorldAudioTracker({ play: (n: string) => { out.push(n); }, playWorld: () => {} } as never);
      const cam = { x: 24, y: 15, zoom: 32, width: 1000, height: 800 } as never;
      const sword = a.put(by === 'own' ? 0 : 1, 'swordsman', 23.5, 18.5);
      if (by === 'own') raze(a, [sword], farm);
      a.run(1);
      tracker.update(a.view(), cam);
      if (by === 'foe') { farm.hp -= 10; }
      for (let i = 0; i < 3000 && alive(a, farm) && (by === 'own' || i < 5); i++) { a.run(1); tracker.update(a.view(), cam); }
      tracker.update(a.view(), cam);
      return out;
    };
    expect(played('foe')).toContain('underAttack');
    expect(played('own')).not.toContain('underAttack');
  });
});
