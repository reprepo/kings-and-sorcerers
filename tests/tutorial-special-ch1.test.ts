// Erikoisjoukkotutoriaali, luku 1: viestikyyhky, pudonnut kirje, kentauri ja kilpimies. Vaiheet pelataan pelaajan omilla käskyillä.
import { describe, expect, it } from 'vitest';
import { commandUnits } from '../src/sim/belief';
import { train } from '../src/sim/buildings';
import { createTutorial } from '../src/sim/game';
import { stepScenario } from '../src/sim/sim';
import { createSpecialDirector, specialStep } from '../src/sim/tutorial-special';
import { AMBUSH } from '../src/sim/tutorial-special-ch1';
import { BRIDGE_EAST, CAMP, KNOWLEDGE_SPOT, OUTPOST, TECH_SPOT, VANGUARD, VANGUARD_SAFE } from '../src/sim/tutorial-special-map';
import { T, TPS, idx, type BuildingKind, type CommandSpec, type Faction, type ProductKind, type UnitKind, type Vec } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { chapterOnePlay } from './special-player-ch1';

const FACTIONS: readonly Faction[] = ['noble', 'brute'];
const IDS = ['pigeon', 'letter', 'knowledge', 'centaur', 'shield'] as const;
const d = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Sama ohjaaja suoralla pääsyllä maailmaan: menetykset voi järjestää. Käskyt kulkevat silti pelaajan käskyjen reittiä. */
function rig(f: Faction, id: (typeof IDS)[number]) {
  const { scenario, director } = createSpecialDirector(f, specialStep(id));
  const w = scenario.world, k = director.kit;
  const run = (n: number): void => { for (let i = 0; i < n; i++) { stepScenario(scenario); director.afterStep(); } };
  return {
    w, k, run, director,
    get step(): string { return director.state().stepId; },
    done: (c: string): boolean | undefined => director.state().checklist.find((x) => x.id === c)?.done,
    until(what: string, ok: () => boolean, limit = 60 * TPS): void {
      for (let i = 0; i < limit; i++) { if (ok()) return; run(1); }
      throw new Error(`Ei tapahtunut ajoissa: ${what}`);
    },
    cmd(us: readonly Unit[], spec: Omit<CommandSpec, 'unitIds'>): void {
      const full = { ...spec, unitIds: us.map((u) => u.id) };
      expect(director.onCommand(full)).toBe(true);
      commandUnits(w, w.players[0]!.belief!, full);
    },
    foes: (...kinds: UnitKind[]): Unit[] => w.units.filter((u) => u.owner === 1 && !u.dead && kinds.includes(u.kind)),
    near: (at: Vec, r: number, ...kinds: UnitKind[]): Unit[] => w.units.filter((u) => u.owner === 1 && !u.dead && d(u, at) < r && (kinds.length === 0 || kinds.includes(u.kind))),
    van: (): Unit[] => k.own('swordsman', 'archer').filter((u) => u.x > 47),
    /** Kouluttaa n joukkoa tyhjin varoin: vaihe täydentää ne. Palauttaa, valmistuivatko kaikki. */
    trains(at: BuildingKind, kind: UnitKind & ProductKind, n: number): boolean {
      const want = k.count(kind) + n;
      w.players[0]!.gold = w.players[0]!.wood = 0;
      run(1);
      for (let i = 0; i < n; i++) expect(train(w, 0, k.building(at)!.id, kind, w.players[0]!.belief!.resources.foodUsed), kind).toBe('ok');
      for (let i = 0; i < 2 * 60 * TPS && k.count(kind) < want; i++) run(1);
      return k.count(kind) >= want;
    },
    kill(us: readonly Unit[]): void { for (const u of us) { u.hp = 0; u.dead = true; } },
  };
}

describe('Erikoisjoukkotutoriaali, luku 1: pelaaminen', { timeout: 60_000 }, () => {
  for (const f of FACTIONS) {
    it(`${f}: koko luku pelataan käskyillä`, () => {
      const g = createTutorial(f, 'special'), seen: string[] = [];
      let ticks = 0;
      for (const mark of chapterOnePlay(g, f)) {
        if (mark !== undefined) continue;
        g.step();
        ticks++;
        const s = g.tutorialState();
        if (seen.at(-1) !== s.stepId) seen.push(s.stepId);
        for (const t of [s.titleEn, s.titleFi, s.bodyEn, s.bodyFi, s.tipEn ?? '', s.tipFi ?? '', ...s.checklist.flatMap((c) => [c.labelEn, c.labelFi])]) expect(t).not.toMatch(/mini(commander|komentaja)/i);
      }
      expect(seen).toEqual([...IDS, 'night_raid']);
      expect(ticks).toBeLessThan(4 * 60 * TPS);
      const v = g.view(), n = (k: UnitKind): number => v.own.filter((u) => u.kind === k).length;
      expect(n('centaur')).toBe(3);
      expect(n('shieldBearer')).toBe(2);
      expect(n('pigeon')).toBe(1);
      expect(v.readLetters!.at(-1)!.letter.at).toEqual(CAMP); // kirje kertoi, mihin armeija kokoontuu
    });

    it(`${f}: ohittaminen jättää seuraaville vaiheille kaiken tarvittavan`, () => {
      const r = rig(f, 'letter');
      expect(r.van().filter((u) => d(u, VANGUARD_SAFE) < 5)).toHaveLength(4);
      r.run(3 * TPS);
      expect(r.k.own('pigeon')).toHaveLength(1);
      expect(r.k.own('pigeon')[0]!.aboard).toBe(r.k.building('fortress')!.id); // kyyhky on kotonaan
      const end = createSpecialDirector(f, specialStep('night_raid')).director.kit;
      expect(end.count('centaur')).toBe(3);
      expect(end.count('shieldBearer')).toBe(2);
      expect(end.knows('beasts')).toBe(true);
      for (const b of ['blacksmith', 'knowledgeTower', 'stable'] as const) expect(end.hasDone(b)).toBe(true);
      expect(end.own('swordsman', 'spearman', 'archer').every((u) => u.x < 42)).toBe(true);
      for (const at of [OUTPOST, BRIDGE_EAST, VANGUARD]) expect(end.w.units.filter((u) => u.owner === 1 && !u.dead && d(u, at) < 9)).toEqual([]);
      expect(end.w.buildings.filter((b) => b.owner === 1 && b.x < 41)).toEqual([]);
    });

    it(`${f}: vaiheen voi ohittaa kesken kaiken`, () => {
      for (const [i, mark] of ['lento', 'kirje', 'kehitys', 'kentaurit', 'muuri'].entries()) {
        const until = IDS[i]!;
        const h = createTutorial(f, 'special');
        for (const m of chapterOnePlay(h, f)) { if (m === mark) break; if (m === undefined) h.step(); }
        for (let t = 0; t < 4 * TPS; t++) h.step();
        expect(h.tutorialState().stepId).toBe(until);
        h.notifyTutorial('skip');
        for (let t = 0; t < 5 * TPS; t++) h.step();
        expect(h.tutorialState().stepIndex).toBe(specialStep(until) + 1);
        expect(h.view().result).toBeNull();
      }
    });
  }
});

describe('Erikoisjoukkotutoriaali, luku 1: erikoistilanteet', () => {
  it('viestinviejä ei pääse vartioidusta sillasta, mutta etujoukko ei katoa: kyyhky pelastaa sen', () => {
    const r = rig('noble', 'pigeon'), van = r.van(), full = van.map((u) => u.hp), b = r.w.players[0]!.belief!;
    expect(van).toHaveLength(4);
    r.run(20);
    r.cmd(van, { kind: 'move', points: [VANGUARD_SAFE], pigeon: true }); // kyyhkyä ei vielä ole
    r.until('viestinviejä jäi matkalle', () => b.log.some((l) => l.msg?.k === 'courierLate'), 3 * 60 * TPS);
    r.run(20);
    expect(r.k.count('messenger')).toBe(0);
    expect(van.every((u) => !b.ghosts.get(u.id)!.lost)).toBe(true); // etujoukkoa voi yhä käskeä
    expect(van.map((u) => u.hp)).toEqual(full);
    expect(r.trains('fortress', 'pigeon', 1)).toBe(true);
    r.cmd(van, { kind: 'move', points: [VANGUARD_SAFE], pigeon: true });
    r.until('vaihe valmis', () => r.step === 'letter');
    expect(van.every((u) => !u.dead)).toBe(true);
  });

  it('viestinviejän perille viemä käsky ei riitä: kyyhkyä pitää kokeilla', () => {
    const r = rig('brute', 'pigeon'), van = r.van();
    r.kill(r.near(BRIDGE_EAST, 6));
    r.run(5);
    r.cmd(van, { kind: 'move', points: [VANGUARD_SAFE] });
    r.until('viestinviejä vei käskyn', () => van.every((u) => d(u, VANGUARD_SAFE) < 4), 2 * 60 * TPS);
    r.run(20);
    expect([r.step, r.done('send'), r.done('safe')]).toEqual(['pigeon', false, false]);
    expect(r.director.state().tipFi).toContain('vei viestinviejä');
    expect(r.trains('fortress', 'pigeon', 1)).toBe(true);
    r.cmd(van, { kind: 'move', points: [{ x: VANGUARD_SAFE.x + 1, y: VANGUARD_SAFE.y }], pigeon: true });
    r.until('vaihe valmis', () => r.step === 'letter');
  });

  it('menetetyn kyyhkyn voi kouluttaa uudestaan ilman varoja', () => {
    const r = rig('brute', 'pigeon');
    expect(r.trains('fortress', 'pigeon', 1)).toBe(true);
    r.kill(r.k.own('pigeon'));
    r.run(2);
    expect(r.done('train')).toBe(false);
    expect(r.trains('fortress', 'pigeon', 1)).toBe(true);
  });

  it('kyyhky kiertää, kunnes se ammutaan alas, ja lukematta jääneen kirjeen jälkeen tulee uusi', () => {
    const r = rig('brute', 'letter');
    r.run(60 * TPS);
    const first = r.foes('pigeon');
    expect(first).toHaveLength(1);
    r.kill(first);
    r.run(2);
    expect(r.done('shoot')).toBe(true);
    expect(r.director.state().spotlight!.key).toBe('special-letter-drop');
    r.run(21 * TPS); // kukaan ei hae kirjettä
    expect(r.w.letters).toEqual([]);
    expect(r.done('shoot')).toBe(false);
    r.until('uusi kyyhky', () => r.foes('pigeon').length === 1, 10 * TPS);
    r.run(4 * TPS);
    r.kill(r.foes('pigeon'));
    r.run(2);
    // Yhteyden ulkopuolella poimittu kirje luetaan vasta, kun poimija on palannut.
    const at = r.w.letters[0]!, finder = r.k.own('swordsman')[0]!;
    at.x = 38.5; at.y = 64.5;
    r.k.place(finder, { x: 37.5, y: 64.5 });
    r.run(3);
    expect(r.done('read')).toBe(false);
    expect(r.director.state().tipFi).toContain('käskyalueesi ulkopuolella');
    r.k.place(finder, { x: 24.5, y: 47.5 });
    r.run(3);
    expect(r.done('read')).toBe(true);
    expect(r.step).toBe('letter'); // pelaaja ehtii lukea kirjeen, ja jatkaa itse
    r.director.notify('continue');
    r.run(2);
    expect(r.step).toBe('knowledge');
  });

  it('kirjeen lukeminen tai ohitus tuo leirin kartalle ja aloittaa armeijan keräämisen', () => {
    const { scenario, director } = createSpecialDirector('noble', specialStep('letter')), calls: string[] = [];
    const w = scenario.world, chart = w.players[0]!.belief!.chart, t = idx(Math.floor(CAMP.x) - 3, Math.floor(CAMP.y), w.mapSize);
    director.kit.army.muster = (phase) => { calls.push(phase); };
    expect(chart.terrain[t]).toBe(T.UNKNOWN);
    director.notify('skip');
    expect(calls).toEqual(['raid']);
    expect(w.players[0]!.belief!.chart.terrain[t]).not.toBe(T.UNKNOWN);
  });

  it('jousimiehet osuvat kyyhkyyn väijytyspaikasta, eivätkä sillan vartijat heihin', () => {
    const r = rig('noble', 'letter'), archers = r.k.own('archer').filter((u) => u.x < 42);
    for (const u of archers) r.k.place(u, r.k.freeSpot('archer', AMBUSH));
    r.until('kyyhky alhaalla', () => r.w.letters.length > 0 || r.done('read') === true, 20 * TPS);
    expect(archers.every((u) => !u.dead && u.attacker === 0)).toBe(true);
  });

  it.each(FACTIONS)('%s: kentauri vaatii kehityksen, johon varat riittävät aina, ja kehitys säilyy tornin tuhouduttua', (f) => {
    const r = rig(f, 'knowledge'), p = r.w.players[0]!;
    r.run(2);
    expect(p.research).toEqual([]);
    expect([r.done('blacksmith'), r.done('tower'), r.done('research')]).toEqual([false, false, false]);
    expect(r.director.state().bodyFi).toContain(f === 'brute' ? 'jätin' : 'griippiratsastajan');
    r.k.ensureBuilding('blacksmith', TECH_SPOT);
    r.run(1);
    expect(r.director.state().spotlight!.key).toBe('tower-build');
    const tower = r.k.ensureBuilding('knowledgeTower', KNOWLEDGE_SPOT), used = (): number => p.belief!.resources.foodUsed;
    p.gold = p.wood = 0;
    r.run(1);
    expect(r.director.state().spotlight!.key).toBe('tower-beasts');
    expect(r.director.onTrain('forbiddenMagic')).toBe(false); // muut kehitykset avautuvat omissa vaiheissaan
    expect(train(r.w, 0, tower.id, 'beasts', used())).toBe('ok');
    // Torni tuhoutuu kesken kehityksen: uuteen torniin ja kehitykseen on taas varaa.
    r.run(TPS);
    r.k.raze(tower);
    p.gold = p.wood = 0;
    r.run(1);
    expect([r.done('tower'), r.done('research')]).toEqual([false, false]);
    expect([p.gold, p.wood]).toEqual([330, 250]);
    expect(train(r.w, 0, r.k.ensureBuilding('knowledgeTower', KNOWLEDGE_SPOT).id, 'beasts', used())).toBe('ok');
    r.until('vaihe valmis', () => r.step === 'centaur', 30 * TPS);
    r.k.raze(r.k.building('knowledgeTower')!);
    r.k.ensureBuilding('stable', TECH_SPOT);
    r.run(1);
    expect(r.trains('stable', 'centaur', 1)).toBe(true);
  });

  it('muilla joukoilla tuhottuun etuvartioon tulee uusi vartio, jotta kentaureja pääsee kokeilemaan', () => {
    const r = rig('brute', 'centaur');
    r.run(5);
    expect(r.near(OUTPOST, 6, 'swordsman')).toHaveLength(4);
    r.kill(r.near(OUTPOST, 6));
    r.run(5);
    expect(r.done('outpost')).toBe(true);
    expect(r.step).toBe('centaur');
    r.k.ensureBuilding('stable', { x: 20.5, y: 41.5 });
    expect(r.trains('stable', 'centaur', 3)).toBe(true);
    r.run(2);
    expect(r.step).toBe('centaur');
    const fresh = r.foes('swordsman').filter((u) => u.x < 41);
    expect(fresh).toHaveLength(3);
    r.until('vartio perillä', () => fresh.every((u) => d(u, OUTPOST) < 5));
    // Kaikki kentaurit menetetään: uudet saa aina, eikä kerran opittu palaa tekemättömäksi.
    r.kill(r.k.own('centaur'));
    expect(r.trains('stable', 'centaur', 3)).toBe(true);
    r.cmd(r.k.own('centaur'), { kind: 'attack', points: [OUTPOST] });
    r.until('vaihe valmis', () => r.step === 'shield', 2 * 60 * TPS);
  });

  it('kentaurit väistävät miekkamiehiä ja voittavat etuvartion omin voimin', () => {
    const r = rig('noble', 'centaur');
    r.k.ensureUnits('centaur', 3, { x: 30.5, y: 40.5 });
    r.cmd(r.k.own('centaur'), { kind: 'attack', points: [OUTPOST] });
    r.until('etuvartio kukistettu', () => r.step === 'shield');
    expect(r.k.count('centaur')).toBe(3);
  });

  it('silta vaatii kilpimuurin, ja koko armeijan menettänyt saa varat uuteen', () => {
    const r = rig('noble', 'shield');
    r.run(5);
    expect(r.near(BRIDGE_EAST, 4, 'archer')).toHaveLength(5);
    r.kill(r.k.own('swordsman', 'spearman', 'archer', 'centaur', 'shieldBearer'));
    expect(r.trains('barracks', 'shieldBearer', 2)).toBe(true);
    for (let i = 0; i < 6; i++) expect(r.trains('barracks', 'swordsman', 1)).toBe(true);
    r.kill(r.near(BRIDGE_EAST, 6));
    for (const u of r.k.own('swordsman')) r.k.place(u, r.k.freeSpot('swordsman', BRIDGE_EAST));
    r.run(5);
    expect([r.done('guards'), r.done('wall'), r.step]).toEqual([true, false, 'shield']); // muuri kokeillaan joka tapauksessa
    r.cmd(r.k.own('shieldBearer'), { kind: 'none', points: [], shieldWall: true });
    r.until('vaihe valmis', () => r.step === 'night_raid', 10 * TPS);
  });
});
