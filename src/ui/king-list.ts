// Yläpalkin kuningasluvut: montako kuningasta on elossa omalla puolella (sininen) ja vihollisilla (punainen).
// Lukujen päältä aukeaa lista, joka kertoo, kenen kuninkaat ovat. Vihollisista näytetään vain se, minkä pelaaja itse tietää.
import { shownName, tr } from '../i18n';
import { PLAYER_COLOR_HEX, TPS, type GameView, type KingStatus, type PlayerId } from '../sim/types';
import { h, setAttr, setText, show } from './dom';
import { icon } from './icons';
import { FACTION_NAMES } from './names';

export interface KingRow { id: PlayerId; name: string; color: string; faction: string; note: string; down: boolean }
export interface KingSides { own: KingRow[]; foes: KingRow[]; ownAlive: number; foesAlive: number }

/** Milloin vihollisen kuninkaasta on viimeksi saatu tieto. inSight = se näkyy juuri nyt. */
export function seenText(seenAt: number | null, tick: number, inSight: boolean): string {
  if (inSight) return tr('in sight', 'näkyy nyt');
  if (seenAt === null) return tr('not seen yet', 'ei vielä nähty');
  const min = Math.floor(Math.max(0, tick - seenAt) / TPS / 60);
  return min < 1 ? tr('seen a moment ago', 'nähty hetki sitten') : tr(`seen ${min} min ago`, `nähty ${min} min sitten`);
}

/** Kuninkaat puolittain: oma ensin, muut pelaajien järjestyksessä. null, jos näkymä ei kerro kuninkaita. */
export function kingSides(v: GameView): KingSides | null {
  if (!v.kings) return null;
  const players = new Map((v.players ?? []).map((p) => [p.id, p]));
  const visible = new Set(v.enemies.flatMap((e) => (e.kind === 'commander' && e.owner !== undefined ? [e.owner] : [])));
  const allies = new Set((v.allies ?? (v.ally ? [v.ally] : [])).map((p) => p.id)), isMe = (k: KingStatus): boolean => !k.foe && !allies.has(k.player);
  const rows = (foe: boolean): KingRow[] => v.kings!.filter((k) => k.foe === foe).sort((a, b) => Number(isMe(b)) - Number(isMe(a))).map((k) => {
    const p = players.get(k.player);
    // Kaksinpelissä joukoilla ei ole pelaajaväriä: oma puoli on sininen ja vihollinen punainen (kuten king-names.ts).
    const color = v.playerColor === undefined ? (foe ? 1 : 0) : p?.color ?? k.player;
    return {
      id: k.player, name: shownName((p?.name ?? '').trim()) || tr(`Player ${k.player + 1}`, `Pelaaja ${k.player + 1}`), color: PLAYER_COLOR_HEX[color % PLAYER_COLOR_HEX.length]!,
      faction: p ? FACTION_NAMES[p.faction] : '', down: k.down,
      note: k.down ? tr('fallen', 'kaatunut') : foe ? seenText(k.seenAt, v.tick, visible.has(k.player)) : isMe(k) && !v.spectating ? tr('you', 'sinä') : '',
    };
  });
  const own = rows(false), foes = rows(true), alive = (list: KingRow[]): number => list.filter((r) => !r.down).length;
  return { own, foes, ownAlive: alive(own), foesAlive: alive(foes) };
}

/** Luvut ja niistä hiirellä, klikkauksella tai näppäimistökohdistuksella aukeava lista. */
export class KingList {
  readonly el: HTMLElement;
  readonly box: HTMLElement;
  private btn: HTMLButtonElement;
  private own = h('b', { class: 'omat' });
  private foes = h('b', { class: 'viholliset' });
  private hovered = false;
  private focused = false;
  private pinned = false;
  private sides: KingSides | null = null;
  private drawn = '';
  private off = new AbortController();
  /** Tutoriaalissa kuninkaita ei lasketa: vastustajia tulee ja menee vaiheiden mukana. */
  hidden = false;

  constructor() {
    this.btn = h('button', { type: 'button', class: 'kuningasluvut', 'aria-expanded': 'false', onclick: () => { this.pinned = !this.pinned; this.hovered = this.focused = false; this.sync(); } }, icon('crown'), this.own, this.foes);
    this.box = h('div', { class: 'pergamentti kuningaslista', role: 'note', hidden: true });
    this.el = h('div', { class: 'hud-kuninkaat', hidden: true }, this.btn, this.box);
    const o = { signal: this.off.signal };
    const close = (): void => { this.pinned = this.hovered = this.focused = false; this.sync(); };
    this.el.addEventListener('mouseenter', () => { this.hovered = true; this.sync(); }, o);
    this.el.addEventListener('mouseleave', () => { this.hovered = false; this.sync(); }, o);
    this.btn.addEventListener('focus', () => { this.focused = this.btn.matches(':focus-visible'); this.sync(); }, o);
    this.btn.addEventListener('blur', () => { this.focused = false; this.sync(); }, o);
    addEventListener('pointerdown', (e) => { if (this.open && e.target instanceof Node && !this.el.contains(e.target)) close(); }, o);
    addEventListener('keydown', (e) => { if (this.open && e.key === 'Escape') close(); }, o);
  }
  private get open(): boolean { return this.pinned || this.hovered || this.focused; }
  private sync(): void {
    show(this.box, this.open);
    setAttr(this.btn, 'aria-expanded', String(this.open));
    if (this.open) this.draw();
  }
  update(v: GameView): void {
    const s = this.sides = this.hidden ? null : kingSides(v);
    show(this.el, s !== null);
    if (!s) return;
    setText(this.own, String(s.ownAlive));
    setText(this.foes, String(s.foesAlive));
    setAttr(this.btn, 'aria-label', tr(`Kings alive: your side ${s.ownAlive}, enemies ${s.foesAlive} as far as you know`, `Kuninkaita elossa: oma puoli ${s.ownAlive}, viholliset tietojesi mukaan ${s.foesAlive}`));
    if (this.open) this.draw();
  }
  private draw(): void {
    const s = this.sides, key = JSON.stringify([s, tr('en', 'fi')]);
    if (!s || key === this.drawn) return;
    this.drawn = key;
    const side = (cls: string, title: string, rows: KingRow[], foot: string): HTMLElement => h('section', { class: cls }, h('h3', {}, title),
      h('ul', {}, ...rows.map((r) => h('li', { class: r.down ? 'kaatunut' : '' },
        h('span', { class: 'varipiste', style: `background:${r.color}`, 'aria-hidden': 'true' }),
        h('span', {}, h('strong', { title: r.name }, r.name), h('small', {}, [r.faction, r.note].filter(Boolean).join(' · ')))))),
      ...(foot ? [h('p', {}, foot)] : []));
    this.box.replaceChildren(
      side('omat', tr('Your side', 'Oma puoli'), s.own, ''),
      side('viholliset', tr('Enemies', 'Viholliset'), s.foes, tr(`Alive as far as you know: ${s.foesAlive}`, `Tietosi mukaan elossa: ${s.foesAlive}`)));
  }
  destroy(): void { this.off.abort(); }
}
