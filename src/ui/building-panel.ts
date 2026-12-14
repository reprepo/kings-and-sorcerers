// Valitun rakennuksen paneeli: kunto, rakentaminen, koulutus, kehitys ja jono.
import { getLang, localizedRecord, tr } from '../i18n';
import { BUILDINGS, QUEUE_MAX, canRally, isBuildingUpgrade } from '../sim/data';
import type { BuildingKind, BuildingView, Faction, GameView, ProductKind, TutorialPermissions } from '../sim/types';
import { button, h, setAttr, setText, show } from './dom';
import { productInfo, productsOf, type Shortage } from './economy';
import { BUILDING_ACTION_KEYS, productKey } from './hotkeys';
import { productPicture } from './icons';
import { BUILDING_HELP, BUILDING_NAMES, isUpgrade, percent, productHelp, productName } from './names';
import { Shop, type Offer, type Ware } from './shop';

export interface BuildingActions {
  train(buildingId: number, kind: ProductKind): void;
  cancelTrain(buildingId: number, index: number): void;
  rally(): void;
  clearRally(): void;
}
/** Kaikki, mistä rakennuksen paneeli piirretään. */
export interface BuildingState {
  building: BuildingView;
  town: Pick<GameView, 'buildings' | 'upgrades' | 'faction'>;
  problem(kind: ProductKind): Shortage | null;
  rallying: boolean;
  rallyLabel: string;
  tutorial?: TutorialPermissions | null;
}

const FACTION_SPECIALS: ReadonlySet<ProductKind> = new Set(['giant', 'flyingWagon', 'spy', 'mole']);

const VERBS: Partial<Record<BuildingKind, string>> = localizedRecord(
  { main: 'Train or upgrade', fortress: 'Train or upgrade', blacksmith: 'Research', workshop: 'Build', archerTower: 'Upgrade' },
  { main: 'Kouluta tai päivitä', fortress: 'Kouluta tai päivitä', blacksmith: 'Kehitä', workshop: 'Valmista', archerTower: 'Päivitä' },
);
/** Valmiin rakennuksen selitys, jos se on lyhyempi kuin rakennusvalikossa. Tyhjä = ei selitystä. */
const NOTES: Partial<Record<BuildingKind, string>> = localizedRecord(
  {
    main: 'Provides 10 food. Gold and wood are delivered here.',
    fortress: 'Provides 10 food, wider sight. Gold and wood are delivered here.',
    castle: 'Provides 10 food, widest sight. Shoots arrows 8 tiles away.',
    barracks: '', blacksmith: '', workshop: '', archerTower: 'Automatically shoots 7 tiles away, including flying units.',
    lumberMill: 'Wood can also be delivered here.', wall: 'Blocks everyone.', gate: 'Only your own units can pass through.',
  },
  {
    main: 'Tuo 10 ruokaa. Kulta ja puu tuodaan tänne.',
    fortress: 'Tuo 10 ruokaa, laajempi näkökenttä. Kulta ja puu tuodaan tänne.',
    castle: 'Tuo 10 ruokaa, laajin näkökenttä. Ampuu nuolia 8 ruudun päähän.',
    barracks: '', blacksmith: '', workshop: '', archerTower: 'Ampuu itse 7 ruudun päähän, myös lentäviä.',
    lumberMill: 'Myös tänne voi tuoda puuta.', wall: 'Estää kaikkien kulun.', gate: 'Vain omat joukkosi pääsevät läpi.',
  },
);

export class BuildingPanel {
  readonly el: HTMLElement;
  private id = -1;
  private title = h('h2');
  private hp = h('span', { class: 'kunto' });
  private hpBar = h('b');
  private site = h('div', { class: 'tyomaa' });
  private siteText = h('p', { class: 'tila' });
  private siteHelp = h('p', { class: 'selitys' });
  private siteBar = h('b');
  private rallyBox: HTMLElement;
  private rallyBtn: HTMLButtonElement;
  private clearRallyBtn: HTMLButtonElement;
  private rallyStatus = h('p', { class: 'tila' });
  private making = h('div', { class: 'koulutus' });
  private verb = h('h3');
  private shop: Shop<ProductKind>;
  private pictures = new Map<ProductKind, HTMLElement | null>();
  private queueTitle = h('h3');
  private slots: { el: HTMLButtonElement; name: HTMLElement; bar: HTMLElement }[] = [];
  private note = h('p', { class: 'selitys' });

  constructor(faction: Faction, act: BuildingActions) {
    const wares = new Map<ProductKind, Ware>();
    for (const b of Object.keys(BUILDINGS) as BuildingKind[]) for (const k of productsOf(b, faction)) {
      wares.set(k, { name: productName(k), help: productHelp(k), picture: productPicture(k, faction) });
      this.pictures.set(k, productPicture(k, faction));
    }
    this.shop = new Shop(wares, (k) => act.train(this.id, k));
    const queue = h('div', { class: 'jono', role: 'group', 'aria-label': tr('Queue', 'Jono') });
    for (let i = 0; i < QUEUE_MAX; i++) {
      const bar = h('b'), name = h('span', { class: 'nimi' });
      const el = h('button', { type: 'button', onclick: () => act.cancelTrain(this.id, i) }, name, h('i', {}, bar));
      this.slots.push({ el, name, bar });
      queue.append(el);
    }
    this.rallyBtn = button(tr('Rally point', 'Kokoontumispiste'), () => act.rally(), {
      key: BUILDING_ACTION_KEYS.rally,
      help: tr(
        'Set where newly trained units go. You can also right-click the map directly while this building is selected.',
        'Valitse minne uudet koulutetut joukot lähtevät. Voit myös klikata karttaa hiiren oikealla, kun rakennus on valittuna.',
      ),
    });
    this.clearRallyBtn = button(tr('Clear rally', 'Nollaa lippu'), () => act.clearRally(), {
      key: BUILDING_ACTION_KEYS.clearRally,
      help: tr(
        'Reset to default spawn next to the building. Right-clicking the building itself also resets it.',
        'Palauttaa oletuskokoontumisen rakennuksen viereen. Oikea klikkaus rakennukseen itseensä nollaa myös lipun.',
      ),
    });
    this.rallyBox = h('div', { class: 'kokoontuminen', role: 'group', 'aria-label': tr('Rally point', 'Kokoontumispiste'), hidden: true },
      h('div', { class: 'kaskyt' }, h('div', {}, this.rallyBtn, this.clearRallyBtn)),
      this.rallyStatus,
    );
    this.making.append(this.verb, this.shop.el, this.shop.detail, this.queueTitle, queue);
    this.site.append(this.siteText, h('i', { class: 'palkki' }, this.siteBar), this.siteHelp);
    this.el = h('section', { class: 'pergamentti paneeli rakennus', 'aria-label': tr('Selected building', 'Valittu rakennus'), hidden: true },
      h('header', {}, this.title, h('i', { class: 'palkki vihrea' }, this.hpBar), this.hp),
      this.site, this.note, this.rallyBox, this.making);
  }

  update(s: BuildingState | null): void {
    show(this.el, s !== null);
    if (!s) return;
    const fi = getLang() === 'fi';
    const b = s.building;
    this.id = b.id;
    setText(this.title, BUILDING_NAMES[b.kind]);
    setText(this.hp, `${Math.min(b.maxHp, Math.ceil(b.hp))} / ${b.maxHp}`);
    setAttr(this.hpBar, 'style', `width:${percent(b.hp, b.maxHp)}%`);
    this.el.classList.toggle('heikko', b.hp / b.maxHp <= 0.35);

    const ready = b.progress >= 1;
    show(this.site, !ready);
    const part = Math.floor(b.progress * 100);
    setText(this.siteText, fi
      ? `Rakennettu ${part} %. ` + (b.builders ? `${b.builders} ${b.builders === 1 ? 'rakentaja' : 'rakentajaa'} työssä.` : 'Kukaan ei rakenna nyt.')
      : `Built ${part}%. ` + (b.builders ? `${b.builders} ${b.builders === 1 ? 'builder' : 'builders'} working.` : 'No one is building right now.'));
    setAttr(this.siteBar, 'style', `width:${part}%`);
    show(this.siteHelp, !b.builders);
    setText(this.siteHelp, tr(
      'Select a worker or the king and press Help build. You can also right-click the site.',
      'Valitse työläinen tai kuningas ja paina Auta rakentamaan. Voit myös klikata työmaata hiiren oikealla.',
    ));

    const rallyable = canRally(b.kind);
    show(this.rallyBox, rallyable);
    if (rallyable) {
      setAttr(this.rallyBtn, 'aria-pressed', String(s.rallying));
      show(this.clearRallyBtn, b.rally != null);
      setText(this.rallyStatus, s.rallyLabel);
    }

    const kinds = productsOf(b.kind, s.town.faction).filter((k) => !s.tutorial || !FACTION_SPECIALS.has(k));
    show(this.making, ready && kinds.length > 0);
    const note = NOTES[b.kind] ?? BUILDING_HELP[b.kind];
    show(this.note, ready && note !== '');
    setText(this.note, note);
    if (!ready || !kinds.length) return;

    const upgradesNote = b.kind === 'blacksmith' && s.town.upgrades.weapons + s.town.upgrades.armor > 0
      ? (fi
        ? `. Nyt aseet ovat tasolla ${s.town.upgrades.weapons} ja haarniskat tasolla ${s.town.upgrades.armor}.`
        : `. Currently weapons level ${s.town.upgrades.weapons} and armor level ${s.town.upgrades.armor}.`)
      : '';
    setText(this.verb, (VERBS[b.kind] ?? tr('Train', 'Kouluta')) + upgradesNote);
    this.shop.update(new Map(kinds.map((k): [ProductKind, Offer] => {
      const info = productInfo(s.town, k);
      return [k, {
        cost: info?.cost ?? { gold: 0, wood: 0 }, food: info?.food ?? 0, seconds: info?.seconds ?? 0, problem: s.problem(k),
        key: productKey(b.kind, k),
        ...(isUpgrade(k) && info ? { name: `${productName(k)}, ${tr('lvl', 'taso')}\u00a0${info.level}` } : {}),
      }];
    })));
    setText(this.queueTitle, b.queue.length
      ? tr('Queue. Click to cancel and refund.', 'Jono. Klikkaus peruu ja palauttaa hinnan.')
      : tr('Queue is empty', 'Jono on tyhjä'));
    const slots = b.kind === 'archerTower' || b.queue.some((q) => isBuildingUpgrade(q.kind)) ? b.queue.length : QUEUE_MAX; // päivityksen aikana jonoon ei mahdu muuta
    show(this.queueTitle, slots > 0);
    this.slots.forEach((slot, i) => {
      const q = b.queue[i];
      show(slot.el, i < slots);
      // Ei disabled-tilaa, katso panel.ts.
      setAttr(slot.el, 'aria-disabled', String(!q));
      slot.el.classList.toggle('tyhja', !q);
      if (slot.name.dataset.kind !== (q?.kind ?? '')) {
        slot.name.dataset.kind = q?.kind ?? '';
        const pic = q && this.pictures.get(q.kind)?.cloneNode(true);
        slot.name.replaceChildren(...(pic ? [pic] : q ? [productName(q.kind)] : []));
      }
      const what = q && (fi ? `Peru: ${productName(q.kind)}. Hinta palautetaan.` : `Cancel: ${productName(q.kind)}. Cost is refunded.`);
      setAttr(slot.el, 'title', what ?? ''); setAttr(slot.el, 'aria-label', what ?? tr('Empty slot', 'Tyhjä paikka'));
      show(slot.bar.parentElement!, !!q && i === 0);
      setAttr(slot.bar, 'style', `width:${q ? Math.round(q.progress * 100) : 0}%`);
    });
  }
}
