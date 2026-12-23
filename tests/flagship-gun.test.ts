// Lippulaivan maatykki (SAARISTO_JA_ILMASOTA.md, luku 6): kantama 16, näkyvyys, tulitilat, maapiste ja laivojen etusija.
import { describe, expect, it } from 'vitest';
import { isSea } from '../src/sim/regions';
import { T, TPS, idx, type BuildingKind, type PlayerId, type UnitKind, type Vec } from '../src/sim/types';
import { BUILDING_ARMOR, STATS, armorFactor } from '../src/sim/units';
import { stateOf, type Unit } from '../src/sim/world';
import { FOUR, arena, gap, type Arena } from './arena';

/** Salmi x = 45..56 erottaa saaret A (x < 45) ja B (x > 56). */
function sea(t: Uint8Array): void { for (let y = 0; y < 96; y++) for (let x = 45; x <= 56; x++) t[idx(x, y)] = T.WATER; }
const isles = (opts: Parameters<typeof arena>[3] = {}): Arena => {
  const a = arena('true', sea, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false, ...opts });
  for (const pl of a.w.players) pl.king.stance = 'dontAttack';
  return a;
};
const p = (x: number, y: number): Vec => ({ x, y });
const dummy = (a: Arena, kind: UnitKind, x: number, y: number, hp = 1e6, owner: PlayerId = 1): Unit => {
  const u = a.put(owner, kind, x, y); u.stance = 'dontAttack'; u.rooted = true; u.hp = hp; return u;
};
/** Oma tähystäjä kohteen vieressä: puoli näkee kohteen, mutta kukaan ei ammu tähystäjää. */
const spotter = (a: Arena, x: number, y: number, owner: PlayerId = 0): Unit => { const u = a.put(owner, 'commander', x, y); u.stance = 'dontAttack'; u.rooted = true; return u; };
/** Kantaman mittaus: laiva on kohdassa (46.5, 40.5), kohde d ruudun päässä idässä. */
const SHIP = p(46.5, 40.5);
const flagship = (a: Arena, at = SHIP): Unit => a.put(0, 'flagship', at.x, at.y);
const onWater = (a: Arena, u: Vec): boolean => isSea(a.w.ground[0][idx(Math.floor(u.x), Math.floor(u.y))]);

describe('lippulaivan maatykin kantama', () => {
  it('osuu 16 ruudun päässä olevaan joukkoon itsestään, muttei 17 ruudun päässä olevaan, eikä laiva liiku', () => {
    for (const [d, hit] of [[15.9, true], [17, false]] as const) {
      const a = isles(), ship = flagship(a), foe = dummy(a, 'swordsman', SHIP.x + d, SHIP.y);
      spotter(a, SHIP.x + d, SHIP.y + 4);
      a.run(5 * TPS);
      expect(foe.hp < 1e6, String(d)).toBe(hit);
      expect(gap(ship, SHIP)).toBeLessThan(0.1);
      expect(stateOf(ship)).toBe(hit ? 'fighting' : 'idle');
    }
  });

  it('osuu 16 ruudun päässä olevaan rakennukseen (lähin reuna), muttei 17 ruudun päässä olevaan', () => {
    for (const [x, hit] of [[62, true], [64, false]] as const) { // reuna 15,5 tai 17,5 ruudun päässä
      const a = isles(), farm = a.raise('farm', x, 40, 1), full = farm.hp;
      flagship(a);
      spotter(a, x + 1, 45.5);
      a.run(5 * TPS);
      expect(farm.hp < full, String(x)).toBe(hit);
    }
  });

  it('laivoihin kantama on yhä 6 ja ase entinen', () => {
    for (const [d, hit] of [[5.9, true], [6.5, false]] as const) {
      const a = isles(), ship = flagship(a, p(50.5, 40.5)), foe = dummy(a, 'transportShip', 50.5, 40.5 + d);
      ship.hold = true;
      const kinds = new Set<string>();
      a.run(5 * TPS, () => a.w.hits.forEach((h) => kinds.add(h.kind)));
      expect(foe.hp < 1e6, String(d)).toBe(hit);
      expect([...kinds]).toEqual(hit ? ['cannon'] : []);
    }
  });
});

describe('näkyvyys', () => {
  it('ampuu itse vain näkyviin: ilman tähystäjää 14 ruudun päässä oleva joukko ja rakennus säästyvät', () => {
    const a = isles(), foe = dummy(a, 'swordsman', SHIP.x + 14, SHIP.y), farm = a.raise('farm', 60, 36, 1), full = farm.hp;
    flagship(a);
    a.run(5 * TPS);
    expect([foe.hp, farm.hp]).toEqual([1e6, full]);
    spotter(a, 60.5, 44.5);
    a.run(5 * TPS);
    expect(foe.hp).toBeLessThan(1e6);
  });

  it('liittolaisen näkemä kelpaa', () => {
    const a = isles({ seats: FOUR }), foe = dummy(a, 'swordsman', SHIP.x + 14, SHIP.y);
    flagship(a);
    a.run(3 * TPS);
    expect(foe.hp).toBe(1e6);
    spotter(a, 60.5, 44.5, 2);
    a.run(3 * TPS);
    expect(foe.hp).toBeLessThan(1e6);
  });

  it('vihollinen näkee pimeästä ammutun kuulan vasta valossaan eikä saa tietää, mistä se ammuttiin; ampujan puoli näkee koko laukauksen', () => {
    const a = isles({ seats: FOUR }), foe = dummy(a, 'minicommander', SHIP.x + 15, SHIP.y); // komentaja on aina yhteydessä, joten vihollinen näkee sen ympäristön
    const ship = flagship(a);
    spotter(a, 61.5, 44.5);
    let mine = 0, theirs = 0, balls = 0;
    a.run(4 * TPS, () => {
      const [own, enemy] = [a.view(0), a.view(1)];
      for (const s of own.shots!) expect(gap(s.from!, ship)).toBeLessThan(0.1);
      for (const s of enemy.shots!) { balls++; expect(s.from).toBeNull(); expect(gap(s, ship)).toBeGreaterThan(5); }
      mine += own.hits.length; theirs += enemy.hits.length;
      for (const h of enemy.hits) expect(gap(h.from, h.to)).toBeLessThan(1.5); // kuulan paikka askelta aiemmin, ei ampuja
      expect(enemy.enemies.some((e) => e.kind === 'flagship')).toBe(false);
    });
    expect(foe.hp).toBeLessThan(1e6);
    expect(mine).toBeGreaterThanOrEqual(5);
    expect(theirs).toBe(mine);
    expect(balls).toBeGreaterThan(0);
  });
});

describe('käskyt', () => {
  it('maapisteeseen (G) ampuu 16 ruudun päästä pimeään, ja räjähdys osuu 0,75 ruudun säteellä, myös omiin', () => {
    const a = isles(), at = p(SHIP.x + 15, SHIP.y);
    const foe = dummy(a, 'swordsman', at.x + 0.5, at.y), far = dummy(a, 'swordsman', at.x + 2, at.y), ship = flagship(a);
    const own = dummy(a, 'swordsman', at.x, at.y + 0.6, 1e6, 0);
    a.command({ unitIds: [ship.id], kind: 'attack', ground: true, points: [at] });
    const seen = new Set<number>();
    a.run(4 * TPS, () => { for (const s of a.view().shots!) seen.add(s.id); });
    expect(foe.hp).toBeLessThan(1e6);
    expect(own.hp).toBeLessThan(1e6);
    expect(far.hp).toBe(1e6);
    expect(seen.size).toBeGreaterThanOrEqual(7); // oma tuli näkyy valossa, vaikka piste on pimeässä
    expect(gap(ship, SHIP)).toBeLessThan(0.2);
    expect(stateOf(ship)).toBe('fighting');
  });

  it('maapisteen luo purjehditaan vain 16 ruudun päähän', () => {
    const a = isles(), ship = flagship(a, p(46.5, 70.5)), at = p(62.5, 40.5);
    a.command({ unitIds: [ship.id], kind: 'attack', ground: true, points: [at] });
    a.until(() => a.w.shots.length > 0, 60 * TPS);
    expect(gap(ship, at)).toBeGreaterThan(15.5);
    a.run(5 * TPS);
    expect(gap(ship, at)).toBeGreaterThan(15.5);
    expect(onWater(a, ship)).toBe(true);
  });

  it('hyökkäyskäsky näkyvään maakohteeseen pysäyttää laivan kantamalle, ja kohteen tuhouduttua se jää siihen', () => {
    const a = isles(), ship = flagship(a, p(46.5, 75.5));
    ship.stance = 'dontAttack'; // nimetty kohde ammutaan tulitilasta riippumatta
    const foe = dummy(a, 'swordsman', 60.5, 40.5, 200);
    spotter(a, 60.5, 45.5);
    a.command({ unitIds: [ship.id], kind: 'attack', points: [p(60.5, 40.5)], targetId: foe.id });
    a.until(() => foe.hp < 200, 60 * TPS);
    const stop = p(ship.x, ship.y);
    expect(gap(stop, foe)).toBeGreaterThan(15.3);
    a.until(() => foe.dead, 20 * TPS);
    a.run(10 * TPS);
    expect(gap(ship, stop)).toBeLessThan(0.6);
    expect(onWater(a, ship)).toBe(true);
    expect(stateOf(ship)).toBe('idle');
  });

  it('näkymättömään kohteeseen käsketty laiva ajaa lähemmäs ja ampuu vasta nähtyään sen', () => {
    const a = isles(), ship = flagship(a), farm = a.raise('farm', 59, 40, 1), full = farm.hp;
    a.command({ unitIds: [ship.id], kind: 'attack', points: [p(60, 41)], targetId: farm.id });
    a.until(() => farm.hp < full, 40 * TPS);
    expect(Math.hypot(59 - ship.x, 0)).toBeLessThan(STATS.flagship.sight + 0.2);
    expect(onWater(a, ship)).toBe(true);
  });

  it('aluehyökkäys tuhoaa alueen joukot ja rakennukset ja päättyy, vaikka osa on kantaman ulkopuolella', () => {
    const a = isles(), ship = flagship(a, p(50.5, 40.5));
    const near = dummy(a, 'swordsman', 62.5, 40.5, 60), far = dummy(a, 'swordsman', 75.5, 40.5), farm = a.raise('farm', 66, 41, 1);
    farm.hp = 100;
    spotter(a, 69.5, 45.5);
    a.command({ unitIds: [ship.id], kind: 'attack', points: [p(68.5, 40.5)], areaRadius: 8 });
    a.until(() => near.dead && farm.hp <= 0, 60 * TPS);
    a.until(() => ship.area === null && ship.current === null, 120 * TPS);
    expect(far.hp).toBe(1e6);
    expect(onWater(a, ship)).toBe(true);
  });

  it('ampuu ohi ajaessaan pysähtymättä, muttei pelkällä liikekäskyllä', () => {
    for (const fight of [true, false]) {
      const a = isles(), ship = flagship(a, p(50.5, 20.5)), foe = dummy(a, 'swordsman', 58.5, 30.5);
      a.command({ unitIds: [ship.id], points: [p(50.5, 60.5)], fight });
      a.until(() => ship.active === null, 70 * TPS); // 40 ruutua, 0,675 ruutua sekunnissa: pysähtymättä noin 59 s
      expect(foe.hp < 1e6, String(fight)).toBe(fight);
      expect(gap(ship, p(50.5, 60.5))).toBeLessThan(3);
    }
  });
});

describe('tulitilat ja laivojen etusija', () => {
  it('Älä hyökkää ei ammu, Puolustaudu vastaa vain ampujalle', () => {
    const a = isles(), ship = flagship(a, p(54.5, 40.5));
    const idle = dummy(a, 'swordsman', 58.5, 40.5), archer = dummy(a, 'archer', 58.5, 43.5);
    ship.stance = 'dontAttack';
    archer.stance = 'fireAtWill';
    a.run(5 * TPS);
    expect([idle.hp, archer.hp]).toEqual([1e6, 1e6]);
    expect(ship.hp).toBeLessThan(STATS.flagship.hp);
    ship.stance = 'whenAttacked';
    a.run(5 * TPS);
    expect(idle.hp).toBe(1e6);
    expect(archer.hp).toBeLessThan(1e6);
  });

  it('kantamalla oleva laiva menee maakohteen edelle, ja maatuli jatkuu, kun laiva on upotettu', () => {
    const a = isles(), ship = flagship(a, p(50.5, 40.5)), land = dummy(a, 'archer', 58.5, 40.5);
    ship.hold = true; // ei väistä laivaa, joten se pysyy kantamalla koko ajan
    a.run(2 * TPS);
    expect(land.hp).toBeLessThan(1e6);
    const enemy = a.put(1, 'fighterShip', 50.5, 45.5);
    enemy.rooted = true; enemy.hp = 1e6;
    a.run(20); // viimeinenkin maahan ammuttu kuula ehtii perille
    const before = land.hp;
    let shells = 0;
    a.run(8 * TPS, () => { shells += a.w.hits.filter((h) => h.kind === 'cannon' && gap(h.from, ship) < 0.5).length; });
    expect(land.hp).toBe(before);
    expect(shells).toBeGreaterThanOrEqual(3);
    enemy.hp = 0; enemy.dead = true;
    a.run(4 * TPS);
    expect(land.hp).toBeLessThan(before);
  });

  it('aseistetut ja tornit ensin, muuri vain käskystä', () => {
    const a = isles(), ship = flagship(a, p(50.5, 40.5));
    const wall = a.raise('wall', 57, 43, 1), wallHp = wall.hp, worker = dummy(a, 'worker', 58.5, 41.5), tower = a.raise('rocketTower', 60, 40, 1), full = tower.hp;
    spotter(a, 60.5, 45.5);
    a.run(3 * TPS);
    expect(tower.hp).toBeLessThan(full);
    expect([worker.hp, wall.hp]).toEqual([1e6, wallHp]);
    a.command({ unitIds: [ship.id], kind: 'attack', points: [p(57.5, 43.5)], targetId: wall.id });
    a.run(2 * TPS);
    expect(wall.hp).toBeLessThan(wallHp);
  });
});

describe('kanuunankuulat', () => {
  it('kuula lentää ja räjähtää ensimmäiseen viholliseen, puolet vahingosta osumaruudun ulkopuolella; kohteena oleva laiva ei saa räjähdysaluetta', () => {
    const a = isles(), ship = flagship(a, p(50.5, 40.5)), foe = dummy(a, 'archer', 58.5, 40.5), next = dummy(a, 'archer', 59.1, 40.5);
    ship.hold = true;
    a.until(() => a.w.shots.length > 0, TPS);
    expect(foe.hp).toBe(1e6); // vahinko tulee vasta osumasta
    a.run(20 * TPS);
    expect((1e6 - next.hp) / (1e6 - foe.hp)).toBeCloseTo(0.5, 6);
    expect(a.w.hits.concat().every((h) => h.kind === 'cannon')).toBe(true);
    expect(STATS.flagship.weapon).toMatchObject({ splash: 0, speed: 0 });
  });

  it('ei kaada puita', () => {
    const at = p(58.5, 40.5), a = arena('true', (t) => { sea(t); t[idx(58, 40)] = T.FOREST; }, undefined, { mapKind: 'archipelago', seasons: false, dayNight: false });
    const ship = flagship(a, p(50.5, 40.5));
    a.command({ unitIds: [ship.id], kind: 'attack', ground: true, points: [at] });
    a.run(15 * TPS);
    expect(a.w.ground[0][idx(58, 40)]).toBe(T.FOREST);
    expect(stateOf(ship)).toBe('fighting');
  });
});

describe('hidas lippulaiva laivastossa', () => {
  // Käyttäjän päätös 23.12.2026: samalla käskyllä lähetetyt laivat kulkevat lippulaivan vauhtia (ennen muut menivät edeltä).
  it('muu laivasto kulkee sen vauhtia yhteisellä käskyllä, ja kaikki tulevat perille yhdessä', () => {
    const a = isles(), ship = flagship(a, p(50.5, 15.5)), scout = [a.put(0, 'fighterShip', 47.5, 15.5), a.put(0, 'fighterShip', 53.5, 15.5)];
    a.raise('futuristicTech', 4, 4); // käskyt menevät perille heti
    a.command({ unitIds: [ship.id, ...scout.map((u) => u.id)], points: [p(50.5, 55.5)] });
    a.run(22 * TPS); // hävittäjälaiva ehtisi yksin perille: 40 ruutua, 2,55 ruutua sekunnissa
    expect(gap(ship, p(50.5, 15.5))).toBeCloseTo(22 * 0.675, 0); // lippulaiva itse ei odota ketään
    for (const u of scout) expect(gap(u, ship)).toBeLessThan(6);
    a.until(() => ship.active === null, 50 * TPS);
    for (const u of [ship, ...scout]) expect(gap(u, p(50.5, 55.5))).toBeLessThan(6);
  });
});

describe('tulivoima', () => {
  /** Vahinko sekunnissa yhteen kohteeseen 30 sekunnin aikana. */
  const dps = (ship: UnitKind, target: UnitKind | BuildingKind): number => {
    const a = isles(), at = p(54.5, 40.5), building = target === 'farm' || target === 'archerTower';
    const u = a.put(0, ship, at.x, at.y);
    u.hp = 1e6;
    a.raise('futuristicTech', 4, 4); // käsky menee perille heti
    const t = building ? a.raise(target as BuildingKind, 58, 40, 1) : dummy(a, target as UnitKind, 58.5, 40.5);
    t.hp = 1e6;
    a.command({ unitIds: [u.id], kind: 'attack', points: [p(58.5, 40.5)], targetId: t.id });
    a.run(2 * TPS);
    const from = t.hp;
    a.run(35 * TPS);
    return (from - t.hp) / 35;
  };
  it('noin 30 vahinkoa sekunnissa ennen panssaria, myös rakennuksiin; taistelulaiva on ennallaan', () => {
    const out: Record<string, number[]> = {};
    for (const t of ['swordsman', 'archer', 'farm', 'archerTower'] as const) out[t] = [dps('flagship', t), dps('battleship', t)];
    for (const t in out) expect(out[t][0], t).toBeGreaterThan(out[t][1]);
    const near = (got: number, want: number): void => { expect(Math.abs(got / want - 1)).toBeLessThan(0.1); };
    near(out.swordsman[0], 30 * armorFactor(3));
    near(out.archer[0], 30);
    for (const b of ['farm', 'archerTower']) {
      near(out[b][0], 30 * 1.3 * armorFactor(BUILDING_ARMOR));
      near(out[b][1], (57.5 / 3.5) * 2 * armorFactor(BUILDING_ARMOR));
    }
    near(out.swordsman[1], (57.5 / 3.5) * armorFactor(3));
  });
});
