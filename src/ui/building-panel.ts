// Valitun rakennuksen paneeli: kunto, rakentaminen, koulutus, kehitys ja jono.
import { researchName, getLang, localizedRecord, tr } from '../i18n';
import { BUILDINGS, CATAPULT_TREE_HITS, QUEUE_MAX, TRAINING, canAimTower, canRally, isBuildingUpgrade, isResearch } from '../sim/data';
import { isTrainable } from '../sim/units';
import type { BuildingKind, BuildingView, Faction, GameView, ProductKind, TutorialPermissions, UnitKind } from '../sim/types';
import { makersOf, mergeProduction } from './building-selection';
import { button, h, setAttr, setText, show } from './dom';
import { isQuotaMode, offeredProducts, productCounter, productInfo, productsOf, shortage, SHIFT_STEP, usesQuota, type Shortage } from './economy';
import { BUILDING_ACTION_KEYS, REPEAT_KEY, TOWER_KEYS, productKey } from './hotkeys';
import { productPicture } from './icons';
import { BUILDING_HELP, BUILDING_NAMES, isUpgrade, percent, productName, researchHelp, UNIT_HELP, UPGRADE_HELP } from './names';
import { PigeonBox } from './pigeon-box';
import { PromoteBox } from './promote';
import { Shop, type Offer, type Ware } from './shop';

export interface BuildingActions {
  /** Tuotenapin klikkaus: vasen +1, oikea -1, Shift ±5. Jonotilassa jono, kiintiötilassa tavoite. Koskee kaikkia valittuja rakennuksia. */
  adjustProduct(kind: ProductKind, right: boolean, shift: boolean): void;
  /** Valitsee monesta valitusta vain tämän rakennuksen. */
  pickBuilding(buildingId: number): void;
  /** Viestikyyhkyn tyhjän paikan klikkaus: yksi kyyhky koulutusjonoon. */
  trainPigeon(buildingId: number): void;
  cancelTrain(buildingId: number, index: number): void;
  cancelBuild(buildingId: number): void;
  rally(): void;
  clearRally(): void;
  toggleRepeat(): void;
  toggleProdMode(): void;
  /** Tykkitornin G-tähtäys: klikkaa sitten kohta kantaman sisältä. */
  towerGround(): void;
  /** Tykkitorni lopettaa maapisteen ampumisen ja palaa automaattiseen tulitukseen. */
  towerStop(): void;
  /** Ylentää velhon oppilaan: building = valittu sanctum (lähin oppilas), null = valitut oppilaat lähimmässä sanctumissa. */
  promote(buildingId: number | null): void;
}
/** Kaikki, mistä rakennuksen paneeli piirretään. */
export interface BuildingState {
  /** Ensimmäisenä valittu. */
  building: BuildingView;
  /** Kaikki valitut samanlaiset rakennukset, building mukaan lukien. */
  all: readonly BuildingView[];
  town: Pick<GameView, 'buildings' | 'upgrades' | 'faction' | 'resources'> & Partial<Pick<GameView, 'own' | 'routes' | 'research' | 'mapKind'>>;
  problem(kind: ProductKind): Shortage | null;
  rallying: boolean;
  rallyLabel: string;
  /** Tykkitornin G-tähtäys on päällä. */
  towerAiming?: boolean;
  /** Montako tämän lajin joukkoa pelaajalla tiedetään olevan (kiintiölaskuria varten). */
  armyCount?(kind: UnitKind): number;
  tutorial?: TutorialPermissions | null;
}

/** Näin monta jonon kohtaa näytetään kuvakkeina; loput kerrotaan lukuna. */
const SLOT_SHOW = 10;
/** Tyhjiä paikkoja näytetään vähintään näin monta, jotta jonon paikka erottuu. */
const SLOT_MIN = 5;
const isUnit = (k: ProductKind): boolean => k in TRAINING;
/** Aikarivin nimi tuotteen lajin mukaan. */
const timeLabel = (k: ProductKind): string =>
  isUpgrade(k) || isResearch(k) ? tr('Research time', 'Kehitysaika') : isBuildingUpgrade(k) ? tr('Upgrade time', 'Päivitysaika') : tr('Training time', 'Koulutusaika');

const VERBS: Partial<Record<BuildingKind, string>> = localizedRecord(
  { main: 'Train or upgrade', fortress: 'Train or upgrade', blacksmith: 'Research', knowledgeTower: 'Research', workshop: 'Build', archerTower: 'Upgrade' },
  { main: 'Kouluta tai päivitä', fortress: 'Kouluta tai päivitä', blacksmith: 'Kehitä', knowledgeTower: 'Kehitä', workshop: 'Valmista', archerTower: 'Päivitä' },
);
/** Valmiin rakennuksen selitys, jos se on lyhyempi kuin rakennusvalikossa. Tyhjä = ei selitystä. */
const NOTES: Partial<Record<BuildingKind, string>> = localizedRecord(
  {
    main: 'Provides 10 food. Gold and wood are delivered here.',
    fortress: 'Provides 10 food, wider sight. Gold and wood are delivered here.',
    castle: 'Provides 10 food, widest sight. Shoots arrows 8 tiles away.',
    barracks: '', blacksmith: '', stable: '', workshop: '', archerTower: 'Automatically shoots 7 tiles away, at ground and flying units. Upgrade it into a cannon tower or a rocket tower, not both.',
    lumberMill: 'Wood can also be delivered here.', wall: 'Blocks everyone.', gate: 'Only your own units can pass through.',
  },
  {
    main: 'Tuo 10 ruokaa. Kulta ja puu tuodaan tänne.',
    fortress: 'Tuo 10 ruokaa, laajempi näkökenttä. Kulta ja puu tuodaan tänne.',
    castle: 'Tuo 10 ruokaa, laajin näkökenttä. Ampuu nuolia 8 ruudun päähän.',
    barracks: '', blacksmith: '', stable: '', workshop: '', archerTower: 'Ampuu itse 7 ruudun päähän maajoukkoja ja lentäviä. Siitä voi tehdä joko tykki- tai ilotulitustornin, ei molempia.',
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
  private prodModeBtn: HTMLButtonElement;
  private prodModeState = h('span', { class: 'arvo' });
  private queueMore = h('span', { class: 'lisaa' });
  private rallyStatus = h('p', { class: 'tila' });
  private making = h('div', { class: 'koulutus' });
  private promote: PromoteBox;
  private pigeons: PigeonBox;
  private verb = h('h3');
  private unfinished = h('p', { class: 'rakenteilla' }, tr('Under construction.', 'Rakenteilla.'));
  private shop: Shop<ProductKind>;
  private pictures = new Map<ProductKind, HTMLElement | null>();
  private repeatMark = h('p', { class: 'toistomerkki' });
  private queueTitle = h('h3');
  private slots: { el: HTMLButtonElement; name: HTMLElement; bar: HTMLElement }[] = [];
  private note = h('p', { class: 'selitys' });
  private queue: HTMLElement;
  private rows = h('div', { class: 'rakennusrivit', role: 'group', 'aria-label': tr('Selected buildings', 'Valitut rakennukset') });
  private rowDoms: Row[] = [];
  private towerBox: HTMLElement;
  private towerGroundBtn: HTMLButtonElement;
  private towerStopBtn: HTMLButtonElement;
  private towerStatus = h('p', { class: 'tila' });

  constructor(faction: Faction, private act: BuildingActions) {
    const wares = new Map<ProductKind, Ware>();
    for (const b of Object.keys(BUILDINGS) as BuildingKind[]) for (const k of productsOf(b, faction)) {
      wares.set(k, { name: productName(k), picture: productPicture(k, faction), ...(isTrainable(k) ? { help: TRAINING[k].research ? `${UNIT_HELP[k]} ${tr('Needs research at the tower of knowledge', 'Vaatii kehityksen viisaiden tornissa')}: ${researchName(TRAINING[k].research)}.` : UNIT_HELP[k] } : isResearch(k) ? { help: researchHelp(k, faction) } : { help: UPGRADE_HELP[k as keyof typeof UPGRADE_HELP] }) });
      this.pictures.set(k, productPicture(k, faction));
    }
    this.shop = new Shop(wares, (k, how) => act.adjustProduct(k, how.right, how.shift), true);
    const queue = this.queue = h('div', { class: 'jono', role: 'group', 'aria-label': tr('Queue', 'Jono') });
    for (let i = 0; i < SLOT_SHOW; i++) {
      const bar = h('b'), name = h('span', { class: 'nimi' });
      const el = h('button', { type: 'button', onclick: () => act.cancelTrain(this.id, i) }, name, h('i', {}, bar));
      this.slots.push({ el, name, bar });
      queue.append(el);
    }
    queue.append(this.queueMore);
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
      key: REPEAT_KEY.label, toggle: true,
      help: tr(
        'Repeat the queue: each finished unit rejoins the end of the queue. It is paid when it reaches the front again; production waits if gold, wood or food runs short.',
        'Toistaa jonoa: valmistunut joukko palaa jonon perään. Se maksetaan, kun se on taas jonon kärjessä; jos kulta, puu tai ruoka ei riitä, tuotanto odottaa.',
      ),
    });
    this.prodModeBtn = button(tr('Queue / Quota', 'Jono / Kiintiö'), () => act.toggleProdMode(), {
      key: BUILDING_ACTION_KEYS.prodMode, toggle: true, cls: 'valinta koti',
      help: tr(
        `Queue: clicking a unit adds it to the queue, trained in the order you add them. Quota: clicking a unit sets a target for its type, and the building keeps your army topped up, making the type furthest below its target that you can afford right now. A quota stays in force in both modes: a missing unit is trained next, before the rest of the queue (a unit already in training finishes first). Left-click +1, right-click -1 (Shift: ${SHIFT_STEP}). The right corner of a unit button shows how many you queued, the left corner the quota (units now / target).`,
        `Jono: joukkonapin klikkaus lisää joukon jonoon, ja joukot koulutetaan lisäysjärjestyksessä. Kiintiö: klikkaus asettaa lajille tavoitteen, ja rakennus täydentää armeijaa tekemällä sitä lajia, jota on suhteessa vähiten ja johon on juuri nyt varaa. Kiintiö on voimassa kummassakin tilassa: puuttuva joukko koulutetaan seuraavaksi muun jonon edellä (jo kesken oleva saa valmistua). Vasen klikkaus +1, oikea -1 (Shift: ${SHIFT_STEP}). Joukkonapin oikea kulma näyttää itse jonottamasi, vasen kulma kiintiön (joukot nyt / tavoite).`,
      ),
    });
    this.prodModeBtn.append(this.prodModeState);
    this.rallyBox = h('div', { class: 'kokoontuminen', role: 'group', 'aria-label': tr('Rally point', 'Kokoontumispiste'), hidden: true },
      h('div', { class: 'kaskyt' }, h('div', {}, this.rallyBtn, this.clearRallyBtn, this.repeatBtn), h('div', {}, this.prodModeBtn)),
      this.rallyStatus,
    );
    this.towerGroundBtn = button(tr('Attack ground', 'Ammu kohtaan'), () => act.towerGround(), {
      key: TOWER_KEYS.ground, toggle: true,
      help: tr(
        `Then click a spot within range: the tower keeps firing at it instead of enemies until you press Stop. A tree falls in ${CATAPULT_TREE_HITS} hits, and then the tower goes back to firing on its own.`,
        `Klikkaa sitten kohta kantaman sisältä: torni ampuu sitä vihollisten sijaan, kunnes painat Seis. Puu kaatuu ${CATAPULT_TREE_HITS} osumalla, minkä jälkeen torni ampuu taas itse.`,
      ),
    });
    this.towerStopBtn = button(tr('Stop', 'Seis'), () => act.towerStop(), {
      key: TOWER_KEYS.stop,
      help: tr('Stops firing at the chosen spot. The tower fires at the nearest enemy on its own again.', 'Lopettaa kohtaan ampumisen. Torni ampuu taas itse lähintä vihollista.'),
    });
    this.towerBox = h('div', { class: 'tornikasky', role: 'group', 'aria-label': tr('Tower orders', 'Tornin käskyt'), hidden: true },
      h('div', { class: 'kaskyt' }, h('div', {}, this.towerGroundBtn, this.towerStopBtn)),
    );
    this.cancelBuildBtn = button(tr('Cancel construction', 'Peru rakentaminen'), () => act.cancelBuild(this.id), {
      key: BUILDING_ACTION_KEYS.cancelBuild,
      help: tr(
        'Cancel this unfinished site and free the space. The unbuilt share of the cost is refunded, as are paid items in its training queue.',
        'Peruu keskeneräisen työmaan ja vapauttaa paikan. Rakentamaton osuus hinnasta palautetaan, samoin jonon jo maksetut kohdat.',
      ),
    });
    this.promote = new PromoteBox(() => act.promote(this.id), true);
    this.pigeons = new PigeonBox(faction, () => act.trainPigeon(this.id));
    this.making.append(this.verb, this.unfinished, this.shop.el, this.shop.detail, this.repeatMark, this.queueTitle, queue, this.rows);
    this.site.append(this.siteText, h('i', { class: 'palkki' }, this.siteBar), this.siteHelp, this.cancelBuildBtn);
    this.el = h('section', { class: 'pergamentti paneeli rakennus', 'aria-label': tr('Selected building', 'Valittu rakennus'), hidden: true },
      h('header', {}, this.title, h('i', { class: 'palkki vihrea' }, this.hpBar), this.hp), this.pigeons.el,
      h('div', { class: 'vieritys' }, this.site, this.note, this.towerStatus, this.making, this.promote.el), this.rallyBox, this.towerBox);
  }

  update(s: BuildingState | null): void {
    show(this.el, s !== null);
    if (!s) return;
    const fi = getLang() === 'fi';
    const b = s.building, all = s.all, many = all.length > 1;
    this.id = b.id;
    setText(this.title, BUILDING_NAMES[b.kind] + (many ? ` ×${all.length}` : ''));
    const hp = all.reduce((n, x) => n + Math.min(x.maxHp, Math.ceil(x.hp)), 0), maxHp = all.reduce((n, x) => n + x.maxHp, 0);
    setText(this.hp, `${hp} / ${maxHp}`);
    setAttr(this.hpBar, 'style', `width:${percent(hp, maxHp)}%`);
    this.el.classList.toggle('heikko', hp / maxHp <= 0.35);

    const ready = all.some((x) => x.progress >= 1);
    show(this.site, !many && !ready); // monen työmaan eteneminen näkyy riveillä
    const part = Math.floor(b.progress * 100);
    // Työmaa maksetaan kokonaan, kun rakentaja aloittaa sen, joten se ei jää odottamaan varoja.
    setText(this.siteText, fi
        ? `Rakennettu ${part} %. ` + (b.builders ? `${b.builders} ${b.builders === 1 ? 'rakentaja' : 'rakentajaa'} työssä.` : 'Kukaan ei rakenna nyt.')
        : `Built ${part}%. ` + (b.builders ? `${b.builders} ${b.builders === 1 ? 'builder' : 'builders'} working.` : 'No one is building right now.'));
    setAttr(this.siteBar, 'style', `width:${part}%`);
    show(this.siteHelp, !b.builders);
    setText(this.siteHelp, tr(
      'Select a worker or the king and press Help build. You can also right-click the site.',
      'Valitse työläinen tai kuningas ja paina Auta rakentamaan. Voit myös klikata työmaata hiiren oikealla.',
    ));

    const birds = many ? null : b.pigeons ?? null; // lakka on yhden rakennuksen oma, monelle kyyhkyt tilataan tuotenapista
    this.pigeons.update(birds, birds ? s.problem('pigeon') : null);

    const { own, routes } = s.town;
    this.promote.update(own && routes ? { ...s.town, own, routes } : null, [], all.find((x) => x.progress >= 1) ?? b, s.tutorial ?? null);

    const rallyable = canRally(b.kind);
    show(this.rallyBox, rallyable);
    if (rallyable) {
      setAttr(this.rallyBtn, 'aria-pressed', String(s.rallying));
      show(this.clearRallyBtn, all.some((x) => x.rally != null));
      setAttr(this.repeatBtn, 'aria-pressed', pressedOf(all.map((x) => !!x.repeat)));
      const modes = all.map(isQuotaMode), quota = modes.every(Boolean);
      setAttr(this.prodModeBtn, 'aria-pressed', pressedOf(modes));
      setText(this.prodModeState, quota ? tr('quota', 'kiintiö') : modes.includes(true) ? tr('mixed', 'eri tiloja') : tr('queue', 'jono'));
      setText(this.rallyStatus, s.rallyLabel);
    }

    const aimable = ready && canAimTower(b.kind) && (!s.tutorial || s.tutorial.commands.attack);
    show(this.towerBox, aimable);
    show(this.towerStatus, aimable);
    if (aimable) {
      setAttr(this.towerGroundBtn, 'aria-pressed', String(!!s.towerAiming));
      const firing = all.filter((x) => x.aim).length;
      show(this.towerStopBtn, firing > 0);
      setText(this.towerStatus, firing > 0 && firing < all.length
        ? tr(`${firing}/${all.length} towers are firing at a chosen spot.`, `${firing}/${all.length} tornia ampuu valittua kohtaa.`)
        : firing
        ? tr('Firing at the chosen spot.', 'Ampuu valittua kohtaa.')
        : tr('Fires at the nearest enemy on its own.', 'Ampuu itse lähintä vihollista.'));
    }

    // Työmaan jonoon saa lisätä joukkoja, mutta kehitykset ja päivitykset odottavat valmista rakennusta.
    const kinds = [...new Set(all.flatMap((x) => offeredProducts(x.kind, s.town).filter((k) => x.progress >= 1 || isUnit(k))))];
    show(this.making, kinds.length > 0);
    show(this.unfinished, !ready);
    const note = b.kind === 'knowledgeTower' && ready && !kinds.length
      ? tr('Everything has been researched. It is kept even if the tower falls.', 'Kaikki on kehitetty. Taidot säilyvät, vaikka torni tuhoutuisi.')
      : NOTES[b.kind] ?? BUILDING_HELP[b.kind];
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
      const makers = makersOf(all, k), joint = mergeProduction(makers), quota = usesQuota(joint, k);
      const have = isUnit(k) ? s.armyCount?.(k as UnitKind) ?? 0 : 0;
      return [k, {
        cost: info?.cost ?? { gold: 0, wood: 0 }, food: info?.food ?? 0, seconds: info?.seconds ?? 0, timeLabel: timeLabel(k),
        // Kiintiön tavoitetta saa muuttaa, vaikka varat eivät juuri nyt riittäisi: tuotanto odottaa varoja.
        problem: quota ? (s.problem(k)?.lacks.length ? null : s.problem(k)) : s.problem(k),
        key: makers[0] && productKey(makers[0].kind, k),
        counter: productCounter(joint, k, have),
        ...(isUpgrade(k) && info ? { name: `${productName(k)}, ${tr('lvl', 'taso')}\u00a0${info.level}` } : {}),
      }];
    })));
    show(this.queue, !many);
    show(this.rows, many);
    if (many) { this.updateRows(all); return; }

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
      ? (fi ? `Jono (${b.queue.length}/${QUEUE_MAX}). Maksetaan alkaessa. Klikkaus peruu.` : `Queue (${b.queue.length}/${QUEUE_MAX}). Paid on start. Click to cancel.`)
      : tr('Queue is empty', 'Jono on tyhjä'));
    const upgrading = b.kind === 'archerTower' || b.queue.some((q) => isBuildingUpgrade(q.kind)); // päivityksen aikana jonoon ei mahdu muuta
    const slots = Math.min(SLOT_SHOW, upgrading ? b.queue.length : Math.max(SLOT_MIN, b.queue.length));
    show(this.queueTitle, slots > 0);
    const more = b.queue.length - SLOT_SHOW;
    show(this.queueMore, more > 0);
    setText(this.queueMore, more > 0 ? `+${more}` : '');
    this.slots.forEach((slot, i) => {
      const q = b.queue[i];
      show(slot.el, i < slots);
      // Ei disabled-tilaa, katso panel.ts.
      setAttr(slot.el, 'aria-disabled', String(!q));
      slot.el.classList.toggle('tyhja', !q);
      slot.el.classList.toggle('maksamaton', !!q?.unpaid);
      slot.el.classList.toggle('kiintio', !!q?.quota);
      if (slot.name.dataset.kind !== (q?.kind ?? '')) {
        slot.name.dataset.kind = q?.kind ?? '';
        const pic = q && this.pictures.get(q.kind)?.cloneNode(true);
        slot.name.replaceChildren(...(pic ? [pic] : q ? [productName(q.kind)] : []));
      }
      const what = q && (q.quota ? (fi ? `Kiintiö: ${productName(q.kind)}. Klikkaus peruu, mutta kiintiö lisää sen takaisin, kunnes tavoite täyttyy. Laske tavoitetta, jos et halua sitä.` : `Quota: ${productName(q.kind)}. Clicking cancels it, but the quota adds it back until the target is met. Lower the target if you do not want it.`)
        : q.unpaid
        ? (fi ? `Peru: ${productName(q.kind)}. Ei vielä maksettu.` : `Cancel: ${productName(q.kind)}. Not paid yet.`)
        : (fi ? `Peru: ${productName(q.kind)}. Jäljellä oleva osuus palautetaan.` : `Cancel: ${productName(q.kind)}. Remaining cost is refunded.`));
      setAttr(slot.el, 'title', what ?? ''); setAttr(slot.el, 'aria-label', what ?? tr('Empty slot', 'Tyhjä paikka'));
      show(slot.bar.parentElement!, !!q && i === 0);
      setAttr(slot.bar, 'style', `width:${q ? Math.round(q.progress * 100) : 0}%`);
    });
  }

  /** Monta valittua: rivi rakennusta kohti kertoo, mitä on tekeillä ja montako odottaa. Klikkaus valitsee vain sen rakennuksen. */
  private updateRows(all: readonly BuildingView[]): void {
    const total = all.reduce((n, b) => n + b.queue.length, 0);
    show(this.repeatMark, all.some((b) => b.repeat));
    setText(this.repeatMark, all.every((b) => b.repeat) ? tr('\u21bb Repeat on', '\u21bb Toisto päällä') : tr('\u21bb Repeat on in some', '\u21bb Toisto päällä osassa'));
    show(this.queueTitle, true);
    setText(this.queueTitle, tr(`In queues: ${total}. Each building gets the order.`, `Jonoissa ${total}. Käsky menee jokaiselle.`));
    while (this.rowDoms.length < all.length) {
      const row = new Row((id) => this.act.pickBuilding(id), this.pictures);
      this.rowDoms.push(row);
      this.rows.append(row.el);
    }
    this.rowDoms.forEach((row, i) => row.update(all[i] ?? null, i + 1));
  }
}

/** Kytkimen tila monelle rakennukselle: kaikilla, ei millään tai vain osalla. */
const pressedOf = (on: readonly boolean[]): string => (on.every(Boolean) ? 'true' : on.includes(true) ? 'mixed' : 'false');

/** Yksi rakennus monen valinnassa. */
class Row {
  readonly el: HTMLButtonElement;
  private id = -1;
  private picture = h('span', { class: 'nimi' });
  private text = h('span', { class: 'teksti' });
  private more = h('span', { class: 'lisaa' });
  private bar = h('b');
  constructor(pick: (id: number) => void, private pictures: ReadonlyMap<ProductKind, HTMLElement | null>) {
    this.el = h('button', { type: 'button', onclick: () => pick(this.id) }, this.picture, this.text, this.more, h('i', { class: 'palkki' }, this.bar));
  }
  update(b: BuildingView | null, nth: number): void {
    show(this.el, b !== null);
    if (!b) return;
    this.id = b.id;
    const q = b.queue[0], site = b.progress < 1, part = Math.floor((site ? b.progress : q?.progress ?? 0) * 100);
    if (this.picture.dataset.kind !== (q?.kind ?? '')) {
      this.picture.dataset.kind = q?.kind ?? '';
      const pic = q && this.pictures.get(q.kind)?.cloneNode(true);
      this.picture.replaceChildren(...(pic ? [pic] : []));
    }
    const waiting = site ? b.queue.length : Math.max(0, b.queue.length - 1);
    const now = site ? tr(`under construction ${part}%`, `rakenteilla ${part} %`)
      : !q ? tr('idle', 'ei tekemistä')
      : q.unpaid ? tr(`${productName(q.kind)}, waiting for resources`, `${productName(q.kind)}, odottaa varoja`)
      : `${productName(q.kind)} ${part}${tr('%', '\u00a0%')}`;
    setText(this.text, `${nth}. ${now}`);
    setText(this.more, waiting ? `+${waiting}` : '');
    setAttr(this.bar, 'style', `width:${part}%`);
    const queued = waiting ? tr(` ${waiting} more in queue.`, ` Lisäksi ${waiting} jonossa.`) : '';
    const help = `${BUILDING_NAMES[b.kind]} ${nth}: ${now}.${queued} ${tr('Click to select only this building.', 'Klikkaus valitsee vain tämän rakennuksen.')}`;
    setAttr(this.el, 'title', help); setAttr(this.el, 'aria-label', help);
  }
}
