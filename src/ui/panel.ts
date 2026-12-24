// Vasemman alakulman paneeli: valitut joukot tai rakennus, ja pikavalinnat.
import { UPGRADE_GENITIVE_FI, UPGRADE_NAMES_EN, getLang, grouped, localizedRecord, tr } from '../i18n';
import { AUTO_REPAIR, BUILDINGS, CATAPULT_TREE_HITS, SHIELD_WALL, isCarrier, isShip, SEA_MINE } from '../sim/data';
import { sketches, usesBow } from '../sim/units';
import type { BuildingKind, Faction, GameView, MapKind, MineView, OwnView, SpellKind, TutorialPermissions, UnitKind, UpgradeKind } from '../sim/types';
import { BuildingPanel, type BuildingActions, type BuildingState } from './building-panel';
import { MinePanel } from './mine-panel';
import type { AreaAction } from './area';
import { button, h, setAttr, setButtonLabel, setText, show } from './dom';
import { BUILD_GROUPS, buildOptions, isBuilder, type Resource, type Shortage } from './economy';
import { BUILD_KEYS, BUILD_TAB_KEYS, CARRIER_KEYS, COMBAT_KEYS, QUICK_KEYS, REPEAT_KEY, SPECIAL_KEYS, STANCE_KEYS, UNIT_KEYS, WORKER_KEYS } from './hotkeys';
import { buildingPicture, unitPicture } from './icons';
import { wadingCost } from './sea';
import { autocastOf, canAttack, canAttackGround, fellsTrees, isArmed, isSoldier, KIND_ORDER, loadsOf, recipients, returnsLoad, summarize, type Activity, type Intent, type Carrier, type Requested, type Switch } from './logic';
import { cloakLeft, HIDDEN_TEXT, type CloakLeft } from './magic';
import { PromoteBox } from './promote';
import { MagicPanel, showAuto, type MagicActions } from './magic-panel';
import { buildHelp, BUILDING_NAMES, cap, KIND_NAMES, percent } from './names';
import { PanelFit } from './panel-fit';
import { commandCells, gridArea, type Command } from './command-grid';
import { cargoText, holdLine, STANCE_UI } from './panel-text';
import { gatherLabel, returnLabel } from './queue';
import { Shop, type Offer } from './shop';
import { StatLine, unitStats } from './unit-stats';

const STATE_NAMES: Record<Activity, string> = localizedRecord(
  {
    idle: 'idle', moving: 'moving', fighting: 'fighting', blocked: 'blocked, awaiting orders',
    gold: 'gathering gold', wood: 'gathering wood', build: 'building', repair: 'repairing', dismantle: 'dismantling', follow: 'following',
    riders: 'waiting for passengers', shuttle: "shuttling the workers' loads", unload: 'unloading the hold',
  },
  {
    idle: 'paikallaan', moving: 'liikkuu', fighting: 'taistelee', blocked: 'este edessä, odottaa käskyä',
    gold: 'hakee kultaa', wood: 'hakee puuta', build: 'rakentaa', repair: 'korjaa', dismantle: 'purkaa', follow: 'seuraa',
    riders: 'odottaa kyytiläisiä', shuttle: 'sukkuloi työläisten kuormia', unload: 'purkaa kuormia',
  },
);
const TIGHT = 3; // tätä useampi laji näytetään kahdessa palstassa
const MANY = 8;  // tätä useammasta ei leveimmässäkään paneelissa näytetä jokaisen arvoja

/** Kotiinpaluun nappi: maajoukot palaavat päärakennukselle, laivat telakalle, ja sukellusvene ja tiedustelulaiva vievät sinne piirroksensa. */
export const homeKind = (units: readonly Pick<OwnView, 'kind'>[]): 'land' | 'ships' | 'mapShips' =>
  units.length > 0 && units.every((u) => isShip(u.kind) && sketches(u.kind)) ? 'mapShips' : units.length > 0 && units.every((u) => isShip(u.kind)) ? 'ships' : 'land';
const HOME_TEXT: Record<'land' | 'ships' | 'mapShips', { label: string; help: string }> = {
  get land() { return { label: tr('Return home when done', 'Palaa kotiin, kun valmis'), help: tr('After finishing orders, the unit returns to the nearest main building.', 'Joukko palaa käskyn jälkeen itse lähimmän päärakennuksen luo.') }; },
  get ships() { return { label: tr('Return to shipyard when done', 'Palaa telakalle, kun valmis'), help: tr('After finishing orders, the ship sails back to your nearest shipyard.', 'Laiva purjehtii käskyn jälkeen itse lähimmälle omalle telakalle.') }; },
  get mapShips() { return { label: tr('Return to shipyard when done', 'Palaa telakalle, kun valmis'), help: tr('After finishing orders, the ship sails back to your nearest shipyard and hands over its map there.', 'Laiva purjehtii käskyn jälkeen lähimmälle omalle telakalle ja luovuttaa piirroksensa siellä.') }; },
};

/** ground = joukkojen maahan ampuminen (G), towerGround = valitun tykkitornin maapiste (G), patrol = partio (P). */
export type Aim = null | 'move' | 'attack' | 'ground' | 'fight' | 'patrol' | 'follow' | 'unload' | 'mine' | 'rally' | 'towerGround';

export interface PanelActions extends BuildingActions, MagicActions {
  order(intent: Intent): void;
  aim(mode: 'move' | 'attack' | 'ground' | 'fight' | 'patrol' | 'unload' | 'mine'): void;
  cycleStance(step: 1 | -1): void; // tulitilanappi: vasen klikkaus eteenpäin, oikea taaksepäin
  toggleHold(): void;
  toggleReturn(): void;
  toggleUnitRepeat(): void;
  toggleBurrow(): void;
  toggleShieldWall(): void;
  toggleLand(): void;
  toggleTrap(key: 'trap' | 'trapAll'): void;
  gather(what: Resource): void;
  assist(): void;
  repair(): void;
  dismantle(): void;
  build(kind: BuildingKind): void;
  onlyKind(kind: UnitKind): void;
  commander(): void;
  leaders(): void;
  soldiers(): void;
  idleScout(): void;
  idleWorker(): void;
}

/** Kaikki, mistä paneeli piirretään. */
export interface PanelState {
  units: readonly OwnView[];
  own: readonly OwnView[];
  tick: number;
  casting: SpellKind | null; // loitsu, jolle etsitään kohdetta
  repairing: boolean;        // korjattavaa rakennusta etsitään
  dismantling?: boolean;     // purettavaa rakennusta etsitään
  building: BuildingState | null;
  mine: MineView | null;
  requested: ReadonlyMap<number, Requested>;
  /** Oppilaan ylennysnappia varten. */
  scene?: Pick<GameView, 'own' | 'buildings' | 'routes' | 'resources'>;
  aim: Aim;
  areaMode?: AreaAction | null;
  queue: { labels: string[]; count: number } | null; // valittujen tiedetyt käskyt, nykyinen ensin
  collected: string[]; // Shift pohjassa kerätyt, vielä lähettämättömät
  placing: BuildingKind | null;
  buildProblem(kind: BuildingKind): Shortage | null; // miksi rakennusta ei voi aloittaa
  hasSite: boolean;      // onko jokin oma rakennus kesken
  upgrades: Record<UpgradeKind, number> | null; // null = kehityksestä ei vielä kerrota
  messengerFrom: string; // kenen luota lähetti lähtee (suomessa genetiivi)
  burrowNext: boolean;   // kaivautuuko vai nouseeko M.O.L.E seuraavasta painalluksesta
  landNext: boolean;     // laskeutuuko vai nouseeko griippiratsastaja seuraavasta painalluksesta
  carrier: Carrier | null; // kuka vie seuraavan käskyn kaukaisille
  leaders: number;       // kuningas ja minikomentajat
  soldiers: number;
  idleScouts: number;
  idleWorkers: number;
  tutorial?: TutorialPermissions | null;
  mapKind?: MapKind; // puuttuu = 'classic'
  wading?: number;       // kuinka moni valituista kahlaa rantavedessä
}

const WALL_CUT = Math.round((1 - SHIELD_WALL.arrows) * 100);
const switchText = (s: Switch): string => {
  const fi = getLang() === 'fi';
  return (s.tally === 'all' ? (fi ? 'päällä' : 'on') : s.tally === 'some' ? `${fi ? 'päällä' : 'on'} ${s.count} / ${s.of}` : (fi ? 'pois' : 'off'))
    + (s.onWayOn ? (fi ? ', päälle matkalla' : ', turning on') : '')
    + (s.onWayOff ? (fi ? ', pois matkalla' : ', turning off') : '');
};
/** Kapeaan nappiin, jonka paikka ja koko eivät vaihdu. Koko tila on napin vihjeessä. */
const shortSwitch = (s: Switch): string => (s.onWayOn ? tr('on…', 'päälle…') : s.onWayOff ? tr('off…', 'pois…') : s.tally === 'some' ? `${s.count} / ${s.of}` : switchText(s));
function setSwitch(b: HTMLElement, value: HTMLElement, s: Switch, short = false): void {
  setAttr(b, 'aria-pressed', s.tally === 'all' ? 'true' : s.tally === 'some' ? 'mixed' : 'false');
  b.classList.toggle('tulossa', s.onWayOn + s.onWayOff > 0);
  setText(value, short ? shortSwitch(s) : switchText(s));
}

/** Näkymättömyyden jäljellä oleva aika: palkki ja sekunnit kunnon vieressä. null piilottaa. */
class CloakTime {
  private fill = h('b');
  readonly bar = h('i', { class: 'palkki peite' }, this.fill);
  readonly text = h('span', { class: 'kunto peiteaika' });
  set(c: CloakLeft | null): void {
    show(this.bar, !!c); show(this.text, !!c);
    if (!c) return;
    setAttr(this.fill, 'style', `width:${Math.round(c.part * 100)}%`);
    setText(this.text, `${c.seconds} s`);
    setAttr(this.text, 'aria-label', tr(`Invisible for ${c.seconds} seconds`, `Näkymätön vielä ${c.seconds} sekuntia`));
  }
}

/** Numeroitu lista käskyistä yhdellä tai kahdella rivillä. */
class QueueList {
  private title = h('b');
  private list = h('ol');
  readonly el: HTMLElement;
  constructor(cls: string) { this.el = h('div', { class: `jonolista ${cls}`, hidden: true }, this.title, ' ', this.list); }
  set(title: string, labels: readonly string[], first: number): void {
    show(this.el, labels.length > 0);
    setText(this.title, title);
    const key = `${first}|${labels.join('|')}`;
    if (this.list.dataset.key === key) return;
    this.list.dataset.key = key;
    setAttr(this.el, 'title', labels.map((t, n) => `${first + n}. ${t}`).join('\n')); // rakentajan paneelissa jono on yhdellä rivillä
    this.list.replaceChildren(...labels.map((t, n) => h('li', {}, `${first + n}. ${t}`)));
  }
}

export class Panel {
  readonly el: HTMLElement;
  private box: HTMLElement;
  private titleText = h('span');
  private titlePic = h('span', { class: 'otsikko-kuva', 'aria-hidden': 'true', hidden: true });
  private titlePicKey = '';
  private title = h('h2', {}, this.titlePic, this.titleText);
  private soloStats = new StatLine(true);
  private rows = new Map<UnitKind, { row: HTMLElement; name: HTMLElement; cells: HTMLElement; hp: HTMLElement; cloak: CloakTime; stats: StatLine }>();
  private live = h('span', {
    class: 'merkki yhteys',
    title: tr('Unit is near the king, a commander, or a friendly building. Obeys immediately.', 'Joukko on lähellä kuningasta, komentajaa tai omaa rakennusta. Se tottelee heti.'),
  });
  private known = h('span', {
    class: 'merkki vanha',
    title: tr('Unit is far away. You only see its last known position and health. Orders go by messenger.', 'Joukko on kaukana. Näet vain paikan ja kunnon, jotka viimeksi tiedettiin. Käskyn vie viestinviejä.'),
  });
  private missing = h('span', {
    class: 'merkki kateissa',
    title: tr('The unit has not returned in time or could not be found.', 'Joukko ei ole palannut arvioidussa ajassa tai sitä ei löytynyt.'),
  });
  private state = h('p', { class: 'tila' });
  private soloHp = h('span', { class: 'kunto' });
  private soloFill = h('b');
  private soloBar = h('i', { class: 'palkki vihrea' }, this.soloFill);
  private soloCloak = new CloakTime();
  private solo = h('div', { class: 'kunnot' }, this.soloBar, this.soloHp, this.soloCloak.bar, this.soloCloak.text);
  private queue = new QueueList('');
  private collected = new QueueList('uusi');
  private awaiting = h('p', { class: 'matkalla', title: tr('The messenger will report back whether the order was delivered.', 'Viestinviejä kertoo palattuaan, menikö käsky perille.') });
  private farRow: HTMLElement;
  private combat = h('div', { class: 'taistelu' });
  private commands: HTMLElement;
  private cells: Record<Command, HTMLButtonElement>;
  private repeatHelp: string;
  private assistHelp: string;
  private stanceBtn: HTMLButtonElement;
  private stanceNote = h('small');
  private holdBtn: HTMLButtonElement;
  private holdState = h('span', { class: 'arvo' });
  private aims: Record<'move' | 'attack' | 'ground' | 'fight' | 'patrol', HTMLButtonElement>;
  private unload: HTMLButtonElement;
  private cargo = h('p', { class: 'tila kyydissa' });
  private loads = h('p', { class: 'tila ruuma' }); // autolautan ruumassa olevat työläisten kuormat
  private queryBtn: HTMLButtonElement;
  private gathers: HTMLButtonElement[];
  private assistRow: HTMLElement;
  private assistBtn: HTMLButtonElement;
  private repairBtn: HTMLButtonElement;
  private attackHelp: string;
  private repairHelp = '';
  private gatherHelp: string[] = [];
  private dismantleBtn: HTMLButtonElement;
  private hidden = h('p', { class: 'tila nakymaton' });
  private magic: MagicPanel;
  private promote: PromoteBox;
  private home: HTMLButtonElement;
  private homeState = h('span', { class: 'arvo' });
  private repeat: HTMLButtonElement;
  private repeatState = h('span', { class: 'arvo' });
  private burrow: HTMLButtonElement;
  private burrowState = h('span', { class: 'arvo' });
  private shieldWall: HTMLButtonElement;
  private shieldWallState = h('span', { class: 'arvo' });
  private land: HTMLButtonElement;
  private landState = h('span', { class: 'arvo' });
  private trap: HTMLButtonElement;
  private trapState = h('span', { class: 'arvo' });
  private trapAll: HTMLButtonElement;
  private trapAllState = h('span', { class: 'arvo' });
  private mineBtn: HTMLButtonElement;
  private kinds = h('div', { class: 'lajit' });
  private gear = h('p', { class: 'tila' });
  private buildBox: HTMLElement;
  private shops: Shop<BuildingKind>[]; // yksi ryhmää kohti
  private tabs: HTMLButtonElement[];
  private tabRow: HTMLElement;
  private tab = 0;
  private lastPlacing: BuildingKind | null = null;
  private last: PanelState | null = null;
  private soldierBtn: HTMLButtonElement;
  private scoutBtn: HTMLButtonElement;
  private workerBtn: HTMLButtonElement;
  private quick: HTMLElement;
  private leaderBtn: HTMLButtonElement;
  private workerCount = h('b', { class: 'maara' });
  private building: BuildingPanel;
  private mine: MinePanel;
  private fit: PanelFit;

  constructor(private faction: Faction, act: PanelActions, initialTab = 0) {
    this.tab = initialTab;
    this.aims = {
      move: button(tr('Move', 'Liiku'), () => act.aim('move'), { toggle: true, key: UNIT_KEYS.move, help: tr('Then click a destination on the map. Right-clicking does this directly.', 'Klikkaa sitten kartalta määränpää. Oikea klikkaus kartalle tekee saman suoraan.') }),
      attack: button(tr('Attack area', 'Hyökkää alueelle'), () => act.aim('attack'), {
        toggle: true, key: COMBAT_KEYS.attack,
        help: tr('Then click an enemy to attack it, or the map to attack everyone in the area. Click your own or an ally\'s unit or building to destroy it. Double-click or double-press A to drag a custom circle area.',
          'Klikkaa sitten vihollista, niin joukot hyökkäävät sen kimppuun, tai karttaa, niin ne hyökkäävät kaikkien alueella olevien kimppuun. Oman tai liittolaisen joukon tai rakennuksen klikkaus tuhoaa sen. Tuplaklikkaus tai tupla-A avaa vedettävän ympyräalueen.'),
      }),
      ground: button(tr('Attack ground', 'Ammu kohtaan'), () => act.aim('ground'), { toggle: true, key: COMBAT_KEYS.ground }),
      fight: button(tr('Fight', 'Taistele'), () => act.aim('fight'), { toggle: true, key: COMBAT_KEYS.fight, help: tr('Then click a destination on the map: units stop to fight every enemy they meet on the way, whatever their stance. On arrival they return to their stance. Double-click or double-press F to sweep a dragged circle area.', 'Klikkaa sitten kartalta määränpää: joukko pysähtyy matkalla taistelemaan jokaista vihollista vastaan käytöstilasta riippumatta. Perillä se palaa käytöstilaansa. Tuplaklikkaus tai tupla-F avaa vedettävän alueen.') }),
      patrol: button(tr('Patrol', 'Partioi'), () => act.aim('patrol'), {
        toggle: true, key: UNIT_KEYS.patrol,
        help: tr('Then click the map: units patrol back and forth between here and there, fighting enemies they meet by their stance. Shift-click more points to patrol a loop. Workers repair damaged buildings along the way.',
          'Klikkaa sitten karttaa: joukot partioivat edestakaisin nykyisen paikkansa ja kohdan välillä ja taistelevat matkalla käytöstilansa mukaan. Shift-klikkauksilla lisää pisteitä kierrokseen. Työläiset korjaavat matkan varrella vaurioituneet rakennukset.'),
      }),
    };
    this.attackHelp = this.aims.attack.title;
    this.unload = button(tr('Unload', 'Pura'), () => act.aim('unload'), {
      toggle: true, key: CARRIER_KEYS.unload,
      help: tr('Then click the map: the transport goes there and sets everyone aboard down. Hold Shift to queue. To board, select units and right-click your transport.',
        'Klikkaa sitten karttaa: kuljetus menee sinne ja laskee kaikki kyydissä olevat maahan. Shift lisää jonoon. Kyytiin: valitse joukot ja klikkaa omaa kuljetusta oikealla.'),
    });
    const stop = button(tr('Stop', 'Seis'), () => act.order({ type: 'stop' }), { key: UNIT_KEYS.stop, help: tr('Stops the unit.', 'Joukko pysähtyy.') });
    this.queryBtn = button(tr('Check status', 'Kysy tilanne'), () => act.order({ type: 'query' }), { key: UNIT_KEYS.query, help: tr('A messenger visits distant units and reports their position and health.', 'Viestinviejä käy kaukaisten joukkojen luona ja kertoo palattuaan niiden paikan ja kunnon.') });
    this.gathers = [
      button(tr('Gather gold', 'Hae kultaa'), () => act.gather('gold'), { toggle: true, key: WORKER_KEYS.gatherGold, help: tr('Workers head to the nearest gold mine. Double-click or double-press G to drag a circle area.', 'Työläiset menevät lähimmälle kaivokselle. Tuplaklikkaus tai tupla-G avaa vedettävän alueen.') }),
      button(tr('Gather wood', 'Hae puuta'), () => act.gather('wood'), { toggle: true, key: WORKER_KEYS.gatherWood, help: tr('Workers head to the nearest forest. Double-click or double-press W to drag a circle area.', 'Työläiset menevät lähimpään metsään. Tuplaklikkaus tai tupla-W avaa vedettävän alueen.') }),
    ];
    this.assistBtn = button(tr('Help build', 'Auta rakentamaan'), () => act.assist(), { toggle: true, key: WORKER_KEYS.assist, help: tr('Goes to the nearest construction site. Double-click or double-press I to drag a circle area.', 'Menee lähimmälle työmaalle. Tuplaklikkaus tai tupla-I avaa vedettävän alueen.') });
    this.repairBtn = button(tr('Repair', 'Korjaa'), () => act.repair(), { toggle: true, key: WORKER_KEYS.repair, help: tr('Click a damaged building or machine, or hold and drag a circle for area repair (double-click or double-press R for area mode).', 'Klikkaa vaurioitunutta rakennusta tai konetta tai vedä ympyrä aluekorjaukselle (tuplaklikkaus tai tupla-R avaa aluetilan).') });
    this.repairBtn.classList.add('korjaus');
    this.repairHelp = this.repairBtn.title;
    this.gatherHelp = this.gathers.map((b) => b.title);
    // Pitkä painallus kosketusnäytöllä ja näppäimistön valikkonäppäin ovat selaimelle sama asia kuin oikea nappi.
    this.repairBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); act.toggleAutocast('repair'); });
    this.dismantleBtn = button(tr('Dismantle', 'Pura rakennus'), () => act.dismantle(), {
      toggle: true, key: WORKER_KEYS.dismantle,
      help: tr('Then click your own finished building: workers take it down and all the wood spent on it, upgrades included, is returned. Gold is not returned: it was the workers\' wages. More workers dismantle faster.',
        'Klikkaa sitten omaa valmista rakennusta: työläiset purkavat sen, ja kaikki siihen päivityksineen käytetty puu palautetaan. Kultaa ei palauteta, koska se oli työläisten palkka. Useampi työläinen purkaa nopeammin.'),
    });
    this.assistHelp = this.assistBtn.title;
    this.assistRow = h('div', {}, this.assistBtn, this.repairBtn, this.dismantleBtn);
    this.magic = new MagicPanel(faction, act);
    this.promote = new PromoteBox(() => act.promote(null), false);
    this.home = button(HOME_TEXT.land.label, () => act.toggleReturn(), {
      key: UNIT_KEYS.returnHome, cls: 'valinta koti', toggle: true, help: HOME_TEXT.land.help,
    });
    this.home.append(this.homeState);
    this.repeat = button(tr('Repeat orders', 'Toista käskyt'), () => act.toggleUnitRepeat(), {
      key: REPEAT_KEY.label, cls: 'valinta koti toisto', toggle: true,
      help: tr(
        'Loops the order queue: each finished order is added back to the end, so the whole queue repeats from start to finish. Build orders are not repeated.',
        'Kierrättää käskyjonoa: valmis käsky lisätään takaisin jonon perään, joten koko jono toistuu alusta loppuun. Rakennuskäskyjä ei toisteta.',
      ),
    });
    this.repeat.append(this.repeatState);
    this.repeatHelp = this.repeat.title;
    this.burrow = button('', () => act.toggleBurrow(), { key: COMBAT_KEYS.burrow, toggle: true, help: tr('Underground, M.O.L.E travels beneath units, buildings, and walls. Switching takes 1 second.', 'Maan alla M.O.L.E kulkee joukkojen, rakennusten ja muurien ali. Vaihto kestää sekunnin.') });
    this.burrow.append(this.burrowState);
    this.shieldWall = button(tr('Shield wall', 'Kilpimuuri'), () => act.toggleShieldWall(), {
      key: COMBAT_KEYS.shieldWall, toggle: true,
      help: tr(`Arrows do ${WALL_CUT}% less damage to friendly units right behind the shield bearer (within ${SHIELD_WALL.reach} tiles), but the bearer moves at half speed.`, `Nuolet tekevät ${WALL_CUT} % vähemmän vahinkoa omiin, jotka ovat aivan kilpimiehen takana (enintään ${SHIELD_WALL.reach} ruutua), mutta kilpimies kulkee puolella nopeudella.`),
    });
    this.shieldWall.append(this.shieldWallState);
    this.land = button('', () => act.toggleLand(), { key: COMBAT_KEYS.burrow, toggle: true, help: tr('On the ground the griffin heals quickly, but melee units can hit it. It takes off by itself when ordered to move.', 'Maassa griippi paranee nopeasti, mutta lähitaistelijat osuvat siihen. Liikekäskystä se nousee itse.') });
    this.land.append(this.landState);
    this.trap = button(tr('Trap', 'Ansa'), () => act.toggleTrap('trap'), { key: SPECIAL_KEYS.trap, toggle: true, help: tr('While standing still, the powder cart looks like a tree to enemies and explodes when one comes next to it. Turning this on stops a following or patrolling cart. Moving removes the disguise.', 'Paikallaan oleva ruutikärry näyttää viholliselle puulta ja räjähtää, kun vihollinen tulee viereen. Kytkeminen pysäyttää seuraavan tai partioivan kärryn. Liikkeelle lähtö poistaa naamion.') });
    this.trap.append(this.trapState);
    this.trapAll = button(tr('Messengers trigger too', 'Myös viestinviejät laukaisevat'), () => act.toggleTrap('trapAll'), { key: `Shift+${SPECIAL_KEYS.trap.toUpperCase()}`, toggle: true, cls: 'rivittyva', help: tr('Off: enemy messengers and scouts pass the trap without setting it off.', 'Pois: vihollisen viestinviejät ja tiedustelijat kulkevat ansan ohi laukaisematta sitä.') });
    this.trapAll.append(this.trapAllState);
    this.mineBtn = button(tr('Lay mines', 'Laske miinoja'), () => act.aim('mine'), { key: SPECIAL_KEYS.mine, toggle: true, help: tr(`Then click water or drag a row. A mine costs ${SEA_MINE.gold} gold when it is laid, and you can have ${SEA_MINE.max}. An idle or moving minelayer clears enemy mines within ${SEA_MINE.spotted} tiles.`, `Klikkaa sitten vettä tai vedä rivi. Miina maksaa laskettaessa ${SEA_MINE.gold} kultaa, ja niitä voi olla ${SEA_MINE.max}. Jouten oleva tai liikkuva miinalaiva raivaa vihollisen miinat ${SEA_MINE.spotted} ruudun päästä.`) });
    const commands = this.commands = h('div', { class: 'kaskyt', role: 'group', 'aria-label': tr('Orders', 'Käskyt') },
      h('div', {}, this.aims.move, this.aims.attack, this.aims.ground, this.aims.fight, ...this.gathers),
      h('div', {}, this.aims.patrol, stop, this.repeat),
      h('div', {}, this.unload),
      h('div', { class: 'lajin-oma' }, this.burrow, this.land),
      h('div', { class: 'lajin-oma' }, this.shieldWall),
      h('div', { class: 'lajin-oma' }, this.trap, this.trapAll),
      h('div', { class: 'lajin-oma' }, this.mineBtn),
      this.assistRow,
      h('div', {}, this.home)); // koko leveydellä alimpana
    const [gold, wood] = this.gathers as [HTMLButtonElement, HTMLButtonElement], { move, attack, fight, patrol } = this.aims;
    this.cells = { move, attack, fight, gold, patrol, stop, repeat: this.repeat, wood, assist: this.assistBtn, repair: this.repairBtn, dismantle: this.dismantleBtn, home: this.home };
    this.shops = BUILD_GROUPS.map((g) => new Shop(new Map(g.kinds.map((k) =>
      [k, { name: BUILDING_NAMES[k], help: buildHelp(k), picture: buildingPicture(k, faction), key: BUILD_KEYS[k] }])), (k) => act.build(k)));
    this.tabs = BUILD_GROUPS.map((g, i) => button(g.name, () => this.setTab(i), { key: BUILD_TAB_KEYS[i], cls: 'valinta' }));
    this.tabRow = h('div', { class: 'ryhma valilehdet', role: 'group', 'aria-label': tr('Building categories', 'Rakennusten ryhmät') }, ...this.tabs);
    this.buildBox = h('div', { class: 'rakenna', role: 'group', 'aria-label': tr('Build', 'Rakenna') },
      h('div', { class: 'otsikkorivi' }, h('h3', {}, tr('Build', 'Rakenna')), this.tabRow),
      h('div', { class: 'ryhmapino' }, ...this.shops.map((s) => s.el)), h('div', { class: 'ryhmapino' }, ...this.shops.map((s) => s.detail)));

    this.farRow = h('div', { class: 'tilarivi kaukana' }, this.awaiting, this.queryBtn);
    for (const k of KIND_ORDER) {
      const name = button('', () => act.onlyKind(k), { cls: 'laji', help: tr('Click to select only these.', 'Klikkaus valitsee vain nämä.') });
      const cells = h('span', { class: 'solut', 'aria-hidden': 'true' });
      const hp = h('span', { class: 'kunto' });
      const cloak = new CloakTime(), stats = new StatLine(false);
      const row = h('div', { class: 'lajirivi' }, name, cells, h('span', { class: 'lajikunto' }, hp, h('span', { class: 'lajipeite' }, cloak.text, cloak.bar)), stats.el);
      this.rows.set(k, { row, name: name.firstElementChild as HTMLElement, cells, hp, cloak, stats });
      const pic = unitPicture(k, faction);
      if (pic) name.prepend(pic);
      this.kinds.append(row);
    }

    // BAR-tyyli: yksi nappi kiertää tulitilat, ja palkin kolme osaa näyttävät, mikä on päällä.
    this.stanceBtn = button('', () => act.cycleStance(1), { key: STANCE_KEYS.cycle, cls: 'valinta tulitila bar3' });
    this.stanceBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); act.cycleStance(-1); });
    this.stanceBtn.append(this.stanceNote, h('span', { class: 'bar-ind', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')));
    this.holdBtn = button(tr('Hold position', 'Pidä paikka'), () => act.toggleHold(), {
      key: STANCE_KEYS.hold, cls: 'valinta', toggle: true,
      help: tr('Units fire at enemies within range but never chase them. Works with any stance.', 'Joukko ampuu kantamalla olevia vihollisia, mutta ei lähde perään. Toimii minkä tahansa käytöstilan kanssa.'),
    });
    this.holdBtn.append(this.holdState);
    const stances = h('div', { class: 'ryhma', role: 'group', 'aria-label': tr('Stance', 'Käytöstila') }, this.stanceBtn, this.holdBtn);

    this.combat.append(
      h('h3', {}, tr('Stance', 'Käytöstila')), stances,
    );

    this.box = h('section', { class: 'pergamentti paneeli', 'aria-label': tr('Selected units', 'Valitut joukot'), hidden: true },
      h('header', {}, this.title, h('span', { class: 'yhteydet' }, this.live, this.known, this.missing)),
      // Leveässä paneelissa (panel-fit.ts) tiedot, toimet ja käskyt ovat omissa palstoissaan.
      h('div', { class: 'vieritys' },
        h('div', { class: 'tiedot' }, this.soloStats.el, this.kinds, h('div', { class: 'tilarivi' }, this.state, this.solo), this.loads, this.cargo,
          h('div', { class: 'jonorivi' }, this.hidden, this.gear, this.queue.el, this.collected.el, this.farRow)), // rakentajan paneelissa yksi rivi
        h('div', { class: 'toimet' }, this.promote.el, ...this.magic.els, this.buildBox),
        this.combat),
      commands,
    );

    // Pikavalinnat pysyvät nurkassa paikallaan, vaikka paneelin korkeus vaihtuu.
    this.soldierBtn = button(tr('All soldiers', 'Kaikki sotilaat'), () => act.soldiers(), { key: QUICK_KEYS.soldiers, help: tr('Selects all combat units, including distant ones. Excludes commanders.', 'Valitsee kaikki taistelevat joukot, myös kaukaiset. Komentajat eivät tule mukaan.') });
    this.scoutBtn = button(tr('Idle scout', 'Vapaa tiedustelija'), () => act.idleScout(), { key: QUICK_KEYS.idleScout, help: tr('Cycles through idle scouts.', 'Valitsee vuorotellen tiedustelijat, joilla ei ole tehtävää.') });
    this.workerBtn = button(tr('Idle worker', 'Vapaa työläinen'), () => act.idleWorker(), { key: QUICK_KEYS.idleWorker, help: tr('Cycles through idle workers.', 'Valitsee vuorotellen työläiset, joilla ei ole työtä.') });
    this.workerBtn.append(this.workerCount);
    this.leaderBtn = button(tr('Commanders', 'Komentajat'), () => act.leaders(), { key: QUICK_KEYS.commanders, help: tr('Cycles through the king and commanders and centers on them.', 'Valitsee vuorotellen kuninkaan ja komentajat ja näyttää heidät kartalla.') });
    this.building = new BuildingPanel(faction, act);
    this.mine = new MinePanel();
    this.el = h('div', { class: 'kulma revittu' }, this.box, this.building.el, this.mine.el,
      this.quick = h('div', { class: 'pergamentti pikavalinnat', role: 'group', 'aria-label': tr('Select units', 'Valitse joukot') },
        button(tr('King', 'Kuningas'), () => act.commander(), { key: QUICK_KEYS.king, help: tr('Selects the king. Click again to center on them.', 'Valitsee kuninkaan. Toinen klikkaus näyttää hänet kartalla.') }),
        this.leaderBtn, this.soldierBtn, this.workerBtn, this.scoutBtn));
    // Kaksisanaisen nimen viimeinen sana ja näppäin ovat yhdessä: rakentajan paneelissa nimi on silloin aina enintään kaksi riviä (style.css).
    for (const el of this.quick.querySelectorAll('.nimi')) {
      const [, first, rest] = /^(\S+ )(\S+ \(.*)$/.exec(el.textContent) ?? [];
      if (first && rest) el.replaceChildren(first, h('span', { class: 'pari' }, rest));
    }
    this.fit = new PanelFit(this.el);
  }

  get currentTab(): number { return this.tab; }

  /** Otsikon kuvake: avain on "laji|faction", tyhjä piilottaa sen. */
  private setTitlePicture(key: string): void {
    if (key === this.titlePicKey) return;
    this.titlePicKey = key;
    const [kind, faction] = key.split('|') as [UnitKind, Faction];
    const pic = key ? unitPicture(kind, faction) : null;
    this.titlePic.replaceChildren(...(pic ? [pic] : []));
    show(this.titlePic, pic !== null);
  }

  setTab(index: number): void {
    if (index < 0 || index >= BUILD_GROUPS.length) return;
    this.tab = index;
    if (this.last) this.updateBuild(this.last);
  }

  /** Muokkaustilan työkalut paneelin tilalle. null palauttaa paneelin. */
  setEditor(el: HTMLElement | null): void {
    this.editor = el;
    this.el.classList.toggle('muokataan', el !== null);
    if (el) this.el.prepend(el);
  }

  update(state: PanelState): void {
    this.draw(state);
    const { units, building, mine } = state;
    if (this.editor) this.fit.update(this.editor, 'muokkaus');
    else if (units.length) this.fit.update(this.box, units.length === 1 ? `${units[0]!.id}` : [...new Set(units.map((u) => u.kind))].sort().join()); // kaatuminen taistelussa ei vaihda leveyttä
    else this.fit.update(building ? this.building.el : mine ? this.mine.el : null, building ? `r${building.all.map((b) => b.id).join()}` : 'kaivos');
  }
  private editor: HTMLElement | null = null;

  private draw(state: PanelState): void {
    const fi = getLang() === 'fi';
    const { units, requested, aim } = state;
    // Ei disabled-tilaa: sellainen nappi nielisi hiiren noston, jos valintalaatikko päättyy sen päälle.
    setAttr(this.soldierBtn, 'aria-disabled', String(!state.soldiers));
    setAttr(this.scoutBtn, 'aria-disabled', String(!state.idleScouts));
    setAttr(this.workerBtn, 'aria-disabled', String(!state.idleWorkers));
    setAttr(this.leaderBtn, 'aria-disabled', String(state.leaders < 2)); // aina paikallaan: napit eivät siirry, kun komentaja syntyy tai kaatuu
    show(this.workerCount, state.idleWorkers > 0);
    setText(this.workerCount, String(state.idleWorkers));
    this.building.update(units.length ? null : state.building);
    this.mine.update(units.length || state.building ? null : state.mine);
    this.last = state;
    show(this.box, units.length > 0);
    if (!units.length) return;
    const s = summarize(units, requested);

    const name = KIND_NAMES[units[0]!.kind][0];
    setText(this.titleText, s.total > 1
      ? (fi ? `${s.total} valittuna` : `${s.total} selected`)
      : s.thralls.length ? `${tr('Controlled', 'Hallittu')} ${name}` : cap(name));
    // Kuvake ja arvot kertovat yhdestä lajista. Monta lajia: otsikossa vain määrä, ja arvot ovat lajiriveillä.
    const first = units[0]!;
    const oneKind = s.total === 1 || (s.kinds.length === 1 && !s.thralls.length);
    const faction = first.thrall?.faction ?? this.faction;
    this.setTitlePicture(oneKind ? `${first.kind}|${faction}` : '');
    show(this.soloStats.el, s.total === 1);
    if (s.total === 1) this.soloStats.set(unitStats(first.kind, faction, first.thrall ? null : state.upgrades));
    this.magic.update({ units, own: state.own, tick: state.tick, casting: state.casting, requested, tutorial: state.tutorial });
    this.promote.update(state.scene ?? null, units, null, state.tutorial ?? null);
    const cloaked = units.filter((u) => u.hidden);
    show(this.hidden, cloaked.length > 0);
    if (cloaked.length) {
      setText(this.hidden, s.total === 1
        ? HIDDEN_TEXT[cloaked[0]!.hidden!]
        : (fi ? `${cloaked.length} näkymätöntä joukkoa` : `${cloaked.length} invisible units`));
    }
    this.kinds.classList.toggle('tiivis', s.kinds.length > TIGHT);
    this.kinds.classList.toggle('monta', s.kinds.length > MANY);
    for (const [kind, r] of this.rows) {
      const k = s.kinds.find((x) => x.kind === kind);
      show(r.row, !!k && s.total > 1);
      if (!k || s.total === 1) continue;
      const n = k.units.length;
      setText(r.name, `${n} ${KIND_NAMES[kind][n === 1 ? 0 : 1]}`);
      const hp = k.units.reduce((a, u) => a + u.hp, 0), max = k.units.reduce((a, u) => a + u.maxHp, 0);
      setText(r.hp, `${percent(hp, max)} %`);
      setAttr(r.hp, 'style', `--osa:${percent(hp, max)}%`);
      r.hp.classList.toggle('heikko', percent(hp, max) <= 35);
      r.cloak.set(cloakLeft(k.units, state.tick));
      r.stats.set(unitStats(kind, this.faction, state.upgrades));
      while (r.cells.childElementCount > n) r.cells.lastElementChild!.remove();
      while (r.cells.childElementCount < n) r.cells.append(h('i', {}, h('b')));
      k.units.forEach((u, i) => {
        const cell = r.cells.children[i] as HTMLElement;
        const part = percent(u.hp, u.maxHp);
        setAttr(cell, 'class', `${u.live ? '' : 'vanha'} ${part <= 35 ? 'heikko' : ''}`.trim());
        setAttr(cell.firstElementChild!, 'style', `height:${part}%`);
      });
    }

    // Yhden joukon kunto mahtuu tilan viereen.
    show(this.solo, s.total === 1);
    if (s.total === 1) {
      setText(this.soloHp, `${grouped(Math.ceil(s.hp))} / ${grouped(s.maxHp)}`);
      setAttr(this.soloFill, 'style', `width:${percent(s.hp, s.maxHp)}%`);
      this.soloCloak.set(cloakLeft(units, state.tick));
      this.solo.classList.toggle('heikko', s.hp / s.maxHp <= 0.35);
    }

    const only = (n: number): string => (n === s.total ? '' : ` ${n}`);
    show(this.live, s.live > 0); setText(this.live, `${tr('In contact', 'Yhteydessä')}${only(s.live)}`);
    show(this.known, s.known > 0); setText(this.known, `${tr('Last known', 'Viimeisin tieto')}${only(s.known)}`);
    show(this.missing, s.missing > 0); setText(this.missing, `${tr('Missing', 'Kateissa')}${only(s.missing)}`);
    const wading = state.wading ?? 0;
    setText(this.state, tr('Status: ', 'Tila: ')
      + s.states.map((x) => (x.count === s.total ? '' : `${x.count} `) + STATE_NAMES[x.state]).join(', ')
      + (s.burrow.tally === 'all' && s.burrow.of === s.total ? (fi ? ' maan alla' : ' underground') : '')
      + (s.land.tally === 'all' && s.land.of === s.total ? (fi ? ' maassa' : ' on the ground') : '')
      + (!wading ? '' : wading === s.total ? tr(' in water', ' vedessä') : tr(`, ${wading} in water`, `, ${wading} vedessä`)));
    setAttr(this.state, 'title', `${this.state.textContent ?? ''}${wading ? `. ${wadingCost()}.` : ''}`); // rakentajan paneelissa tila on yhdellä rivillä
    // Numerot ovat samat kuin kartalla. Yksittäinen käsky näkyy jo reittinä, joten siitä ei tehdä listaa.
    const q = state.queue, known = q && (q.labels.length > 1 || state.collected.length) ? q.labels : [];
    this.queue.set(q && q.count < s.total
      ? (fi ? `Käskyt (${q.count} ${q.count === 1 ? 'joukko' : 'joukkoa'}):` : `Orders (${q.count} ${q.count === 1 ? 'unit' : 'units'}):`)
      : tr('Orders:', 'Käskyt:'), known, 1);
    this.collected.set(tr('Added on Shift release:', 'Lisätään, kun päästät Shiftin:'), state.collected, known.length + 1);
    show(this.farRow, s.live < s.total || s.awaiting > 0);
    const coming = s.awaiting - s.overdue, silent = !coming && s.overdue > 0; // silent = käsky on viemättä, eikä yhdestäkään viejästä ole kuulunut
    this.awaiting.classList.toggle('kylla', coming > 0);
    this.awaiting.classList.toggle('myohassa', silent);
    const atDawn = state.own.some((u) => u.kind === 'pigeon' && !u.thrall && u.dawnFor?.some((id) => units.some((x) => x.id === id)));
    setText(this.awaiting, atDawn ? tr('Pigeon delivers the order at dawn', 'Kyyhky vie käskyn aamulla')
      : !s.awaiting ? (state.carrier === 'pigeon' ? tr('Pigeon carries the order', 'Kyyhky vie käskyn')
        : state.carrier === 'dawn' ? tr('No free messengers: a pigeon leaves at dawn', 'Ei vapaita viestinviejiä: kyyhky lähtee aamulla')
        : state.carrier === null ? tr('No free messengers', 'Ei vapaita viestinviejiä')
        : fi ? `Viestinviejä lähtee ${state.messengerFrom} luota` : `Messenger departs from the ${state.messengerFrom}`)
      : silent ? tr('No word from the messenger', 'Viejästä ei ole kuulunut') + (s.overdue === s.total ? '' : fi ? `: ${s.overdue} ${s.overdue === 1 ? 'joukko' : 'joukkoa'}` : `: ${s.overdue} ${s.overdue === 1 ? 'unit' : 'units'}`)
      : coming === s.total
        ? tr('Order on the way', 'Käsky matkalla')
        : (fi ? `Käsky matkalla ${coming} joukolle` : `Order on the way to ${coming} ${coming === 1 ? 'unit' : 'units'}`));
    this.awaiting.classList.toggle('pitka', (this.awaiting.textContent ?? '').length > 24); // rakentajan paneelissa teksti ei kavennu yhden sanan levyiseksi
    const more = state.carrier === null ? tr('Train more messengers at the town hall.', 'Kouluta lisää viestinviejiä päärakennuksessa.') : '';
    setAttr(this.awaiting, 'title', atDawn || coming ? ''
      : silent ? `${tr('The messenger may be lost or only late.', 'Viejä voi olla kadonnut tai vain myöhässä.')} ${more ? `${tr('No free messengers.', 'Ei vapaita viestinviejiä.')} ${more}` : tr('You can give the order again.', 'Voit antaa käskyn uudestaan.')}`
      : more);

    const tut = state.tutorial ?? null;
    const builders = units.every((u) => isBuilder(u.kind) && !u.thrall);
    const gather = builders && units.some((u) => u.kind === 'worker');
    const fighters = s.armed > 0 && !gather; // kuningas työläisten kanssa on rakentamassa, ei taistelemassa
    show(this.combat, fighters && (!tut || tut.commands.stance));
    show(this.queryBtn, s.live < s.total && (!tut || tut.commands.query)); // yhteydessä olevilta ei ole mitään kysyttävää
    show(this.gear, !!state.upgrades && units.some((u) => isSoldier(u.kind) && !u.thrall));
    if (state.upgrades) {
      // Jouset, nuolet ja katapultit mainitaan vain, kun ne koskevat valittuja ja tasoja on.
      const up = state.upgrades, has = (of: (k: UnitKind) => boolean): boolean => units.some((u) => of(u.kind) && !u.thrall);
      const own = [...(has(usesBow) ? ['bows', 'arrows'] as const : []), ...(has((k) => k === 'catapult') ? ['siege'] as const : [])].filter((k) => up[k] > 0);
      setText(this.gear, fi
        ? [`Aseiden taso ${up.weapons}`, `haarniskojen taso ${up.armor}`, ...own.map((k) => `${UPGRADE_GENITIVE_FI[k].toLowerCase()} taso ${up[k]}`)].join(', ')
        : [`Weapons level ${up.weapons}`, `armor level ${up.armor}`, ...own.map((k) => `${UPGRADE_NAMES_EN[k].toLowerCase()} level ${up[k]}`)].join(', '));
    }
    const digs = s.burrow.of > 0 && (!tut || tut.commands.burrow), lands = s.land.of > 0 && (!tut || tut.commands.land);
    show(this.burrow, digs); show(this.land, lands);
    show(this.burrow.parentElement!, digs || lands);
    setButtonLabel(this.land, state.landNext ? tr('Land', 'Laskeudu') : tr('Take off', 'Nouse ilmaan'), COMBAT_KEYS.burrow);
    setAttr(this.land, 'aria-pressed', s.land.tally === 'all' ? 'true' : s.land.tally === 'some' ? 'mixed' : 'false');
    this.land.classList.toggle('tulossa', s.land.onWayOn + s.land.onWayOff > 0);
    setText(this.landState, s.land.onWayOn + s.land.onWayOff
      ? tr('order on the way', 'käsky matkalla')
      : s.land.tally === 'some' ? `${tr('on the ground', 'maassa')} ${s.land.count} / ${s.land.of}` : '');
    setButtonLabel(this.burrow, state.burrowNext ? tr('Burrow underground', 'Kaivaudu maan alle') : tr('Surface', 'Nouse pintaan'), COMBAT_KEYS.burrow);
    const down = s.burrow.onWayOn + s.burrow.onWayOff;
    setAttr(this.burrow, 'aria-pressed', s.burrow.tally === 'all' ? 'true' : s.burrow.tally === 'some' ? 'mixed' : 'false');
    this.burrow.classList.toggle('tulossa', down > 0);
    setText(this.burrowState, down
      ? tr('order on the way', 'käsky matkalla')
      : s.burrow.tally === 'some' ? `${tr('underground', 'maan alla')} ${s.burrow.count} / ${s.burrow.of}` : '');
    show(this.shieldWall.parentElement!, s.shieldWall.of > 0 && (!tut || tut.commands.shieldWall));
    setSwitch(this.shieldWall, this.shieldWallState, s.shieldWall);
    show(this.trap.parentElement!, s.trap.of > 0 && (!tut || tut.commands.trap));
    setSwitch(this.trap, this.trapState, s.trap);
    setSwitch(this.trapAll, this.trapAllState, s.trapAll);
    show(this.mineBtn.parentElement!, recipients(units, 'mine').length > 0 && (!tut || tut.commands.mine));
    setAttr(this.mineBtn, 'aria-pressed', String(aim === 'mine'));
    const hasGround = units.some((u) => canAttackGround(u.kind));
    if (hasGround) {
      const others = units.some((u) => isArmed(u.kind) && !canAttackGround(u.kind));
      setAttr(this.aims.ground, 'title', (units.some((u) => fellsTrees(u.kind))
        ? (fi
          ? `Klikkaa sitten kartalta kohta: räjähtävät ampujat ja lippulaiva tulittavat sitä, kunnes annat uuden käskyn. Katapultti ja pommittaja kaatavat puun ${CATAPULT_TREE_HITS} osumalla ja lopettavat sitten.`
          : `Then click a spot on the map: explosive units and the flagship keep firing at it until given a new order. Catapults and bombers clear a tree in ${CATAPULT_TREE_HITS} hits and then stop.`)
        : tr('Then click a spot on the map: explosive units and the flagship keep firing at it until given a new order.', 'Klikkaa sitten kartalta kohta: räjähtävät ampujat ja lippulaiva tulittavat sitä, kunnes annat uuden käskyn.'))
        + (others ? tr(' Other selected units ignore this order.', ' Muut valitut eivät tottele tätä käskyä.') : '')
        + ` ${tr('Shortcut', 'Pikanäppäin')} ${COMBAT_KEYS.ground.toUpperCase()}.`);
    }
    const areaMode = state.areaMode ?? null;
    // Vakooja paljastuu iskiessään, joten nappi varoittaa siitä ennen käskyä.
    setAttr(this.aims.attack, 'title', (units.some((u) => u.kind === 'spy') ? tr('A spy is revealed to the enemy for 8 seconds each time it strikes. ', 'Vakooja paljastuu viholliselle 8 sekunniksi joka iskusta. ') : '') + this.attackHelp);
    const strikers = units.some((u) => canAttack(u.kind)); // myös työläiset ja vakoojat, joilla ei ole käytöstilaa
    for (const [k, b] of Object.entries(this.aims)) {
      const allowed = !tut || (k === 'move' ? tut.commands.move : k === 'attack' || k === 'ground' ? tut.commands.attack : k === 'patrol' ? tut.commands.patrol : tut.commands.fight);
      show(b, allowed && (k === 'move' || k === 'patrol' || (k === 'attack' && strikers) || (fighters && (k !== 'ground' || hasGround))));
      const isArea = (k === 'attack' && areaMode === 'attack') || (k === 'fight' && areaMode === 'fight');
      setAttr(b, 'aria-pressed', String(aim === k || isArea));
      b.classList.toggle('alue', isArea);
    }
    this.gathers.forEach((b, idx) => {
      show(b, gather && (!tut || tut.commands.gather));
      const what = idx === 0 ? 'gold' : 'wood', key = idx === 0 ? WORKER_KEYS.gatherGold : WORKER_KEYS.gatherWood;
      const back = gather && returnsLoad(units, what); // kuorma olalla: sama nappi palauttaa sen
      setButtonLabel(b, back ? returnLabel(what) : gatherLabel(what), key);
      setAttr(b, 'title', back
        ? `${what === 'gold' ? tr('Workers take the gold they carry to the nearest town hall.', 'Työläiset vievät kantamansa kullan lähimpään päärakennukseen.')
          : tr('Workers take the wood they carry to the nearest town hall or lumber mill.', 'Työläiset vievät kantamansa puun lähimpään päärakennukseen tai sahalle.')} ${tr('Right-clicking the building does the same.', 'Saman tekee rakennuksen klikkaus oikealla napilla.')} ${tr('Shortcut', 'Pikanäppäin')} ${key.toUpperCase()}.`
        : this.gatherHelp[idx]!);
      const isArea = (idx === 0 && areaMode === 'gatherGold') || (idx === 1 && areaMode === 'gatherWood');
      setAttr(b, 'aria-pressed', String(isArea));
      b.classList.toggle('alue', isArea);
    });
    const fixed = builders && !tut; // opetuksessa näkyy vain osa käskyistä, joten ne asetellaan peräkkäin
    this.placeCommands(fixed, gather);
    const canAssist = state.hasSite || areaMode === 'assist';
    show(this.assistBtn, (fixed || canAssist) && (!tut || tut.commands.assist)); // paikka säilyy, kun työmaa valmistuu
    setAttr(this.assistBtn, 'aria-disabled', String(!canAssist));
    setAttr(this.assistBtn, 'title', (canAssist ? '' : tr('No building under construction. ', 'Yhtään rakennusta ei ole kesken. ')) + this.assistHelp);
    setAttr(this.assistBtn, 'aria-pressed', String(areaMode === 'assist'));
    this.assistBtn.classList.toggle('alue', areaMode === 'assist');
    show(this.repairBtn, !tut || tut.commands.repair); // näkyy ilman vaurioitakin, jotta automaattikorjauksen voi kytkeä etukäteen
    if (builders) setAttr(this.repairBtn, 'title', this.repairHelp + showAuto(this.repairBtn, autocastOf(units, requested, 'repair'), 'repair', tr('automatic repair', 'automaattikorjaus'),
      fi ? `työläinen korjaa omat rakennukset ja koneet ${AUTO_REPAIR.reach} ja kuningas ${AUTO_REPAIR.kingReach} ruudun päästä, kun lähellä ei ole vihollisia ja kultaa ja puuta on vähintään ${AUTO_REPAIR.reserve}`
        : `workers repair your buildings and machines within ${AUTO_REPAIR.reach} tiles and the king within ${AUTO_REPAIR.kingReach}, when no enemies are near and you have at least ${AUTO_REPAIR.reserve} gold and wood`));
    setAttr(this.repairBtn, 'aria-pressed', String(state.repairing || areaMode === 'repair'));
    this.repairBtn.classList.toggle('alue', areaMode === 'repair');
    show(this.dismantleBtn, gather && !tut); // tutoriaaleissa purkamista ei tarvita
    setAttr(this.dismantleBtn, 'aria-pressed', String(state.dismantling === true));
    show(this.assistRow, builders && !(this.assistBtn.hidden && this.repairBtn.hidden && this.dismantleBtn.hidden));
    const carriers = units.filter((u) => isCarrier(u.kind) && !u.thrall);
    show(this.unload.parentElement!, carriers.length > 0 && (!tut || tut.commands.move));
    setAttr(this.unload, 'aria-pressed', String(aim === 'unload'));
    show(this.cargo, carriers.length > 0);
    if (carriers.length) setText(this.cargo, cargoText(loadsOf(carriers, state.own), carriers.length));
    const hold = holdLine(carriers);
    show(this.loads, hold !== null);
    if (hold) setText(this.loads, hold);
    show(this.home, !tut || tut.commands.returnHome);
    // Laivat palaavat telakalle: sukellusvene luovuttaa piirroksensa siellä.
    const home = HOME_TEXT[homeKind(units)];
    setButtonLabel(this.home, home.label, UNIT_KEYS.returnHome);
    setAttr(this.home, 'title', `${home.help} ${tr('Shortcut', 'Pikanäppäin')} ${UNIT_KEYS.returnHome.toUpperCase()}.`);
    setSwitch(this.home, this.homeState, s.returnHome);
    show(this.repeat, !tut || tut.commands.returnHome);
    setSwitch(this.repeat, this.repeatState, s.repeat, fixed);
    setAttr(this.repeat, 'title', `${fixed ? `${tr('Repeat', 'Toisto')}: ${switchText(s.repeat)}. ` : ''}${this.repeatHelp}`);
    this.updateBuild(state);
    if (!fighters || (tut && !tut.commands.stance)) return;

    this.updateStance(s);
    show(this.holdBtn, s.hold.of > 0);
    setSwitch(this.holdBtn, this.holdState, s.hold);
  }

  /** Rakentajien käskyt ruudukkoon, jossa jokaisella on oma paikkansa. Muilla joukoilla napit ovat peräkkäin. */
  private placeCommands(fixed: boolean, workers: boolean): void {
    const layout = fixed ? (workers ? 'työläiset' : 'kuningas') : '';
    if (this.layout === layout) return;
    this.layout = layout;
    this.commands.classList.toggle('vakio', fixed);
    const cells = commandCells(workers);
    for (const [k, b] of Object.entries(this.cells) as [Command, HTMLButtonElement][]) b.style.gridArea = fixed && cells[k] ? gridArea(cells[k]) : '';
  }
  private layout = '';

  /** Tulitilanappi: nimi ja palkki näyttävät yhteisen tilan, sekavalinnassa lukumäärät. */
  private updateStance(s: ReturnType<typeof summarize>): void {
    const fs = s.fireState ?? 'fireAtWill';
    const mixed = fs === 'mixed';
    const label = mixed ? tr('Mixed stance', 'Sekalainen käytöstila') : STANCE_UI[fs].label;
    setButtonLabel(this.stanceBtn, label, STANCE_KEYS.cycle);
    setAttr(this.stanceBtn, 'data-tila', fs);
    const onWay = s.stance.fireAtWill.onWay + s.stance.whenAttacked.onWay + s.stance.dontAttack.onWay;
    this.stanceBtn.classList.toggle('tulossa', onWay > 0);
    const parts: string[] = [];
    if (mixed) {
      for (const st of ['fireAtWill', 'whenAttacked', 'dontAttack'] as const) {
        if (s.stance[st].count) parts.push(`${STANCE_UI[st].label} ${s.stance[st].count}`);
      }
    }
    if (onWay) parts.push(tr('on the way', 'matkalla'));
    setText(this.stanceNote, parts.join(', '));
    const help = mixed ? tr('The selected units have different stances.', 'Valituilla joukoilla on eri käytöstilat.') : STANCE_UI[fs].help;
    setAttr(this.stanceBtn, 'title', `${help} ${tr('Left click or L: next stance. Right click or Shift+L: previous.', 'Vasen klikkaus tai L: seuraava tila. Oikea klikkaus tai Shift+L: edellinen.')}`);
  }

  private updateBuild(state: PanelState): void {
    const tut = state.tutorial ?? null;
    const rawOptions = buildOptions(state.units, state.mapKind);
    const options = tut ? rawOptions.filter((k) => tut.buildings.includes(k)) : rawOptions;
    show(this.buildBox, options.length > 0);
    if (!options.length) return;
    // Uusi sijoittaminen avaa oman välilehtensä, mutta pelaaja saa katsella muitakin.
    if (state.placing && state.placing !== this.lastPlacing) this.tab = BUILD_GROUPS.findIndex((g) => g.kinds.includes(state.placing!));
    this.lastPlacing = state.placing;
    const openTabs = BUILD_GROUPS.map((g, i) => ({ i, any: g.kinds.some((k) => options.includes(k)) }));
    if (tut && !openTabs[this.tab]?.any) {
      const firstOpen = openTabs.find((t) => t.any);
      if (firstOpen) this.tab = firstOpen.i;
    }
    const visibleTabs = tut ? openTabs.filter((t) => t.any).length : BUILD_GROUPS.length;
    const grouped = options.length > 1 && visibleTabs > 1; // kuningas tai vain yhden välilehden tutoriaalivaihe
    show(this.tabRow, grouped);
    this.tabs.forEach((t, i) => {
      show(t, !tut || openTabs[i]!.any);
      setAttr(t, 'aria-pressed', String(i === this.tab));
    });
    // Muiden ryhmien napit ovat näkymättöminä eivätkä vie korkeutta. Paneelin koko on silti vakio (style.css: --korkeus).
    BUILD_GROUPS.forEach((g, i) => {
      const shop = this.shops[i]!, kinds = g.kinds.filter((k) => options.includes(k)), on = grouped ? i === this.tab : kinds.length > 0;
      shop.update(new Map(kinds.map((k): [BuildingKind, Offer] =>
        [k, { cost: BUILDINGS[k].cost, problem: state.buildProblem(k), pressed: state.placing === k }])));
      for (const el of [shop.el, shop.detail]) { el.classList.toggle('piilossa', !on); el.inert = !on; }
    });
    this.buildBox.classList.toggle('yksi', options.length === 1); // koko rivin levyinen nappi; tutoriaalin ainoa välilehti asetellaan kuten muutkin
  }
}
