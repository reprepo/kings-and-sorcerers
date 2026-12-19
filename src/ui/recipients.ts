// Väärennetyn käskyn saajat: kenelle lähetti vie käskyn. Puhdas logiikka, ei DOMia.
import type { Faction, GameView, LetterView, UnitKind } from '../sim/types';
import { takesLetter } from '../sim/units';
import { KIND_ORDER } from './logic';

/** Vihollisjoukko, jonka pelaaja tietää kartallaan: näkyvä (live) tai piirretty merkintä. */
export interface Contact { id: number; kind: UnitKind; faction?: Faction; live: boolean; x: number; y: number; px: number; py: number }
/** Kartalta puuttuvat alkuperäiset saajat lajeittain: on = montako saa käskyn. */
export interface HiddenRow { kind: UnitKind; on: number; all: number }

/** Joukot, joille käskyn voi antaa: lähetin omistajan muut joukot kuin komentajat ja viestinviejät. */
export function contactsOf(view: Pick<GameView, 'enemies' | 'own' | 'chart'>, letter: Pick<LetterView, 'owner'>): Contact[] {
  const ok = (e: { kind: UnitKind; owner?: number }): boolean => takesLetter(e.kind) && (e.owner === undefined || letter.owner === undefined || e.owner === letter.owner);
  const seen = new Set([...view.enemies, ...view.own].map((e) => e.id)); // näkyvästä ja hallitusta ei ole enää merkintää
  return [
    ...view.enemies.filter(ok).map(({ id, kind, faction, x, y, px, py }) => ({ id, kind, faction, live: true, x, y, px, py })),
    ...[...view.chart.marks.values()].filter((m) => !seen.has(m.id) && ok(m)).map(({ id, kind, faction, x, y }) => ({ id, kind, faction, live: false, x, y, px: x, py: y })),
  ];
}

export class Recipients {
  private readonly listed: ReadonlyMap<number, UnitKind>; // käskyssä avattaessa: alkuperäiset ja aiemmin lisätyt
  private readonly first: ReadonlySet<number>;
  private on: Map<number, UnitKind>;
  private known = new Map<number, Contact>();

  constructor(letter: Pick<LetterView, 'recipients'>) {
    this.listed = new Map(letter.recipients.map((r) => [r.id, r.kind]));
    this.on = new Map(letter.recipients.filter((r) => r.on).map((r) => [r.id, r.kind]));
    this.first = new Set(this.on.keys());
  }
  /** Uusi kartta. Lisätty joukko, jota kartalla ei enää ole, ei voi saada käskyä. */
  update(contacts: readonly Contact[]): void {
    this.known = new Map(contacts.map((c) => [c.id, c]));
    for (const id of this.on.keys()) if (!this.listed.has(id) && !this.known.has(id)) this.on.delete(id);
  }
  get contacts(): Contact[] { return [...this.known.values()]; }
  get ids(): number[] { return [...this.on.keys()]; }
  get kinds(): UnitKind[] { return [...this.on.values()]; }
  get changed(): boolean { return this.on.size !== this.first.size || this.ids.some((id) => !this.first.has(id)); }
  has(id: number): boolean { return this.on.has(id); }
  /** Alkuperäinen saaja, jolta käsky on otettu pois. */
  removed(id: number): boolean { return this.listed.has(id) && !this.on.has(id); }
  toggle(id: number): void {
    const kind = this.listed.get(id) ?? this.known.get(id)?.kind;
    if (!this.on.delete(id) && kind) this.on.set(id, kind);
  }
  reset(): void { this.on = new Map([...this.first].map((id) => [id, this.listed.get(id)!])); }

  private unseen(kind: UnitKind): number[] { return [...this.listed].filter(([id, k]) => k === kind && !this.known.has(id)).map(([id]) => id); }
  get hidden(): HiddenRow[] {
    return KIND_ORDER.flatMap((kind) => {
      const all = this.unseen(kind);
      return all.length ? [{ kind, on: all.filter((id) => this.on.has(id)).length, all: all.length }] : [];
    });
  }
  /** Lisää tai poistaa yhden kartalta puuttuvan saajan. Samanlaiset ovat pelaajalle samat. */
  shift(kind: UnitKind, add: boolean): void {
    const id = this.unseen(kind).find((x) => this.on.has(x) !== add);
    if (id !== undefined) this.toggle(id);
  }
}
