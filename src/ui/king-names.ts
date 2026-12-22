// Pelaajien nimet kuninkaiden päällä. Oman kuninkaan päällä nimeä ei ole, paitsi katsojalle, joka seuraa toista pelaajaa.
// Vihollisen nimi näkyy vain, kun sen kuningas näkyy. Kuljetuksen kyydissä olevan kuninkaan nimen näkevät vain liittolaiset:
// vihollisen näkymässä ei kerrota, kuka kyydissä on.
import { PLAYER_COLOR_HEX, type Faction, type GameView, type PlayerId, type UnitKind, type Vec } from '../sim/types';
import { shownName } from '../i18n';
import { h } from './dom';

export interface KingLabel {
  id: number;      // yksikön id: kuningas tai kuljetus
  name: string;
  color: string;
  at: Vec;         // kohta ruutuina askelten välissä
  kind: UnitKind;
  faction: Faction;
  low: boolean;    // lentävä yksikkö on maan tasalla
}

const lerp = (u: { x: number; y: number; px: number; py: number }, a: number): Vec => ({ x: u.px + (u.x - u.px) * a, y: u.py + (u.y - u.py) * a });

/** Nimilaput näkymästä. a = kohta askelten välissä (0..1). */
export function kingLabels(v: GameView, a: number): KingLabel[] {
  const players = new Map((v.players ?? []).map((p) => [p.id, p]));
  const allies = new Map((v.allies ?? (v.ally ? [v.ally] : [])).map((p) => [p.id, p]));
  const who = (owner: PlayerId | undefined, foe: boolean): { name: string; color: string } | null => {
    if (owner === undefined) return null;
    const p = players.get(owner), name = shownName((p?.name ?? allies.get(owner)?.name ?? '').trim());
    if (!name) return null;
    // Kaksinpelissä joukoilla ei ole pelaajaväriä: oma puoli piirretään sinisenä ja vihollinen punaisena paikasta riippumatta.
    const color = v.playerColor === undefined ? (foe ? 1 : 0) : p?.color ?? allies.get(owner)?.color ?? owner;
    return { name, color: PLAYER_COLOR_HEX[color % PLAYER_COLOR_HEX.length]! };
  };
  const out: KingLabel[] = [];
  const add = (u: { id: number; kind: UnitKind; x: number; y: number; px: number; py: number; landed?: true }, owner: PlayerId | undefined, faction: Faction, foe = false): void => {
    const p = who(owner, foe);
    if (p) out.push({ id: u.id, ...p, at: lerp(u, a), kind: u.kind, faction, low: !!u.landed });
  };
  // Katsoja, joka seuraa toista pelaajaa, näkee tämän näkymän omina joukkoina.
  if (v.spectateMode === 'follow' && v.spectateTarget !== null && v.spectateTarget !== undefined) {
    const king = v.own.find((u) => u.kind === 'commander'), carrier = king?.aboard ? v.own.find((u) => u.id === king.aboard) : king;
    if (carrier) add(carrier, v.spectateTarget, v.faction);
  }
  for (const u of v.allyUnits) if (u.kind === 'commander' || u.king) add(u, u.owner, u.faction);
  for (const e of v.enemies) if (e.kind === 'commander') add(e, e.owner, e.faction ?? v.enemyFaction, true);
  return out;
}

export interface KingNameHost {
  toScreen(tile: Vec): Vec;
  /** Hahmon yläreuna ruudulla: nimi asettuu sen yläpuolelle. */
  headAt(kind: UnitKind, faction: Faction, p: Vec, low: boolean): Vec;
}

/** Nimilaput kartan päällä. Laput luodaan kerran ja siirretään joka kuvassa. */
export class KingNames {
  readonly el = h('div', { class: 'kuninkaiden-nimet', 'aria-hidden': 'true' });
  private nodes = new Map<number, { el: HTMLElement; key: string }>();
  constructor(private host: KingNameHost) {}

  frame(v: GameView, a: number, on: boolean): void {
    const labels = on ? kingLabels(v, a) : [];
    const alive = new Set<number>();
    for (const l of labels) {
      alive.add(l.id);
      let n = this.nodes.get(l.id);
      const key = `${l.name}|${l.color}`;
      if (!n) { n = { el: h('div', { class: 'kuninkaan-nimi' }), key: '' }; this.el.append(n.el); this.nodes.set(l.id, n); }
      if (n.key !== key) {
        n.key = key;
        n.el.textContent = l.name; // pelaajan kirjoittama nimi menee sivulle vain tekstinä
        n.el.style.setProperty('--nimi', l.color);
      }
      const p = this.host.headAt(l.kind, l.faction, this.host.toScreen(l.at), l.low);
      n.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
    }
    for (const [id, n] of this.nodes) if (!alive.has(id)) { n.el.remove(); this.nodes.delete(id); }
  }
  destroy(): void { this.el.remove(); this.nodes.clear(); }
}
