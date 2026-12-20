// Erikoisjoukkotutoriaalin pelaaja, luku 1: pelaa vaiheet 1–5 kuten järkevä ihminen. Käyttää vain pelin julkista rajapintaa (näkymä, käskyt,
// koulutus), joten sama ajuri käy testiin ja selaimeen. yield = yksi simulaatioaskel, yield 'teksti' = merkki katsojalle.
import { AMBUSH } from '../src/sim/tutorial-special-ch1';
import { BRIDGE_EAST, BRIDGE_WEST, KNOWLEDGE_SPOT, OUTPOST, TECH_SPOT, VANGUARD_SAFE, YARD } from '../src/sim/tutorial-special-map';
import { TPS, type BuildingKind, type BuildingView, type CommandSpec, type Faction, type OwnView, type ProductKind, type TutorialGame, type UnitKind, type Vec } from '../src/sim/types';

type Play = Generator<string | undefined, void, undefined>;
const MINUTE = 60 * TPS;
const THINK = 5; // ehdot katsotaan neljä kertaa sekunnissa
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

export function* chapterOnePlay(g: TutorialGame, _faction: Faction): Play {
  const step = (): string => g.tutorialState().stepId;
  const done = (id: string): boolean => g.tutorialState().checklist.find((c) => c.id === id)?.done ?? false;
  const own = (...kinds: UnitKind[]): OwnView[] => g.view().own.filter((u) => !u.thrall && !u.lost && !u.aboard && kinds.includes(u.kind));
  const house = (kind: BuildingKind): BuildingView => g.view().buildings.find((b) => b.kind === kind && b.progress >= 1)!;
  const order = (us: readonly OwnView[], spec: Omit<CommandSpec, 'unitIds'>): void => { if (us.length > 0) g.command({ ...spec, unitIds: us.map((u) => u.id) }); };
  const train = (at: BuildingKind, kind: ProductKind, n = 1): void => {
    const res = g.train(house(at).id, kind, n);
    if (res !== 'ok') throw new Error(`Koulutus ei onnistu: ${kind}: ${res}`);
  };
  function* until(what: string, ok: () => boolean, limit = 2 * MINUTE): Play {
    for (let i = 0; i < limit; i++) { if (i % THINK === 0 && ok()) return; yield; }
    throw new Error(`Ei tapahtunut ajoissa: ${what} [${step()}: ${g.tutorialState().checklist.map((c) => `${c.id} ${c.done ? 'ok' : '-'}`).join(', ')}]`);
  }
  /** Rakentaa lähimpään vapaaseen paikkaan. */
  function* build(kind: BuildingKind, near: Vec): Play {
    let at: Vec | null = null;
    for (let r = 0; r <= 10 && !at; r++) for (let dy = -r; dy <= r && !at; dy++) for (let dx = -r; dx <= r && !at; dx++) {
      const p = { x: Math.floor(near.x) + dx, y: Math.floor(near.y) + dy };
      if (g.canPlace(kind, p) === 'ok') at = p;
    }
    if (!at) throw new Error(`${kind}: ei paikkaa`);
    order(own('worker').slice(0, 4), { kind: 'build', building: kind, points: [at] });
    yield* until(`${kind} valmis`, () => !!house(kind));
  }
  const home = (...kinds: UnitKind[]): OwnView[] => own(...kinds).filter((u) => u.x < 42);

  // 1. Viestikyyhky
  yield 'kyyhky';
  train('fortress', 'pigeon');
  yield* until('kyyhky koulutettu', () => done('train'));
  order(own('swordsman', 'archer').filter((u) => u.x > 47), { kind: 'move', points: [VANGUARD_SAFE], pigeon: true });
  yield* until('kyyhky matkalla', () => done('send'));
  yield 'lento';
  yield* until('etujoukko turvassa', () => step() !== 'pigeon');

  // 2. Pudonnut kirje
  yield 'kirje';
  order(home('archer', 'spearman'), { kind: 'move', points: [AMBUSH] });
  let aimed = -1;
  for (let i = 0; i < 3 * MINUTE && !done('read'); i++) {
    const fallen = g.view().letters?.[0];
    if (fallen && i > aimed) { order(home('archer', 'spearman'), { kind: 'move', points: [{ x: fallen.x, y: fallen.y }] }); aimed = i + 3 * TPS; }
    yield;
  }
  yield 'luettu';
  g.notifyTutorial('continue');
  yield* until('kirje luettu', () => step() !== 'letter');

  // 3. Viisaiden torni
  yield 'torni';
  order(home('archer', 'spearman'), { kind: 'move', points: [YARD] });
  yield* build('blacksmith', TECH_SPOT);
  yield* build('knowledgeTower', KNOWLEDGE_SPOT);
  train('knowledgeTower', 'beasts');
  yield 'kehitys';
  yield* until('pedot kesytetty', () => step() !== 'knowledge');

  // 4. Talli ja kentauri
  yield 'talli';
  yield* build('stable', TECH_SPOT);
  train('stable', 'centaur', 3);
  yield* until('kentaurit koulutettu', () => done('centaur'));
  yield 'kentaurit';
  for (let i = 0; i < 2 * MINUTE && step() === 'centaur'; i++) {
    if (i % (8 * TPS) === 0) order(own('centaur').filter((u) => u.state === 'idle'), { kind: 'attack', points: [OUTPOST] });
    yield;
  }
  yield* until('etuvartio tuhottu', () => step() !== 'centaur', TPS);

  // 5. Kilpimies
  yield 'silta';
  train('barracks', 'shieldBearer', 2);
  yield* until('kilpimiehet koulutettu', () => done('bearers'));
  const front = { x: BRIDGE_WEST.x - 0.5, y: BRIDGE_WEST.y }, army = (): OwnView[] => home('swordsman', 'spearman', 'archer', 'centaur');
  order(own('shieldBearer'), { kind: 'move', points: [front] });
  order(army(), { kind: 'move', points: [{ x: front.x - 4, y: front.y }] });
  yield* until('ryhmitys', () => own('shieldBearer').every((u) => gap(u, front) < 3) && army().every((u) => gap(u, front) < 9));
  order(own('shieldBearer'), { kind: 'none', points: [], shieldWall: true });
  yield* until('kilpimuuri', () => done('wall'));
  yield 'muuri';
  order(own('shieldBearer'), { kind: 'attack', points: [BRIDGE_EAST] });
  yield* until('muuri edellä', () => own('shieldBearer').some((u) => u.x > 41) || own('shieldBearer').length === 0, MINUTE);
  order(own('swordsman', 'spearman', 'archer', 'centaur').filter((u) => u.y < 60), { kind: 'attack', points: [BRIDGE_EAST] });
  yield* until('silta vallattu', () => step() !== 'shield');
}
