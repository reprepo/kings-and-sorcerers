// Lentävät ammukset: vahinko tulee vasta osumasta, vihollinen pysäyttää ammuksen ja oma muuri vain matalalla.
import { describe, expect, it } from 'vitest';
import { TPS, type UnitKind, type Vec } from '../src/sim/types';
import { FIREBALL_WEAPON, STATS, TOWERS, heightAt, type Weapon } from '../src/sim/units';
import { launch, leadPoint } from '../src/sim/shots';
import { blast } from '../src/sim/weapons';
import type { Unit } from '../src/sim/world';
import { arena, type Arena } from './arena';

const STONE = STATS.catapult.weapon!, BOMB = STATS.flyingWagon.weapon!, CANNON = TOWERS.cannonTower!;
const p = (x: number, y: number): Vec => ({ x, y });
const SHOOTER = { id: 999_999, team: 0 as const };

/** Paikallaan seisova, kaiken kestävä joukko. */
function dummy(a: Arena, kind: UnitKind, x: number, y: number, owner: 0 | 1 = 1): Unit {
  const u = a.put(owner, kind, x, y);
  u.stance = 'dontAttack'; u.hp = 1e6;
  return u;
}
const hurt = (u: Unit): boolean => u.hp < 1e6;
/** Ampuu ja odottaa räjähdystä. Palauttaa sen paikan. */
function shoot(a: Arena, weapon: Weapon, from: Vec, to: Vec): Vec {
  launch(a.w, SHOOTER, from, weapon, 40, to);
  a.until(() => a.w.shots.length === 0, 60);
  return a.w.hits.find((h) => h.z !== undefined)!.to;
}

describe('vahinko tulee vasta osumasta', () => {
  it('cannon tower: kuula lentää ensin, ja vahinko tulee samalla askeleella kuin räjähdys', () => {
    const a = arena();
    a.raise('cannonTower', 40, 40);
    const foe = dummy(a, 'archer', 47, 41);
    a.until(() => a.w.shots.length > 0, 100);
    const fired = a.w.tick;
    a.until(() => { if (a.w.shots.length > 0) expect(hurt(foe)).toBe(false); return hurt(foe); }, 40);
    expect(a.w.hits).toMatchObject([{ kind: 'cannon', splash: 1.25 }]);
    expect((a.w.tick - fired) / TPS).toBeCloseTo(6 / 19, 1);
  });

  it('flying wagon: pommi putoaa puoli sekuntia ennen räjähdystä', () => {
    const a = arena();
    a.put(0, 'flyingWagon', 40.5, 40.5);
    const foe = dummy(a, 'archer', 43.5, 40.5);
    a.until(() => a.w.shots.length > 0, 100);
    const fired = a.w.tick;
    expect(hurt(foe)).toBe(false);
    a.until(() => hurt(foe), 40);
    expect(a.w.tick - fired).toBeGreaterThanOrEqual(9);
    expect(a.w.tick - fired).toBeLessThanOrEqual(10);
  });
});

describe('törmäys matkalla', () => {
  for (const [name, weapon] of [['kivi', STONE], ['tykinkuula', CANNON], ['tulipallo', FIREBALL_WEAPON]] as const) {
    it(`${name} räjähtää ensimmäiseen viholliseen, ja takana oleva säästyy`, () => {
      const a = arena(), front = dummy(a, 'swordsman', 44.5, 40.5), back = dummy(a, 'swordsman', 47.5, 40.5);
      const at = shoot(a, weapon, p(40.5, 40.5), p(47.5, 40.5));
      expect(at.x).toBeCloseTo(44.5, 1);
      expect([hurt(front), hurt(back)]).toEqual([true, false]);
    });
    it(`${name} lentää omien ja lentävien ohi`, () => {
      const a = arena(), own = dummy(a, 'swordsman', 43.5, 40.5, 0), wagon = dummy(a, 'flyingWagon', 44.5, 40.5), foe = dummy(a, 'swordsman', 47.5, 40.5);
      shoot(a, weapon, p(40.5, 40.5), p(47.5, 40.5));
      expect([hurt(own), hurt(wagon), hurt(foe)]).toEqual([false, false, true]);
    });
    it(`${name} pysähtyy vihollisen muuriin`, () => {
      const a = arena(), wall = a.raise('wall', 44, 40, 1), foe = dummy(a, 'swordsman', 47.5, 40.5);
      const at = shoot(a, weapon, p(40.5, 40.5), p(47.5, 40.5));
      expect(at.x).toBeCloseTo(44, 5);
      expect(wall.hp).toBeLessThan(wall.maxHp);
      expect(hurt(foe)).toBe(false);
    });
  }

  it('katapultin kivi ei osu alle 2,5 ruudun päässä olevaan', () => {
    const a = arena(), close = dummy(a, 'swordsman', 41.7, 40.5), foe = dummy(a, 'swordsman', 47.5, 40.5);
    shoot(a, STONE, p(40.5, 40.5), p(47.5, 40.5));
    expect([hurt(close), hurt(foe)]).toEqual([false, true]);
  });

  it('pommi osuu matkalla olevaan vasta pudottuaan, ei heti vaunun alla', () => {
    const a = arena(), under = dummy(a, 'swordsman', 40.6, 40.5), foe = dummy(a, 'swordsman', 43.9, 40.5);
    shoot(a, BOMB, p(40.5, 40.5), p(43.9, 40.5));
    expect([hurt(under), hurt(foe)]).toEqual([false, true]);
    const b = arena(), mid = dummy(b, 'swordsman', 42.9, 40.5);
    expect(shoot(b, BOMB, p(40.5, 40.5), p(43.9, 40.5)).x).toBeCloseTo(mid.x, 1);
  });
});

describe('oma muuri', () => {
  it('lähellä ampujaa tai korkealla ammus lentää yli, matalalla ja kaukana se pysähtyy', () => {
    for (const [wallX, stops] of [[41, false], [44, false], [46, true]] as const) {
      const a = arena(), wall = a.raise('wall', wallX, 40, 0);
      const at = shoot(a, FIREBALL_WEAPON, p(40.5, 40.5), p(49.5, 40.5));
      expect([wallX, at.x < 49, wall.hp < wall.maxHp]).toEqual([wallX, stops, stops]);
      expect(heightAt('fireball', 9, (wallX + 1 - 40.5) / 9) <= 0.5 && wallX + 1 - 40.5 >= 4).toBe(stops);
    }
  });
  it('torni ampuu viereisen oman muurin yli', () => {
    const a = arena();
    a.raise('cannonTower', 40, 40);
    const wall = a.raise('wall', 43, 40, 0), foe = dummy(a, 'archer', 47, 40.8);
    a.until(() => hurt(foe), 100);
    expect(wall.hp).toBe(wall.maxHp);
  });
  it('muut omat rakennukset eivät pysäytä', () => {
    const a = arena();
    a.raise('farm', 46, 40, 0);
    expect(shoot(a, FIREBALL_WEAPON, p(40.5, 40.5), p(50.5, 40.5)).x).toBe(50.5);
  });
});

describe('ennakointi', () => {
  it('suoraan kävelevä saa osuman, suuntaa vaihtava väistää', () => {
    for (const turns of [false, true]) {
      const a = arena(), runner = dummy(a, 'cavalry', 47.5, 36.5);
      let dir = 1;
      const move = (): void => { runner.vy = 0; runner.y += (dir * 3.9) / TPS; runner.post = p(runner.x, runner.y); };
      a.run(3, move);
      const aim = leadPoint(a.w, p(40.5, 40.5), STONE, runner);
      expect(aim.y).toBeGreaterThan(runner.y + 2);
      launch(a.w, SHOOTER, p(40.5, 40.5), STONE, 40, aim);
      if (turns) dir = -1;
      a.until(() => { move(); return a.w.shots.length === 0; }, 60);
      expect(hurt(runner)).toBe(!turns);
    }
  });
  it('paikallaan olevaa, siirrettyä ja kartan reunaa kohti kävelevää ei ennakoida yli', () => {
    const a = arena(), still = dummy(a, 'swordsman', 47.5, 40.5), edge = dummy(a, 'cavalry', 47.5, 0.6);
    a.run(2);
    expect(leadPoint(a.w, p(40.5, 40.5), STONE, still)).toEqual(p(still.x, still.y));
    still.mx = 5;
    expect(leadPoint(a.w, p(40.5, 40.5), STONE, still)).toEqual(p(still.x, still.y));
    edge.mx = 0; edge.my = -0.19;
    expect(leadPoint(a.w, p(47.5, 8), STONE, edge).y).toBe(0);
  });
});

describe('näkyvyys', () => {
  it('pimeästä ammuttu ammus ilmestyy valoon, mutta lähtöpaikkaa ei kerrota', () => {
    const a = arena(), own = a.me.king; // kuningas valaisee ympäristönsä
    Object.assign(own, { x: 40.5, y: 40.5, post: p(40.5, 40.5), stance: 'dontAttack', hp: 1e6 });
    a.run(2);
    const sight = a.view().lights.find((l) => l.x === own.x && l.y === own.y)!.r;
    launch(a.w, { id: 999_999, team: 1 }, p(40.5, 52.5), STONE, 40, p(40.5, 40.5));
    const seen: boolean[] = [];
    a.until(() => {
      const shots = a.view().shots!;
      for (const s of shots) { expect(s.from).toBeNull(); expect(Math.hypot(s.x - own.x, s.y - own.y)).toBeLessThanOrEqual(sight + 1e-6); }
      seen.push(shots.length > 0);
      return a.w.shots.length === 0;
    }, 60);
    expect(seen[0]).toBe(false);
    expect(seen).toContain(true);
    // Räjähdys näkyy, eikä sekään kerro ampujan paikkaa.
    const [hit] = a.view().hits;
    expect(hit).toMatchObject({ kind: 'stone', splash: 1.25 });
    expect(Math.hypot(hit!.from.x - 40.5, hit!.from.y - 52.5)).toBeGreaterThan(10);
  });
});

describe('puolikas vahinko osumaruudun ulkopuolella', () => {
  const lost = (u: Unit): number => 1e6 - u.hp;

  it('samassa ruudussa täysi, viereisessä ruudussa puolet ja yli 1,25 ruudun päässä ei mitään', () => {
    for (const weapon of [STONE, BOMB, CANNON, FIREBALL_WEAPON, STATS.bomber.weapon!, STATS.battleship.weapon!]) {
      const a = arena(), hit = p(44.5, 40.5);
      const main = dummy(a, 'archer', 44.5, 40.5), beside = dummy(a, 'archer', 45.5, 40.5), far = dummy(a, 'archer', 44.5, 41.8);
      blast(a.w, 0, hit, weapon.splash, weapon, 40, SHOOTER.id);
      expect([lost(main), lost(beside), lost(far)], weapon.look).toEqual([40, 20, 0]);
    }
  });

  it('rakennukseen osunut ammus tekee sille täyden vahingon ja vieressä seisovalle puolet, tulipa se kummalta puolelta tahansa', () => {
    for (const side of [-1, 1]) {
      const a = arena(), wall = a.raise('wall', 45, 40, 1), next = a.raise('wall', 45, 41, 1);
      const near = dummy(a, 'archer', 45.5 + side, 40.5);
      const before = [wall.hp, next.hp];
      blast(a.w, 0, p(side < 0 ? 45 : 46, 40.5), CANNON.splash, CANNON, 40, SHOOTER.id);
      const full = before[0] - wall.hp;
      expect(full).toBeGreaterThan(0);
      expect((before[1] - next.hp) / full).toBeCloseTo(0.5, 6);
      expect(lost(near)).toBeCloseTo(20, 6);
    }
  });
});
