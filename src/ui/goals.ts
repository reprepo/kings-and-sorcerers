// Alun ohjaus: yksi lyhyt tavoite kerrallaan. Puhdas logiikka, ei DOMia.
import { BUILDINGS, isMain } from '../sim/data';
import type { BuildingKind, GameView } from '../sim/types';
import { isSoldier, ownOnly } from './logic';

export interface Goal { title: string; how: string; optional?: boolean }
type Info = Pick<GameView, 'own' | 'buildings' | 'resources'>;
export const GOAL_COUNT = 7;

const ready = (v: Info, ...kinds: BuildingKind[]): boolean => v.buildings.some((b) => kinds.includes(b.kind) && b.progress >= 1);
const count = (v: Info, f: (k: GameView['own'][number]) => boolean): number => ownOnly(v.own).filter(f).length;
const DONE: readonly ((v: Info) => boolean)[] = [
  (v) => ready(v, 'main', 'fortress', 'castle'),
  (v) => count(v, (u) => u.kind === 'worker') >= 3,
  (v) => ready(v, 'farm') && ready(v, 'barracks'),
  (v) => count(v, (u) => isSoldier(u.kind)) >= 3,
  (v) => ready(v, 'blacksmith', 'scoutTower', 'archerTower', 'cannonTower'),
  (v) => count(v, (u) => u.kind === 'sorcerer') >= 1,
];

/** Tavoitteen numero. Ei palaa taaksepäin, vaikka rakennus tuhoutuisi. */
export function goalIndex(v: Info, reached: number): number {
  let i = reached;
  while (i < DONE.length && DONE[i]!(v)) i++;
  return i;
}

export function goalText(v: Info, i: number): Goal {
  switch (i) {
    case 0: {
      const site = v.buildings.find((b) => isMain(b.kind));
      const how = !site ? 'Paina alhaalta vasemmalta Town hall ja klikkaa sitten paikka kartalta.'
        : site.builders > 0 ? 'Rakennus on tekeillä. Kuninkaan pitää pysyä paikalla, kunnes se on valmis.'
          : 'Rakentaminen on kesken. Valitse kuningas ja paina Auta rakentamaan.';
      return { title: 'Rakenna town hall kaivoksen viereen', how };
    }
    case 1: return { title: 'Kouluta työläisiä', how: 'Klikkaa town hallia ja paina Työläinen. Uudet työläiset hakevat kultaa itse.' };
    case 2: {
      const need = (['farm', 'barracks'] as const).filter((k) => !v.buildings.some((b) => b.kind === k)).map((k) => BUILDINGS[k].cost.wood);
      const how = !need.length ? 'Odota, että rakennukset valmistuvat. Useampi työläinen rakentaa nopeammin.'
        : v.resources.wood < Math.min(...need) ? 'Tarvitset puuta. Valitse työläinen ja paina Hae puuta.'
          : 'Valitse työläinen ja paina Maatila tai Parakit. Maatila tuo lisää ruokaa.';
      return { title: 'Rakenna maatila ja parakit', how };
    }
    case 3: return { title: 'Kouluta sotilaita', how: 'Klikkaa parakkeja ja paina jotakin sotilasta, esimerkiksi Miekkamies.' };
    case 4: return {
      title: 'Rakenna blacksmith tai torneja', optional: true,
      how: 'Valitse työläinen ja avaa Kehitys tai Puolustus. Blacksmith parantaa aseita, ja tornit suojaavat tukikohtaa.',
    };
    case 5: {
      const need = !ready(v, 'blacksmith') ? 'Rakenna ensin blacksmith ja sitten mana fountain. Molemmat ovat Kehitys-välilehdellä.'
        : !ready(v, 'manaFountain') ? 'Valitse työläinen, avaa Kehitys ja paina Mana fountain.' : 'Klikkaa mana fountainia ja paina Sorcerer.';
      return { title: 'Kouluta sorcerer', optional: true, how: `${need} Sorcerer voi ottaa vihollisen scoutin tai lähetin hallintaansa.` };
    }
    default: return { title: 'Etsi vihollisen kuningas', how: 'Kouluta scout ja lähetä se tutkimaan karttaa. Voitat, kun vihollisen kuningas kuolee.' };
  }
}
