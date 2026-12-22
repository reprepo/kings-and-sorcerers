// Alun ohjaus: yksi lyhyt tavoite kerrallaan. Puhdas logiikka, ei DOMia.
import { getLang } from '../i18n';
import { BUILDINGS, isMain } from '../sim/data';
import type { BuildingKind, GameView } from '../sim/types';
import { isSoldier, ownOnly } from './logic';
import { helpOnArchipelago } from './names';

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
  const fi = getLang() === 'fi';
  switch (i) {
    case 0: {
      const site = v.buildings.find((b) => isMain(b.kind)), king = v.own.some((u) => u.kind === 'commander');
      if (fi) {
        const how = !site ? 'Paina alhaalta vasemmalta Päärakennus ja klikkaa sitten paikka kartalta.'
          : site.builders > 0 ? `Rakennus on tekeillä. ${king ? 'Kuninkaan' : 'Työläisen'} pitää pysyä paikalla, kunnes se on valmis.`
            : `Rakentaminen on kesken. Valitse ${king ? 'kuningas' : 'työläinen'} ja paina Auta rakentamaan.`;
        return { title: 'Rakenna päärakennus kaivoksen viereen', how };
      }
      const how = !site ? 'Click Town hall at the bottom left, then click a spot on the map.'
        : site.builders > 0 ? `Under construction. The ${king ? 'king' : 'worker'} must stay there until it is finished.`
          : `Construction is paused. Select ${king ? 'the king' : 'a worker'} and click Help build.`;
      return { title: 'Build a town hall next to a gold mine', how };
    }
    case 1:
      return fi
        ? { title: 'Kouluta työläisiä', how: 'Klikkaa päärakennusta ja paina Työläinen. Klikkaa sitten kultakaivosta oikealla, niin uudet työläiset menevät suoraan louhimaan. Muuten ne jäävät odottamaan päärakennuksen viereen.' }
        : { title: 'Train workers', how: 'Click the town hall and press Worker. Then right-click a gold mine so new workers go straight to mining. Otherwise they wait next to the town hall.' };
    case 2: {
      const need = (['farm', 'barracks'] as const).filter((k) => !v.buildings.some((b) => b.kind === k)).map((k) => BUILDINGS[k].cost.wood);
      if (fi) {
        const how = !need.length ? 'Odota, että rakennukset valmistuvat. Useampi työläinen rakentaa nopeammin.'
          : v.resources.wood < Math.min(...need) ? 'Tarvitset puuta. Valitse työläinen ja paina Hae puuta.'
            : 'Valitse työläinen ja paina Maatila tai Parakit. Maatila tuo lisää ruokaa.';
        return { title: 'Rakenna maatila ja parakit', how };
      }
      const how = !need.length ? 'Wait for the buildings to finish. More workers build faster.'
        : v.resources.wood < Math.min(...need) ? 'You need wood. Select a worker and press Gather wood.'
          : 'Select a worker and press Farm or Barracks. A farm adds more food.';
      return { title: 'Build a farm and barracks', how };
    }
    case 3:
      return fi
        ? { title: 'Kouluta sotilaita', how: 'Klikkaa parakkeja ja paina jotakin sotilasta, esimerkiksi Miekkamies.' }
        : { title: 'Train soldiers', how: 'Click the barracks and press a soldier, such as Swordsman.' };
    case 4: {
      const fort = ready(v, 'fortress', 'castle');
      return fi
        ? {
          title: 'Rakenna sepän paja tai torneja', optional: true,
          how: (fort ? '' : 'Sepän paja ja jousitorni vaativat linnoituksen: klikkaa päärakennusta ja paranna se linnoitukseksi. ')
            + 'Valitse työläinen ja avaa Kehitys tai Puolustus. Sepän paja parantaa aseita, ja tornit suojaavat tukikohtaa.',
        }
        : {
          title: 'Build a blacksmith or towers', optional: true,
          how: (fort ? '' : 'The blacksmith and archer tower need a fortress: click the town hall and upgrade it into a fortress. ')
            + 'Select a worker and open Tech or Defense. The blacksmith upgrades weapons, and towers protect your base.',
        };
    }
    case 5: {
      const fort = ready(v, 'fortress', 'castle');
      if (fi) {
        const need = !ready(v, 'blacksmith') ? `${fort ? '' : 'Paranna päärakennus linnoitukseksi. '}Rakenna ensin sepän paja ja sitten taian pyhäkkö. Molemmat ovat Kehitys-välilehdellä.`
          : !ready(v, 'manaFountain') ? 'Valitse työläinen, avaa Kehitys ja paina Taian pyhäkkö.' : 'Klikkaa taian pyhäkköä ja paina Velho.';
        return { title: 'Kouluta velho', optional: true, how: `${need} Velho voi ottaa vihollisen tiedustelijan tai viestinviejän hallintaansa.` };
      }
      const need = !ready(v, 'blacksmith') ? `${fort ? '' : 'Upgrade the town hall into a fortress. '}First build a blacksmith and then a magical sanctum. Both are in the Tech tab.`
        : !ready(v, 'manaFountain') ? 'Select a worker, open Tech, and press Magical sanctum.' : 'Click the magical sanctum and press Sorcerer.';
      return { title: 'Train a sorcerer', optional: true, how: `${need} A sorcerer can mind-control an enemy scout or messenger.` };
    }
    default:
      return fi
        ? { title: 'Etsi vihollisen kuningas', how: `Kouluta tiedustelija ja lähetä se tutkimaan karttaa. ${helpOnArchipelago() ? 'Sotilaat pääsevät toiselle saarelle laivalla tai ilmakuljetuksella. ' : ''}Voitat, kun vihollisen kuningas kuolee.` }
        : { title: 'Find the enemy king', how: `Train a scout and send them to explore the map. ${helpOnArchipelago() ? 'Soldiers reach another island by ship or air transport. ' : ''}You win when the enemy king dies.` };
  }
}
