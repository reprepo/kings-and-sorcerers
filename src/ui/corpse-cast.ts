// Manaajan loitsujen tähtäys ja luurankojen tila. Puhdas logiikka, ei DOMia.
import { getLang, tr } from '../i18n';
import { CORPSES, RAISED, SPELLS, SPLASH } from '../sim/data';
import { isReadable, skeletonOf } from '../sim/corpses';
import type { CorpseView, GameView, OwnView, SpellKind, Vec } from '../sim/types';
import { castLines, pickCaster, secondsLeft, type Caster } from './magic';
import { KIND_NAMES } from './names';
import { reservedMana, type Verdict } from './picking';
import type { Step } from './queue';

export const isCorpseSpell = (s: SpellKind): boolean => s === 'raiseDead' || s === 'corpseBlast' || s === 'deadMemory';

/** Kaatuneet, joihin loitsu voi osua pelaajan tiedon mukaan. Se, kantoiko vihollinen jotain, selviää vasta loitsimalla. */
export const suitable = (spell: SpellKind, corpses: readonly CorpseView[]): CorpseView[] =>
  (spell === 'deadMemory' ? corpses.filter((c) => c.team === 1 && isReadable(c.kind)) : corpses.slice());

function nearest(corpses: readonly CorpseView[], at: Vec): CorpseView | null {
  let best: CorpseView | null = null, near: number = CORPSES.reach;
  for (const c of corpses) { const d = Math.hypot(c.x - at.x, c.y - at.y); if (d <= near) { best = c; near = d; } }
  return best;
}

/** Manaajan nostamat luurangot pelaajan tiedon mukaan. */
export const skeletonsBy = (by: number, own: readonly OwnView[]): OwnView[] => own.filter((u) => u.raised?.by === by);

/** Luurankojen määrä ja lyhin jäljellä oleva aika paneeliin. null = valituissa ei ole manaajaa. */
export function skeletonText(units: readonly OwnView[], own: readonly OwnView[], tick: number): string | null {
  const casters = units.filter((u) => u.kind === 'necromancer');
  if (!casters.length) return null;
  const all = casters.flatMap((c) => skeletonsBy(c.id, own)), count = `${tr('Skeletons', 'Luurankoja')} ${all.length}/${RAISED.max * casters.length}`;
  if (!all.length) return count;
  const left = secondsLeft(Math.min(...all.map((u) => u.raised!.until)), tick);
  return `${count}, ${tr(`next crumbles in ${left} s`, `seuraava hajoaa ${left} s kuluttua`)}`;
}

/** Mitä hiiren vieressä lukee: mitä kaatuneesta tulee tai miksi loitsu ei onnistu. full = manaajalla on jo kaikki luurankonsa. */
function corpseLines(spell: SpellKind, c: CorpseView | null, caster: Caster | null, full: boolean): { text: string; bad: boolean }[] {
  const fi = getLang() === 'fi';
  if (full) return [{ text: tr(`This necromancer already has ${RAISED.max} skeletons`, `Manaajalla on jo ${RAISED.max} luurankoa`), bad: true }];
  if (!c) {
    return [{ text: spell === 'deadMemory' ? tr('Point at a fallen enemy messenger, scout or spy', 'Osoita kaatunutta vihollisen viestinviejää, tiedustelijaa tai vakoojaa') : tr('Point at a fallen unit', 'Osoita kaatunutta'), bad: false }];
  }
  const name = KIND_NAMES[c.kind][0], to = KIND_NAMES[skeletonOf(c.kind)][0];
  const what = spell === 'raiseDead' ? (fi ? `Kaatunut ${name}: nousee ${to}` : `Fallen ${name}: rises as a ${to}`)
    : spell === 'corpseBlast' ? (fi ? `Kaatunut ${name}: räjähtää` : `Fallen ${name}: explodes`)
      : fi ? `Kaatunut ${name}: luetaan, mitä se kantoi` : `Fallen ${name}: read what it carried`;
  return [{ text: what, bad: false }, ...castLines(spell, null, caster, c)];
}

/** Voiko manaajan loitsun tehdä tähän. Ilman näkyvää kaatunutta klikkaus ei kelpaa. */
export function judgeCorpse(spell: SpellKind, view: Pick<GameView, 'corpses' | 'own' | 'tick'>, units: readonly OwnView[], mouse: Vec, steps: readonly Step[] = []): Verdict {
  const fits = suitable(spell, view.corpses ?? []), c = nearest(fits, mouse), { mana, range } = SPELLS[spell];
  const hasRoom = (u: OwnView): boolean => spell !== 'raiseDead' || skeletonsBy(u.id, view.own).length < RAISED.max;
  const free = units.filter(hasRoom), pick = (from: readonly OwnView[]): Caster | null => pickCaster(from, c ?? mouse, c ? mana : 0, view.tick, reservedMana(steps), spell);
  const caster = pick(free) ?? pick(units), full = !!caster && !hasRoom(caster.unit), ok = !!c && !full && !!caster?.enough;
  return {
    lines: corpseLines(spell, c, caster, full),
    intent: ok ? { type: 'cast', spell, casterId: caster.unit.id, mana, at: { x: c.x, y: c.y } } : null,
    aim: caster && {
      from: { x: caster.unit.x, y: caster.unit.y }, range, target: c && { x: c.x, y: c.y }, ok, spots: fits.map(({ x, y }) => ({ x, y })),
      ...(spell === 'corpseBlast' ? { splash: SPLASH.radius } : {}),
    },
  };
}
