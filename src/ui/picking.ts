// Loitsun ja korjaamisen kohteen valinta: mitä klikkaus tekisi ja mitä hiiren vieressä lukee. Puhdas logiikka, ei DOMia.
import { getLang, grouped, tr } from '../i18n';
import { FIREBALL, SPELLS, WEATHER, isPointSpell, spellInfo } from '../sim/data';
import { MAP_SIZE, T, type BuildingView, type Faction, type OwnView, type Resources, type SpellKind, type UnitKind, type Vec } from '../sim/types';
import { bridgeShape, isAreaSpell } from '../sim/weather';
import { HELPER_RATE } from '../sim/buildings';
import { dismantleSeconds, dismantleWood } from '../sim/dismantle';
import { footprintCenter, isDamaged, machineRepairCost, repairCost, shortage } from './economy';
import { clampToMap, razeableBuilding, type StepIntent } from './logic';
import { castLines, pickCaster, spellCost, spellFail, type SpellTarget } from './magic';
import { buildingInline, KIND_NAMES } from './names';
import type { Step } from './queue';

export type PickMode = { type: 'cast'; spell: SpellKind } | { type: 'repair' } | { type: 'dismantle' };
export interface Verdict {
  lines: { text: string; bad: boolean }[];
  intent: StepIntent | null; // null = klikkaus ei kelpaa
  aim: { from: Vec; range: number; target: Vec | null; ok: boolean; splash?: number; spots?: Vec[]; area?: number; tiles?: { x: number; y: number; ice: boolean }[] } | null;
}

/** Jonoon kerättyjen loitsujen mana sorcererin mukaan. */
export function reservedMana(steps: readonly Step[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const { intent: i } of steps) if (i.type === 'cast') out.set(i.casterId, (out.get(i.casterId) ?? 0) + i.mana);
  return out;
}

/** under = joukot hiiren kohdalla lähin ensin. Tungoksessa loitsu osuu lähimpään, johon se tehoaa. */
export function judgeCast(spell: SpellKind, under: readonly SpellTarget[], units: readonly OwnView[], tick: number, mouse: Vec, steps: readonly Step[] = [], mapSize = MAP_SIZE, known?: (x: number, y: number) => number): Verdict {
  if (isPointSpell(spell)) {
    const at = clampToMap(mouse, mapSize), mana = SPELLS[spell].mana;
    const caster = pickCaster(units, at, mana, tick, reservedMana(steps), spell);
    const from = caster && { x: caster.unit.x, y: caster.unit.y };
    // Jääsillan ruudut ja suunta pelaajan tunteman kartan mukaan. Tuntematon ruutu voi olla vettä, joten se ei estä.
    const tiles = spell === 'iceBridge' && from ? bridgeShape(mapSize, from, at).map((t) => {
      const x = t % mapSize, y = Math.floor(t / mapSize), c = known?.(x, y) ?? T.WATER;
      return { x, y, ice: c === T.WATER || c === T.UNKNOWN };
    }) : undefined;
    const dry = tiles !== undefined && !tiles.some((t) => t.ice);
    const ok = !!caster?.enough && !dry;
    return {
      lines: dry ? [{ text: tr('An ice bridge needs open water', 'Jääsilta tarvitsee avovettä'), bad: true }] : castLines(spell, null, caster, at),
      intent: ok ? { type: 'cast', spell, casterId: caster.unit.id, mana, at } : null,
      aim: from && {
        from, range: SPELLS[spell].range, target: at, ok, ...(spell === 'fireball' ? { splash: FIREBALL.splash } : {}),
        ...(tiles ? { tiles } : isAreaSpell(spell) && spell !== 'iceBridge' ? { area: WEATHER.radius[spell] } : {}),
      },
    };
  }
  const t = under.find((x) => !spellFail(spell, x, units)) ?? under[0] ?? null;
  const { mana } = spellCost(spell, t?.kind ?? 'swordsman'), fail = t && spellFail(spell, t, units);
  const caster = pickCaster(units, t?.at ?? mouse, t && !fail ? mana : 0, tick, reservedMana(steps), spell, t && !fail ? t.kind : undefined);
  const ok = !!t && !fail && !!caster?.enough;
  return {
    lines: castLines(spell, t, caster, undefined, units),
    intent: ok ? { type: 'cast', spell, targetId: t.id, casterId: caster.unit.id, mana, at: { ...t.at } } : null,
    aim: caster && { from: { x: caster.unit.x, y: caster.unit.y }, range: spellInfo(caster.unit.kind, spell).range, target: t && { ...t.at }, ok },
  };
}

export const costText = (c: { gold: number; wood: number }): string => {
  const fi = getLang() === 'fi';
  return [
    c.gold ? `${grouped(c.gold)} ${fi ? 'kultaa' : 'gold'}` : '',
    c.wood ? `${grouped(c.wood)} ${fi ? 'puuta' : 'wood'}` : '',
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

/** Purettavan oman rakennuksen valinta. workers = valittujen työläisten määrä, josta arvioidaan kesto. all = omat rakennukset. */
export function judgeDismantle(target: BuildingView | null, all: readonly BuildingView[], workers: number): Verdict {
  const say = (text: string, bad: boolean): Verdict => ({ lines: [{ text, bad }], intent: null, aim: null });
  if (!target) return say(tr('Click your own finished building to dismantle it. Only the wood is returned.', 'Klikkaa omaa valmista rakennusta, niin se puretaan. Vain puut palautetaan.'), false);
  if (target.progress < 1) return say(tr('Building is under construction. Select it and cancel the construction instead.', 'Rakennus on kesken. Valitse se ja peru rakentaminen.'), true);
  if (!razeableBuilding(target, all)) return say(tr('You cannot dismantle your last main building', 'Viimeistä päärakennusta ei voi purkaa'), true);
  const wood = dismantleWood(target.kind), seconds = Math.ceil(dismantleSeconds(target.kind) / (1 + (Math.max(1, workers) - 1) * HELPER_RATE));
  const line = getLang() === 'fi'
    ? `Pura ${buildingInline(target.kind)}: +${wood} puuta, noin ${seconds} s`
    : `Dismantle ${buildingInline(target.kind)}: +${wood} wood, about ${seconds} s`;
  return { lines: [{ text: line, bad: false }], intent: { type: 'dismantle', buildingId: target.id, at: footprintCenter(target) }, aim: null };
}
