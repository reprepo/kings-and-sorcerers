// Loitsun ja korjaamisen kohteen valinta: mitä klikkaus tekisi ja mitä hiiren vieressä lukee. Puhdas logiikka, ei DOMia.
import { getLang, tr } from '../i18n';
import { FIREBALL, SPELLS } from '../sim/data';
import { MAP_SIZE, type BuildingView, type Faction, type OwnView, type Resources, type SpellKind, type UnitKind, type Vec } from '../sim/types';
import { footprintCenter, isDamaged, machineRepairCost, repairCost, shortage } from './economy';
import { clampToMap, type StepIntent } from './logic';
import { castLines, pickCaster, spellCost, spellFail, type SpellTarget } from './magic';
import { buildingInline, KIND_NAMES } from './names';
import type { Step } from './queue';

export type PickMode = { type: 'cast'; spell: SpellKind } | { type: 'repair' };
export interface Verdict {
  lines: { text: string; bad: boolean }[];
  intent: StepIntent | null; // null = klikkaus ei kelpaa
  aim: { from: Vec; range: number; target: Vec | null; ok: boolean; splash?: number } | null;
}

/** Jonoon kerättyjen loitsujen mana sorcererin mukaan. */
export function reservedMana(steps: readonly Step[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const { intent: i } of steps) if (i.type === 'cast') out.set(i.casterId, (out.get(i.casterId) ?? 0) + i.mana);
  return out;
}

/** under = joukot hiiren kohdalla lähin ensin. Tungoksessa loitsu osuu lähimpään, johon se tehoaa. */
export function judgeCast(spell: SpellKind, under: readonly SpellTarget[], units: readonly OwnView[], tick: number, mouse: Vec, steps: readonly Step[] = [], mapSize = MAP_SIZE): Verdict {
  if (spell === 'fireball') {
    const at = clampToMap(mouse, mapSize), mana = SPELLS.fireball.mana;
    const caster = pickCaster(units, at, mana, tick, reservedMana(steps));
    const ok = !!caster?.enough;
    return {
      lines: castLines(spell, null, caster, at),
      intent: ok ? { type: 'cast', spell, casterId: caster.unit.id, mana, at } : null,
      aim: caster && { from: { x: caster.unit.x, y: caster.unit.y }, range: SPELLS.fireball.range, target: at, ok, splash: FIREBALL.splash },
    };
  }
  const t = under.find((x) => !spellFail(spell, x)) ?? under[0] ?? null;
  const { mana } = spellCost(spell, t?.kind ?? 'swordsman'), fail = t && spellFail(spell, t);
  const caster = pickCaster(units, t?.at ?? mouse, t && !fail ? mana : 0, tick, reservedMana(steps));
  const ok = !!t && !fail && !!caster?.enough;
  return {
    lines: castLines(spell, t, caster),
    intent: ok ? { type: 'cast', spell, targetId: t.id, casterId: caster.unit.id, mana, at: { ...t.at } } : null,
    aim: caster && { from: { x: caster.unit.x, y: caster.unit.y }, range: SPELLS[spell].range, target: t && { ...t.at }, ok },
  };
}

export const costText = (c: { gold: number; wood: number }): string => {
  const fi = getLang() === 'fi';
  return [
    c.gold ? `${c.gold} ${fi ? 'kultaa' : 'gold'}` : '',
    c.wood ? `${c.wood} ${fi ? 'puuta' : 'wood'}` : '',
  ].filter(Boolean).join(fi ? ' ja ' : ' and ') || (fi ? 'ei maksa mitään' : 'free');
};

export interface RepairMachineTarget {
  id: number;
  kind: UnitKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  burrowed: boolean;
  faction: Faction;
  ally?: boolean;
}

/** Varojen puute vain kerrotaan: peli päättää, veloitetaanko korjaus vähitellen. */
export function judgeRepair(target: BuildingView | RepairMachineTarget | null, r: Resources): Verdict {
  const say = (text: string, bad: boolean): Verdict => ({ lines: [{ text, bad }], intent: null, aim: null });
  if (!target) return say(tr('Click a damaged building or machine, or drag a circle for area repair', 'Klikkaa vaurioitunutta rakennusta tai konetta tai vedä ympyrä aluekorjaukselle'), false);
  if ('progress' in target) {
    if (target.progress < 1) return say(tr('Building is under construction. Press Help build.', 'Rakennus on kesken. Paina Auta rakentamaan.'), true);
    if (!isDamaged(target)) return say(tr('This building is undamaged', 'Tämä rakennus on ehjä'), true);
    const cost = repairCost(target), lack = shortage(r, cost);
    const line = getLang() === 'fi'
      ? `Korjaa ${buildingInline(target.kind)}: noin ${costText(cost)}`
      : `Repair ${buildingInline(target.kind)}: about ${costText(cost)}`;
    return {
      lines: [{ text: line, bad: false }, ...(lack ? [{ text: lack.text, bad: true }] : [])],
      intent: { type: 'repair', buildingId: target.id, at: footprintCenter(target) }, aim: null,
    };
  }
  if (target.burrowed) return say(tr('Cannot repair a burrowed M.O.L.E', 'Maan alla olevaa M.O.L.E:a ei voi korjata'), true);
  if (target.hp >= target.maxHp) return say(tr('This machine is undamaged', 'Tämä kone on ehjä'), true);
  const cost = machineRepairCost(target, target.faction), lack = shortage(r, cost);
  const name = KIND_NAMES[target.kind][0];
  const line = getLang() === 'fi'
    ? `Korjaa ${target.ally ? 'liittolaisen ' : ''}${name}: noin ${costText(cost)}`
    : `Repair ${target.ally ? "ally's " : ''}${name}: about ${costText(cost)}`;
  return {
    lines: [{ text: line, bad: false }, ...(lack ? [{ text: lack.text, bad: true }] : [])],
    intent: { type: 'repair', targetId: target.id, at: { x: target.x, y: target.y } }, aim: null,
  };
}
