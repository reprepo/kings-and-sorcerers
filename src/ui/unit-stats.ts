// Joukon arvot vasemmassa paneelissa: panssari, vahinko, kantama ja näkökenttä.
import { localizedRecord, tr } from '../i18n';
import { multipliersOf, powerTable, STATS, type PowerTable } from '../sim/units';
import { TPS, type Faction, type UnitKind, type UpgradeKind } from '../sim/types';
import { h, setAttr, setText } from './dom';

export type RangeClass = 'short' | 'medium' | 'long';
export interface UnitStatsInfo {
  armor: number;
  damage: readonly [min: number, max: number] | null; // null = aseeton
  range: RangeClass | null;
  shore?: { damage: readonly [min: number, max: number]; range: number; perSecond: number; seaRange: number }; // laivan maatykki, kun laivalla on myös laivatykki
  reach?: number; // kantama ruutuina vihjetekstiin
  landOnly?: number; // kuljetuslaivan ainoa ase osuu vain maalle: sen kantama ruutuina
  sight: number;
}

const NO_LEVELS: Record<UpgradeKind, number> = { weapons: 0, armor: 0 };

/** Lähitaistelu (miekka, keihäs, jättiläinen) on lyhyt, jousi ja laivatykki keskipitkä, katapultti ja tornin veroiset pitkä. */
export function rangeClass(range: number): RangeClass {
  return range <= 2 ? 'short' : range < 6 ? 'medium' : 'long';
}

const tables = new Map<string, PowerTable>();
function tableFor(faction: Faction, levels: Record<UpgradeKind, number>): PowerTable {
  const key = `${faction}|${levels.weapons}|${levels.armor}`;
  let t = tables.get(key);
  if (!t) tables.set(key, t = powerTable(multipliersOf(faction), levels));
  return t;
}

/** Arvot sellaisina kuin taistelu ne käyttää: factionin kertoimet ja blacksmithin kehitys mukana. */
export function unitStats(kind: UnitKind, faction: Faction, levels: Record<UpgradeKind, number> | null): UnitStatsInfo {
  const s = STATS[kind], p = tableFor(faction, levels ?? NO_LEVELS)[kind], g = kind === 'fireShip' ? null : s.shore, w = s.weapon ?? g; // tulilaivalla on vain yksi räjähdys, kuljetuslaivalla vain maatykki
  return {
    armor: p.armor,
    damage: w ? [Math.round(w.dmgMin * p.damage), Math.round(w.dmgMax * p.damage)] : null,
    range: w ? rangeClass(w.range) : null,
    ...(w ? { reach: w.range } : {}),
    ...(w && g && w !== g ? { shore: { damage: [Math.round(g.dmgMin * p.damage), Math.round(g.dmgMax * p.damage)], range: g.range, perSecond: TPS / g.cooldown, seaRange: w.range } } : {}),
    ...(g && w === g ? { landOnly: g.range } : {}),
    sight: Math.round(s.sight),
  };
}

const RANGE_NAMES: Record<RangeClass, string> = localizedRecord(
  { short: 'short', medium: 'medium', long: 'long' },
  { short: 'lyhyt', medium: 'keski', long: 'pitkä' },
);
const decimal = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', tr('.', ',')));

const INK = 'stroke="#3b2a1a" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"';
type StatKey = 'armor' | 'damage' | 'range' | 'sight';
const SHAPES: Record<StatKey, string> = {
  armor: `<path d="M8 1.6c1.9 1.3 3.8 1.8 5.6 1.8 0 5.4-1.5 9-5.6 11-4.1-2-5.6-5.6-5.6-11 1.8 0 3.7-.5 5.6-1.8z" fill="#b9c3c9" ${INK}/><path d="M8 3.6v8.6M4.4 6.8h7.2" stroke="#3b2a1a" stroke-width="1"/>`,
  damage: `<path d="M12.8 1.6l1.6 1.6-7 8-2.6-2.6z" fill="#dfe4e6" ${INK}/><path d="M3.4 8.2l4.4 4.4M5 11l-2.9 2.9" fill="none" stroke="#3b2a1a" stroke-width="2" stroke-linecap="round"/>`,
  range: `<circle cx="9.6" cy="6.4" r="4.6" fill="#f3e8cc" ${INK}/><circle cx="9.6" cy="6.4" r="2" fill="#b8432f" stroke="#3b2a1a" stroke-width=".9"/><path d="M1.8 14.2l7.2-7.2" stroke="#3b2a1a" stroke-width="1.3" stroke-linecap="round"/><path d="M1.5 11.6l1 1 1 1M1.6 14.4l2.2-.6.6-2.2" fill="none" stroke="#3b2a1a" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>`,
  sight: `<path d="M1.2 8c1.8-3 4.1-4.5 6.8-4.5s5 1.5 6.8 4.5c-1.8 3-4.1 4.5-6.8 4.5S3 11 1.2 8z" fill="#f3e8cc" ${INK}/><circle cx="8" cy="8" r="2.4" fill="#4d6a7a" stroke="#3b2a1a" stroke-width="1"/><circle cx="8.7" cy="7.3" r=".7" fill="#f3e8cc"/>`,
};
const LABELS: Record<StatKey, string> = localizedRecord(
  { armor: 'Armor', damage: 'Damage', range: 'Range', sight: 'Sight' },
  { armor: 'Panssari', damage: 'Vahinko', range: 'Kantama', sight: 'Näkö' },
);
const HELP: Record<StatKey, string> = localizedRecord(
  {
    armor: 'Armor: each point blocks a share of incoming damage.',
    damage: 'Damage per hit, before armor.',
    range: 'Attack range.',
    sight: 'Sight in tiles.',
  },
  {
    armor: 'Panssari: jokainen piste torjuu osan vahingosta.',
    damage: 'Vahinko osumaa kohti ennen panssaria.',
    range: 'Hyökkäyksen kantama.',
    sight: 'Näkökenttä ruutuina.',
  },
);
const KEYS: readonly StatKey[] = ['armor', 'damage', 'range', 'sight'];

function statIcon(k: StatKey): HTMLElement {
  const el = h('span', { class: 'stat-kuvake', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16">${SHAPES[k]}</svg>`;
  return el;
}

/** Arvorivi. Nimetty rivi (yksi laji valittuna) kertoo arvojen nimet, tiivis (lajiriveillä) vain kuvakkeet. */
export class StatLine {
  readonly el: HTMLElement;
  private values = {} as Record<StatKey, HTMLElement>;
  private names = {} as Record<StatKey, HTMLElement>;
  private chips = {} as Record<StatKey, HTMLElement>;
  private key = '';

  constructor(named: boolean) {
    this.el = h('dl', { class: `statsit${named ? ' nimetty' : ''}` });
    for (const k of KEYS) {
      this.values[k] = h('dd');
      this.names[k] = h('span', { class: 'stat-nimi' });
      this.chips[k] = h('div', { class: `stat stat-${k}` }, h('dt', {}, statIcon(k), this.names[k]), this.values[k]);
      this.el.append(this.chips[k]);
    }
  }

  set(s: UnitStatsInfo): void {
    const key = `${tr('en', 'fi')}|${s.armor}|${s.damage?.join('-') ?? ''}|${s.shore?.damage.join('-') ?? ''}|${s.range ?? ''}|${s.reach ?? ''}|${s.sight}`;
    if (key === this.key) return;
    this.key = key;
    const span = (d: readonly [number, number]): string => (d[0] === d[1] ? String(d[0]) : `${d[0]}–${d[1]}`), g = s.shore;
    const text: Record<StatKey, string> = {
      armor: decimal(s.armor),
      damage: s.damage ? span(s.damage) + (g ? ` / ${span(g.damage)}` : '') : '–',
      range: g ? `${g.seaRange} / ${g.range}` : s.landOnly ? String(s.landOnly) : s.range ? RANGE_NAMES[s.range] : '–',
      sight: String(s.sight),
    };
    for (const k of KEYS) {
      setText(this.names[k], LABELS[k]);
      setText(this.values[k], text[k]);
      // Laivalla voi olla kaksi asetta: ensin luku laivoja, sitten maata vastaan.
      const two = s.landOnly && (k === 'damage' || k === 'range') ? tr(' (only at land)', ' (vain maalle)') : !g ? '' : k === 'damage'
        ? tr(` (ships / land, ${decimal(g.perSecond)} shots per second at land)`, ` (laivoihin / maalle, maalle ${decimal(g.perSecond)} laukausta sekunnissa)`)
        : k === 'range' ? tr(' tiles (ships / land)', ' ruutua (laivoihin / maalle)') : '';
      const tiles = k === 'range' && !g && !s.landOnly && s.reach ? tr(` (${decimal(s.reach)} tiles)`, ` (${decimal(s.reach)} ruutua)`) : '';
      setAttr(this.chips[k], 'title', `${HELP[k]} ${LABELS[k]}: ${text[k]}${two}${tiles}`);
    }
  }
}
