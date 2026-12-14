import { describe, expect, it } from 'vitest';
import { createScenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { commandUnits } from '../src/sim/belief';
import { buildView } from '../src/sim/view';
import { T, TPS, idx, type MatchSetup, type Vec } from '../src/sim/types';
import { addUnit, dist } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

const p = (x: number, y: number): Vec => ({ x, y });
const rich = (a: Arena): void => { a.me.gold = 20000; a.me.wood = 20000; };

describe('seuraaminen (liike ja jonotus)', () => {
  it('yksikkö seuraa liikkuvaa joukkoa ja pysyy sen lähellä', () => {
    const a = arena();
    const leader = a.put(0, 'swordsman', 18.5, 18.5);
    const follower = a.put(0, 'archer', 14.5, 18.5);
    a.command({ unitIds: [follower.id], kind: 'follow', targetId: leader.id, points: [] });
    expect(follower.followId).toBe(leader.id);
    expect(a.view().own.find((u) => u.id === follower.id)?.followId).toBe(leader.id);

    a.command({ unitIds: [leader.id], kind: 'move', points: [p(35.5, 22.5)] });
    a.until(() => gap(leader, p(35.5, 22.5)) < 1.5, 600);
    a.until(() => gap(follower, leader) < 3, 400);
    expect(gap(follower, leader)).toBeLessThan(3);
    expect(follower.followId).toBe(leader.id);

    // Uusi liikekäsky seurattavalle: seuraaja lähtee taas mukana.
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    a.command({ unitIds: [leader.id], kind: 'move', points: [p(22.5, 34.5)] });
    a.until(() => gap(leader, p(22.5, 34.5)) < 1.5, 600);
    a.until(() => gap(follower, leader) < 3, 400);
    expect(gap(follower, leader)).toBeLessThan(3);
  });

  it('Shift-jonotuksessa yksikkö kulkee ensin pisteeseen ja alkaa sitten seurata', () => {
    const a = arena();
    const leader = a.put(0, 'swordsman', 24.5, 18.5);
    const follower = a.put(0, 'swordsman', 18.5, 18.5);
    a.command({
      unitIds: [follower.id],
      kind: 'move',
      points: [p(18.5, 24.5)],
      then: [{ kind: 'follow', points: [], strength: 1, targetId: leader.id }],
    });
    expect(follower.followId).toBe(0);
    a.until(() => follower.followId === leader.id, 400);
    expect(follower.followId).toBe(leader.id);
    a.until(() => gap(follower, leader) < 3, 400);
    expect(gap(follower, leader)).toBeLessThan(3);
  });

  it('kehäseuranta katkaistaan ja ryhmästä klikattu kohde ei seuraa itseään', () => {
    const a = arena();
    const u1 = a.put(0, 'swordsman', 16.5, 16.5);
    const u2 = a.put(0, 'swordsman', 20.5, 16.5);

    // Molemmat mukana käskyssä, kohde on u2: vain u1 alkaa seurata u2:ta.
    a.command({ unitIds: [u2.id], kind: 'move', points: [p(26.5, 16.5)] });
    a.command({ unitIds: [u1.id, u2.id], kind: 'follow', targetId: u2.id, points: [] });
    expect(u1.followId).toBe(u2.id);
    expect(u2.followId).toBe(0);
    expect(u2.active).not.toBeNull();

    // Käännetään suunta: u2 alkaa seurata u1:tä -> u1:n vanha seuranta katkeaa (ei kehää).
    a.command({ unitIds: [u2.id], kind: 'follow', targetId: u1.id, points: [] });
    expect(u2.followId).toBe(u1.id);
    expect(u1.followId).toBe(0);
  });

  it('kun seurattava kuolee, seuraaja jää paikalleen tai palaa kotiin asetuksen mukaan', () => {
    const a = arena();
    const leader = a.put(0, 'swordsman', 24.5, 18.5);
    const stay = a.put(0, 'archer', 22.5, 18.5);
    const goHome = a.put(0, 'archer', 22.5, 20.5);
    goHome.returnHome = true;

    a.command({ unitIds: [stay.id, goHome.id], kind: 'follow', targetId: leader.id, points: [] });
    a.run(5);
    expect(stay.followId).toBe(leader.id);
    expect(goHome.followId).toBe(leader.id);

    leader.hp = 0;
    leader.dead = true;
    a.run(5);
    expect(stay.followId).toBe(0);
    expect(goHome.followId).toBe(0);
    expect(stay.active).toBeNull();
    expect(goHome.active?.home).toBe(true);
  });
});

describe('toimintojen seurausmekaniikka (rakentaminen, korjaus ja keruu)', () => {
  it('kuningas seuraa työläistä: auttaa rakentamaan parakit nopeammin ja seuraa seuraavalle työmaalle', () => {
    const a = arena();
    rich(a);
    const worker = a.put(0, 'worker', 18.5, 18.5);
    const king = a.me.king;
    king.x = king.px = 16.5;
    king.y = king.py = 18.5;

    a.command({ unitIds: [king.id], kind: 'follow', targetId: worker.id, points: [] });
    a.command({
      unitIds: [worker.id], kind: 'build', building: 'barracks', points: [p(22, 18)],
      then: [{ kind: 'build', building: 'farm', points: [p(28, 18)], strength: 1 }],
    });

    // Kuningas liittyy rakentamaan parakkeja (builders === 2).
    let helpedFirst = false;
    a.until(() => {
      const b = a.w.buildings.find((o) => o.kind === 'barracks');
      if (b && !b.done && b.builders >= 2) helpedFirst = true;
      return !!b?.done;
    }, 1200);
    expect(helpedFirst).toBe(true);
    expect(king.followId).toBe(worker.id); // seuranta pysyy voimassa ensimmäisen rakennuksen jälkeen!

    // Kuningas seuraa ja auttaa myös toisen rakennuksen (maatila).
    let helpedSecond = false;
    a.until(() => {
      const b = a.w.buildings.find((o) => o.kind === 'farm');
      if (b && !b.done && b.builders >= 2) helpedSecond = true;
      return !!b?.done;
    }, 1200);
    expect(helpedSecond).toBe(true);
    expect(king.followId).toBe(worker.id);
  });

  it('työläinen seuraa kuningasta: auttaa päärakennuksen rakentamisessa ja korjauksessa', () => {
    const a = arena();
    rich(a);
    const king = a.me.king;
    king.x = king.px = 18.5;
    king.y = king.py = 20.5;
    const worker = a.put(0, 'worker', 16.5, 20.5);

    a.command({ unitIds: [worker.id], kind: 'follow', targetId: king.id, points: [] });
    a.command({ unitIds: [king.id], kind: 'build', building: 'main', points: [p(22, 20)] });

    let helped = false;
    a.until(() => {
      const b = a.w.buildings.find((o) => o.kind === 'main' && o.x === 22 && o.y === 20);
      if (b && !b.done && b.builders >= 2) helped = true;
      return !!b?.done;
    }, 1500);
    expect(helped).toBe(true);

    // Vaurioitetaan rakennusta ja käsketään kuningas korjaamaan -> työläinen auttaa korjauksessa.
    const main = a.w.buildings.find((o) => o.kind === 'main' && o.x === 22 && o.y === 20)!;
    main.hp = main.maxHp * 0.4;
    a.command({ unitIds: [king.id], kind: 'repair', buildingId: main.id, points: [] });
    let helpedRepair = false;
    a.until(() => {
      if (main.builders >= 2) helpedRepair = true;
      return main.hp >= main.maxHp;
    }, 1200);
    expect(helpedRepair).toBe(true);
    expect(worker.followId).toBe(king.id);
  });

  it('työläinen seuraa työläistä: kerää samaa resurssia ja vaihtaa heti tehtävää kohteen mukana', () => {
    const a = arena();
    rich(a);
    // Lisätään metsää lähelle
    const N = a.w.mapSize;
    for (let y = 24; y <= 26; y++) for (let x = 18; x <= 20; x++) {
      const t = idx(x, y, N);
      a.w.ground[0][t] = a.w.ground[1][t] = T.FOREST;
      a.b.chart.terrain[t] = a.b.liveTerrain[t] = T.FOREST;
    }
    const w1 = a.put(0, 'worker', 17.5, 22.5);
    const w2 = a.put(0, 'worker', 15.5, 22.5);

    a.command({ unitIds: [w2.id], kind: 'follow', targetId: w1.id, points: [] });
    a.command({ unitIds: [w1.id], kind: 'gather', points: [p(18.5, 24.5)] });
    a.run(10);
    expect(w2.gather?.kind).toBe('wood');
    expect(w2.followWork).toBe(true);

    // Kun w1 lopettaa hakkuun ja lähtee muualle, w2 lopettaa keruun ja seuraa w1:tä!
    a.command({ unitIds: [w1.id], kind: 'move', points: [p(30.5, 16.5)] });
    a.run(5);
    expect(w2.gather).toBeNull();
    a.until(() => gap(w1, p(30.5, 16.5)) < 1.5, 600);
    a.until(() => gap(w2, w1) < 3, 400);
    expect(gap(w2, w1)).toBeLessThan(3);
  });
});

describe('guard-mekaniikka (vartiointi ja hyökkäyksen seuranta)', () => {
  it('vartija suojelee seurattavaa hyökkääjältä myös whenAttacked-tilassa ja kunnioittaa dontAttack-tilaa', () => {
    const a = arena();
    const worker = a.put(0, 'worker', 20.5, 20.5);
    const guard = a.put(0, 'swordsman', 19.0, 20.5);
    guard.stance = 'whenAttacked';
    const pacifist = a.put(0, 'swordsman', 19.0, 21.5);
    pacifist.stance = 'dontAttack';

    a.command({ unitIds: [guard.id, pacifist.id], kind: 'follow', targetId: worker.id, points: [] });
    const raider = a.put(1, 'swordsman', 21.5, 20.5);
    // Simuloidaan isku työläiseen: raider lyö työläistä -> vartija hyökkää heti puolustamaan!
    worker.attacker = raider.id;
    worker.attackedAt = a.w.tick;
    a.run(15);

    expect(guard.target).toBe(raider.id);
    expect(pacifist.target).toBe(0);
  });

  it('seuraava sotilas hyökkää samaan vihollisyksikköön ja samaan vihollisrakennukseen kuin seurattava', () => {
    const a = arena();
    const lead = a.put(0, 'swordsman', 22.5, 20.5);
    const wing = a.put(0, 'swordsman', 20.5, 20.5);
    wing.stance = 'whenAttacked';
    a.command({ unitIds: [wing.id], kind: 'follow', targetId: lead.id, points: [] });

    const foeHouse = a.raise('farm', 26, 20, 1);
    a.command({ unitIds: [lead.id], kind: 'attack', targetId: foeHouse.id, points: [p(27, 21)] });
    a.until(() => wing.siege === foeHouse.id, 300);
    expect(wing.siege).toBe(foeHouse.id);
    const hpBefore = foeHouse.hp;
    a.run(30);
    expect(foeHouse.hp).toBeLessThan(hpBefore);
  });
});

describe('lähetit ja 2 vs. 2 -liittolaiset', () => {
  it('kaukaiselle joukolle seurauskäsky menee viestinviejällä ja raportoi seurannan', () => {
    const a = arena();
    a.put(0, 'messenger', a.me.king.x, a.me.king.y);
    const far = a.put(0, 'swordsman', 42.5, 18.5);
    const target = a.put(0, 'swordsman', 45.5, 18.5);
    // Varmistetaan, että pelaaja tietää molemmat haamut, mutta ne ovat käskyalueen ulkopuolella.
    a.run(2);
    expect(a.view().own.find((u) => u.id === far.id)?.live).toBe(false);

    a.command({ unitIds: [far.id], kind: 'follow', targetId: target.id, points: [] });
    expect(far.followId).toBe(0); // lähetti ei ole vielä perillä
    a.until(() => far.followId === target.id, 1200);
    expect(far.followId).toBe(target.id);
    // Odotetaan lähetin paluuta, jotta pelaajakin tietää seurannan.
    a.until(() => a.view().own.find((u) => u.id === far.id)?.followId === target.id, 1200);
    expect(a.view().own.find((u) => u.id === far.id)?.followId).toBe(target.id);
  });

  it('2 vs. 2: oma yksikkö voi seurata näkyvää liittolaisen työläistä ja auttaa sen rakentamisessa', () => {
    const setup: MatchSetup = {
      seed: 'seuraa-2v2',
      players: [
        { faction: 'brute', team: 0, control: 'seat' },
        { faction: 'noble', team: 0, control: 'seat' },
        { faction: 'brute', team: 1, control: 'seat' },
        { faction: 'noble', team: 1, control: 'seat' },
      ],
    };
    const s = createScenario(setup);
    const w = s.world, p0 = w.players[0], p1 = w.players[1];
    p0.gold = p0.wood = p1.gold = p1.wood = 5000;
    const at = p0.king;
    // Tuodaan liittolaisen työläinen pelaajan 0 näkökenttään.
    const allyWorker = addUnit(w, 1, 'worker', { x: at.x + 2, y: at.y });
    const myWorker = addUnit(w, 0, 'worker', { x: at.x - 2, y: at.y });
    stepScenario(s);

    const v0 = buildView(w, p0.belief!);
    expect(v0.allyUnits.some((u) => u.id === allyWorker.id)).toBe(true);

    // Pelaaja 0 käskee oman työläisensä seuraamaan liittolaisen työläistä.
    commandUnits(w, p0.belief!, { unitIds: [myWorker.id], kind: 'follow', targetId: allyWorker.id, points: [], strength: 1 });
    expect(myWorker.followId).toBe(allyWorker.id);

    // Liittolainen rakentaa maatilan -> pelaajan 0 työläinen auttaa rakentamaan sen!
    // Etsitään vapaa 2x2 ruutu läheltä.
    let bx = Math.floor(at.x) + 3, by = Math.floor(at.y);
    for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
      const tx = Math.floor(at.x) + dx, ty = Math.floor(at.y) + dy;
      if ([0, 1].every((ox) => [0, 1].every((oy) => w.ground[0][idx(tx + ox, ty + oy, w.mapSize)] === T.GRASS))) {
        bx = tx; by = ty; break;
      }
    }
    p1.king.x = p1.king.px = allyWorker.x;
    p1.king.y = p1.king.py = allyWorker.y;
    stepScenario(s);
    commandUnits(w, p1.belief!, { unitIds: [allyWorker.id], kind: 'build', building: 'farm', points: [{ x: bx, y: by }], strength: 1 });

    let helped = false;
    for (let i = 0; i < 60 * TPS; i++) {
      stepScenario(s);
      const b = w.buildings.find((o) => o.owner === 1 && o.kind === 'farm');
      if (b && !b.done && b.builders >= 2) helped = true;
      if (b?.done) break;
    }
    expect(helped).toBe(true);
    expect(dist(myWorker, allyWorker)).toBeLessThan(8);
  });

  it('tuntematonta tai vihollisen yksikköä ei voi käskeä seuraamaan', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 18.5, 18.5);
    const foe = a.put(1, 'swordsman', 22.5, 18.5);
    a.run(2);
    a.command({ unitIds: [u.id], kind: 'follow', targetId: foe.id, points: [] });
    expect(u.followId).toBe(0);
    a.command({ unitIds: [u.id], kind: 'follow', targetId: 999999, points: [] });
    expect(u.followId).toBe(0);
  });
});
