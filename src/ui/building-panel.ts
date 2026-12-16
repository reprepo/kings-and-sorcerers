// Valitun rakennuksen paneeli: kunto, rakentaminen, koulutus, kehitys ja jono.
import { getLang, localizedRecord, tr } from '../i18n';
import { BUILDINGS, QUEUE_MAX, TRAINING, canRally, isBuildingUpgrade } from '../sim/data';
import type { BuildingKind, BuildingView, Faction, GameView, ProductKind, TutorialPermissions } from '../sim/types';
import { button, h, setAttr, setText, show } from './dom';
import { productInfo, productsOf, shortage, type Shortage } from './economy';
import { BUILDING_ACTION_KEYS, REPEAT_KEY, productKey } from './hotkeys';
import { productPicture } from './icons';
import { BUILDING_HELP, BUILDING_NAMES, isUpgrade, percent, productHelp, productName } from './names';
import { Shop, type Offer, type Ware } from './shop';

export interface BuildingActions {
  train(buildingId: number, kind: ProductKind): void;
  cancelTrain(buildingId: number, index: number): void;
  cancelBuild(buildingId: number): void;
  rally(): void;
  clearRally(): void;
  toggleRepeat(): void;
}
/** Kaikki, mistä rakennuksen paneeli piirretään. */
export interface BuildingState {
  building: BuildingView;
  town: Pick<GameView, 'buildings' | 'upgrades' | 'faction' | 'resources'>;
  problem(kind: ProductKind): Shortage | null;
  rallying: boolean;
  rallyLabel: string;
  tutorial?: TutorialPermissions | null;
}

const FACTION_SPECIALS: ReadonlySet<ProductKind> = new Set(['giant', 'flyingWagon', 'spy', 'mole']);
const isUnit = (k: ProductKind): boolean => k in TRAINING;
/** Aikarivin nimi tuotteen lajin mukaan. */
const timeLabel = (k: ProductKind): string =>
  isUpgrade(k) ? tr('Research time', 'Kehitysaika') : isBuildingUpgrade(k) ? tr('Upgrade time', 'Päivitysaika') : tr('Training time', 'Koulutusaika');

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
  private cancelBuildBtn: HTMLButtonElement;
  private rallyBox: HTMLElement;
  private rallyBtn: HTMLButtonElement;
  private clearRallyBtn: HTMLButtonElement;
  private repeatBtn: HTMLButtonElement;
  private rallyStatus = h('p', { class: 'tila' });
  private making = h('div', { class: 'koulutus' });
  private verb = h('h3');
  private unfinished = h('p', { class: 'rakenteilla' }, tr('Under construction.', 'Rakenteilla.'));
  private shop: Shop<ProductKind>;
  private pictures = new Map<ProductKind, HTMLElement | null>();
  private repeatMark = h('p', { class: 'toistomerkki' });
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
    this.repeatBtn = button(tr('Repeat', 'Toista'), () => act.toggleRepeat(), {
      key: REPEAT_KEY.label,
      help: tr(
        'Repeat the queue: each finished unit rejoins the end of the queue. It is paid when it reaches the front again; production waits if gold, wood or food runs short.',
        'Toistaa jonoa: valmistunut joukko palaa jonon perään. Se maksetaan, kun se on taas jonon kärjessä; jos kulta, puu tai ruoka ei riitä, tuotanto odottaa.',
      ),
    });
    this.rallyBox = h('div', { class: 'kokoontuminen', role: 'group', 'aria-label': tr('Rally point', 'Kokoontumispiste'), hidden: true },
      h('div', { class: 'kaskyt' }, h('div', {}, this.rallyBtn, this.clearRallyBtn, this.repeatBtn)),
      this.rallyStatus,
    );
    this.cancelBuildBtn = button(tr('Cancel construction', 'Peru rakentaminen'), () => act.cancelBuild(this.id), {
      key: BUILDING_ACTION_KEYS.cancelBuild,
      help: tr(
        'Cancel this unfinished site and free the space. Unspent resources are not used.',
        'Peruu keskeneräisen työmaan ja vapauttaa paikan. Käyttämättömiä resursseja ei kulu.',
      ),
    });
    this.making.append(this.verb, this.unfinished, this.shop.el, this.shop.detail, this.repeatMark, this.queueTitle, queue);
    this.site.append(this.siteText, h('i', { class: 'palkki' }, this.siteBar), this.siteHelp, this.cancelBuildBtn);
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
    const buildCost = BUILDINGS[b.kind].cost;
    const siteWaiting = !ready && b.builders > 0 && ((buildCost.gold > 0 && s.town.resources.gold < 1) || (buildCost.wood > 0 && s.town.resources.wood < 1));
    setText(this.siteText, siteWaiting
      ? (fi ? `Rakennettu ${part} %. Odottaa varoja.` : `Built ${part}%. Waiting for resources.`)
      : fi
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
      setAttr(this.repeatBtn, 'aria-pressed', String(!!b.repeat));
      setText(this.rallyStatus, s.rallyLabel);
    }

    // Työmaan jonoon saa lisätä joukkoja, mutta kehitykset ja päivitykset odottavat valmista rakennusta.
    const kinds = productsOf(b.kind, s.town.faction).filter((k) => (!s.tutorial || !FACTION_SPECIALS.has(k)) && (ready || isUnit(k)));
    show(this.making, kinds.length > 0);
    show(this.unfinished, !ready);
    const note = NOTES[b.kind] ?? BUILDING_HELP[b.kind];
    show(this.note, ready && note !== '');
    setText(this.note, note);
    if (!kinds.length) return;

    const upgradesNote = b.kind === 'blacksmith' && s.town.upgrades.weapons + s.town.upgrades.armor > 0
      ? (fi
        ? `. Nyt aseet ovat tasolla ${s.town.upgrades.weapons} ja haarniskat tasolla ${s.town.upgrades.armor}.`
        : `. Currently weapons level ${s.town.upgrades.weapons} and armor level ${s.town.upgrades.armor}.`)
      : '';
    setText(this.verb, (VERBS[b.kind] ?? tr('Train', 'Kouluta')) + upgradesNote);
    this.shop.update(new Map(kinds.map((k): [ProductKind, Offer] => {
      const info = productInfo(s.town, k);
      return [k, {
        cost: info?.cost ?? { gold: 0, wood: 0 }, food: info?.food ?? 0, seconds: info?.seconds ?? 0, timeLabel: timeLabel(k), problem: s.problem(k),
        key: productKey(b.kind, k),
        ...(isUpgrade(k) && info ? { name: `${productName(k)}, ${tr('lvl', 'taso')}\u00a0${info.level}` } : {}),
      }];
    })));
    const waitingQueue = ready && !!b.queue[0]?.unpaid;
    show(this.repeatMark, !!b.repeat || waitingQueue);
    if (waitingQueue) {
      const frontInfo = productInfo(s.town, b.queue[0]!.kind);
      const lack = frontInfo ? shortage(s.town.resources, { ...frontInfo.cost, food: frontInfo.food }) : null;
      const waitMsg = lack
        ? (fi ? `Odottaa varoja (${lack.text.toLowerCase()}).` : `Waiting for resources (${lack.text.toLowerCase()}).`)
        : tr('Waiting for resources.', 'Odottaa varoja.');
      setText(this.repeatMark, b.repeat ? `${tr('\u21bb Repeat on.', '\u21bb Toisto päällä.')} ${waitMsg}` : waitMsg);
    } else {
      setText(this.repeatMark, tr('\u21bb Repeat on', '\u21bb Toisto päällä'));
    }
    setText(this.queueTitle, b.queue.length
      ? tr('Queue. Paid on start. Click to cancel.', 'Jono. Maksetaan alkaessa. Klikkaus peruu.')
      : tr('Queue is empty', 'Jono on tyhjä'));
    const slots = b.kind === 'archerTower' || b.queue.some((q) => isBuildingUpgrade(q.kind)) ? b.queue.length : QUEUE_MAX; // päivityksen aikana jonoon ei mahdu muuta
    show(this.queueTitle, slots > 0);
    this.slots.forEach((slot, i) => {
      const q = b.queue[i];
      show(slot.el, i < slots);
      // Ei disabled-tilaa, katso panel.ts.
      setAttr(slot.el, 'aria-disabled', String(!q));
      slot.el.classList.toggle('tyhja', !q);
      slot.el.classList.toggle('maksamaton', !!q?.unpaid);
      if (slot.name.dataset.kind !== (q?.kind ?? '')) {
        slot.name.dataset.kind = q?.kind ?? '';
        const pic = q && this.pictures.get(q.kind)?.cloneNode(true);
        slot.name.replaceChildren(...(pic ? [pic] : q ? [productName(q.kind)] : []));
      }
      const what = q && (q.unpaid
        ? (fi ? `Peru: ${productName(q.kind)}. Ei vielä maksettu.` : `Cancel: ${productName(q.kind)}. Not paid yet.`)
        : (fi ? `Peru: ${productName(q.kind)}. Jäljellä oleva osuus palautetaan.` : `Cancel: ${productName(q.kind)}. Remaining cost is refunded.`));
      setAttr(slot.el, 'title', what ?? ''); setAttr(slot.el, 'aria-label', what ?? tr('Empty slot', 'Tyhjä paikka'));
      show(slot.bar.parentElement!, !!q && i === 0);
      setAttr(slot.bar, 'style', `width:${q ? Math.round(q.progress * 100) : 0}%`);
    });
  }
}
