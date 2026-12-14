// Loitsujen, hallittujen yksiköiden ja valejoukkojen puhdas logiikka. Ei DOMia.
import { getLang, localizedRecord, tr } from '../i18n';
import { FORGE, MANA, SPELLS, TRAINING } from '../sim/data';
import { TPS } from '../sim/types';
import type { Faction, OwnView, SpellKind, ThrallView, UnitKind, Vec } from '../sim/types';
import { isSoldier, KIND_ORDER } from './logic';
import { cap, KIND_NAMES, SPELL_NAMES } from './names';

// ---- Loitsut ----
export const SPELL_ORDER: readonly SpellKind[] = ['mindControl', 'veil', 'cloak', 'fireball'];
export const SPELL_KEYS: Record<SpellKind, string> = { mindControl: 'T', veil: 'Y', cloak: 'U', fireball: 'I' };
const isCheap = (k: UnitKind): boolean => k === 'scout' || k === 'messenger';
export function spellCost(spell: SpellKind, target: UnitKind): { mana: number; seconds: number } {
  const s = SPELLS[spell];
  return isCheap(target) ? { mana: s.cheapMana, seconds: s.cheapSeconds } : { mana: s.mana, seconds: s.seconds };
}
/** Hinta painikkeeseen: halvin ja kallein. */
export const spellPrice = (spell: SpellKind): string => [...new Set([SPELLS[spell].cheapMana, SPELLS[spell].mana])].join('/');
const mc = SPELLS.mindControl;
export const SPELL_HELP: Record<SpellKind, string> = localizedRecord(
  {
    mindControl: `Takes control of an enemy unit. Scout and messenger cost ${mc.cheapMana} mana (${mc.cheapSeconds} s), others ${mc.mana} mana (${mc.seconds} s).`,
    veil: `Hides your unit from enemy scouts and spies. Lasts ${SPELLS.veil.seconds} s.`,
    cloak: `Hides your unit from all enemies. Lasts ${SPELLS.cloak.seconds} s, but attacking reveals it.`,
    fireball: `Launches a fireball anywhere (range ${SPELLS.fireball.range} tiles). The blast damages all ground units and buildings, including allies.`,
  },
  {
    mindControl: `Vihollisen joukko tottelee sinua. Tiedustelija ja viestinviejä ${mc.cheapMana} manaa ja ${mc.cheapSeconds} s, muut ${mc.mana} manaa ja ${mc.seconds} s.`,
    veil: `Vihollisen tiedustelijat ja vakoojat eivät näe omaa joukkoasi. Kestää ${SPELLS.veil.seconds} s.`,
    cloak: `Kukaan vihollinen ei näe omaa joukkoasi. Kestää ${SPELLS.cloak.seconds} s, mutta lyönti paljastaa sen.`,
    fireball: `Ampuu tulipallon mihin tahansa kohtaan (${SPELLS.fireball.range} ruudun päähän). Räjähdys vahingoittaa kaikkia maajoukkoja ja rakennuksia, myös omia.`,
  },
);

/** Joukko hiiren kohdalla, kun loitsulle etsitään kohdetta. */
export interface SpellTarget { id: number; kind: UnitKind; at: Vec; side: 'own' | 'foe'; thrall?: boolean; burrowed?: boolean }
/** Miksi loitsu ei tehoa kohteeseen, tai null, jos se tehoaa. Perustuu vain siihen, mitä pelaaja näkee. */
export function spellFail(spell: SpellKind, t: SpellTarget): string | null {
  if (spell === 'fireball') return null;
  if (spell !== 'mindControl') {
    return t.side === 'foe'
      ? tr('That is an enemy unit. Choose one of yours.', 'Tämä on vihollisen joukko. Valitse oma.')
      : t.burrowed ? tr('Cannot cast on a burrowed unit', 'Maan alla olevaan ei voi loitsia') : null;
  }
  if (t.thrall) return tr('Already under your control', 'Tämä on jo hallinnassasi');
  if (t.side === 'own') return tr('That is your own unit. Choose an enemy unit.', 'Tämä on oma joukkosi. Valitse vihollisen joukko.');
  if (t.burrowed) return tr('Cannot cast on a burrowed unit', 'Maan alla olevaan ei voi loitsia');
  switch (t.kind) {
    case 'commander': return tr('Cannot mind-control the king', 'Kuningasta ei voi ottaa hallintaan');
    case 'minicommander': return tr('Cannot mind-control a commander', 'Komentajaa ei voi ottaa hallintaan');
    case 'decoy': return tr('Cannot mind-control a decoy', 'Valejoukkoa ei voi ottaa hallintaan');
    case 'flyingWagon': return tr('Cannot mind-control flying units', 'Lentävää ei voi ottaa hallintaan');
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
        : tr('Point at your own unit', 'Osoita omaa joukkoa'),
      bad: false,
    }];
  }
  const fail = spellFail(spell, t);
  if (fail) return [{ text: fail, bad: true }];
  const { mana, seconds } = spellCost(spell, t.kind);
  const lines = [{
    text: fi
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
      : `${SPELL_NAMES[spell]}: ${tr('click one of your own units.', 'klikkaa omaa joukkoa.')}`);

// ---- Hallittu yksikkö ----
export const secondsLeft = (until: number, tick: number): number => Math.max(0, Math.ceil((until - tick) / TPS));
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

export const HIDDEN_TEXT: { readonly veil: string; readonly cloak: string } = localizedRecord(
  { veil: 'Invisible to enemy scouts', cloak: 'Invisible to all enemies' },
  { veil: 'Näkymätön vihollisen tiedustelijoilta', cloak: 'Näkymätön kaikilta vihollisilta' },
);
