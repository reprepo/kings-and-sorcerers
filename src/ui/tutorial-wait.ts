// Milloin tutoriaali saa näyttää seuraavan tehtävän paikan: vasta, kun omat joukot ovat tehneet käskynsä loppuun.
import type { GameView, OwnView, RouteView } from '../sim/types';

/** Tätä pidempää jonoa ei jäädä odottamaan. */
export const WAIT_MAX = 10;

type Stop = RouteView['stops'][number];
type Info = Pick<GameView, 'own' | 'routes'>;

/** Työ, joka ei lopu itsestään: partio, keruu, seuraaminen ja maahan ampuminen. */
const endless = (s: Pick<Stop, 'kind' | 'patrol' | 'ground'>): boolean => !!s.patrol || !!s.ground || s.kind === 'gather' || s.kind === 'follow';

/** Onko joukolla käsky, joka valmistuu aikanaan. Loputon työ jonon kärjessä pysäyttää koko jonon, joten sitä ei odoteta.
 *  Yhteyden ulkopuolella olevaa (esim. toisella saarella) ei myöskään odoteta: sen viimeisin tieto voi jäädä "matkalla"-tilaan,
 *  eikä pelaaja saa tietää, milloin se on perillä. */
function busy(u: OwnView, stops: readonly Stop[] | undefined): boolean {
  if (!u.live || u.thrall || u.lost || u.missing || u.repeat || u.followId !== null || u.state === 'blocked' || u.aboard) return false;
  const working = u.job === 'build' || u.job === 'repair', area = u.area != null && u.area.kind !== 'gather';
  // Perillä olevalla ei ole enää reittiä, mutta sen työ tai jono voi olla kesken.
  const steps: readonly Pick<Stop, 'kind' | 'patrol' | 'ground'>[] = stops ?? u.queue;
  const count = Math.max(steps.length, u.queue.length + (working || area || u.state === 'moving' ? 1 : 0));
  if (count > WAIT_MAX) return false;
  if (working || area) return true;
  // Kullan tai puun hakija: jono alkaa vasta, kun keruu lopetetaan.
  if (u.job !== null || u.area != null) return false;
  return steps.length > 0 && !endless(steps[0]!);
}

/** Onko omilla joukoilla kesken käskyjä, joiden valmistumista odotetaan ennen seuraavan tehtävän lavavaloa ja kameran liikettä. */
export function ordersUnfinished(v: Info): boolean {
  const stops = new Map<number, readonly Stop[]>();
  for (const r of v.routes) for (const id of r.unitIds) stops.set(id, r.stops);
  return v.own.some((u) => busy(u, stops.get(u.id)));
}
