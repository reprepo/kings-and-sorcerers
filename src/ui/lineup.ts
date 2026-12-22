// Yksinpelin kokoonpano Pelaa-valikossa: pelimuoto, liittolaiset ja vastustajat (botit) sekä sijoittelu.
import { MAP_KIND_TEXTS, tr } from '../i18n';
import { PLAYER_COLOR_HEX, sideColors, type Faction, type TeamSpawnMode } from '../sim/types';
import { button, h, setAttr } from './dom';
import { FACTION_NAMES } from './names';
import { TEAM_SPAWN_NAMES } from './online';
import {
  MAX_BOTS, OPPONENT_LIST, canAddBot, otherFaction, playerCount, practiceAllowed,
  type Bot, type Opponent, type PlayMode, type Settings,
} from './settings';

type Lineup = Pick<Settings, 'faction' | 'playMode' | 'allies' | 'enemies' | 'rivals' | 'teamSpawn' | 'mapKind'>;
type List = 'allies' | 'enemies' | 'rivals';

const FACTIONS: readonly Faction[] = ['brute', 'noble'];
const SPAWNS: readonly TeamSpawnMode[] = ['sides', 'random'];
const modeName = (m: PlayMode): string => (m === 'teams' ? tr('Two sides', 'Kaksi puolta') : tr('Free-for-all', 'Kaikki kaikkia vastaan'));
const levelName = (l: Opponent): string => ({
  practice: tr('Practice', 'Harjoitus'), easy: tr('Easy', 'Helppo'), normal: tr('Normal', 'Tavallinen'), hard: tr('Hard', 'Vaikea'),
})[l];

const botTitle = (list: List, i: number): string => {
  const n = i + 1;
  if (list === 'allies') return tr(`Ally ${n}`, `Liittolainen ${n}`);
  if (list === 'enemies') return tr(`Opponent ${n}`, `Vastustaja ${n}`);
  return tr(`AI ${n}`, `Tekoäly ${n}`);
};
/** Mitä korjaus muutti, kerrottuna pelaajalle. */
export function lineupNote(fix: { sizeChanged: boolean; opponentChanged: boolean }, players: number, mapKind: Settings['mapKind']): string {
  return [
    fix.sizeChanged
      ? (mapKind === 'archipelago' && players <= 4 ? MAP_KIND_TEXTS.sizeChanged : tr('The map size changed to Large because 5–6 players require at least a large map.', 'Kartan koko vaihtui suureksi, koska 5–6 pelaajaa vaatii vähintään suuren kartan.'))
      : '',
    fix.opponentChanged
      ? (mapKind === 'archipelago' ? MAP_KIND_TEXTS.opponentChanged : tr('The practice enemy only fights alone, so it became a Normal AI.', 'Harjoitusvihollinen pelaa vain yksin, joten tilalle tuli tavallinen tekoäly.'))
      : '',
  ].filter(Boolean).join(' ');
}

/** "1 vs. 2" tai "FFA, 4 pelaajaa". */
export function lineupSummary(s: Pick<Settings, 'playMode' | 'allies' | 'enemies' | 'rivals'>): string {
  if (s.playMode === 'ffa') return tr(`${playerCount(s)} players`, `${playerCount(s)} pelaajaa`);
  return `${1 + s.allies.length} vs. ${s.enemies.length}`;
}

/** Nappirivi, jossa yksi on valittuna. key tallentaa kohdistuksen uudelleenpiirron yli. */
function choices<K extends string>(label: string, all: readonly K[], name: (k: K) => string, now: K, pick: (k: K) => void, key: string, cls = ''): HTMLElement {
  return h('div', { class: `ryhma ${cls}`.trim(), role: 'group', 'aria-label': label }, ...all.map((k) => {
    const b = button(name(k), () => { if (k !== now) pick(k); }, { cls: 'valinta' });
    setAttr(b, 'aria-pressed', String(k === now));
    b.dataset.k = `${key}:${k}`;
    return b;
  }));
}

export class LineupEditor {
  /** Pelimuoto, aloituspaikat ja huomautus. */
  readonly options: HTMLElement = h('div', { class: 'kokoonpano' });
  /** Pelaajat ja botit. */
  readonly el: HTMLElement = h('div', { class: 'kokoonpano' });
  private s!: Lineup;

  constructor(s: Lineup, private onchange: (patch: Partial<Settings>) => void) { this.set(s); }

  set(s: Lineup): void {
    this.s = s;
    // Uudelleenpiirto kadottaisi kohdistuksen: se palautetaan samalle napille.
    const boxes = [this.options, this.el];
    const focused = boxes.some((b) => b.contains(document.activeElement)) ? (document.activeElement as HTMLElement).dataset.k : undefined;
    this.options.replaceChildren(...this.renderOptions());
    this.el.replaceChildren(...this.renderPlayers());
    if (focused) {
      const find = `[data-k="${CSS.escape(focused)}"]`;
      const again = this.options.querySelector<HTMLElement>(find) ?? this.el.querySelector<HTMLElement>(find) ?? this.el.querySelector<HTMLElement>('[data-k^="lisaa"]');
      again?.focus();
    }
  }

  private renderOptions(): HTMLElement[] {
    const s = this.s, ffa = s.playMode === 'ffa';
    const mode = choices(tr('Game mode', 'Pelimuoto'), ['teams', 'ffa'] as const, modeName, s.playMode, (playMode) => this.onchange({ playMode }), 'muoto', 'pelimuoto');
    const out = [h('span', { class: 'otsake' }, tr('Game mode', 'Pelimuoto')), mode];
    if (!ffa && playerCount(s) > 2) {
      out.push(h('span', { class: 'otsake' }, tr('Start positions', 'Aloituspaikat')),
        choices(tr('Start positions', 'Aloituspaikat'), SPAWNS, (k) => TEAM_SPAWN_NAMES[k], s.teamSpawn, (teamSpawn) => this.onchange({ teamSpawn }), 'sijoittelu', 'sijoittelu'));
    }
    out.push(h('p', { class: 'selitys' }, tr(
      `Up to ${MAX_BOTS + 1} players. 5–6 players use at least a large map.`,
      `Enintään ${MAX_BOTS + 1} pelaajaa. 5–6 pelaajaa käyttää vähintään suurta karttaa.`,
    )));
    return out;
  }

  private renderPlayers(): HTMLElement[] {
    return [
      h('div', { class: 'kokoonpano-yla' },
        h('span', { class: 'otsake' }, tr('Players', 'Pelaajat')),
        h('span', { class: 'kokoonpano-maara' }, lineupSummary(this.s))),
      ...(this.s.playMode === 'ffa'
        ? [this.side(null, 'rivals', tr('Add AI', 'Lisää tekoäly'))]
        : [
          this.side(tr('Your side', 'Oma puoli'), 'allies', tr('Add ally', 'Lisää liittolainen')),
          this.side(tr('Opponents', 'Vastustajat'), 'enemies', tr('Add opponent', 'Lisää vastustaja')),
        ]),
    ];
  }

  /** Puolen otsikko, sen pelaajat ja lisäysnappi. Oma rivi on oman puolen ja FFA:n alussa. */
  private side(title: string | null, list: List, addLabel: string): HTMLElement {
    const s = this.s, bots = s[list], ffa = list === 'rivals';
    const rows: HTMLElement[] = [];
    // Samat tunnusvärit kuin ottelussa. Kahden pelaajan joukkueottelussa värejä ei näytetä.
    const sides = sideColors([0, ...s.allies.map(() => 0), ...s.enemies.map(() => 1)]), colored = ffa || sides.length > 2;
    const first = list === 'enemies' ? 1 + s.allies.length : 1;
    if (list !== 'enemies') rows.push(this.me(colored));
    bots.forEach((b, i) => rows.push(this.bot(list, i, b, colored ? (PLAYER_COLOR_HEX[ffa ? i + 1 : sides[first + i]!] ?? null) : null)));
    const add = button(`+ ${addLabel}`, () => this.add(list), { cls: 'lisaa-botti' });
    add.dataset.k = `lisaa:${list}`;
    add.disabled = !canAddBot(s);
    if (add.disabled) add.title = tr('At most 6 players.', 'Enintään 6 pelaajaa.');
    return h('div', { class: 'kokoonpano-puoli' },
      ...(title ? [h('h4', {}, title)] : []),
      h('div', { class: 'paikat' }, ...rows),
      add);
  }

  private me(colored: boolean): HTMLElement {
    const swatch = colored ? [h('span', { class: 'varipiste', style: `background:${PLAYER_COLOR_HEX[0]}`, 'aria-hidden': 'true' })] : [];
    return h('div', { class: 'paikka oma botti' }, ...swatch,
      h('div', { class: 'kuka' }, h('strong', {}, tr('You', 'Sinä')), h('small', {}, FACTION_NAMES[this.s.faction])));
  }

  private bot(list: List, i: number, b: Bot, color: string | null): HTMLElement {
    const s = this.s, key = `${list}${i}`;
    // Harjoitusvihollinen näkyy vain, kun se on sallittu (yksi vastustaja klassisella kartalla).
    const levels = OPPONENT_LIST.filter((l) => l !== 'practice' || (list === 'enemies' && practiceAllowed(s)));
    const last = (list === 'enemies' || list === 'rivals') && s[list].length === 1;
    const remove = button('×', () => this.remove(list, i), { cls: 'poista-botti', help: tr('Remove', 'Poista') });
    setAttr(remove, 'aria-label', tr('Remove', 'Poista'));
    remove.dataset.k = `poista:${key}`;
    remove.disabled = last;
    if (last) remove.title = list === 'enemies' ? tr('At least one opponent is needed.', 'Vähintään yksi vastustaja tarvitaan.') : tr('At least one AI is needed.', 'Vähintään yksi tekoäly tarvitaan.');
    const swatch = color ? [h('span', { class: 'varipiste', style: `background:${color}`, 'aria-hidden': 'true' })] : [];
    return h('div', { class: 'paikka botti' }, ...swatch,
      h('div', { class: 'kuka' }, h('strong', {}, botTitle(list, i))),
      choices(tr('AI faction', 'Tekoälyn puoli'), FACTIONS, (f) => FACTION_NAMES[f], b.faction, (faction) => this.edit(list, i, { faction }), `puoli:${key}`, 'botin-puoli'),
      choices(tr('AI difficulty', 'Tekoälyn taso'), levels, levelName, b.level, (level) => this.edit(list, i, { level }), `taso:${key}`, 'botin-taso'),
      remove);
  }

  private edit(list: List, i: number, patch: Partial<Bot>): void {
    this.onchange({ [list]: this.s[list].map((b, k) => (k === i ? { ...b, ...patch } : b)) });
  }
  private remove(list: List, i: number): void {
    this.onchange({ [list]: this.s[list].filter((_, k) => k !== i) });
  }
  /** Uusi botti: liittolainen omalla puolellasi, vastustaja vastakkaisella. Taso kuten edellisellä botilla. */
  private add(list: List): void {
    const s = this.s, bots = s[list], prev = bots.at(-1);
    if (!canAddBot(s)) return;
    const level: Opponent = prev && prev.level !== 'practice' ? prev.level : 'normal';
    const faction = list === 'allies' ? s.faction : prev ? otherFaction(prev.faction) : otherFaction(s.faction);
    this.onchange({ [list]: [...bots, { faction, level }] });
  }
}
