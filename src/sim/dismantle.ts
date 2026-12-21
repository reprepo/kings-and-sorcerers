// Oman valmiin rakennuksen purkaminen (D): työläiset purkavat sen, ja puut palautetaan kokonaan päivityksineen.
// Kultaa ei palauteta, koska se on käytännössä työläisten palkka. Keskeneräisen työmaan voi jo perua (cancelBuild).
import { clearSite, HELPER_RATE, refund } from './buildings';
import { fullBuildingValue } from './data';
import { centreOf } from './places';
import { protectedFromOwn } from './raze';
import { TPS, type BuildingKind, type PlayerId } from './types';
import { devRule, type Building, type World } from './world';
import type { Crews } from './workers';

/** Purkaminen kestää tämän osuuden rakennusajasta (päivitykset mukaan lukien), kun purkajia on yksi. */
export const DISMANTLE_TIME = 0.5;

/** Purkamisesta palautuva puu: kaikki rakennukseen ja sen päivityksiin käytetty puu. Kulta jää palkaksi. */
export const dismantleWood = (kind: BuildingKind): number => fullBuildingValue(kind).cost.wood;

/** Purkamisen kesto sekunteina yhdellä työläisellä. */
export const dismantleSeconds = (kind: BuildingKind): number => fullBuildingValue(kind).seconds * DISMANTLE_TIME;

/** Saako pelaaja purkaa rakennuksen: oma, valmis ja pystyssä, eikä kuningas tai tutoriaali suojaa sitä (raze.ts). */
export function canDismantle(w: World, owner: PlayerId, b: Building): boolean {
  return b.owner === owner && b.done && b.hp > 0 && !protectedFromOwn(w, b);
}

/** Onko joku omistajan työläisistä purkamassa rakennusta juuri nyt. Kesken jäänyt purku (b.dismantle) ei estä korjaamista. */
export function beingDismantled(w: World, b: Building): boolean {
  return w.units.some((u) => !u.dead && u.owner === b.owner && u.build?.dismantle === true && u.build.id === b.id);
}

/** Vie purkamista eteenpäin sen mukaan, montako työläistä purki tällä askeleella. Valmis purku poistaa rakennuksen. */
export function stepDismantle(w: World, crews: Crews): void {
  let gone: Building[] | null = null;
  for (const b of w.buildings) {
    const n = crews.get(b.id)?.dismantlers ?? 0;
    if (n <= 0 || !b.done || b.hp <= 0) continue;
    b.builders += n;
    const rate = 1 + (n - 1) * HELPER_RATE;
    b.dismantle = Math.min(1, (b.dismantle ?? 0) + rate / (Math.max(1, dismantleSeconds(b.kind)) * TPS));
    if (b.dismantle >= 1 - 1e-9 && canDismantle(w, b.owner, b)) (gone ??= []).push(b);
  }
  if (gone) for (const b of gone) finishDismantle(w, b);
}

/** Poistaa puretun rakennuksen kuten tuhotun, mutta ilman tuhoutumisen uutista: puut ja jonoon maksetut palautetaan. */
function finishDismantle(w: World, b: Building): void {
  const at = w.buildings.indexOf(b);
  if (at < 0) return;
  w.buildings.splice(at, 1);
  const wood = devRule(w, 'free', b.owner) ? 0 : dismantleWood(b.kind);
  w.players[b.owner].wood += wood;
  for (const q of b.queue) refund(w, b.owner, q);
  b.queue = [];
  b.hp = 0; // vanhat viittaukset näkevät sen poissa olevana
  clearSite(w, b);
  w.news.push({ kind: 'dismantled', owner: b.owner, what: b.kind, at: centreOf(b), unitId: 0, wood });
}
