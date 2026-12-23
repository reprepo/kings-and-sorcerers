// Monen samanlaisen rakennuksen valinta ja se, mille niistä kukin käsky menee. Puhdasta logiikkaa, ei DOMia.
import { tr } from '../i18n';
import { BUILDINGS, TRAINING, isMain, isMainUpgrade, isResearch, isUpgrade } from '../sim/data';
import type { BuildingKind, BuildingView, ProductKind, RallyPoint, UnitKind } from '../sim/types';
import { isQuotaMode, queuedOf, type Shortage } from './economy';

/** Saman perheen rakennukset voi valita yhdessä: sama laji, ja päärakennus, linnoitus ja linna keskenään. */
export const buildingFamily = (kind: BuildingKind): BuildingKind => (isMain(kind) ? 'main' : kind);
export const isAlike = (a: BuildingKind, b: BuildingKind): boolean => buildingFamily(a) === buildingFamily(b);

type Known = readonly Pick<BuildingView, 'id' | 'kind'>[];

/** Valittujen tai ryhmän rakennuksista ne, jotka ovat yhä pystyssä ja samaa perhettä. Järjestys säilyy.
 *  Kun osa torneista on ehtinyt päivittyä toiseksi lajiksi, jäljelle jää suurin joukko (tasatilanteessa ensimmäisenä valittu). */
export function keepAlike(ids: readonly number[], buildings: Known): number[] {
  const found = [...new Set(ids)].flatMap((id) => buildings.find((b) => b.id === id) ?? []);
  const sizes = new Map<BuildingKind, number>();
  for (const b of found) sizes.set(buildingFamily(b.kind), (sizes.get(buildingFamily(b.kind)) ?? 0) + 1);
  let best: BuildingKind | null = null;
  for (const [family, n] of sizes) if (best === null || n > sizes.get(best)!) best = family;
  return found.filter((b) => buildingFamily(b.kind) === best).map((b) => b.id);
}

/** Shift + klikkaus rakennukseen: lisää valintaan tai poistaa siitä. Erilainen rakennus korvaa valinnan. */
export function toggleBuilding(chosen: readonly number[], hit: Pick<BuildingView, 'id' | 'kind'>, buildings: Known): number[] {
  if (chosen.includes(hit.id)) return chosen.filter((id) => id !== hit.id);
  return addBuildings(chosen, [hit.id], buildings);
}

/** Lisää rakennukset aiempien perään. Jos ne ovat eri lajia kuin aiemmat, uudet korvaavat ne. */
export function addBuildings(prev: readonly number[], ids: readonly number[], buildings: Known): number[] {
  const old = buildings.find((b) => prev.includes(b.id)), fresh = buildings.find((b) => ids.includes(b.id));
  return old && fresh && isAlike(old.kind, fresh.kind) ? [...new Set([...prev, ...ids])] : [...new Set(ids)];
}

/** Valituista ne, jotka tekevät tätä tuotetta. Työmaan jonoon saa lisätä vain joukkoja. */
export const makersOf = (list: readonly BuildingView[], kind: ProductKind): BuildingView[] =>
  list.filter((b) => BUILDINGS[b.kind].makes.includes(kind) && (b.progress >= 1 || kind in TRAINING));

/** Tehdään yhdessä rakennuksessa kerrallaan: kehitykset koskevat koko armeijaa, ja päärakennuksen päivitys on kallis. */
export const oneAtATime = (kind: ProductKind): boolean => isUpgrade(kind) || isResearch(kind) || isMainUpgrade(kind);

/** Voiko tuotteen lisätä jonoon: varojen puute ei estä, muu syy estää. */
const open = (p: Shortage | null): boolean => p === null || p.lacks.length > 0;

/** Mille rakennuksille yksi koulutuskäsky menee: kaikille, jotka voivat ottaa sen. Yksi kerrallaan tehtävä menee lyhimpään jonoon. */
export function trainTargets(makers: readonly BuildingView[], kind: ProductKind, problem: (b: BuildingView) => Shortage | null): BuildingView[] {
  const able = makers.filter((b) => open(problem(b)));
  if (!oneAtATime(kind)) return able;
  return able.sort((a, b) => a.queue.length - b.queue.length).slice(0, 1);
}

/** Monen valinnan otsikko. Sepät, sahat ja viisaiden tornit tekevät vain kehityksiä, jotka menevät yhteen rakennukseen (trainTargets). */
export const queuesTitle = (total: number, kinds: readonly ProductKind[]): string => (kinds.length > 0 && kinds.every((k) => isUpgrade(k) || isResearch(k))
  ? tr(`In queues: ${total}. One building gets the order.`, `Jonoissa ${total}. Käsky menee yhdelle.`)
  : tr(`In queues: ${total}. Each building gets the order.`, `Jonoissa ${total}. Käsky menee jokaiselle.`));

/** Mistä rakennuksista peruminen ottaa pois: kaikista, joissa lajia on jonossa, tai yhdestä, jos se tehdään yksi kerrallaan. */
export function cancelTargets(makers: readonly BuildingView[], kind: ProductKind): BuildingView[] {
  const busy = makers.filter((b) => queuedOf(b, kind) > 0);
  if (!oneAtATime(kind)) return busy;
  // Vähiten edennyt perutaan ensin.
  const done = (b: BuildingView): number => b.queue.find((q) => q.kind === kind)?.progress ?? 0;
  return busy.sort((a, b) => done(a) - done(b)).slice(0, 1);
}

/** Miksi tuotetta ei saa mistään valitusta rakennuksesta, tai null, jos jostakin saa. Varojen puute kerrotaan ennen muita syitä. */
export function sharedProblem(problems: readonly (Shortage | null)[]): Shortage | null {
  if (!problems.length || problems.includes(null)) return null;
  return problems.find(open) ?? problems[0]!;
}

/** Rakennusten yhteinen tuotanto: kaikkien jonot peräkkäin, kiintiötila vain, jos se on kaikilla, ja lajin suurin tavoite. */
export function mergeProduction(list: readonly BuildingView[]): Pick<BuildingView, 'prodMode' | 'quota' | 'queue'> {
  const quota: Partial<Record<UnitKind, number>> = {};
  for (const b of list) for (const [k, n] of Object.entries(b.quota ?? {}) as [UnitKind, number][]) quota[k] = Math.max(quota[k] ?? 0, n);
  return { queue: list.flatMap((b) => b.queue), quota, ...(list.length > 0 && list.every(isQuotaMode) ? { prodMode: 'quota' as const } : {}) };
}

/** Onko kaikilla sama kokoontumispiste (tai kaikilla oletus). */
export function sameRally(list: readonly Pick<BuildingView, 'rally'>[]): boolean {
  const key = (r: RallyPoint | null | undefined): string => (r ? [r.kind, r.at.x, r.at.y, r.resource, r.buildingId, r.targetId].join() : '');
  return list.every((b) => key(b.rally) === key(list[0]!.rally));
}
