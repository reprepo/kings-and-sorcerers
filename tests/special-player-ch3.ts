// Erikoisjoukkotutoriaalin luvun 3 pelaaja: linna ja välihyökkäys, muuri ja ilmaisku kuten järkevä ihminen. Käyttää vain pelin julkista
// rajapintaa, joten sama ajuri käy testiin ja selaimeen. yield = yksi simulaatioaskel, yield 'teksti' = merkki katsojalle.
import { specialStep, type SpecialStepId } from '../src/sim/tutorial-special-kit';
import { AIR_SPOT, BREACH, TRAP_SPOT, WALL_X, WORKSHOP_SPOT, YARD } from '../src/sim/tutorial-special-map';
import { TPS, type BuildingKind, type BuildingView, type CommandSpec, type EnemyView, type Faction, type OwnView, type ProductKind, type TutorialGame, type UnitKind, type Vec } from '../src/sim/types';

export type Play = Generator<string | undefined, void, undefined>;
type Spec = Omit<CommandSpec, 'unitIds'>;

const THINK = 5; // ihminenkään ei reagoi joka askeleella: ehdot katsotaan neljä kertaa sekunnissa
const MINUTE = 60 * TPS;
const LINE: readonly UnitKind[] = ['swordsman', 'spearman', 'shieldBearer', 'giant', 'cavalry'];
const SHOOTERS: readonly UnitKind[] = ['archer', 'centaur', 'sorcerer', 'necromancer', 'weatherMage'];
const LINE_POST: Vec = { x: 31.5, y: 47.5 }, SHOOT_POST: Vec = { x: 29, y: 47.5 }, KING_POST: Vec = { x: 27.5, y: 47.5 };
const ROUND_CAMP: readonly Vec[] = [{ x: 49.5, y: 47.5 }, { x: 53.5, y: 36 }, { x: 66, y: 36 }]; // sillalta leirin pohjoispuolitse muurille
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

class Player {
  constructor(readonly g: TutorialGame, readonly faction: Faction) {}
  get step(): string { return this.g.tutorialState().stepId; }
  done(id: string): boolean { return this.g.tutorialState().checklist.find((c) => c.id === id)?.done ?? false; }
  own(...kinds: UnitKind[]): OwnView[] { return this.g.view().own.filter((u) => !u.thrall && !u.lost && kinds.includes(u.kind)); }
  house(kind: BuildingKind): BuildingView | undefined { return this.g.view().buildings.find((b) => b.kind === kind && b.progress >= 1); }
  foes(at: Vec, r: number, ...kinds: UnitKind[]): EnemyView[] {
    return this.g.view().enemies.filter((e) => gap(e, at) <= r && (kinds.length === 0 || kinds.includes(e.kind))).sort((a, b) => gap(a, at) - gap(b, at));
  }
  private get state(): string { return `${this.step}: ${this.g.tutorialState().checklist.map((c) => `${c.id} ${c.done ? 'ok' : '-'}`).join('; ')}`; }

  *wait(ticks: number): Play { for (let i = 0; i < ticks; i++) yield; }
  *until(what: string, ok: () => boolean, limit = 3 * MINUTE, each?: () => void): Play {
    for (let i = 0; i < limit; i += THINK) {
      if (ok()) return;
      if (this.g.view().result !== null) throw new Error(`Ottelu päättyi kesken: ${what} [${this.state}]`);
      each?.();
      yield* this.wait(THINK);
    }
    throw new Error(`Ei tapahtunut ajoissa: ${what} [${this.state}]`);
  }
  order(us: readonly OwnView[], spec: Spec): void { if (us.length > 0) this.g.command({ ...spec, unitIds: us.map((u) => u.id) }); }
  move(us: readonly OwnView[], to: Vec): void { this.order(us, { kind: 'move', points: [to] }); }
  train(at: BuildingKind, kind: ProductKind, n = 1): boolean { const b = this.house(at); return b !== undefined && this.g.train(b.id, kind, n) === 'ok'; }
  /** Rakentaa lähimpään kelpaavaan kohtaan neljällä työläisellä, jotka palaavat sitten kaivokselle. */
  build(kind: BuildingKind, near: Vec): void {
    if (this.g.view().buildings.some((b) => b.kind === kind)) return;
    const crew = this.own('worker').filter((u) => u.live).slice(0, 4);
    for (let r = 0; r <= 8; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      const at = { x: Math.floor(near.x) + dx, y: Math.floor(near.y) + dy };
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || this.g.canPlace(kind, at) !== 'ok') continue;
      this.order(crew, { kind: 'build', building: kind, points: [at], then: [{ kind: 'gather', points: [{ x: 8, y: 53 }] }] });
      return;
    }
    throw new Error(`${kind} ei mahdu mihinkään`);
  }
  /** Joukkoja on n: puuttuvat koulutetaan, myös kaatuneiden tilalle. */
  *have(at: BuildingKind, kind: ProductKind & UnitKind, n: number): Play {
    let waited = 0;
    yield* this.until(`${kind} ${n}`, () => this.own(kind).length >= n, 3 * MINUTE, () => {
      const queued = this.house(at)?.queue.length ?? 0;
      if (waited++ % 4 === 0 && queued + this.own(kind).length < n) this.train(at, kind);
    });
  }

  // ---- 8. Linna ja hyökkäys ----
  *castleAttack(): Play {
    if (!this.house('castle')) this.train('fortress', 'castle');
    this.gather();
    for (const kind of ['archer', 'swordsman', 'archer', 'spearman', 'archer', 'swordsman'] as const) this.train('barracks', kind);
    if (this.faction === 'brute') this.train('knowledgeTower', 'explosives');
    yield* this.until('linna', () => this.done('castle'));
    this.build('workshop', WORKSHOP_SPOT);
    yield* this.until('työpaja', () => this.done('workshop'));
    yield 'linna';
    this.gather();
    yield* this.until('parakit tyhjä', () => (this.house('barracks')?.queue.length ?? 0) === 0);
    this.gather();
    yield* this.have('workshop', this.faction === 'brute' ? 'powderCart' : 'mole', this.faction === 'brute' ? 2 : 1);
    if (this.faction === 'brute') yield* this.traps(); else yield* this.ambush();
    let calm = 0;
    yield* this.until('hyökkäys torjuttu', () => this.step !== 'castle_attack', 5 * MINUTE, () => { if (calm++ % 8 === 0) this.fight(); });
    yield 'torjuttu';
  }
  /** Armeija tien taakse sillan ja tukikohdan väliin, kuningas sen viereen. */
  gather(): void {
    const near = (u: OwnView): boolean => u.x < 41;
    this.order(this.own(...LINE).filter(near), { kind: 'move', points: [LINE_POST] });
    this.order(this.own(...SHOOTERS, 'minicommander').filter(near), { kind: 'move', points: [SHOOT_POST] });
    this.move(this.own('commander'), KING_POST);
  }
  *traps(): Play {
    const [a, b] = this.own('powderCart');
    this.order([a!], { kind: 'move', points: [TRAP_SPOT], trap: true });
    if (b) this.order([b], { kind: 'move', points: [{ x: TRAP_SPOT.x - 1.5, y: TRAP_SPOT.y }], trap: true });
    yield* this.until('ansa asetettu', () => this.done('set'), MINUTE);
    yield 'ansa';
    yield* this.until('ansa räjähti', () => this.done('ambush') || this.foes(LINE_POST, 5).length > 0, 3 * MINUTE);
    yield 'rajahdys';
  }
  *ambush(): Play {
    this.move(this.own('mole'), TRAP_SPOT);
    const mole = (): OwnView | undefined => this.own('mole')[0];
    yield* this.until('M.O.L.E paikalla', () => gap(mole()!, TRAP_SPOT) < 1.5, MINUTE);
    this.order([mole()!], { kind: 'none', points: [], burrow: true });
    yield* this.until('M.O.L.E maan alla', () => this.done('set'), MINUTE);
    yield 'maan alla';
    yield* this.until('viholliset yläpuolella', () => !mole() || this.foes(mole()!, 1.4).length >= 2 || this.foes(LINE_POST, 5).length > 0, 3 * MINUTE);
    if (mole()) this.order([mole()!], { kind: 'none', points: [], burrow: false });
    yield* this.wait(TPS + THINK);
    yield 'pinnalla';
  }
  /** Joutilaat hyökkäävät lähintä vihollista kohti. Kuningas pysyy takana. */
  fight(): void {
    const foe = this.foes(LINE_POST, 14)[0];
    const idle = this.own(...LINE, ...SHOOTERS, 'mole', 'minicommander').filter((u) => u.live && u.state === 'idle' && !u.burrowed);
    if (foe) this.order(idle, { kind: 'attack', points: [{ x: foe.x, y: foe.y }] });
  }

  // ---- 9. Muuri ----
  *wall(): Play {
    if (this.faction === 'brute') {
      for (let i = 0; i < 4 && this.step === 'wall'; i++) {
        yield* this.have('workshop', 'powderCart', 1);
        const cart = this.own('powderCart')[0]!, at = { x: WALL_X + 0.5, y: BREACH.y };
        const piece = [...this.g.view().chart.buildings.values()].find((b) => b.kind === 'wall' && b.x === WALL_X && b.y === Math.floor(BREACH.y));
        this.order([cart], { kind: 'move', points: [...ROUND_CAMP], trap: false, then: [{ kind: 'attack', points: [at], ...(piece ? { targetId: piece.id } : {}) }] });
        yield 'karry matkalla';
        for (let t = 0; t < 1.5 * MINUTE && this.step === 'wall' && this.own('powderCart').some((u) => u.id === cart.id); t++) yield;
      }
    } else {
      for (let i = 0; i < 4 && this.step === 'wall'; i++) {
        yield* this.have('workshop', 'mole', 1);
        const id = this.own('mole')[0]!.id, spot = { x: 73.5, y: 48.5 };
        this.order(this.own('mole').slice(0, 1), { kind: 'move', points: [...ROUND_CAMP], burrow: true, then: [{ kind: 'attack', points: [spot] }] });
        yield 'maan alla';
        for (let t = 0; t < 2 * MINUTE && this.step === 'wall' && this.own('mole').some((u) => u.id === id); t++) yield;
      }
    }
    if (this.step === 'wall') throw new Error(`Muuri ei onnistunut [${this.state}]`);
    yield 'muuri';
  }

  // ---- 10. Ilmaisku ----
  *airStrike(): Play {
    this.build('airComplex', AIR_SPOT);
    yield* this.until('ilmakeskus', () => this.done('complex'));
    if (this.faction === 'brute') yield* this.bomb(); else yield* this.dive();
    yield 'ilmaisku';
  }
  *bomb(): Play {
    for (let i = 0; i < 3 && this.step === 'air_strike'; i++) {
      yield* this.have('airComplex', 'flyingWagon', 1);
      const id = this.own('flyingWagon')[0]!.id, at = { ...this.g.tutorialState().spotlight!.at };
      yield 'vaunu';
      this.order(this.own('flyingWagon'), { kind: 'move', points: ROUND_CAMP.slice(1), then: [{ kind: 'attack', ground: true, points: [at] }] });
      for (let t = 0; t < 5 * MINUTE && this.step === 'air_strike' && this.own('flyingWagon').some((u) => u.id === id); t++) yield;
    }
  }
  *dive(): Play {
    yield* this.have('airComplex', 'griffinRider', 2);
    yield 'griipit';
    const hunt = (what: string, kind: UnitKind, item: string): Play => {
      let t = 0;
      return this.until(what, () => this.done(item), 4 * MINUTE, () => {
        if (t++ % 8 !== 0) return;
        const us = this.own('griffinRider'), at = this.g.tutorialState().spotlight!.at, prey = this.foes(at, 12, kind)[0];
        if (us.length === 0) { this.train('airComplex', 'griffinRider'); return; }
        if (prey) this.order(us, { kind: 'attack', points: [{ x: prey.x, y: prey.y }], targetId: prey.id });
        else this.order(us.filter((u) => u.state === 'idle'), { kind: 'attack', points: [{ ...at }] });
      });
    };
    yield* hunt('syöksyisku', 'catapult', 'dive');
    yield 'syoksy';
    this.move(this.own('minicommander'), { x: 50.5, y: 43.5 }); // lähellä komentajaa taistelun näkee ja griipit tottelevat heti
    yield* hunt('kyyhky', 'pigeon', 'pigeon');
    yield 'kyyhky';
    this.order(this.own('griffinRider'), { kind: 'move', points: [YARD], land: true });
    yield* this.until('laskeutuminen', () => this.step !== 'air_strike', 2 * MINUTE);
  }
}

/** Pelaa luvun 3 loppuun siitä vaiheesta, jossa peli on. Päättyy, kun seuraava luku on alkanut. */
export function* chapterThreePlay(g: TutorialGame, faction: Faction): Play {
  const p = new Player(g, faction), at = (): number => g.tutorialState().stepIndex;
  const is = (id: SpecialStepId): boolean => at() === specialStep(id);
  if (is('castle_attack')) yield* p.castleAttack();
  if (is('wall')) yield* p.wall();
  if (is('air_strike')) yield* p.airStrike();
}
