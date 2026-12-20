// Erikoisjoukkotutoriaalin pelaaja, luku 2: pelaa yöiskun ja taikajoukon vaiheet kuten järkevä ihminen. Käyttää vain pelin julkista
// rajapintaa (näkymä, käskyt, koulutus), joten sama ajuri käy testiin ja selaimeen. yield = yksi simulaatioaskel, yield 'teksti' = merkki katsojalle.
import { BRIDGE_WEST, DEPOT, NARROWS, NARROWS_EAST, NARROWS_WEST, OUTPOST, PLAYER_BASE, SANCTUM_SPOT, TECH_SPOT, YARD } from '../src/sim/tutorial-special-map';
import { TPS, type BuildingKind, type BuildingView, type CommandSpec, type Faction, type OwnView, type ProductKind, type SpellKind, type TutorialGame, type UnitKind, type Vec } from '../src/sim/types';

export type Play = Generator<string | undefined, void, undefined>;

const MINUTE = 60 * TPS;
const THINK = 5; // ihminenkään ei reagoi joka askeleella
const TROOPS: readonly UnitKind[] = ['swordsman', 'spearman', 'archer', 'shieldBearer', 'centaur', 'cavalry'];
const CHAPTER: readonly string[] = ['night_raid', 'magic_one', 'magic_two'];
const MAGE_POST: Vec = { x: BRIDGE_WEST.x - 7, y: BRIDGE_WEST.y }; // loitsu yltää tästä sillan länsipäähän
const YARD_NORTH: Vec = { x: 23.5, y: 38.5 };                          // täällä se odottaa, kunnes sotilaat ovat asemissa
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const toward = (from: Vec, to: Vec, d: number): Vec => {
  const all = Math.max(gap(from, to), 0.01), q = Math.min(1, d / all);
  return { x: from.x + (to.x - from.x) * q, y: from.y + (to.y - from.y) * q };
};

class Chapter2Player {
  constructor(readonly g: TutorialGame, readonly faction: Faction) {}

  get step(): string { return this.g.tutorialState().stepId; }
  get state(): string { const t = this.g.tutorialState(); return `${t.stepId}: ${t.checklist.map((c) => `${c.labelEn} ${c.done ? 'ok' : '-'}`).join('; ')}`; }
  done(id: string): boolean { return this.g.tutorialState().checklist.find((c) => c.id === id)?.done ?? false; }
  own(...kinds: UnitKind[]): OwnView[] { return this.g.view().own.filter((u) => !u.thrall && !u.lost && kinds.includes(u.kind)); }
  house(kind: BuildingKind): BuildingView | undefined { return this.g.view().buildings.find((b) => b.kind === kind && b.progress >= 1); }

  *wait(ticks: number): Play { for (let i = 0; i < ticks; i++) yield; }
  *until(what: string, ok: () => boolean, limit = 2 * MINUTE, each?: () => void): Play {
    for (let i = 0; i < limit; i += THINK) { if (ok()) return; each?.(); yield* this.wait(THINK); }
    throw new Error(`Ei tapahtunut ajoissa: ${what} [${this.state}]`);
  }

  order(us: readonly OwnView[], spec: Omit<CommandSpec, 'unitIds'>): void {
    if (us.length > 0) this.g.command({ ...spec, unitIds: us.map((u) => u.id) });
  }
  move(us: readonly OwnView[], to: Vec): void { this.order(us, { kind: 'move', points: [to] }); }
  attack(us: readonly OwnView[], to: Vec): void { this.order(us, { kind: 'attack', points: [to] }); }
  /** Äsken käsketty loitsu on vielä kesken. */
  private castAt = -1e9;
  get busy(): boolean { return this.g.view().tick - this.castAt < 3 * TPS; }
  cast(u: OwnView, spell: SpellKind, at: Vec, targetId?: number): void {
    this.castAt = this.g.view().tick;
    this.order([u], { kind: 'cast', spell, points: [at], ...(targetId === undefined ? {} : { targetId }) });
  }
  *recruit(at: BuildingKind, kind: UnitKind & ProductKind, n = 1): Play {
    if (this.own(kind).length >= n) return;
    const res = this.g.train(this.house(at)!.id, kind, n - this.own(kind).length);
    if (res !== 'ok') throw new Error(`Koulutus ei onnistu: ${kind}: ${res} [${this.state}]`);
    yield* this.until(`${kind} valmis`, () => this.own(kind).length >= n);
  }
  *raise(kind: BuildingKind, near: Vec): Play {
    if (this.house(kind)) return;
    const spots: Vec[] = [];
    for (let r = 0; r < 8 && spots.length === 0; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      const p = { x: Math.floor(near.x) + dx, y: Math.floor(near.y) + dy };
      if (Math.max(Math.abs(dx), Math.abs(dy)) === r && this.g.canPlace(kind, p) === 'ok') spots.push(p);
    }
    this.order(this.own('worker').slice(0, 4), { kind: 'build', building: kind, points: [spots[0]!] });
    yield* this.until(`${kind} valmis`, () => this.house(kind) !== undefined);
  }
  /** Väki yhdessä paikkaan komentajan kanssa: odottaa viimeisiä enintään puolitoista minuuttia. Kaukana oleville käsky menee uudestaan. */
  *gather(kinds: readonly UnitKind[], to: Vec, r = 6): Play {
    this.move(this.own(...kinds), to);
    for (let t = 0; t < 1.5 * MINUTE && this.own(...kinds).some((u) => gap(u, to) > r); t += THINK) {
      if (t > 0 && t % (10 * TPS) === 0) this.move(this.own(...kinds).filter((u) => gap(u, to) > r && u.state === 'idle'), to);
      yield* this.wait(THINK);
    }
  }

  /** Kaatuneen taikajoukon tilalle koulutetaan uusi, ja se kävelee paikalleen. */
  keepMage(kind: 'necromancer' | 'weatherMage', post: Vec): void {
    const [u] = this.own(kind), hall = this.house('manaFountain');
    if (!u && hall && hall.queue.length === 0) this.g.train(hall.id, kind, 1);
    else if (u && u.state === 'idle' && gap(u, post) > 6) this.move([u], post);
  }

  // ---- 5. Yöisku ----
  *nightRaid(): Play {
    yield* this.raise('blacksmith', TECH_SPOT);
    if (this.faction === 'noble') {
      yield* this.recruit('barracks', 'spy');
      yield 'vakooja valmis';
      this.move(this.own('spy'), this.g.tutorialState().spotlight!.at);
      yield* this.until('portti piirretty', () => this.done('sneak'));
      yield 'portilla';
      yield* this.until('vakooja kotona', () => this.step !== 'night_raid');
      return;
    }
    yield* this.recruit('barracks', 'giant');
    const band: readonly UnitKind[] = ['giant', 'minicommander', ...TROOPS];
    yield* this.gather(band, YARD);
    yield 'jätti valmis';
    // Jätti edeltä, muut vähän myöhemmin.
    this.attack(this.own('giant'), DEPOT);
    yield* this.wait(5 * TPS);
    this.attack(this.own(...TROOPS, 'minicommander'), DEPOT);
    let t = 0;
    yield* this.until('vartioleiri tuhottu', () => this.step !== 'night_raid', 4 * MINUTE, () => {
      t += THINK;
      if (t % (8 * TPS) === 0) this.attack(this.own(...TROOPS, 'giant').filter((u) => u.state === 'idle'), DEPOT);
    });
  }

  // ---- 6. ----
  *sanctum(): Play {
    if (!this.done('research')) this.g.train(this.house('knowledgeTower')!.id, 'forbiddenMagic');
    yield* this.raise('manaFountain', SANCTUM_SPOT);
    yield* this.until('kielletyt taiat', () => this.done('research'));
    yield* this.recruit('manaFountain', this.faction === 'brute' ? 'necromancer' : 'weatherMage');
    yield 'taikajoukko valmis';
  }
  *raiseDead(): Play {
    this.move(this.own(...TROOPS, 'minicommander', 'giant'), YARD);
    yield* this.sanctum();
    const mage = (): OwnView | undefined => this.own('necromancer')[0];
    this.move(this.own('necromancer'), { x: YARD.x - 2, y: YARD.y + 2 });
    yield* this.until('kaatunut nostettu', () => this.done('raise'), 3 * MINUTE, () => {
      const u = mage(), v = this.g.view();
      if (!u || this.busy || v.enemies.some((e) => gap(e, u) < 6)) return;
      const c = (v.corpses ?? []).slice().sort((a, b) => gap(a, u) - gap(b, u))[0];
      if (c && gap(c, u) < 25) this.cast(u, 'raiseDead', c);
    });
    yield 'luuranko';
    this.order(this.own('necromancer'), { kind: 'none', autocast: { spell: 'raiseDead', on: true }, points: [] });
    yield* this.until('vaihe valmis', () => this.step !== 'magic_one', MINUTE);
  }
  *iceAndFog(): Play {
    this.move(this.own(...TROOPS, 'minicommander'), YARD);
    yield* this.sanctum();
    const crew: readonly UnitKind[] = [...TROOPS, 'minicommander', 'weatherMage'];
    yield* this.gather(crew, YARD);
    yield* this.gather(crew, NARROWS_WEST);
    const [mage] = this.own('weatherMage');
    this.cast(mage!, 'iceBridge', NARROWS);
    yield* this.until('jääsilta', () => this.done('ice'), MINUTE);
    yield 'jääsilta';
    this.move(this.own(...TROOPS).slice(0, 5), NARROWS_EAST);
    yield* this.until('joki ylitetty', () => this.done('cross'), MINUTE);
    yield 'yli';
    yield* this.wait(20 * TPS); // silta ehtii sulaa
    yield* this.holdBridge();
    yield* this.defend('magic_one', 'fog', (u) => this.cast(u, 'fog', toward(u, BRIDGE_WEST, 7)), 'powderCart');
  }
  /** Sotilaat sillan länsipäähän ja säävelho turvaan heidän taakseen. */
  *holdBridge(): Play {
    this.move(this.own('weatherMage'), YARD_NORTH);
    yield* this.gather([...TROOPS, 'minicommander'], { x: BRIDGE_WEST.x - 3, y: BRIDGE_WEST.y }, 8);
    this.move(this.own('weatherMage'), MAGE_POST);
  }
  /** Odottaa sillalla, kunnes hyökkääjä näkyy, loitsii ja antaa sotilaiden hoitaa loput. */
  *defend(step: string, check: string, act: (mage: OwnView) => void, foe: UnitKind): Play {
    yield* this.until(`${check} onnistui`, () => this.step !== step || this.done(check), 4 * MINUTE, () => {
      this.keepMage('weatherMage', MAGE_POST);
      const [u] = this.own('weatherMage');
      if (u && !this.busy && this.g.view().enemies.some((e) => e.kind === foe && gap(e, BRIDGE_WEST) < 14)) act(u);
    });
    yield check;
    if (check === 'fog') yield* this.until('vaihe valmis', () => this.step !== step, 2 * MINUTE);
  }

  // ---- 7. ----
  *corpses(): Play {
    this.order(this.own('necromancer'), { kind: 'none', autocast: { spell: 'raiseDead', on: false }, points: [] });
    const crew: readonly UnitKind[] = [...TROOPS, 'minicommander', 'necromancer'];
    const meet: Vec = { x: OUTPOST.x - 3, y: OUTPOST.y + 11 };
    yield* this.gather(crew, meet);
    yield* this.until('ruumis räjäytetty', () => this.done('blast'), 3 * MINUTE, () => {
      const [u] = this.own('necromancer'), v = this.g.view();
      if (!u || this.busy) return;
      const c = (v.corpses ?? []).find((o) => v.enemies.some((e) => gap(e, o) < 1.5));
      if (c) this.cast(u, 'corpseBlast', c);
      else if (gap(u, OUTPOST) > 8) this.move(this.own('necromancer', 'minicommander'), toward(u, OUTPOST, 2));
    });
    yield 'räjäytys';
    this.attack(this.own(...TROOPS), OUTPOST);
    yield* this.wait(6 * TPS);
    yield* this.gather(['necromancer', 'minicommander'], { x: BRIDGE_WEST.x - 5, y: BRIDGE_WEST.y }, 5);
    yield* this.until('viesti luettu', () => this.step !== 'magic_two', 3 * MINUTE, () => {
      const [u] = this.own('necromancer');
      const c = (this.g.view().corpses ?? []).find((o) => o.kind === 'messenger' && o.team === 1);
      if (u && !this.busy && c) this.cast(u, 'deadMemory', c);
    });
  }
  *storm(): Play {
    yield* this.holdBridge();
    yield* this.defend('magic_two', 'mud', (u) => this.cast(u, 'mud', toward(u, BRIDGE_WEST, 7)), 'swordsman');
    yield* this.until('vaunu pudotettu', () => this.step !== 'magic_two', 5 * MINUTE, () => {
      this.keepMage('weatherMage', MAGE_POST);
      const [u] = this.own('weatherMage'), w = this.g.view().enemies.find((e) => e.kind === 'flyingWagon');
      if (!u || !w || this.busy) return;
      if (!this.done('wind')) { if (gap(u, w) < 11) this.cast(u, 'headwind', w); } else this.cast(u, 'lightning', w, w.id);
    });
  }
}

/** Pelaa luvun 2 loppuun. Päättyy, kun tutoriaali on siirtynyt seuraavaan lukuun. */
export function* chapterTwoPlay(g: TutorialGame, faction: Faction): Play {
  const p = new Chapter2Player(g, faction);
  while (CHAPTER.includes(p.step)) {
    const now = p.step;
    yield now;
    if (now === 'night_raid') yield* p.nightRaid();
    else if (now === 'magic_one') yield* (faction === 'brute' ? p.raiseDead() : p.iceAndFog());
    else yield* (faction === 'brute' ? p.corpses() : p.storm());
  }
  if (gap(g.view().base, PLAYER_BASE) > 12) throw new Error('Tukikohta on menetetty');
}
