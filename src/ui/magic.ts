// Loitsujen, hallittujen yksiköiden ja valejoukkojen puhdas logiikka. Ei DOMia.
import { getLang, localizedRecord, tr } from '../i18n';
import { FORGE, HEAL_AMOUNT, MANA, SPELLS, TRAINING } from '../sim/data';
import { canHealPassively } from '../sim/units';
import { TPS } from '../sim/types';
import type { Faction, OwnView, SpellKind, ThrallView, UnitKind, Vec } from '../sim/types';
import { isSoldier, KIND_ORDER } from './logic';
import { cap, helpOnArchipelago, KIND_NAMES, SPELL_NAMES } from './names';

// ---- Loitsut ----
export const SPELL_ORDER: readonly SpellKind[] = ['mindControl', 'cloak', 'heal', 'fireball'];
export { SPELL_KEYS } from './hotkeys';
const isCheap = (k: UnitKind): boolean => k === 'scout' || k === 'messenger';
export function spellCost(spell: SpellKind, target: UnitKind): { mana: number; seconds: number } {
  const s = SPELLS[spell];
  return isCheap(target) ? { mana: s.cheapMana, seconds: s.cheapSeconds } : { mana: s.mana, seconds: s.seconds };
}
/** Hinta painikkeeseen: halvin ja kallein. */
export const spellPrice = (spell: SpellKind): string => [...new Set([SPELLS[spell].cheapMana, SPELLS[spell].mana])].join('/');
const mc = SPELLS.mindControl;
const SPELL_HELP_BASE: Record<SpellKind, string> = localizedRecord(
  {
    mindControl: `Takes control of an enemy unit. Scout and messenger cost ${mc.cheapMana} mana (${mc.cheapSeconds} s), others ${mc.mana} mana (${mc.seconds} s).`,
    cloak: `Makes your unit invisible to all enemies. Lasts ${SPELLS.cloak.seconds} s, but attacking reveals it.`,
    heal: `Instantly restores ${HEAL_AMOUNT} HP to a living unit of yours or your ally (range ${SPELLS.heal.range} tiles). Machines, decoys and burrowed units cannot be healed.`,
    fireball: `Launches a fireball anywhere (range ${SPELLS.fireball.range} tiles). It explodes on the first enemy in its way, and the blast damages all ground units and buildings, including allies. Damage is halved outside the tile it hits.`,
  },
  {
    mindControl: `Vihollisen joukko tottelee sinua. Tiedustelija ja viestinviejä ${mc.cheapMana} manaa ja ${mc.cheapSeconds} s, muut ${mc.mana} manaa ja ${mc.seconds} s.`,
    cloak: `Oma joukkosi on näkymätön kaikille vihollisille. Kestää ${SPELLS.cloak.seconds} s, mutta lyönti paljastaa sen.`,
    heal: `Palauttaa heti ${HEAL_AMOUNT} kestopistettä omalle tai liittolaisen elävälle joukolle (${SPELLS.heal.range} ruudun päähän). Koneita, valejoukkoja ja maan alla olevia ei voi parantaa.`,
    fireball: `Ampuu tulipallon mihin tahansa kohtaan (${SPELLS.fireball.range} ruudun päähän). Se räjähtää ensimmäiseen eteen tulevaan viholliseen, ja räjähdys vahingoittaa kaikkia maajoukkoja ja rakennuksia, myös omia. Osumaruudun ulkopuolella vahinko puolittuu.`,
  },
);
/** Saaristossa tulipallo osuu myös laivoihin. */
export const SPELL_HELP: Record<SpellKind, string> = new Proxy(SPELL_HELP_BASE, {
  get: (t, k, r) => {
    const v = Reflect.get(t, k, r);
    return k === 'fireball' && typeof v === 'string' && helpOnArchipelago()
      ? v.replace('all ground units and buildings', 'all ground units, ships and buildings').replace('kaikkia maajoukkoja ja rakennuksia', 'kaikkia maajoukkoja, laivoja ja rakennuksia')
      : v;
  },
});

/** Joukko hiiren kohdalla, kun loitsulle etsitään kohdetta. side: ally = liittolaisen joukko. */
export interface SpellTarget { id: number; kind: UnitKind; at: Vec; side: 'own' | 'ally' | 'foe'; thrall?: boolean; burrowed?: boolean; hp?: number; maxHp?: number }
/** Miksi loitsu ei tehoa kohteeseen, tai null, jos se tehoaa. Perustuu vain siihen, mitä pelaaja näkee. */
export function spellFail(spell: SpellKind, t: SpellTarget): string | null {
  if (spell === 'fireball') return null;
  if (spell === 'heal') {
    if (t.side === 'foe') return tr('That is an enemy unit. Choose your own or an allied unit.', 'Tämä on vihollisen joukko. Valitse oma tai liittolaisen joukko.');
    if (t.burrowed) return tr('Cannot cast on a burrowed unit', 'Maan alla olevaan ei voi loitsia');
    if (!canHealPassively(t.kind)) return tr('Only living units can be healed', 'Vain eläviä joukkoja voi parantaa');
    if (t.hp !== undefined && t.maxHp !== undefined && t.hp >= t.maxHp) return tr('Already at full health', 'Kestopisteet ovat jo täynnä');
    return null;
  }
  if (spell !== 'mindControl') {
    return t.side !== 'own'
      ? (t.side === 'ally'
        ? tr("That is your ally's unit. Choose one of yours.", 'Tämä on liittolaisen joukko. Valitse oma.')
        : tr('That is an enemy unit. Choose one of yours.', 'Tämä on vihollisen joukko. Valitse oma.'))
      : t.burrowed ? tr('Cannot cast on a burrowed unit', 'Maan alla olevaan ei voi loitsia') : null;
  }
  if (t.thrall) return tr('Already under your control', 'Tämä on jo hallinnassasi');
  if (t.side === 'ally') return tr("That is your ally's unit. Choose an enemy unit.", 'Tämä on liittolaisen joukko. Valitse vihollisen joukko.');
  if (t.side === 'own') return tr('That is your own unit. Choose an enemy unit.', 'Tämä on oma joukkosi. Valitse vihollisen joukko.');
  if (t.burrowed) return tr('Cannot cast on a burrowed unit', 'Maan alla olevaan ei voi loitsia');
  switch (t.kind) {
    case 'commander': return tr('Cannot mind-control the king', 'Kuningasta ei voi ottaa hallintaan');
    case 'minicommander': return tr('Cannot mind-control a commander', 'Komentajaa ei voi ottaa hallintaan');
    case 'flagship': return tr('Cannot mind-control the flagship', 'Lippulaivaa ei voi ottaa hallintaan');
    case 'decoy': return tr('Cannot mind-control a decoy', 'Valejoukkoa ei voi ottaa hallintaan');
    case 'flyingWagon': case 'fighter': case 'bomber': case 'airTransport':
      return tr('Cannot mind-control flying units', 'Lentävää ei voi ottaa hallintaan');
    default: return null;
  }
}

/** Mana nyt. Kaukaisen tieto on vanha, joten siihen lisätään se, mikä on vähintään palautunut. */
export const manaNow = (u: Pick<OwnView, 'mana' | 'live' | 'seenAt'>, tick: number): number =>
  Math.min(MANA.max, (u.mana ?? 0) + (u.live ? 0 : (Math.max(0, tick - u.seenAt) / TPS) * MANA.perSecond));

export interface Caster { unit: OwnView; mana: number; enough: boolean }
/** Loitsun tekijä: lähin, jolla on tarpeeksi manaa. Jos kenelläkään ei ole, se, jolla on eniten. reserved = jonoon jo varattu mana. */
export function pickCaster(units: readonly OwnView[], at: Vec, need: number, tick: number, reserved: ReadonlyMap<number, number> = new Map()): Caster | null {
  const all = units.filter((u) => u.kind === 'sorcerer').map((unit): Caster => {
    const mana = Math.max(0, manaNow(unit, tick) - (reserved.get(unit.id) ?? 0));
    return { unit, mana, enough: mana >= need };
  });
  const d = ({ unit: u }: Caster): number => Math.hypot(u.x - at.x, u.y - at.y);
  return all.sort((a, b) => Number(b.enough) - Number(a.enough) || (a.enough ? d(a) - d(b) : b.mana - a.mana) || a.unit.id - b.unit.id)[0] ?? null;
}

/** Mitä hiiren vieressä lukee kohteen kohdalla. */
export function castLines(spell: SpellKind, t: SpellTarget | null, caster: Caster | null, at?: Vec): { text: string; bad: boolean }[] {
  const fi = getLang() === 'fi';
  const walkCloser = fi ? 'Velho kävelee ensin lähemmäs' : 'Sorcerer will walk closer first';
  if (spell === 'fireball') {
    const mana = SPELLS.fireball.mana;
    const lines = [{ text: `${SPELL_NAMES.fireball}: ${mana} ${fi ? 'manaa' : 'mana'}`, bad: false }];
    if (caster && !caster.enough) lines.push({ text: manaLack(mana, caster.mana), bad: true });
    else if (caster?.unit.live && at && Math.hypot(caster.unit.x - at.x, caster.unit.y - at.y) > SPELLS.fireball.range) lines.push({ text: walkCloser, bad: false });
    return lines;
  }
  if (!t) {
    return [{
      text: spell === 'mindControl'
        ? tr('Point at an enemy unit', 'Osoita vihollisen joukkoa')
        : spell === 'heal'
          ? tr('Point at your own or an allied living unit', 'Osoita omaa tai liittolaisen elävää joukkoa')
          : tr('Point at your own unit', 'Osoita omaa joukkoa'),
      bad: false,
    }];
  }
  const fail = spellFail(spell, t);
  if (fail) return [{ text: fail, bad: true }];
  const { mana, seconds } = spellCost(spell, t.kind);
  const lines = [{
    text: spell === 'heal'
      ? (fi ? `${cap(KIND_NAMES[t.kind][0])}: ${mana} manaa, +${HEAL_AMOUNT} kestopistettä` : `${cap(KIND_NAMES[t.kind][0])}: ${mana} mana, +${HEAL_AMOUNT} HP`)
      : fi
      ? `${cap(KIND_NAMES[t.kind][0])}: ${mana} manaa, kestää ${seconds} s`
      : `${cap(KIND_NAMES[t.kind][0])}: ${mana} mana, lasts ${seconds} s`,
    bad: false,
  }];
  if (caster && !caster.enough) lines.push({ text: manaLack(mana, caster.mana), bad: true });
  else if (caster?.unit.live && Math.hypot(caster.unit.x - t.at.x, caster.unit.y - t.at.y) > SPELLS[spell].range) lines.push({ text: walkCloser, bad: false });
  return lines;
}
export const manaLack = (need: number, have: number): string =>
  getLang() === 'fi'
    ? `Mana ei riitä: tarvitaan ${need}, nyt ${Math.floor(have)}`
    : `Not enough mana: need ${need}, have ${Math.floor(have)}`;
export const castGuide = (spell: SpellKind): string =>
  (spell === 'mindControl'
    ? tr('Click an enemy unit to mind-control.', 'Klikkaa vihollisen joukkoa, jonka otat hallintaan.')
    : spell === 'fireball'
      ? tr('Fireball: click anywhere on the map. Hits friendly units and buildings too.', 'Tulipallo: klikkaa mihin tahansa kartalla. Osuu myös omiin joukkoihin ja rakennuksiin.')
      : spell === 'heal'
        ? `${SPELL_NAMES[spell]}: ${tr('click one of your own or an allied living unit.', 'klikkaa omaa tai liittolaisen elävää joukkoa.')}`
        : `${SPELL_NAMES[spell]}: ${tr('click one of your own units.', 'klikkaa omaa joukkoa.')}`);

// ---- Hallittu yksikkö ----
export const secondsLeft = (until: number, tick: number): number => Math.max(0, Math.ceil((until - tick) / TPS));

/** Näkymättömyyden jäljellä oleva aika: sekunnit ja osuus loitsun koko kestosta 0..1. */
export interface CloakLeft { seconds: number; part: number }
/** Joukkojen lyhin jäljellä oleva näkymättömyys. null, jos kukaan ei ole loitsulla näkymätön (yö piilottaa vakoojan ilman aikaa). */
export function cloakLeft(units: readonly Pick<OwnView, 'hiddenUntil'>[], tick: number): CloakLeft | null {
  let until = Infinity;
  for (const u of units) if (u.hiddenUntil !== undefined && u.hiddenUntil > tick) until = Math.min(until, u.hiddenUntil);
  if (until === Infinity) return null;
  return { seconds: secondsLeft(until, tick), part: Math.min(1, (until - tick) / (TPS * SPELLS.cloak.seconds)) };
}
export const canForge = (u: Pick<OwnView, 'thrall'>): u is OwnView & { thrall: ThrallView & { edit: NonNullable<ThrallView['edit']> } } => !!u.thrall?.edit;
export const FORGE_LABEL: { readonly sketch: string; readonly order: string } = localizedRecord(
  { sketch: 'Forge map', order: 'Forge order' },
  { sketch: 'Väärennä kartta', order: 'Väärennä käsky' },
);
const carriesSketch = (k: UnitKind): boolean => k === 'scout' || k === 'spy';
const near = (u: OwnView, own: readonly OwnView[], ok: (k: UnitKind) => boolean): boolean =>
  own.some((o) => !o.thrall && o.live && ok(o.kind) && Math.hypot(o.x - u.x, o.y - u.y) <= FORGE.radius);

/** Väärentämisen manahinta. */
export const forgeCost = (what: 'sketch' | 'order'): number => (what === 'order' ? FORGE.letterMana : FORGE.sketchMana);
/** Kantamalla olevan sorcererin suurin mana, tai null jos yhtään ei ole näkyvissä. */
export function forgeCasterMana(u: Vec, own: readonly OwnView[], tick: number): number | null {
  const all = own.filter((o) => o.kind === 'sorcerer' && !o.thrall && o.live && Math.hypot(o.x - u.x, o.y - u.y) <= FORGE.radius).map((o) => manaNow(o, tick));
  return all.length ? Math.max(...all) : null;
}

/** Mitä hallitulla voi tehdä juuri nyt: kenen luo se pitää viedä, jos väärentäminen ei vielä onnistu. */
export function thrallHelp(u: OwnView, own: readonly OwnView[]): string {
  const fi = getLang() === 'fi';
  const who = cap(KIND_NAMES[u.kind][0]), edit = u.thrall?.edit;
  if (edit) {
    if (fi) {
      return edit.what === 'order'
        ? `Velho voi muuttaa käskyn, jota viestinviejä vie (${FORGE.letterMana} manaa).`
        : `Velho voi muuttaa karttaa, jonka ${KIND_NAMES[u.kind][0]} vie kotiin (${FORGE.sketchMana} manaa).`;
    }
    return edit.what === 'order'
      ? `Sorcerer can alter the order this messenger is carrying (${FORGE.letterMana} mana).`
      : `Sorcerer can alter the map this ${KIND_NAMES[u.kind][0]} is bringing home (${FORGE.sketchMana} mana).`;
  }
  if (carriesSketch(u.kind)) {
    if (fi) {
      return near(u, own, (k) => k === 'sorcerer') ? 'Tätä karttaa ei voi muuttaa juuri nyt.'
        : `Vie ${KIND_NAMES[u.kind][0]} velhon lähelle (enintään ${FORGE.radius} ruutua), niin voit väärentää sen kartan manalla.`;
    }
    return near(u, own, (k) => k === 'sorcerer') ? 'This map cannot be altered right now.'
      : `Bring the ${KIND_NAMES[u.kind][0]} near a sorcerer (within ${FORGE.radius} tiles) to forge its map using mana.`;
  }
  if (u.kind === 'messenger') {
    if (fi) {
      return near(u, own, (k) => k === 'sorcerer') ? 'Viestinviejä on jo palaamassa, joten käskyä ei voi enää muuttaa.'
        : `Vie viestinviejä velhon lähelle (enintään ${FORGE.radius} ruutua), niin voit väärentää sen käskyn manalla.`;
    }
    return near(u, own, (k) => k === 'sorcerer') ? 'The messenger is already returning, so the order can no longer be altered.'
      : `Bring the messenger near a sorcerer (within ${FORGE.radius} tiles) to forge its order using mana.`;
  }
  return fi ? `${who} tottelee sinua, kunnes hallinta päättyy.` : `${who} obeys you until mind control ends.`;
}

/** Mikä keskeyttää muokkaamisen: aika loppui, yksikkö ei ole enää hallinnassa (loitsija tai yksikkö kuoli) tai velho jäi kauas. was = hallinta viimeksi nähtynä. */
export type CloseCause = 'time' | 'gone' | 'far';
export function closeCause(was: ThrallView, now: Pick<OwnView, 'thrall'> | undefined, tick: number): CloseCause | null {
  if (!now?.thrall) return was.until <= tick + 1 ? 'time' : 'gone';
  return now.thrall.edit ? null : 'far';
}
/** Mitä pelaajalle kerrotaan, kun muokkaus keskeytyi kesken muutosten. Väärennös meni läpi vain, jos yksikkö elää, joten 'gone' on silloin loitsijan kuolema. */
export function interruptText(cause: CloseCause, kind: UnitKind, fate: 'ok' | 'late' | { bad: string }): string {
  const why = cause === 'time' ? tr('Time ran out.', 'Aika loppui.') : cause === 'far' ? tr('The sorcerer fell too far behind.', 'Velho jäi liian kauas.') : tr('The sorcerer died.', 'Velho kuoli.');
  if (fate === 'ok') {
    const release = kind === 'messenger' ? tr('Press Release so the messenger delivers it.', 'Paina Vapauta, niin viestinviejä vie sen perille.') : tr('Press Release so the map gets carried home.', 'Paina Vapauta, niin kartta lähtee kotiin.');
    return `${why} ${tr('The forgery went through as it was.', 'Väärennös meni läpi sellaisenaan.')}${cause === 'far' ? ` ${release}` : ''}`;
  }
  const lost = tr('The forgery did not go through', 'Väärennös ei mennyt läpi');
  if (fate !== 'late') return `${why} ${lost}: ${fate.bad}.`;
  const name = cap(KIND_NAMES[kind][0]);
  return cause === 'gone' ? `${tr(`${name} is no longer under your control.`, `${name} ei ole enää hallinnassasi.`)} ${lost}.` : `${why} ${lost}.`;
}

/** Miksi muokkaustila sulkeutuu, tai null, jos se saa jatkua. was = hallinta viimeksi nähtynä. */
export function closeReason(kind: UnitKind, was: ThrallView, now: OwnView | undefined, tick: number): string | null {
  const fi = getLang() === 'fi';
  const name = cap(KIND_NAMES[kind][0]);
  if (!now?.thrall) {
    return was.until <= tick + 1
      ? (fi ? 'Hallinta päättyi. Muutoksia ei tehty.' : 'Mind control ended. No changes were made.')
      : (fi ? `${name} ei ole enää hallinnassasi. Muutoksia ei tehty.` : `${name} is no longer under your control. No changes were made.`);
  }
  return now.thrall.edit ? null : (fi ? 'Velho ei ole enää tarpeeksi lähellä. Muutoksia ei tehty.' : 'Sorcerer is no longer close enough. No changes were made.');
}

// ---- Valejoukot ----
/** Taistelujoukot, joilta oma valejoukko voi näyttää. */
export const decoyLooks = (faction: Faction): UnitKind[] =>
  KIND_ORDER.filter((k) => isSoldier(k) && [undefined, faction].includes(TRAINING[k as keyof typeof TRAINING].faction));
/** Nykyinen ulkoasu: yhteinen kaikille tai null, jos se vaihtelee. */
export function commonLooks(units: readonly OwnView[]): UnitKind | null {
  const all = new Set(units.filter((u) => u.kind === 'decoy').map((u) => u.looks));
  return all.size === 1 ? [...all][0]! : null;
}

export const HIDDEN_TEXT: { readonly cloak: string } = localizedRecord(
  { cloak: 'Invisible to all enemies' },
  { cloak: 'Näkymätön kaikilta vihollisilta' },
);
