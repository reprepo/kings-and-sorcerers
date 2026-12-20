// Tutoriaalin vaiheen vaatimukset: mitä rakennuksia vaihe tarvitsee nyt. Niitä pelaaja ei voi tuhota itse (raze.ts), ja jos sellainen
// puuttuu, siihen annetaan varat. Muita omia rakennuksia saa tuhota, jotta esimerkiksi muurin taakse jäänyt joukko pääsee pois.
import { BUILDINGS, TOWER_UPGRADES, TRAINING, isMain, isTowerUpgrade, satisfiesBuilding } from './data';
import type { BuildingKind, CommandSpec, ProductKind, UnitKind } from './types';
import { isTrainable } from './units';
import type { Building, World } from './world';

/** Vaiheen vaatimus: pelaajalla pitää olla (tai hänen pitää voida tehdä) n kappaletta. */
export interface StepNeed { kind: BuildingKind | ProductKind; n: number }

const isBuildingKind = (kind: StepNeed['kind']): kind is BuildingKind => kind in BUILDINGS;
const mine = (w: World): Building[] => w.buildings.filter((b) => b.owner === 0 && b.hp > 0);

/** Rakennukset, jotka puuttuvan joukon tai rakennuksen tekeminen vaatii. Joukon voi kouluttaa ensimmäisessä listatussa. */
function requiredFor(kind: StepNeed['kind']): readonly BuildingKind[] {
  if (isTowerUpgrade(kind)) return ['archerTower', ...TOWER_UPGRADES[kind].requires];
  if (isBuildingKind(kind)) return BUILDINGS[kind].requires ?? [];
  const maker = (Object.keys(BUILDINGS) as BuildingKind[]).find((b) => BUILDINGS[b].makes.includes(kind));
  return [...(maker ? [maker] : []), ...(isTrainable(kind) ? TRAINING[kind].requires ?? [] : [])];
}

/** Vaatimukset ja niiden puuttuvien osien omat edellytykset: kuolleen kentaurin tilalle tarvitaan talli ja puuttuvaan talliin sepän paja. */
export function withPrerequisites(w: World, needs: readonly StepNeed[]): StepNeed[] {
  const houses = mine(w), out = new Map<StepNeed['kind'], number>(), todo = [...needs];
  const units = (kind: StepNeed['kind']): number => w.units.filter((u) => u.owner === 0 && !u.dead && !u.thrall && u.kind === (kind as UnitKind)).length;
  for (let need = todo.shift(); need; need = todo.shift()) {
    const { kind, n } = need, seen = out.get(kind);
    if (seen !== undefined && seen >= n) continue;
    out.set(kind, n);
    const have = isBuildingKind(kind) ? houses.filter((b) => satisfiesBuilding(b.kind, kind)).length : units(kind);
    if (have < n) todo.push(...requiredFor(kind).map((k) => ({ kind: k, n: 1 })));
  }
  return [...out].map(([kind, n]) => ({ kind, n }));
}

/** Pelaajan rakennukset, joita vaihe tarvitsee: ilman tätä niitä olisi liian vähän. Valmista ei korvaa keskeneräinen. */
export function keptBuildings(w: World, needs: readonly StepNeed[]): Set<number> {
  const houses = mine(w), kept = new Set<number>();
  for (const { kind, n } of withPrerequisites(w, needs)) {
    if (!isBuildingKind(kind)) continue;
    const fits = houses.filter((b) => satisfiesBuilding(b.kind, kind));
    for (const b of fits) if (fits.filter((o) => o !== b && (o.done || !b.done)).length < n) kept.add(b.id);
  }
  return kept;
}

/** Puuttuvien rakennusten yhteishinta. Päärakennuksen korotukset eivät kuulu tähän. */
export function missingCost(w: World, needs: readonly StepNeed[], wanted: (kind: BuildingKind) => boolean): { gold: number; wood: number } {
  const houses = mine(w), sum = { gold: 0, wood: 0 };
  for (const { kind, n } of withPrerequisites(w, needs)) {
    if (!isBuildingKind(kind) || isMain(kind) || !wanted(kind)) continue;
    const lack = Math.max(0, n - houses.filter((b) => b.kind === kind).length), { cost } = BUILDINGS[kind];
    sum.gold += cost.gold * lack;
    sum.wood += cost.wood * lack;
  }
  return sum;
}

/** Yrittääkö käsky tuhota oman joukon. Tutoriaalissa saa tuhota vain omia rakennuksia. */
export const razesUnit = (w: World, spec: CommandSpec): boolean =>
  [spec, ...(spec.then ?? [])].some((s) => s.own === true && s.targetId !== undefined && w.byId.has(s.targetId));
