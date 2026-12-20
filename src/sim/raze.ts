// Oman puolen kohteen tuhoaminen käskystä (A + klikkaus): mitä saa tuhota ja milloin osuma oli tarkoitettu.
// Vain käsky, jossa on own-merkintä, kohdistuu omaan puoleen. Tulitila, fight ja aluehyökkäys eivät koskaan.
import { isMain } from './data';
import type { Building, Unit, World } from './world';

const isBuilding = (t: Unit | Building): t is Building => 'builders' in t;

/** Suojattu omalta puolelta: kuningas, kuljetus, jonka kyydissä kuningas on, pelaajan viimeinen valmis päärakennus ja tutoriaalissa
 *  vaiheen tarvitsemat rakennukset. */
export function protectedFromOwn(w: World, t: Unit | Building): boolean {
  if (isBuilding(t)) {
    return (w.kept?.has(t.id) ?? false)
      || (t.done && isMain(t.kind) && !w.buildings.some((o) => o !== t && o.owner === t.owner && o.done && o.hp > 0 && isMain(o.kind)));
  }
  return t.kind === 'commander' || t.cargo.some((id) => w.byId.get(id)?.kind === 'commander');
}

/** Käskyssä nimetty oman puolen kohde, jos sen saa yhä tuhota. */
export function razeTarget(w: World, u: Unit): Unit | Building | undefined {
  const a = u.active;
  if (!a?.own || a.targetId === 0 || a.targetId === u.id) return undefined;
  const t = w.byId.get(a.targetId) ?? w.buildings.find((b) => b.id === a.targetId);
  if (!t || t.hp <= 0 || protectedFromOwn(w, t)) return undefined;
  return !isBuilding(t) && (t.dead || t.safe || t.aboard !== 0 || t.sparedBy === u.team) ? undefined : t;
}

/** Ampuja, joka osui oman puolensa kohteeseen tarkoituksella, tai undefined. Räjähdyksen sivulliset eivät ole tarkoitettuja. */
export function razer(w: World, attacker: number, t: Unit | Building): Unit | undefined {
  const by = w.byId.get(attacker);
  return by?.active?.own && by.active.targetId === t.id && by.team === t.team ? by : undefined;
}
