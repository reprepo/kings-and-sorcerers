// Aktiivisten pikanäppäinryhmien (1–9) tila, siivous ja alapalkki.
import { getLang, tr } from '../i18n';
import type { BuildingKind, BuildingView, Faction, OwnView, UnitKind } from '../sim/types';
import { h, setAttr, setText, show } from './dom';
import { keepAlike } from './building-selection';
import { buildingPicture, unitPicture } from './icons';
import { KIND_ORDER } from './logic';
import { BUILDING_NAMES, cap, KIND_NAMES } from './names';

const DOUBLE_MS = 320;
const KIND_RANK = new Map<UnitKind, number>(KIND_ORDER.map((k, i) => [k, i]));

export type ControlGroup =
  | { kind: 'units'; ids: number[] }
  | { kind: 'building'; ids: number[] }; // samanlaisia rakennuksia valintajärjestyksessä

export type ResolvedGroup =
  | {
      key: number;
      kind: 'units';
      ids: number[];
      count: number;
      leadKind: UnitKind;
      mixed: boolean;
      selected: boolean;
    }
  | {
      key: number;
      kind: 'building';
      ids: number[];
      /** Ensimmäisen laji: se näkyy kuvakkeessa. */
      buildingKind: BuildingKind;
      progress: number;
      /** Kaikkien jonot yhteensä. */
      queueLength: number;
      queueProgress: number;
      selected: boolean;
    };

/** Shift + 1–9: lisää valitut joukot ryhmään. Tyhjä (tai rakennus-) ryhmä korvautuu valituilla,
 *  joukkoryhmään valitut yhdistetään ilman kaksoiskappaleita alkuperäinen järjestys säilyttäen. */
export function mergeIntoGroup(prev: ControlGroup | undefined, ids: readonly number[]): ControlGroup {
  if (prev?.kind !== 'units') return { kind: 'units', ids: [...new Set(ids)] };
  return { kind: 'units', ids: [...new Set([...prev.ids, ...ids])] };
}

/** Valitsee ryhmän kuvakkeen lajin: kuningas > minikomentaja > lukuisin laji (tasatilanteessa KIND_ORDER). */
export function leadUnitKind(units: readonly Pick<OwnView, 'kind'>[]): UnitKind | null {
  if (!units.length) return null;
  let hasMini = false;
  const counts = new Map<UnitKind, number>();
  for (const u of units) {
    if (u.kind === 'commander') return 'commander';
    if (u.kind === 'minicommander') hasMini = true;
    counts.set(u.kind, (counts.get(u.kind) ?? 0) + 1);
  }
  if (hasMini) return 'minicommander';
  let bestKind = units[0]!.kind;
  let bestCount = -1;
  let bestRank = Infinity;
  for (const [kind, count] of counts) {
    const rank = KIND_RANK.get(kind) ?? Infinity;
    if (count > bestCount || (count === bestCount && rank < bestRank)) {
      bestKind = kind;
      bestCount = count;
      bestRank = rank;
    }
  }
  return bestKind;
}

/** Siivoaa kuolleet yksiköt ja tuhoutuneet rakennukset ryhmistä; poistaa tyhjentyneet ryhmät. */
export function pruneGroups(
  groups: Map<number, ControlGroup>,
  own: readonly Pick<OwnView, 'id'>[],
  buildings: readonly Pick<BuildingView, 'id'>[],
): boolean {
  if (!groups.size) return false;
  const aliveUnits = new Set(own.map((u) => u.id));
  const aliveBuildings = new Set(buildings.map((b) => b.id));
  let changed = false;
  for (const [key, g] of [...groups]) {
    const alive = g.kind === 'building' ? aliveBuildings : aliveUnits;
    const next = [...new Set(g.ids)].filter((id) => alive.has(id));
    if (!next.length) {
      groups.delete(key);
      changed = true;
    } else if (next.length !== g.ids.length) {
      g.ids = next;
      changed = true;
    }
  }
  return changed;
}

/** Onko ryhmä juuri nyt valittuna. liveIds = ryhmän elossa olevat joukot tai pystyssä olevat rakennukset. */
export function isGroupSelected(
  group: ControlGroup,
  liveIds: readonly number[],
  selectedUnits: ReadonlySet<number>,
  selectedBuildings: readonly number[],
): boolean {
  if (!liveIds.length) return false;
  if (group.kind === 'building') return liveIds.every((id) => selectedBuildings.includes(id));
  return !selectedBuildings.length && liveIds.every((id) => selectedUnits.has(id));
}

/** Ratkaisee aktiiviset ryhmät numerojärjestyksessä 1–9 näyttöä varten. */
export function resolveGroups(
  groups: ReadonlyMap<number, ControlGroup>,
  own: readonly OwnView[],
  buildings: readonly BuildingView[],
  selectedUnits: ReadonlySet<number>,
  selectedBuildings: readonly number[],
): ResolvedGroup[] {
  if (!groups.size) return [];
  const ownById = new Map<number, OwnView>(own.map((u) => [u.id, u]));
  const buildingById = new Map<number, BuildingView>(buildings.map((b) => [b.id, b]));
  const out: ResolvedGroup[] = [];
  for (let key = 1; key <= 9; key++) {
    const g = groups.get(key);
    if (!g) continue;
    if (g.kind === 'building') {
      const ids = keepAlike(g.ids, buildings), all = ids.map((id) => buildingById.get(id)!), b = all[0];
      if (!b) continue;
      const busy = all.find((x) => x.queue.length > 0);
      out.push({
        key,
        kind: 'building',
        ids,
        buildingKind: b.kind,
        progress: b.progress,
        queueLength: all.reduce((n, x) => n + x.queue.length, 0),
        queueProgress: busy?.queue[0]?.progress ?? 0,
        selected: isGroupSelected(g, ids, selectedUnits, selectedBuildings),
      });
    } else {
      const seen = new Set<number>();
      const live: OwnView[] = [];
      for (const id of g.ids) {
        if (seen.has(id)) continue;
        const u = ownById.get(id);
        if (u) {
          seen.add(id);
          live.push(u);
        }
      }
      if (!live.length) continue;
      const leadKind = leadUnitKind(live)!;
      const ids = live.map((u) => u.id);
      const mixed = live.some((u) => u.kind !== leadKind);
      out.push({
        key,
        kind: 'units',
        ids,
        count: live.length,
        leadKind,
        mixed,
        selected: isGroupSelected(g, ids, selectedUnits, selectedBuildings),
      });
    }
  }
  return out;
}

function groupSummary(g: ResolvedGroup): string {
  const fi = getLang() === 'fi';
  if (g.kind === 'building') {
    const name = BUILDING_NAMES[g.buildingKind] + (g.ids.length > 1 ? ` ×${g.ids.length}` : '');
    if (g.progress < 1) {
      const pct = Math.max(0, Math.min(100, Math.round(g.progress * 100)));
      return fi ? `${name} (rakenteilla ${pct}\u00a0%)` : `${name} (building ${pct}%)`;
    }
    if (g.queueLength > 0) {
      return fi ? `${name} (${g.queueLength} jonossa)` : `${name} (${g.queueLength} in queue)`;
    }
    return name;
  }
  if (!g.mixed) return `${g.count} ${KIND_NAMES[g.leadKind][g.count === 1 ? 0 : 1]}`;
  return fi
    ? `${g.count} joukkoa (${cap(KIND_NAMES[g.leadKind][0])})`
    : `${g.count} units (${cap(KIND_NAMES[g.leadKind][0])})`;
}

export function groupTooltip(g: ResolvedGroup): string {
  const header = `${tr(`Group ${g.key}`, `Ryhmä ${g.key}`)}: ${groupSummary(g)}`;
  const hint = tr(
    'Click: select · Double-click: center · Right-click: clear',
    'Klikkaa: valitse · Kaksoisklikkaa: keskitä · Oikea klikkaus: tyhjennä',
  );
  return `${header}\n${hint}`;
}

export interface ControlGroupsActions {
  onRecall(n: number, add: boolean, center: boolean): void;
  onClear(n: number): void;
}

interface SlotDom {
  btn: HTMLButtonElement;
  iconBox: HTMLElement;
  iconKey: string;
  count: HTMLElement;
  bar: HTMLElement;
  barFill: HTMLElement;
}

const pctOf = (p: number): number => Math.max(0, Math.min(100, Math.round(p * 100)));

function signatureOf(resolved: readonly ResolvedGroup[], hidden: boolean): string {
  if (hidden || !resolved.length) return `H|${getLang()}`;
  let s = `V|${getLang()}`;
  for (const g of resolved) {
    if (g.kind === 'units') {
      s += `|${g.key}:u:${g.leadKind}:${g.count}:${g.mixed ? 1 : 0}:${g.selected ? 1 : 0}`;
    } else {
      s += `|${g.key}:b:${g.buildingKind}:${g.ids.length}:${pctOf(g.progress)}:${g.queueLength}:${pctOf(g.queueProgress)}:${g.selected ? 1 : 0}`;
    }
  }
  return s;
}

/** Alareunan keskelle ilmestyvä palkki aktiivisille ryhmille 1–9. */
export class ControlGroupsBar {
  readonly el: HTMLElement;
  private slots = new Map<number, SlotDom>();
  private lastSig = '';
  private mountedKeys = '';
  private lastResolved: ResolvedGroup[] = [];
  private lastHidden = true;
  private lastClick = { key: 0, t: -Infinity };

  constructor(private faction: Faction, private actions: ControlGroupsActions) {
    this.el = h('div', {
      class: 'ryhmapalkki pergamentti revittu',
      role: 'group',
      'aria-label': tr('Control groups', 'Ryhmät'),
      hidden: true,
    });
  }

  update(
    groups: ReadonlyMap<number, ControlGroup>,
    own: readonly OwnView[],
    buildings: readonly BuildingView[],
    selectedUnits: ReadonlySet<number>,
    selectedBuildings: readonly number[],
    hidden = false,
  ): void {
    const resolved = hidden ? [] : resolveGroups(groups, own, buildings, selectedUnits, selectedBuildings);
    const sig = signatureOf(resolved, hidden);
    if (sig === this.lastSig) return;
    this.lastSig = sig;
    this.lastResolved = resolved;
    this.lastHidden = hidden;
    this.render();
  }

  retranslate(): void {
    setAttr(this.el, 'aria-label', tr('Control groups', 'Ryhmät'));
    this.lastSig = '';
    this.render();
  }

  private slot(key: number): SlotDom {
    const existing = this.slots.get(key);
    if (existing) return existing;
    const num = h('span', { class: 'ryhma-nro', 'aria-hidden': 'true' }, String(key));
    const iconBox = h('span', { class: 'ryhma-kuva', 'aria-hidden': 'true' });
    const count = h('span', { class: 'ryhma-maara', 'aria-hidden': 'true', hidden: true });
    const barFill = h('b');
    const bar = h('i', { class: 'ryhma-edistys', 'aria-hidden': 'true', hidden: true }, barFill);
    const btn = h(
      'button',
      {
        type: 'button',
        class: 'ryhma-nappi',
        'aria-keyshortcuts': String(key),
        onclick: (e: MouseEvent) => {
          const now = performance.now();
          const double = this.lastClick.key === key && now - this.lastClick.t < DOUBLE_MS;
          this.lastClick = { key, t: now };
          this.actions.onRecall(key, e.shiftKey, double);
        },
        oncontextmenu: (e: MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
          this.actions.onClear(key);
        },
      },
      num,
      iconBox,
      count,
      bar,
    );
    const created: SlotDom = { btn, iconBox, iconKey: '', count, bar, barFill };
    this.slots.set(key, created);
    return created;
  }

  private render(): void {
    const visible = !this.lastHidden && this.lastResolved.length > 0;
    show(this.el, visible);
    if (!visible) return;
    const keysKey = this.lastResolved.map((g) => g.key).join(',');
    if (keysKey !== this.mountedKeys) {
      this.mountedKeys = keysKey;
      this.el.replaceChildren(...this.lastResolved.map((g) => this.slot(g.key).btn));
    }
    for (const g of this.lastResolved) {
      const s = this.slot(g.key);
      const iconKey = g.kind === 'units' ? `u:${g.leadKind}` : `b:${g.buildingKind}`;
      if (s.iconKey !== iconKey) {
        s.iconKey = iconKey;
        const pic = g.kind === 'units'
          ? unitPicture(g.leadKind, this.faction)
          : buildingPicture(g.buildingKind, this.faction);
        s.iconBox.replaceChildren(...(pic ? [pic] : []));
      }
      s.btn.classList.toggle('valittu', g.selected);
      setAttr(s.btn, 'aria-pressed', String(g.selected));
      if (g.kind === 'units') {
        setText(s.count, String(g.count));
        s.count.classList.remove('jono-maara');
        show(s.count, true);
        show(s.bar, false);
      } else {
        const hasQueue = g.queueLength > 0;
        setText(s.count, hasQueue ? String(g.queueLength) : '');
        s.count.classList.toggle('jono-maara', hasQueue);
        show(s.count, hasQueue);
        if (g.progress < 1) {
          s.bar.classList.add('rakenteilla');
          setAttr(s.barFill, 'style', `width:${pctOf(g.progress)}%`);
          show(s.bar, true);
        } else if (hasQueue) {
          s.bar.classList.remove('rakenteilla');
          setAttr(s.barFill, 'style', `width:${pctOf(g.queueProgress)}%`);
          show(s.bar, true);
        } else {
          show(s.bar, false);
        }
      }
      const tip = groupTooltip(g);
      if (s.btn.title !== tip) s.btn.title = tip;
      setAttr(s.btn, 'aria-label', `${tr(`Group ${g.key}`, `Ryhmä ${g.key}`)}: ${groupSummary(g)}`);
    }
  }
}
