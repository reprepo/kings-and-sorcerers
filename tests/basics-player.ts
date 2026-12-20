// Perusteiden pelaaja: pelaa kaikki 19 vaihetta kuten kortit neuvovat, viimeiseen taisteluun ja voittoon asti. Käyttää vain pelin julkista
// rajapintaa (näkymä, käskyt, koulutus) ja korttien valokeilaa, joten sama ajuri käy testiin ja selaimeen.
// yield = yksi simulaatioaskel, yield 'teksti' = merkki katsojalle.
import { T, TPS, idx, type BuildingKind, type BuildingView, type CommandSpec, type Faction, type OwnView, type ProductKind, type TutorialGame, type UnitKind, type Vec } from '../src/sim/types';

type Play = Generator<string | undefined, void, undefined>;
const MINUTE = 60 * TPS;
const THINK = 5; // ehdot katsotaan neljä kertaa sekunnissa
const SOLDIERS: readonly UnitKind[] = ['swordsman', 'spearman', 'archer', 'cavalry'];
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const nearest = <U extends Vec>(us: readonly U[], at: Vec): U | undefined => us.slice().sort((a, b) => gap(a, at) - gap(b, at))[0];

export function* basicsPlay(g: TutorialGame, faction: Faction): Play {
  const state = () => g.tutorialState(), step = (): string => state().stepId;
  const done = (id: string): boolean => state().checklist.find((c) => c.id === id)?.done ?? false;
  const spot = (): Vec => { const { x, y } = state().spotlight!.at; return { x, y }; };
  const own = (...kinds: UnitKind[]): OwnView[] => g.view().own.filter((u) => !u.thrall && !u.lost && !u.aboard && !u.busy && kinds.includes(u.kind));
  const held = (kind?: UnitKind): OwnView | undefined => g.view().own.find((u) => u.thrall && (!kind || u.kind === kind));
  const foe = (...kinds: UnitKind[]) => nearest(g.view().enemies.filter((u) => kinds.includes(u.kind)), spot());
  const house = (...kinds: BuildingKind[]): BuildingView | undefined => g.view().buildings.find((b) => kinds.includes(b.kind) && b.progress >= 1);
  const order = (us: readonly OwnView[], spec: Omit<CommandSpec, 'unitIds'>): void => { if (us.length > 0) g.command({ ...spec, unitIds: us.map((u) => u.id) }); };
  const move = (us: readonly OwnView[], to: Vec): void => order(us, { kind: 'move', points: [to] });

  function* wait(ticks: number): Play { for (let i = 0; i < ticks; i++) yield; }
  function* until(what: string, ok: () => boolean, limit = 2 * MINUTE): Play {
    for (let i = 0; i < limit; i++) { if (i % THINK === 0 && ok()) return; yield; }
    throw new Error(`Ei tapahtunut ajoissa: ${what} [${faction}, ${step()}: ${state().checklist.map((c) => `${c.id} ${c.done ? 'ok' : '-'}`).join(', ')}]`);
  }
  const leave = (id: string, limit?: number): Play => until(`vaihe ${id} valmis`, () => step() !== id, limit);
  /** Kouluttaa heti, kun varat riittävät. */
  function* train(kind: ProductKind, n: number, ...at: BuildingKind[]): Play {
    yield* until(`varaa: ${kind}`, () => { const b = house(...at); return !!b && g.canTrain(b.id, kind) === 'ok'; }, 3 * MINUTE);
    const res = g.train(house(...at)!.id, kind, n);
    if (res !== 'ok') throw new Error(`Koulutus ei onnistu: ${kind}: ${res}`);
  }
  /** Aloittaa rakennuksen lähimpään vapaaseen paikkaan. */
  function startBuild(by: readonly OwnView[], kind: BuildingKind, near: Vec): void {
    for (let r = 0; r <= 10; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const at = { x: Math.floor(near.x) + dx, y: Math.floor(near.y) + dy };
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || g.canPlace(kind, at) !== 'ok') continue;
      order(by, { kind: 'build', building: kind, points: [at] });
      return;
    }
    throw new Error(`${kind}: ei paikkaa`);
  }
  function* build(kind: BuildingKind, near = spot(), by = own('worker').slice(0, 3)): Play {
    const before = g.view().buildings.filter((b) => b.kind === kind && b.progress >= 1).length;
    startBuild(by, kind, near);
    yield* until(`${kind} valmis`, () => g.view().buildings.filter((b) => b.kind === kind && b.progress >= 1).length > before, 3 * MINUTE);
    work();
  }
  /** Joutilaat työläiset takaisin töihin: joka kolmas puuta, muut kultaa. */
  function work(): void {
    const v = g.view(), mine = v.mines.filter((m) => m.gold > 0).sort((a, b) => gap(a, v.base) - gap(b, v.base))[0]!;
    own('worker').forEach((u, i) => { if (!u.job) order([u], { kind: 'gather', points: [i % 3 === 1 ? trees() : { x: mine.x, y: mine.y }] }); });
  }
  /** Lähin kartalla näkyvä metsäruutu. */
  function trees(): Vec {
    const { chart, base, mapSize } = g.view(), all: Vec[] = [];
    chart.terrain.forEach((t, i) => { if (t === T.FOREST) all.push({ x: (i % mapSize!) + 0.5, y: Math.floor(i / mapSize!) + 0.5 }); });
    return nearest(all, base)!;
  }
  /** Loitsii mielenhallinnan heti, kun kohde näkyy, ja yrittää uudestaan, jos se ehti ohi. */
  function* control(by: UnitKind, ...prey: UnitKind[]): Play {
    for (let i = 0; i < 2 * MINUTE && !held(); i++) {
      const t = foe(...prey);
      if (i % (2 * TPS) === 0 && t) order(own(by), { kind: 'cast', spell: 'mindControl', targetId: t.id, points: [] });
      yield;
    }
    if (!held()) throw new Error(`Hallinta ei onnistunut: ${prey.join()}`);
  }

  // 1–2. Kuningas ja päärakennus
  yield 'kuningas';
  move(own('commander'), spot());
  yield* leave('move_king');
  yield 'päärakennus';
  yield* build('main', spot(), own('commander'));
  yield* leave('build_main', TPS);

  // 3. Tiedustelija sillan yli ja takaisin
  yield 'tiedustelija';
  yield* until('piirros perillä', () => done('sketch'));
  move(own('scout'), spot());
  yield* leave('scout_explore');

  // 4–5. Oppilaan väärennökset
  yield 'viestinviejä';
  yield* control('apprentice', 'messenger');
  const letter = held('messenger')!;
  if (!g.openLetter(letter.id)) throw new Error('Käskyä ei voi lukea');
  yield* wait(5 * TPS); // ihminen miettii
  if (g.forgeLetter(letter.id, { kind: 'stop', at: null }) !== 'ok') throw new Error('Käskyn väärennös ei onnistunut');
  yield* until('käsky väärennetty', () => done('forge'));
  g.release(letter.id);
  yield* leave('deceive_messenger');
  yield 'tiedustelijan kartta';
  yield* control('apprentice', 'scout');
  const sketch = held('scout')!;
  if (!g.openSketch(sketch.id)) throw new Error('Piirrosta ei voi avata');
  yield* wait(10 * TPS);
  const { base, mapSize } = g.view();
  const forged = g.forgeSketch(sketch.id, [
    { type: 'addMark', kind: 'swordsman', x: base.x + 8, y: base.y }, { type: 'terrain', tile: idx(Math.floor(base.x) + 11, Math.floor(base.y), mapSize!), value: T.FOREST },
  ]);
  if (forged !== 'ok') throw new Error(`Kartan väärennös ei onnistunut: ${forged}`);
  yield* until('kartta väärennetty', () => done('forge'));
  g.release(sketch.id);
  yield* leave('deceive_scout');

  // 6–8. Talous ja sotilaat
  yield 'talous';
  yield* train('worker', 5, 'main');
  while (step() === 'workers_economy') { work(); yield* wait(TPS); }
  yield 'maatilat ja parakit';
  yield* until('työläiset', () => own('worker').length >= 5);
  yield* build('farm');
  yield* build('farm');
  yield* build('barracks');
  yield* leave('farm_barracks', TPS);
  yield 'sotilaat';
  yield* train('swordsman', 1, 'barracks');
  yield* train('spearman', 1, 'barracks');
  yield* train('archer', 1, 'barracks');
  yield* leave('train_soldiers');

  // 9–11. Linnoitus, puolustus ja hyökkäys
  yield 'linnoitus';
  yield* train('fortress', 1, 'main');
  yield* until('linnoitus valmis', () => done('fortress'), 3 * MINUTE);
  yield* build('blacksmith');
  yield* train('weapons', 1, 'blacksmith');
  yield* leave('upgrade_fortress_blacksmith', 3 * MINUTE);
  yield 'puolustus';
  yield* build('archerTower');
  yield* build('wall');
  yield* leave('build_defense', TPS);
  yield 'hyökkäys';
  move(own(...SOLDIERS), { x: spot().x - 8, y: spot().y });
  while (!done('defend')) {
    const raider = nearest(g.view().enemies.filter((u) => SOLDIERS.includes(u.kind)), spot());
    if (raider) order(own(...SOLDIERS), { kind: 'attack', points: [{ x: raider.x, y: raider.y }] });
    yield* wait(3 * TPS);
  }
  yield 'korjaus';
  while (step() === 'defend_and_repair') {
    const broken = g.view().buildings.find((b) => b.progress >= 1 && b.hp < b.maxHp);
    if (broken) order(own('worker').slice(0, 3), { kind: 'repair', buildingId: broken.id, points: [] });
    yield* wait(5 * TPS);
  }
  work();

  // 12–13. Käskyt, viestinviejä ja komentaja
  yield 'taktiikka';
  yield* train('swordsman', 3, 'barracks');
  yield* train('archer', 3, 'barracks');
  const field = spot();
  order(own(...SOLDIERS), { kind: 'move', points: [field], line: [{ x: field.x, y: field.y - 2 }, { x: field.x, y: field.y + 2 }] });
  yield* until('muodostelma', () => done('formation'));
  order(own(...SOLDIERS), { kind: 'none', points: [], stance: 'whenAttacked' });
  yield* until('käytöstila', () => done('stance'));
  order(own(...SOLDIERS), { kind: 'move', points: [{ x: field.x - 3, y: field.y }], then: [{ kind: 'move', points: [field] }] });
  yield* leave('combat_controls');
  order(own(...SOLDIERS), { kind: 'none', points: [], stance: 'fireAtWill' });
  yield 'viestinviejä ja komentaja';
  yield* train('messenger', 1, 'fortress');
  yield* train('minicommander', 1, 'fortress');
  yield* until('joukot koulutettu', () => done('msg') && done('mini'), 3 * MINUTE);
  const envoy = own('swordsman')[0]!.id, sent = (): OwnView[] => own('swordsman').filter((u) => u.id === envoy);
  move(sent(), spot());
  yield* until('sotilas pois valosta', () => done('far'), MINUTE);
  yield* wait(5 * TPS);
  order(sent(), { kind: 'move', points: [{ x: spot().x - 11, y: spot().y }] }); // takaisin sillalle: käsky lähtee viestinviejällä
  yield* leave('messengers_minicommander');

  // 14–16. Taikuus
  yield 'pyhäkkö';
  yield* build('manaFountain');
  order(own('apprentice'), { kind: 'promote', buildingId: house('manaFountain')!.id, points: [] });
  yield* leave('build_sorcerer');
  yield 'loitsut';
  order(own('sorcerer'), { kind: 'cast', spell: 'cloak', targetId: own('commander')[0]!.id, points: [] });
  yield* until('näkymättömyys', () => done('stealth'));
  yield* wait(5 * TPS);
  const hurt = g.view().own.filter((u) => !u.thrall && u.hp < u.maxHp).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0]!;
  order(own('sorcerer'), { kind: 'cast', spell: 'heal', targetId: hurt.id, points: [] });
  yield* until('parannus', () => done('heal'));
  yield* wait(5 * TPS);
  order(own('sorcerer'), { kind: 'cast', spell: 'fireball', points: [spot()] });
  yield* leave('practice_spells');
  yield 'velhon hallinta';
  yield* wait(10 * TPS);
  move(own('sorcerer'), { x: spot().x - 6, y: spot().y });
  yield* until('vartija näkyvissä ja mana', () => foe(...SOLDIERS) !== undefined && own('sorcerer')[0]!.mana! >= 75);
  yield* control('sorcerer', ...SOLDIERS);
  move([held()!], { x: spot().x - 8, y: spot().y });
  yield* until('hallittu totteli', () => done('order'));
  order(own('sorcerer'), { kind: 'none', points: [], autocast: { spell: 'mindControl', on: true } });
  yield* leave('sorcerer_control');

  // 17. Linna, työpaja, valejoukko ja katapultti
  yield 'linna';
  yield* train('castle', 1, 'fortress');
  yield* until('linna valmis', () => done('castle'), 4 * MINUTE);
  yield* build('workshop');
  yield* train('decoy', 1, 'workshop');
  yield* train('catapult', 1, 'workshop');
  yield* until('valejoukko', () => own('decoy').length > 0);
  order(own('decoy'), { kind: 'none', points: [], looks: 'cavalry' });
  yield* until('katapultti', () => own('catapult').length > 0 && done('decoy'));
  order(own('catapult'), { kind: 'attack', ground: true, points: [spot()] });
  yield* leave('castle_workshop_catapult_decoy', 3 * MINUTE);

  // 18. Jään yli
  yield 'jää';
  order(own('minicommander'), { kind: 'move', points: [spot()] });
  yield* until('jäällä', () => done('ice'));
  move(own('minicommander'), spot());
  yield* leave('climate_lesson');

  // 19. Lopputaistelu: komentaja kulkee armeijan mukana, joten käskyt menevät heti perille.
  yield 'lopputaistelu';
  const camp = spot();
  yield* build('farm', g.view().base);
  yield* train('swordsman', 6, 'barracks');
  yield* train('archer', 4, 'barracks');
  yield* wait(MINUTE);
  const force = (): OwnView[] => own(...SOLDIERS, 'catapult', 'minicommander', 'sorcerer');
  const rally = { x: 42.5, y: 41.5 };
  move(force(), rally);
  yield* wait(MINUTE);
  for (let i = 0; i < 6 * MINUTE && g.view().result === null; i++) {
    if (i % (8 * TPS) === 0) {
      order(own(...SOLDIERS, 'catapult').filter((u) => u.live), { kind: 'attack', points: [camp] });
      order(own('sorcerer', 'minicommander').filter((u) => u.live), { kind: 'move', points: [{ x: camp.x - 9, y: camp.y + 3 }] });
    }
    yield;
  }
  yield g.view().result === 'won' ? 'voitto' : 'ei voittoa';
}
