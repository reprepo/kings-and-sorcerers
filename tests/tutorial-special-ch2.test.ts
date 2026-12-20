// Erikoisjoukkotutoriaali, luku 2: yöisku, jääsilta ja sumu, manaajan loitsut, muta, vastatuuli ja salama.
import { describe, expect, it } from 'vitest';
import { commandUnits } from '../src/sim/belief';
import { addBuilding, canPlaceOn, finishBuilding } from '../src/sim/buildings';
import { createTutorial } from '../src/sim/game';
import { stepScenario } from '../src/sim/sim';
import { createSpecialDirector, specialStep } from '../src/sim/tutorial-special';
import type { SpecialStepId } from '../src/sim/tutorial-special-kit';
import { BRIDGE_EAST, BRIDGE_WEST, DEPOT, NARROWS, NARROWS_EAST, NARROWS_WEST, OUTPOST, YARD } from '../src/sim/tutorial-special-map';
import { T, TPS, type CommandSpec, type Faction, type TutorialGame, type UnitKind } from '../src/sim/types';
import { dist, tileOf, type Unit } from '../src/sim/world';
import { chapterOnePlay } from './special-player-ch1';
import { chapterTwoPlay } from './special-player-ch2';

const FACTIONS: readonly Faction[] = ['noble', 'brute'];
const STEPS = ['night_raid', 'magic_one', 'magic_two'] as const;

/** Ottelu, jonka maailmaan pääsee käsiksi. */
function open(f: Faction, id: SpecialStepId) {
  const { scenario, director } = createSpecialDirector(f, specialStep(id)), w = scenario.world, k = director.kit;
  const run = (ticks: number): void => { for (let i = 0; i < ticks; i++) { stepScenario(scenario); director.afterStep(); } };
  const until = (what: string, ok: () => boolean, limit = 3000): void => {
    for (let i = 0; i < limit; i++) { if (ok()) return; run(1); }
    throw new Error(`Ei tapahtunut ajoissa: ${what}`);
  };
  const done = (c: string): boolean | undefined => director.state().checklist.find((x) => x.id === c)?.done;
  const order = (us: readonly Unit[], spec: Omit<CommandSpec, 'unitIds'>): void => {
    const full = { ...spec, unitIds: us.map((u) => u.id) };
    expect(director.onCommand(full)).toBe(true);
    commandUnits(w, w.players[0]!.belief!, full);
  };
  const foes = (...kinds: UnitKind[]): Unit[] => w.units.filter((u) => u.owner === 1 && !u.dead && kinds.includes(u.kind));
  const kill = (us: readonly Unit[]): void => { for (const u of us) { u.hp = 0; u.dead = true; } };
  return { w, k, director, run, until, done, order, foes, kill, step: () => director.state().stepId };
}
const play = (g: TutorialGame, run: Iterable<string | undefined>): number => { let t = 0; for (const _ of run) { g.step(); t++; } return t; };

describe('Erikoisjoukkotutoriaali: luku 2 pelaamalla', () => {
  for (const f of FACTIONS) {
    it(`${f}: luvun läpäisee tekemällä tehtävät, kun luku 1 on ohitettu`, () => {
      const g = createTutorial(f, 'special', specialStep('night_raid'));
      const ticks = play(g, chapterTwoPlay(g, f));
      expect(g.tutorialState().stepId).toBe('castle_attack');
      expect(g.view().climate!.isNight).toBe(false);
      expect(ticks).toBeLessThan(8 * 60 * TPS);
    }, 60_000);
    it(`${f}: luvun läpäisee myös pelatun luvun 1 jälkeen`, () => {
      const g = createTutorial(f, 'special');
      play(g, chapterOnePlay(g, f));
      expect(g.tutorialState().stepId).toBe('night_raid');
      play(g, chapterTwoPlay(g, f));
      expect(g.tutorialState().stepId).toBe('castle_attack');
    }, 60_000);
  }
});

describe('Erikoisjoukkotutoriaali: luku 2 ohittamalla', () => {
  for (const f of FACTIONS) for (const id of STEPS) {
    it(`${f}: vaiheen ${id} voi ohittaa kesken, ja kaikki seuraavan tarvitsema on valmiina`, () => {
      const t = open(f, id), { k, w } = t, army = k.army.units().length;
      t.run(200);
      const mine = new Set(w.units.filter((u) => u.owner === 1).map((u) => u.id));
      t.director.notify('skip');
      t.run(40);
      expect(t.director.currentStep).toBe(specialStep(id) + 1);
      expect(w.climate.isNight).toBe(false);
      expect(w.spellAreas).toEqual([]);
      expect(k.count(k.kinds.raider)).toBeGreaterThan(0);
      if (id !== 'night_raid') { expect(k.hasDone('manaFountain')).toBe(true); expect(k.count(k.kinds.mage)).toBeGreaterThan(0); }
      expect(w.buildings.some((b) => b.owner === 1 && dist(b, DEPOT) < 10)).toBe(false);
      expect(w.players[0]!.belief!.log.some((l) => l.msg?.k === 'enemyBuildingDestroyed')).toBe(false);
      expect(k.army.units().length).toBeGreaterThanOrEqual(army); // oma vaihe ei koske leirin armeijaan
      expect(w.units.filter((u) => mine.has(u.id) && !u.dead && u.x < 55)).toEqual([]);
    });
  }

  it('jäällä seisova väki pelastuu, kun vaihe ohitetaan tai silta sulaa', () => {
    for (const skip of [true, false]) {
      const t = open('noble', 'magic_one'), { k, w } = t;
      const [mage] = k.ensureUnits('weatherMage', 1, NARROWS_WEST), us = k.own('swordsman').slice(0, 3);
      k.place(mage!, NARROWS_WEST);
      k.place(k.own('minicommander')[0]!, k.freeSpot('minicommander', NARROWS_WEST));
      mage!.mana = 100;
      t.run(5);
      t.order([mage!], { kind: 'cast', spell: 'iceBridge', points: [NARROWS] });
      t.until('jääsilta', () => t.done('ice') === true, 200);
      const onIce = (): Unit[] => us.filter((u) => w.ground[0]![tileOf(u, w.mapSize)] === T.ICE);
      us.forEach((u, i) => k.place(u, { x: 42.5 + i, y: NARROWS.y }));
      expect(onIce()).toHaveLength(3);
      if (skip) t.director.notify('skip');
      t.run(skip ? 10 : 21 * TPS);
      expect(w.spellAreas).toEqual([]);
      expect(us.every((u) => !u.dead)).toBe(true);
      for (const u of us) expect([T.GRASS, T.BRIDGE]).toContain(w.ground[0]![tileOf(u, w.mapSize)]);
    }
  });
});

describe('Erikoisjoukkotutoriaali: luku 2, mikään ei jumita', () => {
  it('yö alkaa vaiheesta 5 eikä vaihdu itsestään, ja kyyhkylle luvataan aamu', () => {
    const g = createTutorial('brute', 'special', specialStep('night_raid'));
    for (let i = 0; i < 60; i++) g.step();
    expect(g.view().climate).toMatchObject({ isNight: true, dayNight: true });
    for (let i = 0; i < 5 * 60 * TPS; i++) g.step();
    expect(g.view().climate!.isNight).toBe(true);
    expect(g.tutorialState().stepId).toBe('night_raid');
  }, 30_000);

  it('menetetyn joukon voi aina kouluttaa uudestaan: varat täydentyvät', () => {
    for (const f of FACTIONS) for (const id of STEPS) {
      const t = open(f, id), { k } = t, kind = id === 'night_raid' ? k.kinds.raider : k.kinds.mage;
      t.kill(k.own(kind));
      k.me.gold = k.me.wood = 0;
      t.run(2);
      expect(k.me.gold, `${f} ${id}`).toBeGreaterThanOrEqual(id === 'night_raid' && f === 'noble' ? 100 : 180);
      expect(t.step()).toBe(id);
      expect(t.done(id === 'night_raid' ? 'raider' : 'mage')).toBe(false);
    }
  });

  it('yöisku ei valmistu ilman jättiä, ja kaatuneen vakoojan piirros ei kelpaa', () => {
    const t = open('brute', 'night_raid');
    for (const b of t.w.buildings.filter((o) => o.owner === 1 && dist(o, DEPOT) < 8)) t.k.raze(b);
    t.run(20);
    expect(t.done('smash')).toBe(true);
    expect(t.step()).toBe('night_raid');
    t.k.ensureUnits('giant', 1, YARD);
    t.run(2);
    expect(t.step()).toBe('magic_one');

    const n = open('noble', 'night_raid');
    n.run(60); // yö laskeutuu parissa sekunnissa
    const [spy] = n.k.ensureUnits('spy', 1, { x: 66.5, y: 47.5 });
    n.until('portti piirretty', () => n.done('sneak') === true, 100);
    expect(spy!.exposedUntil).toBeLessThan(n.w.tick); // yöllä sitä ei huomata
    n.kill([spy!]);
    n.run(40);
    expect(n.step()).toBe('night_raid');
    expect(n.done('sneak')).toBe(false);
  });

  it('manaajan kaatuneita tulee lisää, kun edelliset katoavat', () => {
    const t = open('brute', 'magic_one'), { k, w } = t;
    k.ensureBuilding('manaFountain', YARD);
    k.ensureUnits('necromancer', 1, YARD);
    t.until('partio', () => t.foes('spearman').some((u) => u.x < 40));
    t.until('kaatuneita', () => w.corpses.length >= 1);
    const last = Math.max(...w.corpses.map((c) => c.until));
    t.until('uuden partion kaatuneita', () => w.tick > last && w.corpses.length > 0, 120 * TPS);
    expect(t.done('raise')).toBe(false);
    expect(k.count('necromancer')).toBe(1);
  }, 30_000);

  it('vanhalla etuvartiolla on aina räjäytettävä kaatunut, ja räjäytys kaukana vihollisista ei kelpaa', () => {
    const t = open('brute', 'magic_two'), { k, w } = t;
    t.run(70 * TPS); // ensimmäinen kaatunut on ehtinyt kadota
    const group = t.foes('swordsman', 'spearman').filter((u) => u.x < 40);
    expect(group.length).toBeGreaterThanOrEqual(3);
    expect(w.corpses.some((c) => group.some((u) => dist(u, c) < 1.5))).toBe(true);
    const [necro] = k.own('necromancer');
    k.place(necro!, YARD);
    t.kill(k.own('archer').slice(0, 1));
    t.run(3);
    const own = w.corpses.find((c) => c.owner === 0)!;
    necro!.x = own.x + 3; necro!.y = own.y; necro!.mana = 100;
    t.run(2);
    t.order([necro!], { kind: 'cast', spell: 'corpseBlast', points: [{ x: own.x, y: own.y }] });
    t.until('räjäytetty', () => !w.corpses.includes(own), 400);
    t.run(2);
    expect(t.done('blast')).toBe(false);
  }, 30_000);

  it('lukematta jäänyt viestinviejä korvataan uudella, ja käsky kertoo hyökkäyksestä', () => {
    const t = open('brute', 'magic_two'), { k, w } = t, [necro] = k.own('necromancer');
    t.run(2);
    const dead = w.corpses.at(-1)!; // ryhmän keskellä makaava on lisätty viimeisenä
    expect(dist(dead, OUTPOST)).toBeLessThan(3);
    k.place(necro!, { x: dead.x, y: dead.y + 6 });
    k.place(k.own('minicommander')[0]!, { x: necro!.x, y: necro!.y + 2 });
    necro!.mana = 100;
    t.run(1);
    t.order([necro!], { kind: 'cast', spell: 'corpseBlast', points: [{ x: dead.x, y: dead.y }] });
    t.until('räjäytys', () => t.done('blast') === true, 200);
    const body = () => w.corpses.find((c) => c.kind === 'messenger' && c.courier);
    t.until('viestinviejä kaatunut', () => body() !== undefined, 60 * TPS);
    const first = body()!.id;
    expect(dist(body()!, BRIDGE_WEST)).toBeLessThan(16);
    t.until('uusi viestinviejä', () => body() !== undefined && body()!.id !== first, 120 * TPS);
    if (necro!.dead) k.ensureUnits('necromancer', 1, BRIDGE_WEST);
    const reader = k.own('necromancer')[0]!, at = { x: body()!.x, y: body()!.y };
    k.place(reader, k.freeSpot('necromancer', { x: at.x - 3, y: at.y }));
    k.place(k.own('minicommander')[0]!, k.freeSpot('minicommander', { x: at.x - 4, y: at.y }));
    reader.mana = 100;
    t.run(2);
    t.order([reader], { kind: 'cast', spell: 'deadMemory', points: [at] });
    t.until('käsky luettu', () => t.step() !== 'magic_two', 200);
    const letter = k.me.belief!.readLetters.at(-1)!;
    expect(letter.kind).toBe('messenger');
    expect(letter.letter.kind).toBe('attack');
    expect(dist(letter.letter.at!, k.ground.base)).toBeLessThan(6);
  }, 60_000);

  it('ruutikärryt ja lentävä vaunu odottavat säävelhoa, ja uusia tulee, kunnes loitsu osuu', () => {
    const t = open('noble', 'magic_two'), { k } = t, [mage] = k.own('weatherMage');
    k.place(mage!, { x: 12.5, y: 48.5 });
    const coming = (): Unit[] => t.foes('swordsman', 'spearman').filter((u) => u.x < 50);
    t.run(40 * TPS);
    expect(coming()).toEqual([]);
    k.place(mage!, { x: 30.5, y: 48.5 });
    t.until('hyökkääjät', () => coming().length > 0);
    t.kill(coming());
    t.run(2);
    t.until('uudet hyökkääjät', () => coming().length > 0);
    expect(t.done('mud')).toBe(false);

    const c = open('noble', 'magic_one');
    c.k.ensureUnits('weatherMage', 1, YARD);
    c.run(30 * TPS);
    expect(c.foes('powderCart').filter((u) => u.x < 60)).toEqual([]); // ensin ylitetään joki
  }, 30_000);

  it('ryhmät ja loitsujen tehtävät eivät täyty väärillä joukoilla: ennen jääsiltaa joen itäpuolella olevat eivät ole ylittäjiä', () => {
    const t = open('noble', 'magic_one'), { k } = t;
    for (const u of k.own('swordsman', 'archer')) k.place(u, k.freeSpot(u.kind, NARROWS_EAST));
    t.run(40);
    expect(t.done('cross')).toBe(false);
  });

  it('brute: kuolleen viestinviejän käskyn saa luettua, vaikka pelaajan muuri sulkee sillan', () => {
    const t = open('brute', 'magic_two'), { k, w } = t;
    for (const [x, y] of [[40, 45], [39, 45], [39, 46], [39, 47], [39, 48], [39, 49], [40, 49]] as const) { // sillanpää umpeen
      expect(canPlaceOn(w.ground[0]!, 'wall', { x, y }, 'classic')).toBe('ok');
      finishBuilding(w, addBuilding(w, 0, 'wall', x, y));
    }
    const letter = () => w.corpses.find((c) => c.kind === 'messenger' && c.owner === 1 && c.courier);
    t.until('partio', () => t.foes('spearman').some((u) => dist(u, OUTPOST) < 4));
    const mage = k.own('necromancer')[0]!;
    k.place(mage, { x: OUTPOST.x + 1, y: OUTPOST.y + 5 });
    mage.mana = 100;
    t.order([mage], { kind: 'cast', spell: 'corpseBlast', points: [{ ...w.corpses.find((c) => dist(c, OUTPOST) < 5)! }] });
    t.until('räjäytys', () => t.done('blast') === true, 400);
    t.until('kaatunut viestinviejä', () => letter() !== undefined, 60 * TPS);
    expect(letter()!.x).toBeLessThanOrEqual(BRIDGE_EAST.x);
  }, 30_000);

  it('tekstit ovat suomeksi ja englanniksi, ja tarkistuslistan kohdat ovat yksilöllisiä', () => {
    for (const f of FACTIONS) for (const id of STEPS) {
      const st = open(f, id).director.state();
      for (const text of [st.titleEn, st.titleFi, st.bodyEn, st.bodyFi, st.tipEn!, st.tipFi!]) { expect(text.length).toBeGreaterThan(3); expect(text).not.toMatch(/mini(commander|komentaja)/i); }
      expect(st.bodyEn).not.toBe(st.bodyFi);
      expect(new Set(st.checklist.map((c) => c.id)).size).toBe(st.checklist.length);
    }
  });
});
