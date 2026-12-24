// Yksi ottelu: pelisilmukka, valinta ja käskyjen antaminen.
import { formatLieMsg, getLang, grouped, localizedRecord, tr, type Lang } from '../i18n';
import type { AudioEngine, AudioSettings } from '../audio/engine';
import type { SfxName } from '../audio/sfx';
import { WorldAudioTracker } from '../audio/world-tracker';
import { createGame } from '../sim/game';
import { AIRCRAFT, BUILDINGS, CATAPULT_TREE_HITS, FOOD_MAX, TRAINING, autoUnlocked, buildingAllowed, canAimTower, canPromoteIn, canRally, isCarrier, isCaster, isMachine, isMain, isShip, satisfiesBuilding } from '../sim/data';
import { MAP_SIZE, PLAYER_COLOR_HEX, mapSizeOf, type AutoKind, type BuildingKind, type BuildingView, type CommandSpec, type Faction, type Game, type GameView, type MineView, type OwnView, type PlaceResult, type ProductKind, type RallyPoint, type RevealView, type RouteView, type SpectatorMode, type SpellKind, type TutorialGame, type TutorialPermissions, type TrainableKind, type TutorialState, type UnitKind, type Vec } from '../sim/types';
import { TOWERS, flies } from '../sim/units';
import type { Overlay, Renderer } from '../render/renderer';
import { buildingIcon, magicIcon, unitIcon } from '../render/icons';
import { lieBounds, lieColor } from '../render/lie-places';
import { MAGIC_ICONS } from '../render/magic-art';
import { button, h } from './dom';
import {
  BUILD_GROUPS, buildingAt, buildOptions, buildProblem, dockHint, enemyBuildingAt, footprintCenter, isBuilder, mineAt, missingBuildings, nearestResource, nearestSite, PLACE_FAIL, placementTile, shipyardFail,
  isDamaged, isQuotaMode, knownTile, machineRepairCost, productClick, productProblem, productsOf, repairCost, resourceAt, resourceCenter, shortage,
  type Resource, type Shortage,
} from './economy';
import {
  addBuildings, cancelTargets, isAlike, keepAlike, makersOf, mergeProduction, sameRally, sharedProblem, toggleBuilding, trainTargets,
} from './building-selection';
import type { CursorLine, Editor, EditorHost } from './editor';
import {
  AUTOCAST_KEYS, BUILDING_ACTION_KEYS, PROMOTE_KEY, REPEAT_KEY, BUILD_KEYS, BUILD_TAB_KEYS, CARRIER_KEYS, COMBAT_KEYS, SPECIAL_KEYS, SPELL_KEYS, STANCE_KEYS, TOWER_KEYS, UNIT_KEYS, WORKER_KEYS, productKey,
} from './hotkeys';
import { ControlGroupsBar, mergeIntoGroup, pruneGroups, type ControlGroup } from './groups';
import { Hud } from './hud';
import { Input } from './input';
import { inkMatchButtons, inkPlainButtons } from './ink';
import { LetterMode } from './letter-mode';
import { ReadLetters } from './read-letter';
import { isCorpseSpell, judgeCorpse } from './corpse-cast';
import {
  advance, allSoldiers, applySelection, attacksOnClick, autoCasters, canAttack, canHold, boardingRoom, boardsOnClick, buildCommand, canAttackGround, clampToMap, fellsTrees, groundAimSplash, groundSplashOf, idleUnits, isArmed, isCommandable, isLeader, loadOf, loadsOf, nearestLeader, nearestLoadDrop, returnsLoad, takesLoad, nextAutocast, nextBurrow, nextHold, nextLand, nextStance, isStatusQuery, nextCarrier, nextTrap,
  nextIdle, nextLeader, nextRepeat, nextReturnHome, nextShieldWall, noteRequest, pickNearest, pressed, pruneRequests, razeableBuilding, razeableUnit, recipients, routeMisses, sameSet, selectableIds, shoreReach, towerReaches,
  type Box, type Intent, type Requested, type ScreenUnit, type StepIntent,
} from './logic';
import { nearestSanctum, nextPupil, promoteShortage, pupilsOf } from './promote';
import { canForge, castGuide, spellsFor, type SpellTarget, thrallHelp } from './magic';
import { allShips, beyondWading, boardWarning, cannotDig, cannotHitReason, nearestSea, ordersIntoWater, unloadSpot, unloadWarning, wadingCost, wadingCount, type KnownAt } from './sea';
import { ThrallList } from './magic-panel';
import { EndScreen, PauseMenu } from './menus';
import { isLitAt, Minimap } from './minimap';
import { fromNearEnd, mineLines, mineRow, planMines, type MinePlan } from './mines';
import { NetMenu, NetSign, NetState, RematchBox, type NetLink } from './net-hud';
import { FORGE_FAIL } from './draft';
import { chatSeat, eliminatedText, endText, hasAnySpectatorMode, pausesText, type EndText } from './online';
import type { LobbyState } from '../net/client';
import { localRules } from '../net/local';
import type { EliminatedNotice } from '../net/protocol';
import { ChatBox, type LogTabs } from './chat';
import { FerryPlanner, ferryParts, withRiders } from './crossing';
import type { LocalSession } from './local';
import { LocalControls, type Carry } from './local-controls';
import { KingNames } from './king-names';
import { buildingInline, BUILDING_NAMES, FACTION_NAMES, KIND_NAMES, leaderFrom, requiresText, setHelpMap } from './names';
import { LineOrders } from './line-orders';
import { formatTime, resolveBox } from './logic';
import { Panel, type Aim, type PanelActions } from './panel';
import { freeCenter } from './panel-fit';
import {
  AREA_MIN_DRAG_RADIUS, areaCursorText, areaDefaultRadius, areaGuideText, areaIntentType, areaStepIntent,
  clampUiAreaRadius, scanAreaTargets, type AreaAction, type AreaScan,
} from './area';
import { costText, judgeCast, judgeDismantle, judgeRepair, type PickMode, type RepairMachineTarget, type Verdict } from './picking';
import { buildSpecs, buildTiles, carriersLast, clickMates, gateFirstSteps, isEndless, knownQueue, overlapsQueued, pathFrom, plannedAt, plannedBeside, queuedBuildGhosts, shoreLegs, stepLabel, stepPlace, takesFerry, uncollect, unreserved, type Step } from './queue';
import { SPEEDS } from './settings';
import { SketchMode } from './sketch-mode';
import { ordersUnfinished } from './tutorial-wait';
import { ownMarkColor, TeamMarks } from './team-marks';
import { TutorialPanel, retryButton } from './tutorial-ui';
import { affordable, buildShapeTiles, fromNearest, gateInWall, isWallPart, planBuild, SPACING_MAX, type BuildShape, type LinePlan } from './walls';

const isTutorialGame = (g: Game): g is TutorialGame =>
  'tutorialState' in g && typeof (g as TutorialGame).tutorialState === 'function';
/** Tutoriaalin vaiheen tarvitsemaa omaa rakennusta ei voi tuhota. */
const TUTORIAL_KEPT = (): string => tr('You need this building in this step of the tutorial, so you cannot destroy it now', 'Tarvitset tätä rakennusta tutoriaalin tässä vaiheessa, joten sitä ei voi nyt tuhota');
const TUTORIAL_LOCKED = (): Shortage => ({ lacks: [], missing: {}, text: tr('Unlocks later in the tutorial', 'Avautuu myöhemmin tutoriaalissa') });

const FLASH_MS = 1500;
const PICK_PX = 14;        // pienin osumasäde
const CAMERA_PX_S = 1000;  // nuolten ja reunavierityksen nopeus
const ACTION_DOUBLE_MS = 380; // tuplaklikkaus / tuplapainallus aluetilaan

const AIM_TEXT: Record<Exclude<Aim, null>, string> = localizedRecord(
  {
    move: 'Click the map: where should the unit move?',
    attack: 'Click an enemy or the map: whom or which area should the unit attack? Click your own or an ally\'s unit or building to destroy it.',
    ground: 'Click the map: where to fire?',
    fight: 'Click the map: where should the unit advance, fighting on the way?',
    patrol: 'Click the map: where should the units patrol to? Shift-click to add more patrol points.',
    follow: 'Click a friendly or allied unit to follow.',
    unload: 'Click the map: where should the transport set its passengers down?',
    mine: 'Click water, or hold and drag a row: where should the mines go?',
    rally: 'Click the map to set the rally point. Click the building itself to reset.',
    towerGround: 'Click the map within the tower\'s range: where should it fire?',
  },
  {
    move: 'Klikkaa karttaa: minne joukko liikkuu?',
    attack: 'Klikkaa vihollista tai karttaa: kenen kimppuun tai mille alueelle joukko hyökkää? Oman tai liittolaisen joukon tai rakennuksen klikkaus tuhoaa sen.',
    ground: 'Klikkaa karttaa: mihin kohtaan ammutaan?',
    fight: 'Klikkaa karttaa: minne joukko etenee taistellen?',
    patrol: 'Klikkaa karttaa: mihin asti joukot partioivat? Shift-klikkauksella lisää partiopisteitä.',
    follow: 'Klikkaa omaa tai liittolaisen joukkoa, jota seurataan.',
    unload: 'Klikkaa karttaa: mihin kuljetus laskee kyydissä olevat?',
    mine: 'Klikkaa vettä tai vedä rivi: mihin miinat lasketaan?',
    rally: 'Klikkaa karttaa asettaaksesi kokoontumispisteen. Klikkaa rakennusta nollataksesi.',
    towerGround: 'Klikkaa karttaa tornin kantaman sisältä: mihin kohtaan se ampuu?',
  },
);
const CANNOT: Partial<Record<Intent['type'] | StepIntent['type'], string>> = localizedRecord(
  {
    query: 'Units are in contact, so their info is already up to date',
    gather: 'Only workers gather gold and wood',
    deliver: 'The selected workers are not carrying anything',
    build: 'Only workers can build this',
    assist: 'Only workers and the king can build',
    repair: 'Only workers and the king can repair',
    dismantle: 'Only workers can dismantle buildings',
    cast: 'Only a sorcerer can cast spells',
    autocast: 'Only sorcerers, necromancers, workers and the king have an automatic mode',
    looks: 'Disguise can only be changed while the decoy is in contact',
    board: 'These units cannot board a transport',
    unload: 'Only transports can unload',
    mine: 'Only a minelayer can lay mines',
    trap: 'Only a powder cart can be a trap',
    trapAll: 'Only a powder cart can be a trap',
  },
  {
    query: 'Joukot ovat yhteydessä, joten tiedot ovat jo ajan tasalla',
    gather: 'Vain työläiset hakevat kultaa ja puuta',
    deliver: 'Valitut työläiset eivät kanna mitään',
    build: 'Tätä rakentavat vain työläiset',
    assist: 'Vain työläiset ja kuningas rakentavat',
    repair: 'Vain työläiset ja kuningas korjaavat',
    dismantle: 'Vain työläiset purkavat rakennuksia',
    cast: 'Vain velho osaa loitsia',
    autocast: 'Automaattitila on vain velholla, manaajalla, työläisellä ja kuninkaalla',
    looks: 'Ulkoasun voi vaihtaa vain, kun valejoukko on yhteydessä',
    board: 'Nämä joukot eivät voi nousta kuljetukseen',
    unload: 'Vain kuljetuksen voi purkaa',
    mine: 'Vain miinalaiva laskee miinoja',
    trap: 'Vain ruutikärry voi olla ansa',
    trapAll: 'Vain ruutikärry voi olla ansa',
  },
);

export interface MatchActions {
  speed(v: number): void;
  audio: AudioSettings;
  setAudio(patch: Partial<AudioSettings>): void;
  language: Lang;
  setLanguage(lang: Lang): void;
  /** Pelaajien nimet kuninkaiden päällä. */
  kingNames: boolean;
  setKingNames(on: boolean): void;
  restart(seed: string): void;
  fresh(): void;
  retryStep?(stepIndex: number): void; // aloittaa tutoriaalin suoraan hävitystä vaiheesta
  quit(): void;
  /** Yksinpelin paikka tai tila vaihtui (devmode): sama istunto avataan uuteen näkymään. */
  reopen?(carry: Carry): void;
}
/** Verkko-ottelun osat, joita paikallisessa ottelussa ei ole. */
interface Online { link: NetLink; state: NetState; sign: NetSign; menu: NetMenu; chat: ChatBox; tabs: LogTabs; rematch: RematchBox | null }
const STEP_BUDGET_MS = 40; // devmoden suurilla nopeuksilla askeliin käytettävä aika ruutua kohti
const PREY_MS = 8000; // näin kauan ilmoituksesta klikattua saalista odotetaan velhon luo
const OPEN_MS = 4000; // näin kauan odotetaan, että palvelin lähettää hallitun kartan tai käskyn

export class Match {
  readonly game: Game;
  readonly el = h('div', { class: 'ottelu' });
  private view: GameView;
  private selected = new Set<number>();
  private chosen: number[] = [];                // valitut samanlaiset rakennukset, poissulkevat joukot
  private mine: number | null = null;           // valittu kultakaivos, poissulkee joukot ja rakennukset
  private placing: BuildingKind | null = null;  // rakennus, jolle etsitään paikkaa
  private picking: PickMode | null = null;      // loitsu tai korjaus, jolle etsitään kohdetta
  editor: Editor | null = null;                 // väärentäminen käynnissä: hiiri kuuluu sille
  private groups = new Map<number, ControlGroup>();
  private requested = new Map<number, Requested>();
  private prey: { id: number; until: number } | null = null; // klikatun ilmoituksen saalis, joka kävelee vielä velhon luo
  private collected: Step[] = []; // Shift pohjassa annetut käskyt, lähtevät yhdessä
  private aimMode: Aim = null;
  private area: AreaAction | null = null;
  private dragArea: { action: AreaAction; center: Vec; cursor: Vec; radius: number; scan: AreaScan | null; key: string } | null = null;
  private lastAction: { id: AreaAction; t: number; pushedShift?: boolean } | null = null;
  private dragLine: { mode: 'move' | 'attack' | 'fight'; raw: Vec[]; key: string } | null = null;
  private lineOrders = new LineOrders();
  private overlay: Overlay = { selected: new Set(), dragBox: null, queued: [], hover: null, aim: null, areaAim: null, areaDrag: null, preview: null, formation: null, flashes: [], selectedBuildings: [], selectedMine: null, placing: null, queuedBuilds: [] };
  private previewKey = '';
  private placedKey = '';
  private dragFrom: Vec | null = null;          // ruutu, josta rakennuksia vedetään
  private mineFrom: Vec | null = null;          // kohta, josta miinariviä vedetään
  private dragShift = false;                    // oliko Shift pohjassa vetoa aloittaessa
  private spacing = 0;                          // ruutuväli vedettyjen rakennusten välissä (Z/X)
  private wallPlan: Vec[] = [];                 // viimeksi käsketyn muurin ruudut
  private wallGates: Vec[] = [];                // samaan muuriin käsketyt portit
  private wallCrew = new Set<number>();         // ja sitä rakentavat työläiset
  private line: LinePlan | null = null;         // sijoitettavat ruudut hiiren kohdalla
  private planned = new Map<string, BuildingKind>(); // käsketyt rakennukset keskikohdan mukaan, paneelin nimiä varten
  private unreachable = false;
  private shores?: { version: number; map: Uint8Array; planner: FerryPlanner }; // pelaajan kartan kopio (shoreMap)
  private acc = 0;
  private last = performance.now();
  private raf = 0;
  private paused = false;
  private muted = false;
  private menuOpen = false;
  private ended = false;
  private hasResigned = false;
  private watchingAfterElimination = false;
  private eliminatedOverlay: HTMLElement | null = null;
  private hud: Hud;
  private minimap: Minimap;
  private revealView: RevealView | null = null;
  private hudBox: HTMLElement;
  private warmTimers: ReturnType<typeof setTimeout>[] = [];
  private panelActions: PanelActions;
  private panel: Panel;
  private groupsBar: ControlGroupsBar;
  private thralls: ThrallList;
  private mail: ReadLetters;                    // luetut vihollisen käskyt
  private pauseMenu: PauseMenu | null = null;
  private faction: Faction;
  private net: Online | null = null;
  private opening: { unitId: number; until: number } | null = null; // muokkaustila odottaa palvelimen vastausta
  private input: Input;
  private local: LocalControls | null = null;   // yksinpelin chat ja devmode
  private marks: TeamMarks;                     // pingit ja piirrokset omalle puolelle
  private kingNames: KingNames;                 // pelaajien nimet kuninkaiden päällä
  private kingNamesOn: boolean;
  private worldAudio: WorldAudioTracker;
  private ready = false;
  private tutorial: TutorialGame | null = null;
  private tutorialPanel: TutorialPanel | null = null;
  private tutorialState: TutorialState | null = null;
  private tutorialSpotKey = '';
  private tutorialIntroStart = 0;
  private tutorialIntroUntil = 0;
  private tutorialSpotWaits = false; // uuden tehtävän paikka näytetään vasta, kun joukkojen käskyt ovat valmiit
  private tutorialPanTarget: Vec | null = null;
  private framed = false; // kamera on asetettu paneelin viereen, kun näkymä on ensi kerran ruudulla

  constructor(seed: string, faction: Faction, private speed: number, private renderer: Renderer, private host: HTMLElement, private act: MatchActions,
    private audio: AudioEngine, make: (seed: string, faction: Faction) => Game = createGame, link: NetLink | null = null,
    session: LocalSession | null = null, carry: Carry | null = null) {
    this.faction = faction;
    this.muted = act.audio.muted;
    this.game = link?.game ?? make(seed, faction);
    this.view = this.game.view();
    setHelpMap(this.view.mapKind); // ohjetekstit puhuvat laivoista vain Saaristossa
    this.worldAudio = new WorldAudioTracker(this.audio);
    this.hud = new Hud({
      faction,
      speed: (v) => { this.local?.normalSpeed(); act.speed(v); }, pause: () => this.togglePause(), menu: () => this.openMenu(true), centerOn: (p) => this.lookAt(p), openPrey: (id, at) => this.openPrey(id, at), openLetter: (id) => this.mail.show(id),
      cancelAim: () => this.cancelAim(), erase: () => this.marks.erase(), home: () => this.centerBase(), quit: () => act.quit(), alarm: (at) => this.minimap.ping(at, 'alarm'),
      spectate: (mode, target) => this.switchSpectate(mode, target), donate: (w, to) => this.donate(w, to),
      audio: act.audio, setAudio: (p) => act.setAudio(p),
      onUiHidden: (hidden) => this.hudBox.classList.toggle('ui-piilotettu', hidden),
    });
    this.minimap = new Minimap({
      centerOn: (p) => { this.tutorialPanTarget = null; this.renderer.centerOn(p); },
      rightClick: (p, shift) => this.minimapRightClick(p, shift),
    });
    this.panelActions = {
      order: (i) => this.order(i), aim: (m) => this.setAim(m),
      onlyKind: (k) => this.onlyKind(k),
      cycleStance: (step) => this.cycleStance(step), toggleHold: () => this.toggleHold(),
      commander: () => this.selectCommander(), leaders: () => this.selectLeader(), toggleBurrow: () => this.toggleBurrow(), toggleShieldWall: () => this.toggleShieldWall(), toggleLand: () => this.toggleLand(), toggleTrap: (k) => this.toggleTrap(k), soldiers: () => this.selectSoldiers(), idleScout: () => this.idleScout(),
      idleWorker: () => this.idleWorker(), toggleReturn: () => this.toggleReturn(), toggleUnitRepeat: () => this.toggleUnitRepeat(),
      gather: (what) => this.gatherNearest(what), assist: () => this.assistNearest(), build: (k) => this.startPlacing(k),
      cancelTrain: (id, i) => this.cancelTrain(id, i), cancelBuild: (id) => this.cancelBuild(id),
      trainPigeon: (id) => this.train(this.view.buildings.filter((b) => b.id === id), 'pigeon'),
      adjustProduct: (k, right, shift) => this.adjustProduct(k, right, shift),
      pickBuilding: (id) => { const b = this.view.buildings.find((x) => x.id === id); if (b) this.selectBuildings([b]); },
      rally: () => this.setRallyAim(), clearRally: () => this.clearRally(), toggleRepeat: () => this.toggleRepeat(),
      toggleProdMode: () => this.toggleProdMode(), towerGround: () => this.setTowerAim(), towerStop: () => this.stopTower(),
      repair: () => this.repairAim(), dismantle: () => this.dismantleAim(), cast: (s) => this.castAim(s), toggleAutocast: (s) => this.toggleAutocast(s), promote: (id) => this.promote(id), release: () => this.release(), forge: () => this.startForging(),
      looks: (looks) => this.order({ type: 'looks', looks }),
    };
    this.panel = new Panel(faction, this.panelActions);
    this.groupsBar = new ControlGroupsBar(faction, {
      onRecall: (n, add, center) => this.recallGroup(n, add, center),
      onClear: (n) => this.clearGroup(n),
    });
    this.thralls = new ThrallList(this.view.enemyFaction, (id, at) => { if (!this.editor) { this.select(new Set([id])); this.lookAt(at); } });
    if (link) this.net = this.goOnline(link);
    else this.pauseMenu = new PauseMenu(this.game.seed, act.audio, act.language, this.view.mapKind ?? 'classic', {
      resume: () => this.openMenu(false), speed: (v) => { this.local?.normalSpeed(); act.speed(v); }, setAudio: (p) => act.setAudio(p), setLanguage: (l) => act.setLanguage(l),
      setKingNames: (on) => act.setKingNames(on), restart: () => act.restart(this.game.seed), quit: () => act.quit(),
    }, act.kingNames);
    this.mail = this.makeMail();
    this.marks = new TeamMarks({
      toScreen: (p) => this.renderer.tileToScreen(p),
      toTile: (x, y) => clampToMap(this.renderer.screenToTile(x, y), this.mapSize),
      color: () => ownMarkColor(this.view, link?.game.seat ?? 0),
      send: link ? (m) => link.lobby.mark(m) : null,
      play: (name) => this.audio.play(name), say: (t) => this.hud.say(t),
    });
    this.minimap.marks = this.marks.store;
    this.kingNamesOn = act.kingNames;
    this.kingNames = new KingNames({
      toScreen: (p) => this.renderer.tileToScreen(p),
      headAt: (kind, f, p, low) => { const b = this.bodyAt(kind, f, p, low); return { x: b.sx, y: b.sy - b.tall - 2 }; },
    });
    if (link) link.game.onMark = (m) => this.marks.receive(m);
    this.hudBox = h('div', { class: 'hud' }, h('div', { class: 'ylarivi' }, this.hud.top), this.minimap.el, this.panel.el, this.groupsBar.el, this.thralls.el, this.mail.el, this.hud.logBox, this.hud.toast, this.hud.centerNotice, this.hud.signs, this.hud.cursor);
    inkMatchButtons(this.hudBox); // napit musteella kuten valikoissa
    this.el.append(this.kingNames.el, this.marks.under, this.hudBox, this.marks.over, (this.net?.menu ?? this.pauseMenu!).el);
    // Hiirellä painettu nappi ei jää kohdistetuksi, jottei välilyönti paina sitä uudestaan.
    this.hudBox.addEventListener('click', (e) => {
      if (e.detail > 0 && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
    });
    if (session) { this.local = this.goLocal(session); this.hudBox.after(...this.local.parts); this.view = this.look(); }
    this.setSpeed(speed);
    renderer.reset(this.mapSize);
    renderer.showReveal(null);
    renderer.centerOn(this.view.commander); // kamera alkaa omasta kuninkaasta
    this.revealMine();
    this.worldAudio.update(this.view, renderer.camera());
    this.input = new Input(host, this);
    if (isTutorialGame(this.game)) {
      this.tutorial = this.game;
      this.tutorialPanel = new TutorialPanel({
        focusSpot: () => this.triggerTutorialSpotlight(3600),
        dismissSlowMo: () => this.dismissTutorialSlowMo(),
        continueStep: () => { this.tutorial?.notifyTutorial('continue'); this.reload(); },
        skipStep: () => { this.tutorial?.notifyTutorial('skip'); this.reload(); },
      });
      this.hud.addTutorialPanel(this.tutorialPanel.el);
      this.hud.showGoals(false);
    } else {
      this.hud.showGoals(true);
    }
    this.framed = !!carry?.camera;
    if (carry?.camera) renderer.setCamera(carry.camera.x, carry.camera.y, carry.camera.zoom);
    this.selectCommander(); // alussa on vain kuningas
    this.ready = true;
    this.refresh();
    if (link) this.setNet(link.lobby.state);
    if (carry) {
      if (carry.paused) this.togglePause();
      if (carry.uiHidden) this.hud.setUiHidden(true);
      if (carry.chat) this.local?.showChat();
    }
    this.raf = requestAnimationFrame(this.frame);
    this.warmTimers = [1500, 3000].map((ms, i) => setTimeout(() => this.warmRoutes(i === 0 ? 1 : 12), ms));
    this.warmTimers.push(setTimeout(() => this.warmIcons(), 4500));
  }

  /** Paneelien kuvakkeet piirretään ensimmäisellä käytöllä ja muistetaan. Piirretään ne valmiiksi yksi kerrallaan omissa
   *  pienissä tehtävissään, jottei ensimmäinen rakennuksen valinta nyi. Kuvat ovat samat, ne vain valmistuvat aiemmin. */
  private warmIcons(): void {
    const f = this.view.faction, map = this.view.mapKind ?? 'classic';
    const jobs: (() => void)[] = [
      ...MAGIC_ICONS.map((k) => () => magicIcon(k)),
      ...(Object.keys(TRAINING) as TrainableKind[]).filter((k) => (TRAINING[k].faction ?? f) === f && (map === 'archipelago' || !isShip(k))).map((k) => () => unitIcon(k, f)),
      ...(Object.keys(BUILDINGS) as BuildingKind[]).filter((k) => buildingAllowed(k, map)).map((k) => () => buildingIcon(k, f)),
    ];
    const next = (): void => {
      const job = jobs.shift();
      if (!job || this.ended) return;
      try { job(); } catch { return; } // ilman piirtoalustaa (testit) jätetään väliin: kuva piirtyy sitten käytettäessä
      this.warmTimers.push(setTimeout(next, 40));
    };
    next();
  }

  /** Reitin esikatselun koodi ajetaan kahdesti valmiiksi pienellä joukolla, jottei ensimmäinen tähtäys nyi (selain kääntää
   *  koodin ensimmäisellä kerralla). Lasketaan omalla tyngällä näkymästä, joten peliin tai sen muistiin tämä ei koske. */
  private warmRoutes(n: number): void {
    const units = this.view.own.filter(isCommandable).slice(0, n), u = units[0];
    if (!u || this.ended) return;
    localRules(this.view).planRoute(units.map((o) => o.id), [{ x: u.x + 6.5, y: u.y + 4.5 }]);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    for (const t of this.warmTimers) clearTimeout(t);
    this.editor?.destroy();
    if (this.net) this.net.link.game.onForged = this.net.link.game.onMark = null;
    this.marks.destroy();
    this.kingNames.destroy();
    this.local?.destroy();
    this.audio.setPaused(false);
    this.hud.destroy();
    this.minimap.destroy();
    this.renderer.aimSpell(null);
    this.input.destroy();
    this.el.remove();
  }

  // ---- Silmukka ----
  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    if (!this.framed && this.el.isConnected) { this.framed = true; this.refresh(); this.lookAt(this.view.commander); }
    const spotIntensity = this.tutorialSpotlightIntensity(now);
    const slowActive = spotIntensity > 0.05 && !!this.tutorialState?.slowMoHint && !this.editor;
    if (this.net) this.netFrame(this.net, now);
    else if (!this.paused && !this.menuOpen && !this.ended) {
      const devSpeed = this.local?.speed ?? null;
      const effSpeed = devSpeed ?? (slowActive ? this.speed * (1 - 0.78 * spotIntensity) : this.speed);
      const a = advance(this.acc, dt, effSpeed);
      this.acc = a.acc;
      if (a.steps) {
        // Jos askelia on monta, välivaiheiden lyönnit ja jään murtumiset kootaan mukaan, jottei piirto tai ääni hukkaa niitä.
        const hits: GameView['hits'] = [];
        const iceBreaks: NonNullable<GameView['iceBreaks']> = [];
        const from = performance.now();
        let done = 0;
        for (let i = 0; i < a.steps && !this.view.result; i++) {
          // Devmoden suuri nopeus ei saa pysäyttää ruutua: loput askeleet jäävät väliin.
          if (devSpeed !== null && i > 0 && performance.now() - from > STEP_BUDGET_MS) break;
          this.game.step();
          done++;
          this.view = this.look();
          hits.push(...this.view.hits);
          if (this.view.iceBreaks?.length) iceBreaks.push(...this.view.iceBreaks);
        }
        this.local?.noteSteps(performance.now() - from, done);
        if (a.steps > 1) this.view = { ...this.view, hits, ...(iceBreaks.length ? { iceBreaks } : {}) };
        this.worldAudio.update(this.view, this.renderer.camera());
        this.refresh();
        if (this.view.result) this.finish(localEnd(this.view.result));
      }
    }
    if (!this.menuOpen) {
      const pan = this.input.pan();
      if (pan.x || pan.y) {
        this.tutorialPanTarget = null;
        const d = CAMERA_PX_S * Math.min(dt, 0.1);
        this.renderer.panBy(pan.x * d, pan.y * d);
      } else if (this.tutorialPanTarget && !this.ended) {
        const cam = this.renderer.camera();
        const off = this.renderer.offset(this.freeSpot());
        const dx = this.tutorialPanTarget.x + off.x - cam.x;
        const dy = this.tutorialPanTarget.y + off.y - cam.y;
        if (Math.hypot(dx, dy) < 0.18) {
          this.tutorialPanTarget = null;
        } else {
          const k = 1 - Math.exp(-5.5 * Math.min(dt, 0.1));
          this.renderer.centerOn({ x: cam.x + dx * k, y: cam.y + dy * k });
        }
      }
    }
    if (this.tutorialState && this.tutorialPanel) {
      this.tutorialPanel.update(this.tutorialState, slowActive);
    }
    const spot = this.tutorialState?.spotlight ?? null;
    this.overlay.spotlight = spot && !this.tutorialSpotWaits && !this.ended ? { at: spot.at, radius: spot.radius, intensity: spotIntensity } : null;
    const t = performance.now();
    this.overlay.flashes = this.overlay.flashes.filter((f) => t - f.born < FLASH_MS);
    this.overlay.hover = this.input.hover ? this.renderer.screenToTile(this.input.x, this.input.y) : null;
    this.updatePlacing();
    this.updateAreaOverlay();
    this.updateFormationPreview();
    this.updatePreview();
    this.updateCursor(); // asettaa myös loitsun tähtäyksen ja muokkaustilan piirroksen
    this.renderer.frame(this.view, this.ended ? 1 : this.acc, this.overlay);
    this.kingNames.frame(this.view, this.ended ? 1 : this.acc, this.kingNamesOn && !this.tutorial);
    this.local?.frame(now, dt);
    this.marks.frame(!this.net || this.net.state.online);
    this.hud.setErasable(this.marks.store.strokes.length > 0);
    this.minimap.update(
      this.view,
      this.renderer.camera(),
      this.selected,
      this.revealView,
      this.editor instanceof SketchMode ? this.editor.currentChart : null,
    );
  };

  // ---- Tutoriaali: lavavalo, hidastus ja luvat ----
  private tutorialPerms(): TutorialPermissions | null {
    return this.tutorialState?.permissions ?? null;
  }
  private denyLocked(): void {
    this.audio.play('uiError');
    this.hud.say(TUTORIAL_LOCKED().text);
  }
  private triggerTutorialSpotlight(durationMs = 4600): void {
    const spot = this.tutorialState?.spotlight;
    if (!spot) return;
    const now = performance.now();
    this.tutorialSpotWaits = false;
    this.tutorialIntroStart = now;
    this.tutorialIntroUntil = now + durationMs;
    this.tutorialPanTarget = { x: spot.at.x, y: spot.at.y };
  }
  private dismissTutorialSlowMo(): void {
    const now = performance.now();
    if (this.tutorialIntroUntil > now + 450) {
      this.tutorialIntroUntil = now + 450;
    }
  }
  private tutorialSpotlightIntensity(now: number): number {
    if (!this.tutorial || this.ended || this.menuOpen || this.editor || !this.tutorialState?.spotlight) return 0;
    if (now >= this.tutorialIntroUntil) return 0;
    const smooth = (t: number): number => {
      const c = Math.max(0, Math.min(1, t));
      return c * c * (3 - 2 * c);
    };
    const fadeIn = smooth((now - this.tutorialIntroStart) / 360);
    const fadeOut = smooth((this.tutorialIntroUntil - now) / 1000);
    return Math.min(fadeIn, fadeOut);
  }

  /** Näkymä tai valinta muuttui: siivotaan vanhentunut ja päivitetään paneelit. */
  private refresh(): void {
    if (this.tutorial) {
      this.tutorialState = this.tutorial.tutorialState();
      const key = this.tutorialState.spotlight?.key ?? '';
      if (key && key !== this.tutorialSpotKey) {
        this.tutorialSpotKey = key;
        this.tutorialSpotWaits = true;
        this.tutorialIntroUntil = 0; // edellisen tehtävän valo ei siirry uuteen paikkaan
        this.tutorialPanTarget = null;
      }
      if (this.tutorialSpotWaits && !ordersUnfinished(this.view)) this.triggerTutorialSpotlight(4600);
    }
    const tutPerms = this.tutorialPerms();
    const spectating = this.view.spectating && !this.ended;
    if (spectating) {
      if (this.editor) this.closeEditor(null);
      this.selected.clear();
      this.chosen = [];
      this.collected = [];
      this.setAimMode(null);
      this.setAreaMode(null);
      this.cancelAreaDrag();
      this.stopPlacing();
    }
    this.panel.el.hidden = spectating;
    this.hud.setQuitVisible(this.hasResigned || spectating || !!this.view.eliminated);
    this.net?.menu.setSpectating(spectating || !!this.view.eliminated);
    const closed = this.editor?.update(this.view);
    if (closed) { this.closeEditor(closed); return; }
    const ids = new Set(this.view.own.filter(isCommandable).map((u) => u.id));
    const boarded = [...this.selected].filter((id) => !ids.has(id));
    for (const id of boarded) this.selected.delete(id);
    // Kun koko valinta nousi kyytiin, valituksi tulee kuljetus, jotta sen voi heti lähettää matkaan.
    if (!this.selected.size && boarded.length) for (const id of selectableIds(this.view.own, boarded)) if (ids.has(id)) this.selected.add(id);
    pruneRequests(this.requested, this.view.own);
    pruneGroups(this.groups, this.view.own, this.view.buildings);
    // Tähtäys raukeaa, jos kukaan valituista ei enää voi totella sitä.
    const units = this.units();
    if (!units.length) this.collected = [];
    this.chosen = keepAlike(this.chosen, this.view.buildings);
    if (!this.view.mines.some((m) => m.tile === this.mine)) this.mine = null;
    if (this.aimMode === 'rally') {
      const b = this.selectedBuilding();
      if (!b || !canRally(b.kind)) this.setAimMode(null);
    } else if (this.aimMode === 'towerGround') {
      if (!this.aimableTowers().length) this.setAimMode(null);
    } else if (this.aimMode === 'ground' && !units.some((u) => canAttackGround(u.kind))) {
      this.setAimMode(null);
    } else if (this.aimMode === 'mine') {
      if (!recipients(units, 'mine').length) { this.setAimMode(null); this.stopDrawing(); }
    } else if (this.aimMode === 'unload' ? !units.some((u) => isCarrier(u.kind) && !u.thrall) : this.aimMode !== null && !units.some((u) => this.aimMode === 'move' || this.aimMode === 'follow' || this.aimMode === 'patrol' || (this.aimMode === 'attack' ? canAttack(u.kind) : isArmed(u.kind)))) {
      this.setAimMode(null);
    }
    if (this.placing && !buildOptions(units, this.view.mapKind).includes(this.placing)) this.stopPlacing();
    if (this.area && !recipients(units, areaIntentType(this.area)).length) this.setAreaMode(null);
    const { picking } = this;
    if (picking && !recipients(units, picking.type).length) this.picking = null;
    this.overlay.selected = this.selected;
    this.overlay.selectedBuildings = this.chosen;
    this.overlay.selectedMine = this.mine;
    const queued: RouteView['stops'] = this.collected.map(({ intent: i }) => {
      const areaRadius = 'areaRadius' in i ? i.areaRadius : undefined;
      const resource = i.type === 'gather' ? i.what : undefined;
      return i.type === 'fight'
        ? { at: stepPlace(i), kind: 'move', fight: true, ...(areaRadius ? { areaRadius } : {}) }
        : i.type === 'patrol' ? { at: stepPlace(i), kind: 'move', patrol: true } : {
          at: stepPlace(i), kind: i.type,
          ...(i.type === 'attack' && i.ground ? { ground: true } : {}),
          ...(areaRadius ? { areaRadius } : {}),
          ...(areaRadius && resource ? { resource } : {}),
        };
    });
    this.overlay.queued = queued;
    this.overlay.lines = this.lineOrders.visible(this.view.routes, this.selected, this.collected.flatMap(({ intent: i }) => ('line' in i && i.line ? [i.line] : [])), this.view.tick);
    const { own, buildings, resources, upgrades } = this.view;
    const { ghosts, remaining } = queuedBuildGhosts(resources, this.view.plannedBuilds, this.collected);
    this.overlay.queuedBuilds = ghosts;
    const towns = this.selectedBuildings(), town = towns[0], chosenMine = this.selectedMine(), far = units.find((u) => !u.live);
    this.panel.update({
      units: this.frozen ? [] : units,
      building: this.frozen || !town ? null : {
        building: town,
        all: towns,
        town: this.view,
        problem: (k) => sharedProblem(makersOf(towns, k).map((b) => this.productProblem(b, k))),
        rallying: this.aimMode === 'rally',
        towerAiming: this.aimMode === 'towerGround',
        rallyLabel: sameRally(towns) ? this.rallyLabel(town) : tr('Rally: different places', 'Kokoontuminen: eri paikat'),
        armyCount: (k) => own.filter((u) => u.kind === k && !u.thrall && !u.lost).length, // sama sääntö kuin simulaation kiintiölaskennassa
        tutorial: tutPerms,
      },
      mine: this.frozen || town ? null : chosenMine, requested: this.requested, scene: this.view,
      aim: this.aimMode, areaMode: this.area, placing: this.placing,
      buildProblem: (k) => (tutPerms && !tutPerms.buildings.includes(k) ? TUTORIAL_LOCKED() : buildProblem(remaining, k, this.missingPrereq(k))), collected: this.collected.map((c) => stepLabel(c.intent)),
      queue: knownQueue(units, this.view.routes, { resource: (p) => resourceAt(this.view, p), building: (p) => this.planned.get(`${p.x},${p.y}`) ?? null }),
      hasSite: buildings.some((b) => b.progress < 1),
      own, tick: this.view.tick, casting: picking?.type === 'cast' ? picking.spell : null, repairing: picking?.type === 'repair', dismantling: picking?.type === 'dismantle',
      upgrades: Object.values(upgrades).some((n) => n > 0) || buildings.some((b) => b.kind === 'blacksmith') ? upgrades : null,
      messengerFrom: leaderFrom(far && nearestLeader(own, far)?.kind), burrowNext: nextBurrow(units, this.requested), landNext: nextLand(units, this.requested),
      carrier: nextCarrier(own, units, this.view.climate, this.pigeonsAllowed()),
      leaders: own.filter((u) => isLeader(u.kind)).length, soldiers: allSoldiers(own).length,
      idleScouts: idleUnits(own, 'scout').length, idleWorkers: idleUnits(own, 'worker').length,
      tutorial: tutPerms, mapKind: this.view.mapKind, wading: wadingCount(this.knownAt, units),
    });
    if (this.tutorialState && this.tutorialPanel) {
      const slow = this.tutorialSpotlightIntensity(performance.now()) > 0.05 && this.tutorialState.slowMoHint && !this.editor;
      this.tutorialPanel.update(this.tutorialState, slow);
    }
    this.groupsBar.update(this.groups, own, buildings, this.selected, this.chosen, this.frozen);
    this.thralls.update(this.frozen ? [] : own, this.view.tick);
    this.mail.update(this.frozen || this.editor ? [] : this.view.readLetters ?? []);
    if (this.editor) this.hud.setGuide(this.editor.guide, `${this.net ? '' : tr('The game keeps running. ', 'Peli jatkuu koko ajan. ')}${tr('You can pan and zoom the map as usual.', 'Karttaa voi vierittää ja suurentaa kuten aina.')}`);
    else if (this.local?.hasTool) this.local.guide();
    else if (this.opening) this.hud.setGuide(tr('Opening editor…', 'Avataan muokattavaksi…'), '');
    else if (this.placing === 'wall') {
      this.hud.setGuide(
        tr('Drag to build a wall. Hold Alt for rectangle, Alt+Ctrl for hollow.', 'Vedä muuri hiirellä. Alt: nelikulmio, Alt+Ctrl: kehä.'),
        tr('Z/X adjusts spacing. Hold Shift to queue orders.', 'Z/X säätää väliä. Pidä Shift pohjassa, niin käsky menee jonoon.'),
      );
    } else if (this.placing) {
      this.hud.setGuide(
        getLang() === 'fi'
          ? `Klikkaa karttaa: minne ${buildingInline(this.placing)} rakennetaan?`
          : `Click the map: where should the ${buildingInline(this.placing)} be built?`,
        tr('Shift+drag: line · Shift+Alt+drag: rectangle · +Ctrl: hollow · Z/X: spacing', 'Shift+veto: rivi · Shift+Alt+veto: nelikulmio · +Ctrl: kehä · Z/X: väli'),
      );
    } else if (this.aimMode === 'rally') {
      this.hud.setGuide(
        AIM_TEXT.rally,
        tr('Right-clicking the map also sets the rally point directly.', 'Voit asettaa kokoontumispisteen myös suoraan oikealla klikkauksella.'),
      );
    } else if (this.area) {
      const g = areaGuideText(this.area);
      this.hud.setGuide(g.title, g.detail);
    } else {
      this.hud.setGuide(this.picking ? (this.picking.type === 'cast' ? castGuide(this.picking.spell)
        : this.picking.type === 'dismantle' ? tr('Click your own finished building to dismantle it. Only the wood is returned.', 'Klikkaa omaa valmista rakennusta, niin työläiset purkavat sen. Vain puut palautetaan.')
        : tr('Click a damaged building or machine, or drag a circle for area repair.', 'Klikkaa vaurioitunutta rakennusta tai konetta tai vedä ympyrä aluekorjaukselle.'))
        : this.aimMode && this.aimGuide(this.aimMode, units));
    }
    this.hud.update(this.view);
    this.local?.refresh();
    this.host.classList.toggle('tahtays', this.local?.hasTool === true || this.aimMode !== null || this.area !== null || this.placing !== null || this.picking !== null || this.editor !== null);
  }

  private finish(text: EndText): void {
    this.openMenu(false); // verkko-ottelu voi päättyä valikon takana
    this.ended = true;
    this.eliminatedOverlay?.remove();
    this.eliminatedOverlay = null;
    this.closeEditor(null);
    this.selected.clear();
    this.chosen = [];
    this.mine = null;
    this.hud.showGoals(false);
    this.hud.setUiHidden(false);
    this.overlay.spotlight = null;
    this.tutorialPanTarget = null;
    this.cancelAim();
    this.overlay.dragBox = null;
    this.refresh();
    if (this.net) this.net.rematch = new RematchBox(this.net.link, () => this.act.quit());
    const end = new EndScreen({
      ...text,
      tick: this.view.tick, seed: this.game.seed, faction: this.faction, // lähteneellä näkymä on liittolaisen
      note: this.local?.s.used ? tr('Devmode was used in this match.', 'Tässä ottelussa käytettiin devmodea.') : undefined,
      // Paikallisessa FFA:ssa pudonnut näkee lopun ruudun, vaikka muut jatkavat: totuus vasta ottelun päätyttyä.
      reveal: (this.net ? !this.net.link.game.canReveal : this.view.eliminated === true) ? null : () => {
        const r = this.game.reveal();
        this.revealView = r;
        this.renderer.showReveal(r);
        return (r.lieEntries ? r.lieEntries.map((m) => formatLieMsg(m)) : r.lies).map((text, i) => {
          const lie = r.fakes?.[i], color = lie ? lieColor(lie) : null;
          return { text, late: lie?.delivered === false, color: color === null ? null : PLAYER_COLOR_HEX[color] ?? null, onMap: !!lie && lieBounds(lie, mapSizeOf(r.terrain)) !== null };
        });
      },
      pick: (i) => {
        this.hud.fitTopBar(true); // palkki siirtyy kortin viereen
        const card = end.el.getBoundingClientRect(), bar = this.hud.top.getBoundingClientRect(), log = this.hud.logBox.getBoundingClientRect();
        this.renderer.showLie(i, { left: Math.max(0, card.right), top: Math.max(0, bar.bottom), right: log.width ? innerWidth - log.left : 0, bottom: 12 }); // kartan kehys ei osu ikkunan reunaan
      },
      first: retryButton(this.tutorialState, text.tone, (step) => this.act.retryStep?.(step)),
      actions: this.net?.rematch?.parts ?? (this.tutorial
        ? [
          button(tr('Play tutorial again', 'Pelaa tutoriaali uudestaan'), () => this.act.restart(this.game.seed)),
          button(tr('Main menu', 'Alkuvalikkoon'), () => this.act.quit()),
        ]
        : [
          button(tr('New match', 'Uusi ottelu'), () => this.act.fresh()),
          button(tr('Play same map again', 'Sama kartta uudestaan'), () => this.act.restart(this.game.seed)),
          button(tr('Main menu', 'Alkuvalikkoon'), () => this.act.quit()),
        ]),
    });
    this.el.append(end.el);
    this.el.classList.add('paattynyt');
    this.syncMusicPause();
    if (text.tone === 'voitto') this.audio.playFanfare('victory');
    else if (text.tone === 'tappio') this.audio.playFanfare('defeat');
    end.focus();
  }

  private showEliminated(notice: EliminatedNotice): void {
    if (this.ended || this.eliminatedOverlay || this.watchingAfterElimination) return;
    this.openMenu(false);
    this.closeEditor(null);
    this.selected.clear();
    this.chosen = [];
    this.mine = null;
    this.hud.showGoals(false);
    this.hud.setUiHidden(false);
    this.hud.setQuitVisible(true);
    this.cancelAim();
    this.overlay.dragBox = null;
    this.refresh();
    const text = eliminatedText(notice, !this.view.ffa);
    const canWatch = hasAnySpectatorMode(notice.allowed);
    const watchBtn = canWatch ? button(tr('Spectate', 'Katso'), () => {
      this.watchingAfterElimination = true;
      this.eliminatedOverlay?.remove();
      this.eliminatedOverlay = null;
      this.refresh();
    }, { cls: 'paanappi' }) : null;
    const leaveBtn = button(tr('Leave', 'Poistu'), () => this.act.quit(), { cls: canWatch ? undefined : 'paanappi' });
    const el = h('section', { class: 'loppu tappio', 'aria-label': tr('Eliminated', 'Putosit ottelusta') },
      h('div', { class: 'pergamentti revittu kortti' },
        h('h1', {}, text.title),
        h('p', { class: 'johdanto' }, text.reason),
        getLang() === 'fi'
          ? h('p', {}, 'Kesto ', h('strong', {}, formatTime(this.view.tick)), ', puoli ', h('strong', {}, FACTION_NAMES[this.faction]))
          : h('p', {}, 'Duration ', h('strong', {}, formatTime(this.view.tick)), ', faction ', h('strong', {}, FACTION_NAMES[this.faction])),
        h('div', { class: 'pino' }, ...(watchBtn ? [watchBtn] : []), leaveBtn),
      ));
    inkPlainButtons(el);
    this.eliminatedOverlay = el;
    this.el.append(el);
    this.audio.playFanfare('defeat');
    (watchBtn ?? leaveBtn).focus();
  }

  private switchSpectate(mode: SpectatorMode, target?: number): void {
    if (!this.net) return;
    this.net.link.lobby.setSpectate(mode, target);
  }

  // ---- Verkko-ottelu ----
  private goOnline(link: NetLink): Online {
    const { lobby, game } = link, chat = new ChatBox((t) => {
      if (t.trim().startsWith('/')) this.hud.say(tr('Commands only work in single-player. The message was not sent.', 'Komennot toimivat vain yksinpelissä. Viestiä ei lähetetty.'));
      else lobby.say(t);
    }, true);
    const sign = new NetSign({ resume: () => this.togglePause(), leave: () => this.act.quit() });
    const menu = new NetMenu({ speed: link.game.speed, ffa: !!this.view.ffa, team: this.view.ally !== null, audio: this.act.audio, language: this.act.language, map: this.view.mapKind ?? 'classic', kingNames: this.act.kingNames }, {
      close: () => this.openMenu(false),
      pause: () => this.togglePause(),
      resign: () => {
        this.hasResigned = true;
        this.hud.setQuitVisible(true);
        this.openMenu(false);
        lobby.resign();
      },
      quit: () => this.act.quit(),
      setAudio: (p) => this.act.setAudio(p),
      setLanguage: (l) => this.act.setLanguage(l),
      setKingNames: (on) => this.act.setKingNames(on),
    });
    game.onForged = (unitId, _, result) => {
      if (this.editor?.unitId === unitId) this.editor.answer(result);
      else this.hud.say(result === 'ok' ? tr('Forgery complete.', 'Väärennös on valmis.') : FORGE_FAIL[result]);
    };
    const tabs = this.hud.goOnline(chat, sign.el);
    chat.update(lobby.state.chat, chatSeat(lobby.state, game.seat));
    return { link, state: new NetState(game.seat), sign, menu, chat, tabs, rematch: null };
  }
  /** Huoneen tila muuttui: yhteys, tauko, viestit tai tulos. */
  setNet(s: LobbyState): void {
    const { net } = this;
    if (!net) return;
    net.state.update(s);
    net.menu.update(net.state);
    net.rematch?.update(s);
    this.hud.setSpectatorAllowed(s.spectatorAllowed);
    if (!net.state.online) this.editor?.unanswered();
    const fresh = s.chat.length ? net.chat.update(s.chat, chatSeat(s, net.link.game.seat)) : [], last = fresh.at(-1);
    if (fresh.length) this.audio.play('chatMsg');
    if ((net.tabs.arrived(fresh.length) || (fresh.length > 0 && this.hud.isUiHidden())) && last) this.hud.say(`${last.name}: ${last.text}`);
    if (s.error && s.room && !this.ended) { this.hud.say(s.error); net.link.lobby.clearError(); }
    const { paused, pausesLeft } = net.state;
    this.hud.setPauseButton(paused ? tr('Resume', 'Jatka') : `${tr('Pause', 'Tauko')} (${pausesLeft})`, paused || pausesLeft > 0, paused);
    this.syncMusicPause();
    if (s.eliminated && !this.ended) this.showEliminated(s.eliminated);
    if (s.end && s.end.result === null && !this.ended) this.finish(endText(s.end, net.link.game.seat, net.state.nameList));
  }
  private netPause(net: Online): void {
    const n = net.state.notice();
    if (net.state.paused) { if (!n || n.enabled) net.link.lobby.unpause(); else this.hud.say(n.text); }
    else if (net.state.pausesLeft) net.link.lobby.pause();
    else this.hud.say(pausesText(0));
  }
  /** Palvelin laskee pelin. Tässä vain siirrytään seuraavaan saapuneeseen näkymään. */
  private netFrame(net: Online, now: number): void {
    if (this.ended) { net.sign.update(null); return; }
    const f = net.link.game.frame(now);
    this.acc = f.alpha;
    net.sign.update(net.state.notice(), this.view.spectating);
    if (f.steps) {
      const prevMode = this.view.spectateMode, prevTarget = this.view.spectateTarget;
      this.view = this.game.view();
      if (this.view.spectateMode === 'follow' && (prevMode !== 'follow' || prevTarget !== this.view.spectateTarget)) {
        this.lookAt(this.view.base);
      }
      this.worldAudio.update(this.view, this.renderer.camera());
      this.refresh();
    }
    const { end } = net.link.lobby.state;
    if (this.view.result && end) { this.finish(endText(end, net.link.game.seat, net.state.nameList)); return; }
    this.openWhenNear(now);
    this.keepOpening(now);
  }
  openChat(): void {
    const tabs = this.net?.tabs ?? this.local;
    if (!tabs) return;
    if (this.hud.isUiHidden()) this.hud.setUiHidden(false);
    tabs.write();
  }

  // ---- Yksinpelin chat ja devmode ----
  private goLocal(session: LocalSession): LocalControls {
    const m = this;
    return new LocalControls(session, {
      renderer: this.renderer, hud: this.hud,
      get speed() { return m.speed; }, get paused() { return m.paused; }, get ended() { return m.ended; }, get muted() { return m.muted; },
      view: () => this.view,
      selection: () => [...this.selected, ...this.chosen],
      hover: () => (this.input.hover ? this.renderer.screenToTile(this.input.x, this.input.y) : null),
      reload: () => { if (this.ready) { this.reload(); this.checkEnd(); } },
      togglePause: () => this.togglePause(),
      step: () => { this.game.step(); this.reload(); this.checkEnd(); },
      setSpeed: (v) => this.act.speed(v), setMuted: (on) => { this.act.setAudio({ muted: on }); },
      setLanguage: (l) => this.act.setLanguage(l), centerOn: (p) => this.lookAt(p), clearAim: () => this.cancelAim(),
      leave: (how) => { if (how === 'restart') this.act.restart(this.game.seed); else if (how === 'new') this.act.fresh(); else this.act.quit(); },
      reopen: (c) => this.act.reopen?.(c),
    });
  }
  /** Näkymä pelaajan tiedoista, devmodessa halutessa koko totuus. */
  private look(): GameView { const v = this.game.view(); return this.local?.look(v) ?? v; }
  /** Devmodessa ottelu voi ratketa myös tauolla. */
  private checkEnd(): void {
    if (this.ended || !this.view.result) return;
    if (this.paused) this.togglePause();
    this.finish(localEnd(this.view.result));
  }
  get hasDevTool(): boolean { return this.local?.hasTool === true; }
  devClick(sx: number, sy: number): void { this.local?.click(sx, sy); }
  cancelDevTool(): void { this.local?.cancelTool(); }
  devKey(key: string, repeat: boolean): boolean { return !this.menuOpen && this.local?.s.on === true && ((repeat && key !== 'F8') || this.local.key(key)); }

  // ---- Pingit ja piirtäminen liittolaiselle (§) ----
  /** Pudonnut, luovuttanut tai katsoja ei lähetä merkkejä, eikä niitä tehdä yhteyden ollessa poikki. */
  private get canMark(): boolean {
    return !this.frozen && !this.menuOpen && !this.view.eliminated && !this.hasResigned && (!this.net || this.net.state.online);
  }
  /** Avaa pingin tekstikentän. Pingi tulee hiiren nykyiseen kohtaan, vaikka hiiri tai kamera liikkuisi kirjoittaessa.
   *  onMap = hiiri on pääkartan päällä. Pikkukartalla piste on sen osoittama ruutu, ja muiden paneelien päällä ei pingata. */
  askPing(sx: number, sy: number, onMap: boolean): void {
    if (!this.canMark) return;
    const mini = onMap ? null : this.minimap.tileAt(sx, sy);
    if (mini || onMap) this.marks.askText(clampToMap(mini ?? this.renderer.screenToTile(sx, sy), this.mapSize));
  }
  drawStart(sx: number, sy: number): void { if (this.canMark) this.marks.drawStart(sx, sy); }
  drawMove(sx: number, sy: number): void { if (this.canMark) this.marks.drawMove(sx, sy); else this.marks.drawEnd(); }
  drawEnd(): void { this.marks.drawEnd(); }

  get isOver(): boolean { return this.ended; }
  get isMinimapDragging(): boolean { return this.minimap.dragging; }
  private get mapSize(): number { return this.view.mapSize ?? (mapSizeOf(this.view.chart.terrain) || MAP_SIZE); }
  private get frozen(): boolean { return this.ended || this.view.spectating; }
  private donate(what: 'gold' | 'wood', to?: Parameters<Game['donate']>[1]): void {
    if (this.frozen) return;
    if (this.game.donate(what, to)) { this.audio.play('uiClick'); this.reload(); return; }
    const mate = to === undefined ? this.view.ally : this.view.allies?.find((a) => a.id === to);
    this.audio.play('uiError');
    this.hud.say(mate?.linked ? tr('Not enough resources to send', 'Varat eivät riitä lahjoitukseen') : tr('Your ally is out of the match', 'Liittolainen ei ole enää pelissä'));
  }
  get isOnline(): boolean { return this.net !== null; }
  get isMenuOpen(): boolean { return this.menuOpen; }
  get aim(): Aim { return this.aimMode; }
  get areaMode(): AreaAction | null { return this.area; }
  get isPlacing(): boolean { return this.placing !== null; }
  get isPicking(): boolean { return this.picking !== null; }

  private setAimMode(mode: Aim): void {
    this.aimMode = mode;
    this.overlay.aim = mode === 'move' || mode === 'attack' || mode === 'fight' || mode === 'patrol' ? mode : mode === 'ground' || mode === 'towerGround' ? 'attack' : null;
  }
  private setAreaMode(mode: AreaAction | null): void {
    this.area = mode;
    this.overlay.areaAim = mode;
  }

  setSpeed(v: number): void { this.speed = v; this.hud.setSpeed(v); this.pauseMenu?.setSpeed(v); }
  /** Asetus muuttui (valikosta, Alt+N:llä tai toisesta näkymästä). */
  setKingNames(on: boolean): void {
    this.kingNamesOn = on;
    this.pauseMenu?.setKingNames(on);
    this.net?.menu.setKingNames(on);
  }
  /** Alt+N: nimet päälle tai pois. */
  toggleKingNames(): void {
    const on = !this.kingNamesOn;
    this.act.setKingNames(on);
    this.hud.say(on ? tr('Player names above kings: on', 'Pelaajien nimet kuninkaiden päällä: päällä') : tr('Player names above kings: off', 'Pelaajien nimet kuninkaiden päällä: pois'));
  }
  setAudio(s: AudioSettings): void {
    this.muted = s.muted;
    this.hud.setAudio(s);
    this.pauseMenu?.setAudio(s);
    this.net?.menu.setAudio(s);
  }
  setLanguage(lang: Lang): void {
    this.hud.retranslate();
    this.minimap.retranslate();
    const oldPanel = this.panel;
    const nextPanel = new Panel(this.faction, this.panelActions, oldPanel.currentTab);
    if (this.editor) nextPanel.setEditor(this.editor.el);
    oldPanel.el.replaceWith(nextPanel.el);
    this.panel = nextPanel;
    const oldThralls = this.thralls;
    const nextThralls = new ThrallList(this.view.enemyFaction, (id, at) => { if (!this.editor) { this.select(new Set([id])); this.lookAt(at); } });
    oldThralls.el.replaceWith(nextThralls.el);
    this.thralls = nextThralls;
    const oldMail = this.mail;
    this.mail = this.makeMail(oldMail);
    oldMail.el.replaceWith(this.mail.el);
    this.groupsBar.retranslate();
    this.pauseMenu?.retranslate(lang);
    this.tutorialPanel?.retranslate();
    this.local?.retranslate();
    if (this.net) {
      this.net.menu.retranslate(lang);
      this.net.sign.retranslate();
      this.net.rematch?.retranslate();
      const { paused, pausesLeft } = this.net.state;
      this.hud.setPauseButton(paused ? tr('Resume', 'Jatka') : `${tr('Pause', 'Tauko')} (${pausesLeft})`, paused || pausesLeft > 0, paused);
    }
    this.refresh();
  }
  private makeMail(old?: ReadLetters): ReadLetters { return new ReadLetters({ show: (s) => this.renderer.showLetter(s), centerOn: (p) => this.lookAt(p) }, old); }
  private syncMusicPause(): void {
    const ducked = !this.ended && (this.paused || (!this.net && this.menuOpen) || (this.net?.state.paused ?? false));
    this.audio.setPaused(ducked);
  }
  stepSpeed(dir: 1 | -1): void {
    if (this.net) { this.hud.say(tr('Online match speed is set in the room.', 'Verkkopelin nopeus on sovittu huoneessa.')); return; }
    const i = SPEEDS.findIndex((s) => s.value === this.speed);
    const next = SPEEDS[i + dir];
    this.local?.normalSpeed();
    if (next) this.act.speed(next.value);
  }
  togglePause(): void {
    if (this.ended) return;
    if (this.net) { this.netPause(this.net); return; }
    if (this.menuOpen) return;
    this.paused = !this.paused;
    this.hud.setPaused(this.paused);
    this.syncMusicPause();
  }
  openMenu(on: boolean): void {
    if (this.ended) return;
    this.marks.closeText();
    this.marks.drawEnd();
    this.menuOpen = on;
    this.hudBox.inert = on;
    (this.net?.menu ?? this.pauseMenu!).open(on);
    this.syncMusicPause();
    if (on) { if (!this.editor) this.cancelAim(); this.overlay.dragBox = null; this.refresh(); }
  }
  /** Esc: ensin tähtäys ja kerätty jono, sitten valikko. */
  escape(): void {
    if (this.menuOpen) this.openMenu(false);
    else if (this.local?.cancelTool()) return;
    else if (this.editor) { if (!this.editor.cancelStroke()) this.editor.cancel(); }
    else if (this.aimMode || this.area || this.placing || this.picking || this.collected.length || this.opening) this.cancelAim();
    else this.openMenu(true);
  }

  // ---- Valinta ----
  private units(): OwnView[] { return this.view.own.filter((u) => this.selected.has(u.id)); }
  /** Valitut rakennukset valintajärjestyksessä. Kaikki ovat samaa perhettä (keepAlike). */
  private selectedBuildings(): BuildingView[] { return this.chosen.flatMap((id) => this.view.buildings.find((b) => b.id === id) ?? []); }
  private selectedBuilding(): BuildingView | null { return this.selectedBuildings()[0] ?? null; }
  private selectedMine(): MineView | null { return this.view.mines.find((m) => m.tile === this.mine) ?? null; }

  /** Kartalla näkyvät omat joukot. Kuljetuksen kyydissä olevat eivät ole kartalla, joten niihin ei voi osua. */
  private screenUnits(): ScreenUnit[] {
    const a = this.acc;
    return this.view.own.filter((u) => !u.aboard).map((u) => {
      const p = this.renderer.tileToScreen(u.live ? { x: u.px + (u.x - u.px) * a, y: u.py + (u.y - u.py) * a } : u);
      return { id: u.id, kind: u.kind, thrall: !!u.thrall, busy: !!u.busy, raised: !!u.raised, fy: flies(u.kind) && !u.landed ? p.y + 1e5 : p.y, ...this.bodyAt(u.kind, this.looksFrom(u), p, !!u.landed) };
    });
  }
  /** Minkä factionin mallilla yksikkö piirretään: hallittu näyttää entiseltä omistajaltaan. */
  private looksFrom(u: OwnView): Faction { return u.thrall ? u.thrall.faction ?? this.view.enemyFaction : this.view.faction; }
  /** Hahmo piirretään jalat paikan kohdalla, joten osumakohta on vartalon keskellä sen yläpuolella. Flying wagon on korkealla. low = lentävä on maan tasalla (kartan merkintä tai laskeutunut). */
  private bodyAt(kind: UnitKind, faction: Faction, p: Vec, low = false): { sx: number; sy: number; tall: number } {
    return { sx: p.x, sy: p.y - this.renderer.bodyOffset(kind, faction, low), tall: this.renderer.bodyReach(kind, faction) };
  }
  private tilePx(): number {
    const a = this.renderer.tileToScreen({ x: 0, y: 0 }), b = this.renderer.tileToScreen({ x: 1, y: 0 });
    return Math.hypot(b.x - a.x, b.y - a.y);
  }
  private pickRadius(): number { return Math.max(PICK_PX, this.tilePx() * 0.75); }

  /** Vaihtaa valinnan. Kerätyt käskyt koskivat vanhaa valintaa, joten ne lähtevät sille nyt. Tähtäys peruuntuu. */
  private select(ids: Set<number>): void {
    if (this.frozen) return;
    const changed = !sameSet(ids, this.selected);
    if (changed || this.chosen.length) {
      this.sendQueue();
      this.setAimMode(null);
      this.setAreaMode(null);
      this.lastAction = null;
      this.stopPlacing();
    }
    this.selected = ids;
    this.cancelLineDrag();
    this.cancelAreaDrag();
    this.chosen = [];
    this.mine = null;
    if (this.ready && changed && ids.size > 0) {
      this.audio.play('selectUnit');
      // Lippulaivan valinta: torvi ja laivakello (moottori rajoittaa toistoa).
      if (this.view?.own.some((u) => ids.has(u.id) && u.kind === 'flagship')) this.audio.play('flagshipHorn', { gain: 0.55 });
    }
    this.refresh();
  }
  private selectBuilding(b: BuildingView): void { this.selectBuildings([b]); }
  private selectBuildings(list: readonly Pick<BuildingView, 'id'>[]): void {
    if (this.frozen) return;
    const ids = list.map((b) => b.id), changed = !sameSet(new Set(ids), new Set(this.chosen));
    this.select(new Set());
    if (changed) this.setAimMode(null);
    this.chosen = ids;
    if (this.ready && changed) this.audio.play('selectBuilding');
    this.refresh();
  }
  private selectMine(m: MineView): void {
    const changed = this.mine !== m.tile;
    this.select(new Set());
    if (changed) this.setAimMode(null);
    this.mine = m.tile;
    if (this.ready && changed) this.audio.play('selectBuilding');
    this.refresh();
  }

  clickSelect(sx: number, sy: number, shift: boolean, double: boolean): void {
    const units = this.screenUnits().filter(isCommandable);
    // Rakennuksen tai kaivoksen päällä joukkoon pitää osua tarkemmin, koska työläiset parveilevat sen ympärillä.
    // Pienempikin säde kattaa hahmon päätä myöten (bodyReach), kunhan kerroin pitää säteen noin 0,45 ruudussa.
    const tile = this.renderer.screenToTile(sx, sy);
    const b = buildingAt(this.view.buildings, tile);
    const m = b ? null : mineAt(this.view.mines, tile);
    const hit = pickNearest(units, sx, sy, this.pickRadius() * (b || m ? 0.6 : 1));
    if (!hit && b) {
      if (shift && this.selected.size) return; // joukkojen valinta ei katoa vahingossa
      const same = double ? this.view.buildings.filter((o) => o.id !== b.id && isAlike(o.kind, b.kind) && this.onScreen(this.renderer.tileToScreen(footprintCenter(o)))) : [];
      const ids = double ? [b.id, ...same.map((o) => o.id)] : [b.id];
      const next = !shift ? ids : double ? addBuildings(this.chosen, ids, this.view.buildings) : toggleBuilding(this.chosen, b, this.view.buildings);
      this.selectBuildings(next.map((id) => ({ id })));
      return;
    }
    if (!hit && m) { if (!shift) this.selectMine(m); return; }
    if (!hit) { if (!shift) this.select(new Set()); else this.unqueueAt(tile); return; }
    if (double) {
      const same = units.filter((u) => u.kind === hit.kind && u.thrall === hit.thrall && u.sx >= 0 && u.sy >= 0 && u.sx <= innerWidth && u.sy <= innerHeight).map((u) => u.id);
      this.select(shift ? new Set([...this.selected, ...same]) : new Set(same));
    } else this.select(applySelection(this.selected, [hit.id], shift));
  }
  /**
   * Shift + klikkaus valittujen jonossa olevaan rakennukseen poistaa sen: vielä lähettämättömästä tai jo käsketystä jonosta.
   * true = kohdalla oli poistettavaa.
   */
  private unqueueAt(p: Vec): boolean {
    if (this.ended) return false;
    const collected = uncollect(this.collected, p), hit = collected ? null : plannedAt(this.view.plannedBuilds, p, this.selected);
    if (!collected && !hit) return false;
    if (hit && this.tutorialPerms()?.commands.queue === false) { this.denyLocked(); return true; }
    if (collected) this.collected = collected;
    if (hit) {
      const { by, ...unqueue } = hit;
      this.wallPlan = this.wallPlan.filter((t) => unqueue.building !== 'wall' || t.x !== hit.x || t.y !== hit.y);
      this.wallGates = this.wallGates.filter((t) => unqueue.building !== 'gate' || t.x !== hit.x || t.y !== hit.y);
      this.send([{ unitIds: by, kind: 'none', points: [], unqueue }]);
    } else this.audio.play('uiClick');
    this.placedKey = '';
    this.refresh();
    return true;
  }
  private onScreen(p: Vec): boolean { return p.x >= 0 && p.y >= 0 && p.x <= innerWidth && p.y <= innerHeight; }
  setDragBox(box: Box | null): void { this.overlay.dragBox = box; }
  boxSelect(box: Box, shift: boolean): void {
    const buildings = shift ? [] : this.view.buildings.map((b) => {
      const p = this.renderer.tileToScreen(footprintCenter(b));
      return { b, sx: p.x, sy: p.y };
    });
    const r = resolveBox(this.screenUnits(), buildings, box);
    if ('click' in r) { this.clickSelect(r.click.x, r.click.y, shift, false); return; } // kosketuslevyn painallus liikahti
    if ('building' in r) { this.selectBuilding(r.building.b); return; }
    if (r.units.length || !shift) this.select(applySelection(this.selected, r.units, shift));
  }
  onlyKind(kind: UnitKind): void { this.select(new Set(this.units().filter((u) => u.kind === kind && !u.thrall).map((u) => u.id))); }

  selectSimilar(add = false): void {
    if (this.frozen || !this.selected.size) return;
    const selectedUnits = this.units();
    if (!selectedUnits.length) return;
    const pairs = new Set(selectedUnits.map((u) => `${u.kind}:${u.thrall ? 1 : 0}`));
    const ids = this.screenUnits()
      .filter((u) => isCommandable(u) && pairs.has(`${u.kind}:${u.thrall ? 1 : 0}`) && u.sx >= 0 && u.sy >= 0 && u.sx <= innerWidth && u.sy <= innerHeight)
      .map((u) => u.id);
    if (!ids.length) return;
    this.select(new Set(add ? [...this.selected, ...ids] : ids));
  }

  saveGroup(n: number): void {
    if (this.frozen) return;
    const units = this.units();
    if (units.length > 0) {
      this.groups.set(n, { kind: 'units', ids: units.map((u) => u.id) });
    } else {
      if (!this.chosen.length) return;
      this.groups.set(n, { kind: 'building', ids: [...this.chosen] });
    }
    this.hud.say(tr(`Group ${n} saved`, `Ryhmä ${n} tallennettu`));
    this.refresh();
  }
  /** Shift + 1–9: lisää valitut joukot ryhmään vaihtamatta valintaa. Tyhjä ryhmä luodaan. */
  addToGroup(n: number): void {
    if (this.frozen || this.editor) return;
    const units = this.units();
    if (!units.length) {
      if (!this.chosen.length) return;
      // Samanlaiset rakennukset lisätään ryhmään. Joukkojen tai erilaisten rakennusten ryhmä korvautuu.
      const prev = this.groups.get(n), old = prev?.kind === 'building' ? prev.ids : [];
      const ids = addBuildings(old, this.chosen, this.view.buildings), fresh = ids.filter((id) => !old.includes(id)).length;
      this.groups.set(n, { kind: 'building', ids });
      this.hud.say(getLang() === 'fi'
        ? `Ryhmään ${n} lisätty ${fresh} ${fresh === 1 ? 'rakennus' : 'rakennusta'}`
        : `Added ${fresh} ${fresh === 1 ? 'building' : 'buildings'} to group ${n}`);
      this.refresh();
      return;
    }
    const prev = this.groups.get(n);
    const next = mergeIntoGroup(prev, units.map((u) => u.id));
    this.groups.set(n, next);
    const added = next.kind === 'units' && prev?.kind === 'units' ? next.ids.length - prev.ids.length : units.length;
    this.hud.say(getLang() === 'fi'
      ? `Ryhmään ${n} lisätty ${added} ${added === 1 ? 'joukko' : 'joukkoa'}`
      : `Added ${added} ${added === 1 ? 'unit' : 'units'} to group ${n}`);
    this.refresh();
  }
  recallGroup(n: number, add: boolean, center: boolean): void {
    if (this.frozen || this.editor) return;
    const g = this.groups.get(n);
    if (!g) return;
    if (g.kind === 'building') {
      const ids = keepAlike(g.ids, this.view.buildings);
      if (!ids.length) { this.groups.delete(n); this.refresh(); return; }
      this.selectBuildings((add ? addBuildings(this.chosen, ids, this.view.buildings) : ids).map((id) => ({ id })));
      if (center) this.lookAt(middle(this.view.buildings.filter((b) => ids.includes(b.id)).map(footprintCenter)));
      return;
    }
    const alive = new Set(this.view.own.map((u) => u.id));
    const ids = g.ids.filter((id) => alive.has(id));
    if (!ids.length) { this.groups.delete(n); this.refresh(); return; }
    if (ids.length !== g.ids.length) g.ids = ids;
    // Kyydissä olevat pysyvät ryhmässä, mutta valituksi tulee niiden kuljetus.
    const pick = selectableIds(this.view.own, ids);
    this.select(new Set(add ? [...this.selected, ...pick] : pick));
    if (center) {
      const u = this.units();
      if (u.length) this.lookAt(middle(u));
    }
  }
  clearGroup(n: number): void {
    if (this.frozen) return;
    if (!this.groups.delete(n)) return;
    this.refresh();
  }
  /** Näyttää paikan kartalla. Jos paneeli tai tutoriaalikortti peittää näytön keskikohdan, paikka tulee vapaan alueen keskelle. */
  private lookAt(p: Vec): void { this.renderer.centerOn(p, this.freeSpot()); }
  private freeSpot(): Vec | null {
    if (!this.el.isConnected || this.hud.isUiHidden()) return null;
    const box = (e: Element | null): DOMRect | null => e?.getBoundingClientRect() ?? null;
    const side = box(this.tutorialPanel?.el ?? null) ?? box(this.hud.logBox); // leveä tutoriaalikortti ulottuu lokia vasemmammalle
    return freeCenter(innerWidth, innerHeight, box(this.panel.el), box(this.minimap.el), box(this.hud.top), side);
  }
  /** Valitsee joukot, tai näyttää ne, jos ne olivat jo valittuina. */
  private selectOrShow(ids: number[]): void {
    if (!ids.length) return;
    const next = new Set(ids);
    if (sameSet(next, this.selected)) this.lookAt(middle(this.units()));
    this.select(next);
  }
  selectCommander(): void {
    const ids = this.view.own.filter((u) => u.kind === 'commander').map((u) => u.id);
    if (!ids.length && !this.frozen) this.hud.say(tr('Your king has fallen. You are playing on without a king.', 'Kuninkaasi on kaatunut. Jatkat peliä ilman kuningasta.'));
    this.selectOrShow(ids);
  }
  /** Kuningas ja minikomentajat vuorotellen, heti kartalla näytettyinä. */
  selectLeader(): void {
    const u = nextLeader(this.view.own, this.selected);
    if (!u) return;
    this.select(new Set([u.id]));
    this.lookAt(u);
  }
  selectSoldiers(): void {
    const ids = allSoldiers(this.view.own);
    if (!ids.length) this.hud.say(tr('You have no soldiers. Train them in barracks.', 'Sinulla ei ole sotilaita. Kouluta niitä parakeissa.'));
    this.selectOrShow(ids);
  }
  idleScout(): void { this.selectIdle('scout', tr('No idle scout in contact', 'Yhtään vapaata tiedustelijaa ei ole yhteydessä')); }
  idleWorker(): void { this.selectIdle('worker', tr('No idle worker available', 'Yhtään vapaata työläistä ei ole')); }
  private selectIdle(kind: 'scout' | 'worker', none: string): void {
    if (this.frozen) return;
    const s = nextIdle(this.view.own, kind, this.selected);
    if (!s) { this.hud.say(none); return; }
    this.select(new Set([s.id]));
    this.lookAt(s);
  }

  // ---- Käskyt ----
  setAim(mode: 'move' | 'attack' | 'ground' | 'fight' | 'patrol' | 'follow' | 'unload' | 'mine'): void {
    if (this.frozen) return;
    const tut = this.tutorialPerms();
    if (tut && !tut.commands[mode === 'unload' ? 'move' : mode === 'ground' ? 'attack' : mode]) { this.denyLocked(); return; }
    const units = this.units();
    if (!units.length) { this.hud.say(tr('Select units first', 'Valitse ensin joukkoja')); return; }
    if (mode === 'unload' && !recipients(units, 'unload').length) { this.hud.say(CANNOT.unload!); return; }
    if (mode === 'mine' && !recipients(units, 'mine').length) { this.hud.say(CANNOT.mine!); return; }
    if (mode === 'ground' && !units.some((u) => canAttackGround(u.kind))) {
      this.hud.say(tr('Only catapults, bombers, flying wagons, battleships and flagships can attack the ground', 'Vain katapultti, pommittaja, lentävä vaunu, taistelulaiva ja lippulaiva voivat ampua kohtaan'));
      return;
    }
    if (mode !== 'move' && mode !== 'follow' && mode !== 'unload' && mode !== 'mine' && mode !== 'patrol' && !units.some((u) => (mode === 'attack' ? canAttack : isArmed)(u.kind))) { this.hud.say(tr('Selected units cannot fight', 'Valitut joukot eivät osaa taistella')); return; }
    if (mode === 'attack' || mode === 'fight') {
      const now = performance.now();
      if (this.lastAction?.id === mode && now - this.lastAction.t < ACTION_DOUBLE_MS) {
        this.lastAction = null;
        this.startArea(mode);
        return;
      }
      if (this.area === mode && !this.input.shift) { this.cancelAim(); return; }
    } else {
      this.lastAction = null;
    }
    this.setAreaMode(null);
    this.stopPlacing();
    const next = pressed(this.aimMode, mode, this.input.shift);
    this.setAimMode(next);
    if ((mode === 'attack' || mode === 'fight') && next === mode) this.lastAction = { id: mode, t: performance.now() };
    else if (next === null) this.lastAction = null;
    this.refresh();
  }
  /** Aloittaa eksplisiittisen BAR-aluetilan (tuplaklikkaus tai pikanäppäimen tuplapainallus). */
  startArea(action: AreaAction): void {
    if (this.frozen) return;
    const tut = this.tutorialPerms();
    const cmd = areaIntentType(action);
    if (tut && !tut.commands[cmd]) { this.denyLocked(); return; }
    const units = this.units();
    if (!units.length) { this.hud.say(tr('Select units first', 'Valitse ensin joukkoja')); return; }
    if (!recipients(units, cmd).length) {
      this.hud.say(CANNOT[cmd] ?? tr('Selected units cannot do this', 'Valitut joukot eivät osaa tätä'));
      return;
    }
    this.setAimMode(null);
    this.stopPlacing();
    this.cancelLineDrag();
    this.setAreaMode(action);
    this.refresh();
  }
  /** Peruu tähtäyksen ja sen, mitä Shift pohjassa on kerätty. */
  cancelAim(): void {
    if (this.editor) { this.editor.cancel(); return; }
    this.setAimMode(null); this.setAreaMode(null); this.opening = null; this.lastAction = null;
    this.cancelLineDrag();
    this.cancelAreaDrag();
    this.stopPlacing(); this.collected = []; this.refresh();
  }

  // ---- Kokoontumispiste ----
  canSetRally(): boolean {
    if (this.frozen || this.selected.size > 0) return false;
    const b = this.selectedBuilding();
    return b !== null && canRally(b.kind);
  }
  setRallyAim(): void {
    if (this.frozen) return;
    const b = this.selectedBuilding();
    if (!b || !canRally(b.kind)) return;
    this.stopPlacing();
    this.setAimMode(this.aimMode === 'rally' ? null : 'rally');
    this.refresh();
  }
  /** Valitut omat valmiit tykkitornit, joille voi käskeä maapisteen. */
  private aimableTowers(): BuildingView[] {
    if (this.frozen || this.selected.size > 0) return [];
    return this.selectedBuildings().filter((b) => canAimTower(b.kind) && b.progress >= 1);
  }
  /** Tykkitornin G-tähtäys päälle tai pois. */
  setTowerAim(): void {
    if (!this.aimableTowers().length) return;
    const tut = this.tutorialPerms();
    if (tut && !tut.commands.attack) { this.denyLocked(); return; }
    this.stopPlacing();
    this.setAimMode(this.aimMode === 'towerGround' ? null : 'towerGround');
    this.refresh();
  }
  /** Klikkaus kartalla G-tähtäyksessä: kohtaa ampuvat ne valitut tornit, joiden kantamalla se on. Metsässä tähdätään puuruudun keskelle. */
  towerAimAt(sx: number, sy: number, shift: boolean): void {
    const towers = this.aimableTowers();
    if (!towers.length) return;
    const raw = clampToMap(this.renderer.screenToTile(sx, sy), this.mapSize);
    const at = this.treeAt(raw) ? { x: Math.floor(raw.x) + 0.5, y: Math.floor(raw.y) + 0.5 } : raw;
    const able = towers.filter((b) => towerReaches(b, at));
    if (!able.length) {
      this.audio.play('uiError');
      this.hud.say(tr('Out of the tower\'s range', 'Tornin kantaman ulkopuolella'));
      return;
    }
    for (const b of able) this.game.aimTower(b.id, at);
    this.flash(at, 'attack');
    this.audio.play('orderAttack');
    if (!shift) this.setAimMode(null);
    this.reload();
  }
  /** Tykkitorni lopettaa maapisteen ampumisen ja palaa ampumaan lähintä vihollista. */
  stopTower(): void {
    const towers = this.aimableTowers();
    if (!towers.length) return;
    if (this.aimMode === 'towerGround') this.setAimMode(null);
    const firing = towers.filter((b) => b.aim);
    if (!firing.length) { this.refresh(); return; }
    for (const b of firing) this.game.aimTower(b.id, null);
    this.audio.play('orderStop');
    this.reload();
  }
  /** Sama kokoontumispiste kaikille valituille rakennuksille. */
  private setRallyAll(rally: RallyPoint | null): void { for (const id of this.chosen) this.game.setRally(id, rally); }
  clearRally(): void {
    if (this.frozen) return;
    const b = this.selectedBuilding();
    if (!b || !canRally(b.kind)) return;
    this.setRallyAll(null);
    if (this.aimMode === 'rally') this.setAimMode(null);
    this.audio.play('uiClick');
    this.reload();
  }
  /** Vaihtaa valitut tuotantorakennukset jono- ja kiintiötilan välillä. Eri tiloissa olevat menevät ensin kaikki kiintiötilaan. */
  toggleProdMode(): void {
    if (this.frozen || this.ended) return;
    const list = this.selectedBuildings().filter((b) => canRally(b.kind));
    if (!list.length) return;
    const mode = list.every(isQuotaMode) ? 'queue' : 'quota';
    for (const b of list) this.game.setProdMode(b.id, mode);
    this.audio.play('uiClick');
    this.reload();
  }
  /** Tuotenapin klikkaus (BAR): vasen +1, oikea -1, Shift ±5. Jonotilassa jono, kiintiötilassa tavoite.
   *  Käsky menee jokaiselle valitulle rakennukselle. Kiintiön tavoite on kaikilla sama, koska se laskee koko armeijan joukot. */
  adjustProduct(kind: ProductKind, right: boolean, shift: boolean): void {
    const makers = makersOf(this.selectedBuildings(), kind);
    if (this.ended || !makers.length) return;
    const click = productClick(mergeProduction(makers), kind, right, shift);
    if (!click) { if (right) this.audio.play('uiError'); return; }
    if (click.type === 'train') { this.train(makers, kind, click.count); return; }
    if (click.type === 'cancel') {
      const removed = cancelTargets(makers, kind).map((b) => this.game.cancelTrainKind(b.id, kind, click.count));
      if (removed.includes(true)) this.audio.play('uiClick');
      this.reload();
      return;
    }
    const problem = sharedProblem(makers.map((b) => this.productProblem(b, kind)));
    // Kiintiön voi nostaa, vaikka varat puuttuvat juuri nyt; muut esteet (lukko, vaatimus) kerrotaan.
    if (!right && problem && problem.lacks.length === 0) { this.tellShortage(problem); return; }
    const set = makers.map((b) => this.game.setQuota(b.id, click.kind, click.target));
    if (set.includes(true)) this.audio.play(right ? 'uiClick' : 'trainStart');
    this.reload();
  }
  /** Kytkee valittujen rakennusten jonon toiston. Jos se on vain osalla, se menee ensin kaikille päälle. */
  toggleRepeat(): void {
    if (this.frozen) return;
    const list = this.selectedBuildings().filter((b) => canRally(b.kind));
    if (!list.length) return;
    const on = !list.every((b) => b.repeat);
    for (const b of list) this.game.setRepeat(b.id, on);
    this.audio.play('uiClick');
    this.reload();
  }
  /** b = ensimmäinen valittu rakennus. Klikkaus mihin tahansa valittuun nollaa pisteen. */
  private rallyTargetAt(sx: number, sy: number, b: BuildingView): {
    clear?: true;
    rally?: RallyPoint;
    flash?: Overlay['flashes'][number]['tone'];
    sfx: SfxName;
    hint: string;
    cls: string;
    special: boolean;
  } {
    const fi = getLang() === 'fi';
    const p = this.renderer.screenToTile(sx, sy);
    const all = this.selectedBuildings();
    if (buildingAt(all, p)) {
      return {
        clear: true, sfx: 'orderMove',
        hint: tr('Reset rally point', 'Nollaa kokoontumispiste'),
        cls: '', special: all.some((x) => x.rally != null),
      };
    }
    const foe = pickNearest(this.foes(), sx, sy, this.pickRadius());
    if (foe) {
      return {
        rally: { kind: 'attack', at: foe.at, targetId: foe.id },
        flash: 'attack', sfx: 'orderAttack',
        hint: fi ? `Kokoontuminen: hyökkää (${KIND_NAMES[foe.kind][0]})` : `Rally: attack ${KIND_NAMES[foe.kind][0]}`,
        cls: 'attack', special: true,
      };
    }
    const eb = enemyBuildingAt(this.view, p);
    if (eb) {
      return {
        rally: { kind: 'attack', at: eb.at, buildingId: eb.id },
        flash: 'attack', sfx: 'orderAttack',
        hint: fi ? `Kokoontuminen: hyökkää (${buildingInline(eb.kind)})` : `Rally: attack ${buildingInline(eb.kind)}`,
        cls: 'attack', special: true,
      };
    }
    const friend = this.pickFriendlyAt(sx, sy);
    const follow = friend && {
      rally: { kind: 'follow' as const, at: friend.at, targetId: friend.id },
      flash: 'follow' as const, sfx: 'orderMove' as const,
      hint: fi
        ? `Kokoontuminen: seuraa ${friend.ally ? 'liittolaisen ' : ''}${KIND_NAMES[friend.kind][1]}`
        : `Rally: follow ${friend.ally ? "ally's " : ''}${KIND_NAMES[friend.kind][0]}`,
      cls: '', special: true,
    };
    if (b.kind === 'shipyard') { // laivat eivät rakenna eivätkä kerää: ne seuraavat tai odottavat vedessä
      return follow ?? {
        rally: { kind: 'move', at: clampToMap(p, this.mapSize) },
        flash: 'move', sfx: 'orderMove',
        hint: tr('Rally point: ships wait in the nearest water', 'Kokoontumispiste: laivat odottavat lähimmässä vedessä'),
        cls: '', special: false,
      };
    }
    if (isMain(b.kind)) {
      const m = this.repairMachineAt(sx, sy);
      if (m && !m.burrowed && m.hp < m.maxHp) {
        return {
          rally: { kind: 'repair', at: { x: m.x, y: m.y }, targetId: m.id },
          flash: 'build', sfx: 'orderBuild',
          hint: fi
            ? `Kokoontuminen: korjaa (${m.ally ? 'liittolaisen ' : ''}${KIND_NAMES[m.kind][0]})`
            : `Rally: repair ${m.ally ? "ally's " : ''}${KIND_NAMES[m.kind][0]}`,
          cls: '', special: true,
        };
      }
    }
    if (follow) return follow;
    const tb = buildingAt(this.view.buildings, p);
    if (tb && tb.progress < 1) {
      return {
        rally: { kind: 'assist', at: footprintCenter(tb), buildingId: tb.id },
        flash: 'build', sfx: 'orderBuild',
        hint: fi ? `Kokoontuminen: auta rakentamaan (${buildingInline(tb.kind)})` : `Rally: help build ${buildingInline(tb.kind)}`,
        cls: '', special: true,
      };
    }
    if (tb && isDamaged(tb)) {
      return {
        rally: { kind: 'repair', at: footprintCenter(tb), buildingId: tb.id },
        flash: 'build', sfx: 'orderBuild',
        hint: fi ? `Kokoontuminen: korjaa (${buildingInline(tb.kind)})` : `Rally: repair ${buildingInline(tb.kind)}`,
        cls: '', special: true,
      };
    }
    const resource = resourceAt(this.view, p);
    if (resource) {
      return {
        rally: { kind: 'gather', at: resourceCenter(this.view, p), resource },
        flash: 'gather', sfx: 'orderGather',
        hint: resource === 'gold'
          ? tr('Rally: gather gold', 'Kokoontuminen: hae kultaa')
          : tr('Rally: gather wood', 'Kokoontuminen: hae puuta'),
        cls: '', special: resource === 'gold',
      };
    }
    return {
      rally: { kind: 'move', at: clampToMap(p, this.mapSize) },
      flash: 'move', sfx: 'orderMove',
      hint: tr('Rally point: move', 'Kokoontumispiste: liiku'),
      cls: '', special: false,
    };
  }
  rallyAt(sx: number, sy: number): void {
    if (this.frozen) return;
    const b = this.selectedBuilding();
    if (!b || !canRally(b.kind)) return;
    const target = this.rallyTargetAt(sx, sy, b);
    if (target.clear) {
      this.setRallyAll(null);
      this.audio.play(target.sfx);
      if (this.aimMode === 'rally') this.setAimMode(null);
      this.reload();
      return;
    }
    if (target.rally) {
      this.setRallyAll(target.rally);
      const wet = b.kind === 'shipyard' && target.rally.kind === 'move' ? nearestSea(this.knownAt, target.rally.at) : null;
      if (target.flash) this.flash(wet ?? target.rally.at, target.flash);
      this.audio.play(target.sfx);
      if (this.aimMode === 'rally') this.setAimMode(null);
      this.reload();
    }
  }
  private rallyLabel(b: BuildingView): string {
    const r = b.rally;
    const prefix = tr('Rally: ', 'Kokoontuminen: ');
    if (!r) return prefix + tr('Default (next to building)', 'Oletus (rakennuksen vieressä)');
    const fi = getLang() === 'fi';
    switch (r.kind) {
      case 'move':
        return prefix + tr('Move', 'Liiku');
      case 'fight':
        return prefix + tr('Fight', 'Taistele');
      case 'gather':
        return prefix + (r.resource === 'gold' ? tr('Gather gold', 'Hae kultaa') : tr('Gather wood', 'Hae puuta'));
      case 'assist': {
        const tb = r.buildingId !== undefined ? this.view.buildings.find((x) => x.id === r.buildingId) : null;
        return prefix + (tb
          ? (fi ? `Auta rakentamaan (${buildingInline(tb.kind)})` : `Help build (${buildingInline(tb.kind)})`)
          : tr('Help build', 'Auta rakentamaan'));
      }
      case 'repair': {
        if (r.targetId !== undefined) {
          const u = this.view.own.find((x) => x.id === r.targetId) ?? this.view.allyUnits.find((x) => x.id === r.targetId);
          return prefix + (u
            ? (fi ? `Korjaa (${KIND_NAMES[u.kind][0]})` : `Repair (${KIND_NAMES[u.kind][0]})`)
            : tr('Repair', 'Korjaa'));
        }
        const tb = r.buildingId !== undefined ? this.view.buildings.find((x) => x.id === r.buildingId) : null;
        return prefix + (tb
          ? (fi ? `Korjaa (${buildingInline(tb.kind)})` : `Repair (${buildingInline(tb.kind)})`)
          : tr('Repair', 'Korjaa'));
      }
      case 'follow': {
        const u = r.targetId !== undefined
          ? (this.view.own.find((x) => x.id === r.targetId) ?? this.view.allyUnits.find((x) => x.id === r.targetId))
          : null;
        return prefix + (u
          ? (fi ? `Seuraa ${KIND_NAMES[u.kind][1]}` : `Follow ${KIND_NAMES[u.kind][0]}`)
          : tr('Follow', 'Seuraa'));
      }
      case 'attack': {
        const eu = r.targetId !== undefined
          ? (this.view.enemies.find((x) => x.id === r.targetId) ?? this.view.chart.marks.get(r.targetId))
          : null;
        if (eu) return prefix + (fi ? `Hyökkää (${KIND_NAMES[eu.kind][0]})` : `Attack ${KIND_NAMES[eu.kind][0]}`);
        const eb = r.buildingId !== undefined
          ? (this.view.enemyBuildings.find((x) => x.id === r.buildingId) ?? this.view.chart.buildings.get(r.buildingId))
          : null;
        if (eb) return prefix + (fi ? `Hyökkää (${buildingInline(eb.kind)})` : `Attack ${buildingInline(eb.kind)}`);
        return prefix + tr('Attack', 'Hyökkää');
      }
    }
  }

  // ---- Kontekstikohtaiset pikanäppäimet ----
  handleKey(key: string, shift: boolean): boolean {
    if (this.frozen || this.ended || this.menuOpen || this.editor) return false;

    if (this.chosen.length && !this.selected.size) {
      const all = this.selectedBuildings(), b = all[0];
      if (!b) return false;
      // Työmaan voi perua vain, kun se on valittuna yksin, jottei vahingossa peruunnu montaa.
      if (all.length === 1 && b.progress < 1 && key === BUILDING_ACTION_KEYS.cancelBuild) { this.cancelBuild(b.id); return true; }
      if (this.aimableTowers().length) {
        if (key === TOWER_KEYS.ground) { this.setTowerAim(); return true; }
        if (key === TOWER_KEYS.stop) { this.stopTower(); return true; }
      }
      if (canRally(b.kind)) {
        if (key === REPEAT_KEY.key && shift === REPEAT_KEY.shift) { this.toggleRepeat(); return true; }
        if (key === BUILDING_ACTION_KEYS.prodMode) { this.toggleProdMode(); return true; }
        if (key === BUILDING_ACTION_KEYS.rally) { this.setRallyAim(); return true; }
        if (key === BUILDING_ACTION_KEYS.clearRally && all.some((x) => x.rally != null)) { this.clearRally(); return true; }
      }
      const sanctum = all.find((x) => x.kind === 'manaFountain' && x.progress >= 1);
      if (key === PROMOTE_KEY && sanctum) { this.promote(sanctum.id); return true; }
      for (const x of all) for (const k of productsOf(x.kind, this.view.faction, this.view.mapKind ?? 'classic')) {
        if (x.progress < 1 && !(k in TRAINING)) continue; // työmaan jonoon saa lisätä joukkoja
        if (productKey(x.kind, k) !== key) continue;
        // Pikanäppäin toimii kuten vasen klikkaus: +1, Shiftin kanssa +5 (kiintiötilassa tavoitteeseen).
        this.adjustProduct(k, false, shift);
        return true;
      }
      return false;
    }

    if (!this.selected.size) return false;
    const units = this.units();
    if (!units.length) return false;

    if (key === REPEAT_KEY.key && shift === REPEAT_KEY.shift) { this.toggleUnitRepeat(); return true; }
    // Ennen tilannekyselyä, kilpimuuria ja väärennystä: niissä on sama näppäin ilman Shiftiä.
    const autos = (Object.keys(AUTOCAST_KEYS) as AutoKind[]).filter((k) => AUTOCAST_KEYS[k].key === key && AUTOCAST_KEYS[k].shift === shift && autoCasters(units, k).length > 0);
    if (autos.length) { this.toggleAutocast(...autos); return true; }
    if (key === UNIT_KEYS.move) { this.setAim('move'); return true; }
    if (key === UNIT_KEYS.stop) { this.order({ type: 'stop' }); return true; }
    if (key === UNIT_KEYS.follow) { this.setAim('follow'); return true; }
    if (key === UNIT_KEYS.patrol) { this.setAim('patrol'); return true; }
    if (key === UNIT_KEYS.returnHome) { this.toggleReturn(); return true; }
    if (key === UNIT_KEYS.selectSimilar) { this.selectSimilar(shift); return true; }
    if (key === UNIT_KEYS.query && units.some((u) => !u.live)) { this.order({ type: 'query' }); return true; }
    if (key === CARRIER_KEYS.unload && units.some((u) => isCarrier(u.kind) && !u.thrall)) { this.setAim('unload'); return true; }

    const builders = units.every((u) => isBuilder(u.kind) && !u.thrall);
    const gather = builders && units.some((u) => u.kind === 'worker');
    const armed = units.some((u) => isArmed(u.kind));
    const fighters = armed && !gather;
    if (key === COMBAT_KEYS.attack && units.some((u) => canAttack(u.kind))) { this.setAim('attack'); return true; }

    if (builders) {
      if (gather) {
        if (key === WORKER_KEYS.gatherGold) { this.gatherNearest('gold'); return true; }
        if (key === WORKER_KEYS.gatherWood) { this.gatherNearest('wood'); return true; }
      }
      const hasSite = this.view.buildings.some((b) => b.progress < 1);
      if (key === WORKER_KEYS.assist && (hasSite || this.area === 'assist' || (this.lastAction?.id === 'assist' && performance.now() - this.lastAction.t < ACTION_DOUBLE_MS))) {
        this.assistNearest();
        return true;
      }
      if (key === WORKER_KEYS.repair) {
        this.repairAim();
        return true;
      }
      if (gather && key === WORKER_KEYS.dismantle) { this.dismantleAim(); return true; }
      const options = buildOptions(units, this.view.mapKind);
      if (options.length > 1) {
        const tabIdx = (BUILD_TAB_KEYS as readonly string[]).indexOf(key);
        if (tabIdx !== -1) {
          this.panel.setTab(tabIdx);
          return true;
        }
      }
      const kinds = options.length > 1
        ? BUILD_GROUPS[this.panel.currentTab]!.kinds.filter((k) => options.includes(k))
        : options;
      for (const kind of kinds) {
        if (BUILD_KEYS[kind] === key) {
          this.startPlacing(kind);
          return true;
        }
      }
    }

    if (fighters) {
      if (key === COMBAT_KEYS.ground && units.some((u) => canAttackGround(u.kind))) { this.setAim('ground'); return true; }
      if (key === COMBAT_KEYS.fight) { this.setAim('fight'); return true; }
      if (key === STANCE_KEYS.cycle) { this.cycleStance(shift ? -1 : 1); return true; }
      if (key === STANCE_KEYS.hold && units.some((u) => canHold(u.kind))) { this.toggleHold(); return true; }
    }

    if (!builders) {
      // Sama näppäin kaivaa M.O.L.E:n maan alle ja laskee griippiratsastajan: sekavalinnassa molemmat.
      if (key === COMBAT_KEYS.burrow && units.some((u) => u.kind === 'mole' || u.kind === 'griffinRider')) {
        this.toggleDown();
        return true;
      }
      if (key === COMBAT_KEYS.shieldWall && units.some((u) => u.kind === 'shieldBearer')) {
        this.toggleShieldWall();
        return true;
      }
      if (units.some((u) => isCaster(u.kind))) {
        for (const sp of spellsFor(units)) {
          if (SPELL_KEYS[sp] === key) { this.castAim(sp); return true; }
        }
      }
      if (units.some((u) => u.thrall)) {
        if (key === COMBAT_KEYS.forge && units.some(canForge)) { this.startForging(); return true; }
        if (key === COMBAT_KEYS.release) { this.release(); return true; }
      }
      if (key === SPECIAL_KEYS.trap && units.some((u) => u.kind === 'powderCart')) { this.toggleTrap(shift ? 'trapAll' : 'trap'); return true; }
      if (key === SPECIAL_KEYS.mine && recipients(units, 'mine').length) { this.setAim('mine'); return true; }
    }

    return false;
  }

  /** Tulitilanappi (BAR): kiertää tulitilat eteen- tai taaksepäin. Sekavalinnassa kaikki saavat saman uuden tilan. */
  cycleStance(step: 1 | -1): void {
    const tut = this.tutorialPerms();
    if (tut && !tut.commands.stance) { this.denyLocked(); return; }
    const stance = nextStance(this.units(), this.requested, step);
    if (stance) this.order({ type: 'stance', stance });
    else this.order({ type: 'stance', stance: 'fireAtWill' }); // ilmoittaa, ettei valituilla ole aseita
  }
  /** Paikan pitäminen (D): ampuu kantamalla olevia, mutta ei lähde perään. */
  toggleHold(): void {
    const tut = this.tutorialPerms();
    if (tut && !tut.commands.stance) { this.denyLocked(); return; }
    this.order({ type: 'hold', on: nextHold(this.units(), this.requested) });
  }


  toggleReturn(): void {
    const tut = this.tutorialPerms();
    if (tut && !tut.commands.returnHome) { this.denyLocked(); return; }
    this.order({ type: 'returnHome', on: nextReturnHome(this.units(), this.requested) });
  }
  /** Kytkee valittujen joukkojen käskyjonon toiston (Shift+R). */
  toggleUnitRepeat(): void {
    const tut = this.tutorialPerms();
    if (tut && !tut.commands.returnHome) { this.denyLocked(); return; }
    this.order({ type: 'repeat', on: nextRepeat(this.units(), this.requested) });
  }
  toggleBurrow(): void {
    const tut = this.tutorialPerms();
    if (tut && !tut.commands.burrow) { this.denyLocked(); return; }
    const on = nextBurrow(this.units(), this.requested);
    if (on && cannotDig(this.knownAt, this.units())) {
      this.audio.play('uiError');
      this.hud.say(tr('M.O.L.E cannot burrow in water or on ice', 'M.O.L.E ei voi kaivautua vedessä eikä jäällä'));
      return;
    }
    this.order({ type: 'burrow', on });
  }
  /** Kilpimuuri (X): kilpimiehet suojaavat takanaan olevia nuolilta ja kulkevat hitaammin. */
  toggleShieldWall(): void {
    const tut = this.tutorialPerms();
    if (tut && !tut.commands.shieldWall) { this.denyLocked(); return; }
    this.order({ type: 'shieldWall', on: nextShieldWall(this.units(), this.requested) });
  }

  /** Velhojen ja manaajien automaattiloitsut sekä työläisten ja kuninkaan automaattikorjaus (oikea nappi, Shift+X, Shift+Z ja Shift+C). Muut valitut jatkavat kuten ennen. */
  toggleAutocast(...kinds: AutoKind[]): void {
    const on = kinds.some((k) => nextAutocast(this.units(), this.requested, k)); // saman näppäimen tilat kytkeytyvät samaan asentoon
    for (const spell of kinds) this.order({ type: 'autocast', spell, on });
  }
  /** Ylentää oppilaan: sanctumin paneelista lähimmän, oppilaan paneelista valitut lähimmässä sanctumissa. Varat veloitetaan vasta perillä. */
  promote(buildingId: number | null): void {
    if (this.frozen) return;
    const tut = this.tutorialPerms();
    if (tut && !canPromoteIn(tut)) { this.denyLocked(); return; }
    const all = pupilsOf(this.view), b = buildingId === null ? null : this.view.buildings.find((x) => x.id === buildingId);
    const one = b ? nextPupil(this.view, b) : null, pupils = b ? (one ? [one] : []) : all.filter((u) => this.selected.has(u.id));
    const at = b ?? (pupils[0] ? nearestSanctum(this.view, pupils[0]) : null);
    if (!pupils.length || !at) { this.audio.play('uiError'); this.hud.say(tr('No apprentice to promote', 'Ylennettävää oppilasta ei ole')); return; }
    const lack = promoteShortage(this.view);
    if (lack) { this.tellShortage(lack); return; }
    this.send([{ unitIds: pupils.map((u) => u.id), kind: 'promote', points: [], buildingId: at.id }]);
    this.hud.say(tr('The apprentice heads to the magical sanctum.', 'Oppilas lähtee taian pyhäkölle.'));
  }

  toggleLand(): void { this.order({ type: 'land', on: nextLand(this.units(), this.requested) }); }
  /** B-näppäin: M.O.L.E:t kaivautuvat ja griippiratsastajat laskeutuvat samalla käskyllä, joten kaukaisille riittää yksi viestinviejä. */
  private toggleDown(): void {
    const units = this.units(), dig = buildCommand(units, { type: 'burrow', on: nextBurrow(units, this.requested) }), land = buildCommand(units, { type: 'land', on: nextLand(units, this.requested) });
    if (!dig || !land) { if (dig) this.toggleBurrow(); else this.toggleLand(); return; }
    const tut = this.tutorialPerms();
    if (tut && !(tut.commands.burrow && tut.commands.land)) { this.denyLocked(); return; }
    this.send([{ ...dig, unitIds: [...dig.unitIds, ...land.unitIds], land: land.land! }]);
  }
  /** Tutoriaali avaa viestikyyhkyn vasta omassa vaiheessaan. */
  private pigeonsAllowed(): boolean { return this.tutorialPerms()?.commands.pigeon ?? true; }
  /** Ruutikärryn ansa, tai laukaisevatko sen myös viestinviejät ja tiedustelijat. */
  toggleTrap(key: 'trap' | 'trapAll'): void {
    this.order({ type: key, on: nextTrap(this.units(), this.requested, key) });
  }

  // ---- Työt ja rakentaminen ----
  /** Työläiset lähimpään tunnettuun kaivokseen tai metsään. Tuplaklikkaus / tuplanäppäin avaa aluetilan. */
  gatherNearest(what: Resource): void {
    const tut = this.tutorialPerms();
    if (tut && !tut.commands.gather) { this.denyLocked(); return; }
    const workers = recipients(this.units(), 'gather');
    if (!workers.length) { this.hud.say(this.selected.size ? CANNOT.gather! : tr('Select units first', 'Valitse ensin joukkoja')); return; }
    const action: AreaAction = what === 'gold' ? 'gatherGold' : 'gatherWood';
    const now = performance.now();
    if (this.lastAction?.id === action && now - this.lastAction.t < ACTION_DOUBLE_MS) {
      if (this.lastAction.pushedShift && this.collected.length > 0 && ['gather', 'deliver'].includes(this.collected[this.collected.length - 1]!.intent.type)) {
        this.collected = this.collected.slice(0, -1);
      }
      this.lastAction = null;
      this.startArea(action);
      return;
    }
    if (this.area === action && !this.input.shift) { this.cancelAim(); return; }
    if (returnsLoad(workers, what)) { // kuorma olalla: nappi palauttaa sen
      const drop = nearestLoadDrop(this.view.buildings, central(workers), what);
      this.lastAction = { id: action, t: now, pushedShift: this.input.shift };
      if (!drop) { this.audio.play('uiError'); this.hud.say(tr('You have no finished town hall to return it to', 'Sinulla ei ole valmista päärakennusta, johon kuorman voi viedä')); return; }
      this.issue({ type: 'deliver', at: footprintCenter(drop), what }, this.input.shift);
      return;
    }
    const at = nearestResource(this.view, (this.input.shift && this.lastStop()) || central(workers), what);
    if (!at) {
      this.lastAction = { id: action, t: now, pushedShift: false };
      this.hud.say(what === 'gold'
        ? (this.view.mines.length
          ? tr('All known gold mines are full or empty', 'Kaikki tuntemasi kultakaivokset ovat täynnä tai tyhjiä')
          : tr('No reachable gold mine on your map', 'Kartallasi ei ole kultakaivosta, johon pääsee'))
        : tr('No reachable forest on your map', 'Kartallasi ei ole metsää, johon pääsee'));
      return;
    }
    const shift = this.input.shift;
    this.issue({ type: 'gather', at, what }, shift);
    this.lastAction = { id: action, t: now, pushedShift: shift };
  }
  assistNearest(): void {
    const tut = this.tutorialPerms();
    if (tut && !tut.commands.assist) { this.denyLocked(); return; }
    const builders = recipients(this.units(), 'assist');
    if (!builders.length) { this.hud.say(this.selected.size ? CANNOT.assist! : tr('Select units first', 'Valitse ensin joukkoja')); return; }
    const now = performance.now();
    if (this.lastAction?.id === 'assist' && now - this.lastAction.t < ACTION_DOUBLE_MS) {
      if (this.lastAction.pushedShift && this.collected.length > 0 && this.collected[this.collected.length - 1]!.intent.type === 'assist') {
        this.collected = this.collected.slice(0, -1);
      }
      this.lastAction = null;
      this.startArea('assist');
      return;
    }
    if (this.area === 'assist' && !this.input.shift) { this.cancelAim(); return; }
    const site = nearestSite(this.view.buildings, middle(builders));
    if (site) {
      const shift = this.input.shift;
      this.issue({ type: 'assist', buildingId: site.id, at: footprintCenter(site) }, shift);
      this.lastAction = { id: 'assist', t: now, pushedShift: shift };
    } else {
      this.lastAction = { id: 'assist', t: now, pushedShift: false };
      this.hud.say(tr('No building under construction', 'Yhtään rakennusta ei ole kesken'));
    }
  }

  startPlacing(kind: BuildingKind): void {
    if (this.frozen) return;
    const tut = this.tutorialPerms();
    if (tut && !tut.buildings.includes(kind)) { this.denyLocked(); return; }
    if (pressed(this.placing, kind, this.input.shift) === null) { this.cancelAim(); return; }
    if (this.placing === kind) return; // jono jatkuu samalla rakennuksella
    const need = this.missingPrereq(kind);
    if (need.length > 0) { this.tellShortage({ lacks: [], missing: {}, text: requiresText(...need) }); return; }
    this.setAimMode(null);
    this.setAreaMode(null);
    this.lastAction = null;
    this.stopPlacing();
    this.placing = kind;
    this.refresh();
  }
  private stopPlacing(): void { this.placing = null; this.dragFrom = null; this.mineFrom = null; this.dragShift = false; this.spacing = 0; this.line = null; this.picking = null; }
  stepSpacing(delta: number): void {
    this.spacing = Math.max(0, Math.min(SPACING_MAX, this.spacing + delta));
    this.placedKey = '';
  }
  /** Puuttuvat edellytykset, paitsi ne, jotka ovat jo jonossa tai Shift-kerätyissä rakennuksissa. */
  private missingPrereq(kind: BuildingKind): BuildingKind[] {
    if (!this.game.missingFor(kind)) return [];
    return missingBuildings(this.view.buildings, BUILDINGS[kind].requires).filter((need) =>
      !this.view.plannedBuilds?.some((b) => satisfiesBuilding(b.kind, need))
      && !this.collected.some((s) => s.intent.type === 'build' && satisfiesBuilding(s.intent.building, need)));
  }
  private dragShape(): BuildShape {
    if (!this.dragFrom) return 'single';
    if (this.input.alt && this.input.ctrl) return 'hollow';
    if (this.input.alt) return 'rect';
    return 'line';
  }
  private tellShortage(s: Shortage): void {
    this.audio.play('uiError');
    this.hud.say(s.text + (!s.lacks.includes('food') ? '' : this.view.resources.foodCap >= FOOD_MAX ? tr(`. Maximum food is ${FOOD_MAX}.`, `. Ruokaa voi olla enintään ${FOOD_MAX}.`) : tr('. Build a farm.', '. Rakenna maatila.')));
    this.hud.lacking(s.lacks);
  }

  /** Ruudut, joihin rakennus tulisi nyt. Vedossa muoto (rivi, nelikulmio, kehä) vedon alusta hiireen. */
  private planAt(kind: BuildingKind, mouse: Vec): LinePlan {
    const at = placementTile(kind, mouse, this.mapSize);
    const shape = this.dragShape();
    const tiles = buildShapeTiles(kind, this.dragFrom ?? at, at, shape, this.spacing, this.mapSize);
    const { remaining } = queuedBuildGhosts(this.view.resources, plannedBeside(this.view.plannedBuilds, kind, tiles), this.collected);
    return planBuild(tiles, (t) => this.placeResult(kind, t), affordable(remaining, kind));
  }
  /** Aavemainen rakennus seuraa hiirtä. */
  private updatePlacing(): void {
    if (!this.placing || !(this.input.hover || this.dragFrom) || this.menuOpen) { this.overlay.placing = null; this.line = null; return; }
    const mouse = this.renderer.screenToTile(this.input.x, this.input.y), at = placementTile(this.placing, mouse, this.mapSize);
    const key = [
      this.placing, at.x, at.y, this.dragFrom?.x, this.dragFrom?.y,
      this.input.alt ? 1 : 0, this.input.ctrl ? 1 : 0, this.spacing, this.queueing(this.placing) ? 1 : 0,
      this.view.tick, this.view.resources.gold, this.view.resources.wood,
      this.view.plannedBuilds?.length ?? 0, this.collected.length,
    ].join();
    if (this.line && this.placedKey === key) return;
    this.placedKey = key;
    this.line = this.planAt(this.placing, mouse);
    this.overlay.placing = { kind: this.placing, tiles: this.line.tiles };
  }
  /** Jääkö valittujen nykyinen jono voimaan, kun rakennus käsketään nyt. Muuten käsky korvaa jonon, eikä jono varaa paikkaa. */
  private queueing(kind: BuildingKind): boolean {
    return this.input.shift || this.dragShift || this.input.front || this.collected.length > 0 || (isWallPart(kind) && this.units().some((u) => this.wallCrew.has(u.id)));
  }
  /** Poistaisiko Shift + klikkaus tässä jonossa olevan rakennuksen: osoitin on sen päällä eikä riviä vedetä. */
  private removesQueued(mouse: Vec): boolean {
    if (!(this.input.shift || this.dragShift)) return false;
    if (!this.placing) { if (this.aimMode || this.picking || this.area) return false; }
    else if (this.dragFrom) {
      const at = placementTile(this.placing, mouse, this.mapSize);
      if (this.dragFrom.x !== at.x || this.dragFrom.y !== at.y) return false;
    }
    return uncollect(this.collected, mouse) !== null || plannedAt(this.view.plannedBuilds, mouse, this.selected) !== null;
  }
  private placeResult(kind: BuildingKind, at: Vec): PlaceResult {
    if (kind === 'gate' && this.gateSplitsWall(at)) return this.game.canPlace(kind, at); // portti korvaa jonossa olevan muurinpalan (gateSteps)
    return overlapsQueued(this.collected, kind, at, this.game.canPlace(kind, at), this.view.plannedBuilds, this.queueing(kind) ? this.selected : undefined);
  }
  /** Onko kohdalla valittujen työläisten vielä rakentamaton muurinpala, jonka tilalle portti käy suoraan. */
  private gateSplitsWall(at: Vec): boolean {
    const same = (t: Vec): boolean => t.x === at.x && t.y === at.y;
    return !this.input.shift && !this.dragShift && !this.input.front && !this.collected.length && this.units().some((u) => this.wallCrew.has(u.id))
      && this.wallPlan.some(same) && !this.wallGates.some(same);
  }
  private placeFail({ at, result }: LinePlan['tiles'][number]): string {
    if (this.placing === 'gate' && buildingAt(this.view.buildings, { x: at.x + 0.5, y: at.y + 0.5 })?.kind === 'wall') return tr('Cannot place a gate on top of a wall. Leave a gap in the wall.', 'Muurin tilalle ei voi tehdä porttia. Jätä muuriin aukko.');
    if (result !== 'ok' && this.placing === 'shipyard') { const why = shipyardFail(this.view, at); if (why) return why; }
    return result === 'ok' ? '' : PLACE_FAIL[result];
  }
  get isDrawing(): boolean { return this.dragFrom !== null || this.mineFrom !== null; }
  /** Miinarivin veto alkaa. Rivi käsketään, kun nappi nousee. */
  mineDown(sx: number, sy: number, shift: boolean): void {
    if (this.frozen || this.aimMode !== 'mine') return;
    this.mineFrom = this.renderer.screenToTile(sx, sy);
    this.dragShift = shift;
  }
  /** Miinarivi vedon alusta hiireen, tai yksi miina hiiren kohdalla. */
  private minePlan(sx: number, sy: number): MinePlan {
    const to = this.renderer.screenToTile(sx, sy), collected = this.collected.flatMap((s) => (s.intent.type === 'mine' ? s.intent.tiles : []));
    return planMines(mineRow(this.mineFrom ?? to, to, this.mapSize), this.knownAt, (this.view.seaMines ?? []).filter((m) => m.own),
      [...this.view.plannedMines ?? [], ...collected], this.view.resources.gold);
  }
  private mineUp(sx: number, sy: number, shift: boolean): void {
    const { lay } = this.minePlan(sx, sy);
    this.mineFrom = null; this.dragShift = false;
    if (!lay.length) { this.audio.play('uiError'); this.hud.nudge(); return; } // syy lukee jo hiiren vieressä
    const tiles = fromNearEnd(lay, this.lastStopOf(shift) ?? middle(recipients(this.units(), 'mine')));
    this.issue({ type: 'mine', at: tiles[0]!, tiles }, shift);
  }
  /** Hiiri painettiin alas. Muuri tai Shift aloittaa vedon, muut sijoitetaan heti. */
  placeDown(sx: number, sy: number, shift: boolean): void {
    if (!this.placing) return;
    if (this.placing === 'wall' || shift) {
      this.dragFrom = placementTile(this.placing, this.renderer.screenToTile(sx, sy), this.mapSize);
      this.dragShift = shift;
    } else this.placeAt(sx, sy, shift);
  }
  placeUp(sx: number, sy: number, shift: boolean): void {
    const queuedDrag = shift || this.dragShift;
    if (this.mineFrom) {
      this.mineUp(sx, sy, queuedDrag);
      if (!shift && this.collected.length > 0) this.sendQueue();
      return;
    }
    if (!this.dragFrom) return;
    const mouse = this.renderer.screenToTile(sx, sy);
    if (queuedDrag && this.removesQueued(mouse)) this.unqueueAt(mouse);
    else this.placeAt(sx, sy, queuedDrag);
    this.dragFrom = null;
    this.dragShift = false;
    if (!shift && this.collected.length > 0) this.sendQueue();
  }
  /** Peruu vedon mutta jää sijoittamaan. */
  stopDrawing(): void { this.dragFrom = null; this.mineFrom = null; this.dragShift = false; }

  private placeAt(sx: number, sy: number, shift: boolean): void {
    const kind = this.placing;
    if (!kind || this.ended) return;
    const need = this.missingPrereq(kind);
    if (need.length > 0) { this.tellShortage({ lacks: [], missing: {}, text: requiresText(...need) }); return; }
    const shape = this.dragShape();
    const { build } = this.planAt(kind, this.renderer.screenToTile(sx, sy));
    if (!build.length) { this.audio.play('uiError'); this.hud.nudge(); return; } // syy lukee jo hiiren vieressä
    const builders = recipients(this.units(), 'build', kind);
    const tiles = kind === 'wall' && shape === 'line' && builders.length ? fromNearest(build, middle(builders)) : build;
    this.issue({ type: 'build', building: kind, at: tiles[0]!, ...(tiles.length > 1 ? { tiles } : {}) }, shift);
  }
  /** Uusi muurinpala tai portti jatkaa kesken olevaa muuria eikä keskeytä sitä. */
  private continuesWall(intent: StepIntent): boolean {
    return intent.type === 'build' && isWallPart(intent.building) && this.units().some((u) => this.wallCrew.has(u.id) && (!u.live || u.job === 'build'));
  }

  private productProblem(b: BuildingView, kind: ProductKind): Shortage | null {
    const tut = this.tutorialPerms();
    if (tut && !tut.products.includes(kind)) return TUTORIAL_LOCKED();
    return productProblem(this.view, b, kind, this.game.canTrain(b.id, kind));
  }
  /** Lisää count kpl jokaisen rakennuksen jonoon. Rakennus, joka ei voi ottaa tuotetta, jää väliin. */
  private train(makers: readonly BuildingView[], kind: ProductKind, count = 1): void {
    if (this.ended || !makers.length) return;
    const problems = new Map(makers.map((b) => [b.id, this.productProblem(b, kind)]));
    const results = trainTargets(makers, kind, (b) => problems.get(b.id) ?? null).map((b) => this.game.train(b.id, kind, count));
    if (!results.includes('ok')) {
      const problem = sharedProblem([...problems.values()]);
      if (problem) this.tellShortage(problem);
      return;
    }
    this.audio.play('trainStart');
    this.reload();
  }
  cancelTrain(buildingId: number, index: number): void {
    const b = this.view.buildings.find((x) => x.id === buildingId);
    if (this.ended || !b?.queue[index]) return;
    this.game.cancelTrain(buildingId, index);
    this.reload();
  }
  cancelBuild(buildingId: number): void {
    const b = this.view.buildings.find((x) => x.id === buildingId && x.progress < 1);
    if (this.ended || !b) return;
    this.game.cancelBuild(buildingId);
    this.chosen = this.chosen.filter((id) => id !== buildingId);
    this.reload();
  }
  /** Näkymä päivittyy heti, myös tauon aikana. Saman askeleen lyöntejä ei toisteta. */
  private reload(): void {
    this.view = { ...this.look(), hits: [] };
    this.refresh();
  }

  /** Oikea klikkaus varastoon: kantavat vievät kuormansa. Jos rakennus on vaurioitunut, rakentajat korjaavat sen sitten, ja
   *  tyhjin käsin olevat aloittavat korjauksen heti. */
  private issueDeliver(b: BuildingView, shift: boolean): void {
    const at = footprintCenter(b), tut = this.tutorialPerms();
    const fix: StepIntent | undefined = isDamaged(b) && (!tut || tut.commands.repair) ? { type: 'repair', buildingId: b.id, at } : undefined;
    this.issue({ type: 'deliver', buildingId: b.id, at }, shift, !fix, fix);
  }
  /** Antaa käskyn, jolla on paikka. Shiftin kanssa se jää odottamaan Shiftin nostoa.
   *  after = toinen vaihe samaan käskyyn: ne valitut, joille ensimmäinen ei sovi, aloittavat siitä. */
  private issue(intent: StepIntent, shift: boolean, othersMove = false, after?: StepIntent): void {
    if (this.ended) return;
    const tut = this.tutorialPerms();
    if (tut) {
      if (!tut.commands.queue) shift = false;
      if (intent.type === 'attack' && !tut.commands.attack) { this.denyLocked(); return; }
      if (intent.type === 'fight' && !tut.commands.fight) { this.denyLocked(); return; }
      if (intent.type === 'patrol' && !tut.commands.patrol) { this.denyLocked(); return; }
      if ((intent.type === 'gather' || intent.type === 'deliver') && !tut.commands.gather) { this.denyLocked(); return; }
      if (intent.type === 'assist' && !tut.commands.assist) { this.denyLocked(); return; }
      if (intent.type === 'repair' && !tut.commands.repair) { this.denyLocked(); return; }
      if (intent.type === 'dismantle') { this.denyLocked(); return; }
      if ((intent.type === 'follow' || intent.type === 'board') && !tut.commands.follow) { this.denyLocked(); return; }
      if (intent.type === 'unload' && !tut.commands.move) { this.denyLocked(); return; }
      if (intent.type === 'mine' && !tut.commands.mine) { this.denyLocked(); return; }
      if (intent.type === 'build' && !tut.buildings.includes(intent.building)) { this.denyLocked(); return; }
      if (intent.type === 'cast' && !tut.spells.includes(intent.spell)) { this.denyLocked(); return; }
    }
    const step: Step = { intent, ...(othersMove ? { othersMove } : {}) }, given: Step[] = after ? [step, { intent: after, othersMove: true }] : [step];
    let front = this.input.front && !shift && !this.collected.length && tut?.commands.queue !== false;
    if (this.input.front) this.input.useFront();
    if (front && (isEndless([step]) || intent.type === 'patrol')) {
      if (this.units().some((u) => this.hasQueue(u))) {
        this.audio.play('uiError');
        this.hud.say(tr('This order does not end on its own, so it cannot go ahead of the queue', 'Tämä käsky ei lopu itse, joten sitä ei voi ottaa jonon edelle'));
        return;
      }
      front = false; // ei jonoa, vain liike tai keruu: tavallinen käsky korvaa sen heti. Edelle otettuna keruu alkaisi vasta vanhan matkan jälkeen
    }
    if ((shift || this.collected.length > 0) && isEndless(this.collected)) {
      const last = this.collected.find((s) => s.intent.type === 'gather' || s.intent.type === 'follow');
      this.hud.say(last?.intent.type === 'follow'
        ? tr('Following does not end on its own, so it must be last in the queue', 'Seuranta ei lopu itse, joten se on aina jonon viimeinen')
        : tr('Gathering does not end on its own, so it must be last in the queue', 'Haku ei lopu itse, joten se on aina jonon viimeinen'));
      if (!shift) this.sendQueue();
      return;
    }
    const onward = !front && this.continuesWall(intent);
    // Jonon edelle otettu jatkaa vanhaa muuria vain, jos joku vielä rakentaa sitä.
    if (!onward && (!front || this.wallCrew.size === 0) && intent.type === 'build' && isWallPart(intent.building)) { this.wallPlan = []; this.wallGates = []; this.wallCrew.clear(); }
    const steps = onward && !shift && !this.collected.length && intent.type === 'build' && intent.building === 'gate' ? this.gateSteps(step, intent.at) : null;
    const specs = buildSpecs(this.units(), steps ?? given, front ? 'first' : onward && !steps, this.mapSize);
    if (!specs.length) { this.audio.play('uiError'); this.hud.say(this.selected.size ? CANNOT[intent.type] ?? tr('Selected units cannot fight', 'Valitut joukot eivät osaa taistella') : tr('Select units first', 'Valitse ensin joukkoja')); return; }
    if (intent.type === 'build' && intent.building === 'wall') this.wallPlan = [...this.wallPlan, ...buildTiles(intent)];
    if (intent.type === 'build' && intent.building === 'gate') this.wallGates = [...this.wallGates, intent.at];
    if (intent.type === 'build') for (const at of buildTiles(intent)) {
      const c = footprintCenter({ ...at, size: BUILDINGS[intent.building].size });
      this.planned.set(`${c.x},${c.y}`, intent.building);
    }
    const tone = intent.type === 'assist' || intent.type === 'repair' || intent.type === 'dismantle' || intent.type === 'mine' ? 'build' : intent.type === 'board' ? 'follow' : intent.type === 'unload' ? 'move' : intent.type === 'deliver' ? 'gather' : intent.type;
    const place = intent.type === 'gather' ? resourceCenter(this.view, intent.at) : stepPlace(intent);
    // Pelkät laivat: merkki sinne veteen, johon ne pysähtyvät.
    const wet = (intent.type === 'move' || intent.type === 'unload') && allShips(this.units()) ? nearestSea(this.knownAt, place) : null;
    this.flash(wet ?? place, tone);
    if (shift) { this.collected = [...this.collected, ...given]; this.refresh(); return; }
    if (this.collected.length) { this.collected = [...this.collected, ...given]; this.sendQueue(); return; }
    const stay = this.placing === 'wall'; // muuria voi jatkaa heti
    this.setAimMode(null); this.setAreaMode(null); this.collected = [];
    if (stay) this.dragFrom = null; else this.stopPlacing();
    this.send(specs);
    if (intent.type === 'build' && isWallPart(intent.building)) for (const s of specs) for (const id of s.unitIds) this.wallCrew.add(id);
  }
  /** Onko joukolla kesken jotain, minkä pitää jatkua jonon edelle otetun käskyn jälkeen. Pelkkä keruu ei ole jono. */
  private hasQueue(u: OwnView): boolean {
    return u.queue.length > 0 || u.job === 'build' || u.job === 'repair' || u.job === 'dismantle';
  }
  /** Portti keskelle muuria, jota vielä rakennetaan. Null, jos portti ei ole suunnitellun muurin kohdalla. */
  private gateSteps(gate: Step, at: Vec): Step[] | null {
    const free = (kind: BuildingKind) => (t: Vec): PlaceResult => this.game.canPlace(kind, t), same = (a: Vec) => (b: Vec): boolean => a.x === b.x && a.y === b.y;
    const gates = this.wallGates.filter((g) => free('gate')(g) === 'ok');
    const rest = gateInWall(this.wallPlan.filter((t) => !gates.some(same(t))), at, free('wall'));
    const sites = this.view.buildings.filter((b) => b.progress < 1 && isWallPart(b.kind) && [...this.wallPlan, ...this.wallGates].some(same(b)));
    return rest && gateFirstSteps(gate, sites, gates, rest);
  }
  private send(given: readonly CommandSpec[]): void {
    // Kaukaisille käsky lähtee kyyhkyllä aina, kun se on mahdollista: lopullisen valinnan tekee simulaatio (belief.ts).
    const far = new Set(this.view.own.filter((u) => !u.live).map((u) => u.id)), birds = this.pigeonsAllowed();
    // Toiselle saarelle lähtevät maajoukot hakee vapaa kuljetus: simulaatio päättää, ketä se koskee (ferry.ts).
    const specs = given.map((s): CommandSpec => {
      const spec = birds && !isStatusQuery(s) && s.unitIds.some((id) => far.has(id)) ? { ...s, pigeon: true } : { ...s };
      const mates = clickMates(s, given, this.view.buildings);
      return { ...spec, ferry: true, ...(mates.length > 0 ? { party: mates } : {}) };
    });
    if (specs.length) this.soundCommand(specs);
    this.lineOrders.sent(specs, this.view.tick);
    for (const spec of carriersLast(specs, new Set(this.view.own.filter((u) => isCarrier(u.kind)).map((u) => u.id)))) {
      this.game.command(spec);
      if (spec.append || spec.first || spec.unqueue) continue;
      noteRequest(this.requested, this.view.own, spec);
      if (spec.kind !== 'none') for (const id of spec.unitIds) this.wallCrew.delete(id);
    }
    this.reload();
  }
  private soundCommand(specs: readonly CommandSpec[]): void {
    const primary = specs[0]!;
    const sfx: SfxName | null = primary.kind === 'attack' || primary.fight ? 'orderAttack'
      : primary.kind === 'board' ? 'board'
      : primary.kind === 'unload' ? 'unload'
      : primary.kind === 'move' || primary.kind === 'follow' ? 'orderMove'
      : primary.kind === 'stop' ? 'orderStop'
      : primary.kind === 'gather' || primary.kind === 'deliver' ? 'orderGather'
      : primary.kind === 'build' || primary.kind === 'assist' || primary.kind === 'repair' || primary.kind === 'mine' ? 'orderBuild'
      : primary.kind === 'cast' ? 'magic'
      : primary.kind === 'promote' ? 'orderMove'
      : primary.unqueue ? 'uiClick'
      : primary.burrow !== undefined || primary.land !== undefined ? 'burrow'
      : 'uiClick';
    if (sfx) this.audio.play(sfx, sfx === 'magic' ? { gain: 0.55 } : undefined);
    // Jos yksikin kohdejoukko on yhteyden ulkopuolella, tarkistetaan onko vapaata viejää.
    const ids = new Set(specs.flatMap((s) => s.unitIds)), to = this.view.own.filter((u) => ids.has(u.id));
    if (to.some((u) => !u.live)) {
      this.audio.play(nextCarrier(this.view.own, to, this.view.climate, specs.some((s) => s.pigeon)) ? 'courierSend' : 'uiError');
    }
  }
  /** Shift päästettiin: kerätyt käskyt lähtevät yhdessä joukon nykyisten käskyjen perään. */
  sendQueue(): void {
    if (!this.collected.length) return;
    const steps = this.collected;
    this.cancelAim();
    if (this.tutorial && steps.length >= 2) this.tutorial.notifyTutorial('queue');
    const units = this.units(), N = this.mapSize;
    const legs = steps.length > 1 && this.view.mapKind === 'archipelago' ? shoreLegs(units, steps, Uint8Array.from({ length: N * N }, (_, i) => this.knownAt(i % N, Math.floor(i / N)))) : [steps];
    this.send(legs.flatMap((leg) => buildSpecs(units, leg, true, N)));
  }
  clearQueue(): void { if (this.collected.length) this.cancelAim(); }

  /** Valittujen tiedetyt pysähdyspaikat nykyisestä käskystä alkaen. */
  private stops(): Vec[] {
    const lead = this.units()[0];
    return (lead && this.view.routes.find((r) => r.unitIds.includes(lead.id))?.stops.map((s) => s.at)) ?? [];
  }
  /** Paikka, josta jonoon lisättävä käsky alkaisi. */
  private lastStop(): Vec | null {
    const last = this.collected[this.collected.length - 1];
    return last ? stepPlace(last.intent) : this.stops().pop() ?? null;
  }

  /** Mistä jonoon lisättävä käsky alkaisi, tai null, jos käsky alkaa heti. */
  private lastStopOf(shift: boolean): Vec | null { return shift || this.collected.length ? this.lastStop() : null; }

  /** Antaa heti vaikuttavan käskyn valituille. */
  order(intent: Intent): void {
    if (this.frozen) return;
    const tut = this.tutorialPerms();
    if (tut) {
      if ((intent.type === 'stance' || intent.type === 'hold') && !tut.commands.stance) { this.denyLocked(); return; }
      if (intent.type === 'returnHome' && !tut.commands.returnHome) { this.denyLocked(); return; }
      if (intent.type === 'repeat' && !tut.commands.returnHome) { this.denyLocked(); return; }
      if (intent.type === 'burrow' && !tut.commands.burrow) { this.denyLocked(); return; }
      if (intent.type === 'autocast' && !autoUnlocked(tut, intent.spell)) { this.denyLocked(); return; }
      if (intent.type === 'shieldWall' && !tut.commands.shieldWall) { this.denyLocked(); return; }
      if (intent.type === 'land' && !tut.commands.land) { this.denyLocked(); return; }
      if ((intent.type === 'trap' || intent.type === 'trapAll') && !tut.commands.trap) { this.denyLocked(); return; }
      if (intent.type === 'query' && !tut.commands.query) { this.denyLocked(); return; }
      if (intent.type === 'looks' && !tut.commands.looks) { this.denyLocked(); return; }
      if (intent.type === 'stop' && !tut.commands.stop) { this.denyLocked(); return; }
    }
    const units = this.units();
    const spec = buildCommand(units, intent);
    if (!spec) {
      this.audio.play('uiError');
      if (!units.length) this.hud.say(tr('Select units first', 'Valitse ensin joukkoja'));
      else this.hud.say(CANNOT[intent.type] ?? tr('Selected units cannot fight', 'Valitut joukot eivät osaa taistella'));
      return;
    }
    if (intent.type === 'stop') this.collected = [];
    if (this.tutorial && (intent.type === 'stance' || intent.type === 'hold')) {
      this.tutorial.notifyTutorial('stance');
    }
    this.send([spec]);
  }

  /** Ruudun maasto pelaajan tietojen mukaan. */
  private knownAt: KnownAt = (x, y) => knownTile(this.view, x, y);
  private flash(at: Vec, tone: Overlay['flashes'][number]['tone']): void {
    this.overlay.flashes = [...this.overlay.flashes, { at, tone, born: performance.now() }];
  }

  // ---- Loitsut, korjaaminen ja väärentäminen ----
  private startPicking(mode: PickMode): void {
    if (this.frozen) return;
    const tut = this.tutorialPerms();
    if (tut) {
      if (mode.type === 'repair' && !tut.commands.repair) { this.denyLocked(); return; }
      if (mode.type === 'dismantle') { this.denyLocked(); return; }
      if (mode.type === 'cast' && !tut.spells.includes(mode.spell)) { this.denyLocked(); return; }
    }
    const same = mode.type === 'cast' ? this.picking?.type === 'cast' && this.picking.spell === mode.spell : this.picking?.type === mode.type;
    if (same && !this.input.shift) { this.cancelAim(); return; }
    if (!recipients(this.units(), mode.type).length) { this.hud.say(this.selected.size ? CANNOT[mode.type]! : tr('Select units first', 'Valitse ensin joukkoja')); return; }
    this.setAimMode(null);
    this.setAreaMode(null);
    this.stopPlacing();
    this.picking = mode;
    this.refresh();
  }
  castAim(spell: SpellKind): void { this.lastAction = null; this.startPicking({ type: 'cast', spell }); }
  repairAim(): void {
    if (this.frozen) return;
    const tut = this.tutorialPerms();
    if (tut && !tut.commands.repair) { this.denyLocked(); return; }
    const now = performance.now();
    if (this.lastAction?.id === 'repair' && now - this.lastAction.t < ACTION_DOUBLE_MS) {
      this.lastAction = null;
      this.startArea('repair');
      return;
    }
    if (this.area === 'repair' && !this.input.shift) { this.cancelAim(); return; }
    this.startPicking({ type: 'repair' });
    if (this.picking?.type === 'repair') this.lastAction = { id: 'repair', t: now };
    else this.lastAction = null;
  }

  /** Purettavan oman rakennuksen valinta (D). Tutoriaaleissa purkaminen ei ole käytössä. */
  dismantleAim(): void {
    this.lastAction = null;
    this.startPicking({ type: 'dismantle' });
  }

  /** Joukot hiiren kohdalla, lähin ensin. */
  private unitsAt(sx: number, sy: number): SpellTarget[] {
    const shown = new Map(this.screenUnits().map((u) => [u.id, u])), r = this.pickRadius();
    const own = this.view.own.filter((u) => shown.has(u.id)).map((u) => ({ ...shown.get(u.id)!, at: { x: u.x, y: u.y }, side: 'own' as const, burrowed: u.burrowed, hp: u.hp, maxHp: u.maxHp }));
    // Parannus kelpaa myös liittolaisen eläville joukoille.
    const allies = this.picking?.type === 'cast' && this.picking.spell === 'heal'
      ? this.view.allyUnits.map((u) => {
        const p = this.renderer.tileToScreen({ x: u.px + (u.x - u.px) * this.acc, y: u.py + (u.y - u.py) * this.acc });
        return { id: u.id, kind: u.kind, ...this.bodyAt(u.kind, u.faction, p), at: { x: u.x, y: u.y }, side: 'ally' as const, burrowed: u.burrowed, hp: u.hp, maxHp: u.maxHp };
      })
      : [];
    const foes = this.foes().map((f) => ({ ...f, side: 'foe' as const }));
    const d = (u: { sx: number; sy: number; tall?: number }): number => Math.hypot(u.sx - sx, Math.max(0, Math.abs(u.sy - sy) - (u.tall ?? 0)));
    return [...own, ...allies, ...foes].filter((u) => d(u) <= r).sort((a, b) => d(a) - d(b));
  }
  private judge(sx: number, sy: number): Verdict | null {
    const mode = this.picking, p = this.renderer.screenToTile(sx, sy);
    if (!mode) return null;
    if (mode.type === 'cast' && isCorpseSpell(mode.spell)) return judgeCorpse(mode.spell, this.view, this.units(), p, this.collected);
    if (mode.type === 'dismantle') return judgeDismantle(buildingAt(this.view.buildings, p), this.view.buildings, recipients(this.units(), 'dismantle').length);
    if (mode.type === 'cast') return judgeCast(mode.spell, this.unitsAt(sx, sy), this.units(), this.view.tick, p, this.collected, this.mapSize, this.knownAt);
    const m = this.repairMachineAt(sx, sy);
    const b = buildingAt(this.view.buildings, p);
    const target = m && !m.burrowed && m.hp < m.maxHp ? m : b ?? m;
    return judgeRepair(target, unreserved(this.view.resources, this.collected));
  }
  /** Klikkaus, kun loitsulle tai korjaukselle etsitään kohdetta. Jos se ei kelpaa, syy lukee jo hiiren vieressä. */
  pickAt(sx: number, sy: number, shift: boolean): void {
    const intent = this.judge(sx, sy)?.intent;
    if (intent) this.issue(intent, shift); else { this.audio.play('uiError'); this.hud.nudge(); }
  }

  release(): void {
    const tut = this.tutorialPerms();
    if (tut && !tut.commands.release) { this.denyLocked(); return; }
    const all = this.units().filter((u) => u.thrall);
    if (this.ended || !all.length) return;
    for (const u of all) this.game.release(u.id);
    this.reload();
  }
  /** Klikattu ilmoitus: valitsee saaliin ja avaa sen käskyn tai kartan heti, kun se on velhon luona. */
  private openPrey(id: number, at: Vec): void {
    if (this.frozen || this.ended || this.editor) return;
    const u = this.view.own.find((x) => x.id === id && x.thrall);
    this.lookAt(u ?? at);
    if (!u) { this.hud.say(tr('This unit is no longer under your control', 'Yksikkö ei ole enää hallinnassasi')); return; }
    this.select(new Set([id]));
    if (canForge(u)) this.startForging();
    else { this.prey = { id, until: performance.now() + PREY_MS }; this.hud.say(thrallHelp(u, this.view.own)); }
  }
  private openWhenNear(now: number): void {
    if (!this.prey) return;
    const { id, until } = this.prey, u = this.view.own.find((x) => x.id === id);
    if (this.ended || this.editor || now > until || !u?.thrall || this.selected.size !== 1 || !this.selected.has(id)) { this.prey = null; return; }
    if (canForge(u)) { this.prey = null; this.startForging(); }
  }
  /** Yrittää avata muokkaustilan, kunnes palvelimen vastaus on saapunut. */
  private keepOpening(now: number): void {
    const o = this.opening;
    if (!o) return;
    const u = this.view.own.find((x) => x.id === o.unitId);
    if (this.ended || !u || !this.selected.has(o.unitId)) { this.cancelAim(); return; }
    if (!canForge(u)) { this.cancelAim(); this.hud.say(thrallHelp(u, this.view.own)); return; }
    if (u.thrall!.edit!.what === 'sketch' ? this.game.openSketch(u.id) : this.game.openLetter(u.id)) { this.startForging(); return; }
    if (now > o.until) { this.cancelAim(); this.hud.say(tr('Server did not respond. Please try again.', 'Palvelin ei vastannut. Yritä uudestaan.')); }
  }
  startForging(): void {
    const u = this.units().find(canForge);
    if (this.ended || this.editor || !u) return;
    const tut = this.tutorialPerms();
    if (tut) {
      const ok = u.thrall.edit.what === 'sketch' ? tut.commands.forgeSketch : tut.commands.forgeLetter;
      if (!ok) { this.denyLocked(); return; }
    }
    this.cancelAim();
    const host: EditorHost = {
      game: this.game, renderer: this.renderer, close: (t) => this.closeEditor(t), say: (t) => this.hud.say(t),
      nudge: () => { this.audio.play('uiError'); this.hud.nudge(); }, sound: (n) => this.audio.play(n), foes: () => this.foes(), remote: this.net !== null,
    };
    const before = this.renderer.camera();
    const sketch = u.thrall.edit.what === 'sketch' ? this.game.openSketch(u.id) : null, letter = u.thrall.edit.what === 'order' ? this.game.openLetter(u.id) : null;
    this.editor = sketch ? new SketchMode(host, u, this.view, sketch) : letter ? new LetterMode(host, u, this.view, letter) : null;
    if (!this.editor && this.net) { // palvelin vastaa hetken päästä
      this.opening = { unitId: u.id, until: performance.now() + OPEN_MS };
      this.refresh();
      return;
    }
    if (!this.editor) { this.audio.play('uiError'); this.hud.say(thrallHelp({ ...u, thrall: { ...u.thrall, edit: null } }, this.view.own)); return; }
    this.audio.play('forgeOpen');
    this.panel.setEditor(this.editor.el);
    this.hudBox.classList.add('muokkaa');
    this.refresh();
    const cam = this.renderer.camera(), at = this.freeSpot(); // muokattava kohta näkyviin leveän paneelin viereen
    if (at && (cam.x !== before.x || cam.y !== before.y)) this.renderer.panBy(innerWidth / 2 - at.x, innerHeight / 2 - at.y);
  }
  /** Sulkee muokkaustilan ja palauttaa tavallisen paneelin. */
  private closeEditor(text: string | null): void {
    if (!this.editor) return;
    this.editor.destroy();
    this.editor = null;
    this.panel.setEditor(null);
    this.hudBox.classList.remove('muokkaa');
    if (text) this.hud.say(text);
    this.reload();
  }

  /** Näkyvät viholliset ja kartan vihollismerkinnät ruudulla. */
  private foes(): { id: number; kind: UnitKind; at: Vec; sx: number; sy: number; tall: number; rowing: boolean; landed: boolean }[] {
    const a = this.acc;
    const visible = new Set([...this.view.enemies, ...this.view.own].map((e) => e.id)); // hallittu ei ole enää merkintä
    return [
      ...this.view.enemies.map((e) => ({ id: e.id, kind: e.kind, faction: e.faction, mark: false, rowing: !!e.rowing, landed: !!e.landed, at: { x: e.x, y: e.y }, show: { x: e.px + (e.x - e.px) * a, y: e.py + (e.y - e.py) * a } })),
      ...[...this.view.chart.marks.values()].filter((m) => !visible.has(m.id)).map((m) => ({ id: m.id, kind: m.kind, faction: m.faction, mark: true, rowing: false, landed: false, at: { x: m.x, y: m.y }, show: { x: m.x, y: m.y } })),
    ].map((f) => { const p = this.renderer.tileToScreen(f.show); return { id: f.id, kind: f.kind, at: f.at, rowing: f.rowing, landed: f.landed, ...this.bodyAt(f.kind, f.faction ?? this.view.enemyFaction, p, f.mark || f.landed) }; });
  }
  /** Vihollinen tai vihollismerkintä hiiren kohdalla. */
  private foeAt(sx: number, sy: number): Foe | null {
    const hit = pickNearest(this.foes(), sx, sy, this.pickRadius());
    if (hit) return { id: hit.id, at: hit.at, unit: hit.kind, ...(hit.rowing ? { rowing: true } : {}), ...(hit.landed ? { landed: true } : {}) };
    const b = enemyBuildingAt(this.view, this.renderer.screenToTile(sx, sy));
    return b && { id: b.id, at: b.at, building: b.kind };
  }
  /** Valepuu klikkauksen kohdalla. Vain hyökkäysklikkaus (A) osuu siihen. Osoittimen alla se ei näytä miltään, jottei sitä erota oikeasta puusta. */
  private fakeTreeAt(sx: number, sy: number): Foe | null {
    const p = this.renderer.screenToTile(sx, sy), far = (h: Vec): number => Math.hypot(h.x - p.x, h.y - 0.35 - p.y);
    const h = (this.view.fakeTrees ?? []).filter((o) => far(o) < 0.9).sort((a, b) => far(a) - far(b))[0];
    return h ? { id: h.id, at: { x: h.x, y: h.y } } : null;
  }

  /** Oma (ei oma lähetti) tai näkyvä liittolaisen yksikkö hiiren kohdalla. */
  private pickFriendlyAt(sx: number, sy: number, excludeId = 0, precise = false): Friend | null {
    const a = this.acc;
    const tile = this.renderer.screenToTile(sx, sy);
    const tight = buildingAt(this.view.buildings, tile) !== null || mineAt(this.view.mines, tile) !== null;
    const own = this.view.own
      .filter((u) => isCommandable(u) && u.id !== excludeId) // kyydissä olevat eivät ole kartalla
      .map((u) => {
        const p = this.renderer.tileToScreen(u.live ? { x: u.px + (u.x - u.px) * a, y: u.py + (u.y - u.py) * a } : u);
        return { id: u.id, kind: u.kind, ally: false, at: { x: u.x, y: u.y }, ...this.bodyAt(u.kind, this.looksFrom(u), p, !!u.landed) };
      });
    const allies = this.view.allyUnits
      .filter((u) => u.kind !== 'messenger' && u.kind !== 'pigeon')
      .map((u) => {
        const p = this.renderer.tileToScreen({ x: u.px + (u.x - u.px) * a, y: u.py + (u.y - u.py) * a });
        return { id: u.id, kind: u.kind, ally: true, at: { x: u.x, y: u.y }, ...this.bodyAt(u.kind, u.faction, p, !!u.landed) };
      });
    const hit = pickNearest([...own, ...allies], sx, sy, this.pickRadius() * (tight || precise ? 0.6 : 1));
    return hit && { id: hit.id, kind: hit.kind, ally: hit.ally, at: hit.at };
  }
  /** Oma tai liittolaisen joukko tai rakennus, jonka A-klikkaus tässä tuhoaisi. Vihollinen hiiren kohdalla menee aina edelle (targetAt).
   *  Suojatun kohteen (kuningas, viimeinen päärakennus) päällä klikkaus on tavallinen aluehyökkäys.
   *  Tutoriaalissa voi tuhota vain rakennuksia, eikä niitä, joita vaihe tarvitsee (kept). */
  private razeAt(sx: number, sy: number): Raze | null {
    const armed = recipients(this.units(), 'attack'), kept = this.tutorialState?.kept;
    const friend = kept ? null : this.pickFriendlyAt(sx, sy, 0, true);
    if (friend) {
      const u = (friend.ally ? this.view.allyUnits : this.view.own).find((o) => o.id === friend.id);
      return u && razeableUnit(u, this.view.own) && armed.some((a) => a.id !== u.id) ? { id: u.id, at: friend.at, r: 0.8, ally: friend.ally, unit: u.kind, ...(u.rowing ? { rowing: true } : {}), ...(u.landed ? { landed: true } : {}) } : null;
    }
    if (!armed.length) return null;
    const tile = this.renderer.screenToTile(sx, sy);
    for (const ally of [false, true]) {
      const all = ally ? this.view.allyBuildings : this.view.buildings;
      const b = all.find((o) => tile.x >= o.x && tile.x < o.x + o.size && tile.y >= o.y && tile.y < o.y + o.size);
      if (b) return razeableBuilding(b, all) ? { id: b.id, at: footprintCenter(b), r: b.size * 0.75, ally, building: b.kind, ...(kept?.includes(b.id) ? { kept: true } : {}) } : null;
    }
    return null;
  }
  /** Oma (ei oma lähetti) tai näkyvä liittolaisen yksikkö hiiren kohdalla, jota valitut joukot voivat seurata. */
  private friendlyAt(sx: number, sy: number): Friend | null {
    const units = this.units();
    if (!units.length) return null;
    const only = units.length === 1 ? units[0]!.id : 0; // yksin valittua ei voi käskeä seuraamaan itseään
    return this.pickFriendlyAt(sx, sy, only);
  }
  /** Oma (ei hallittu) tai näkyvä liittolaisen kone hiiren kohdalla korjaamista varten. Lentävään vaunuun osuu myös sen alta maasta. */
  private repairMachineAt(sx: number, sy: number): RepairMachineTarget | null {
    const a = this.acc;
    const tile = this.renderer.screenToTile(sx, sy);
    const tight = buildingAt(this.view.buildings, tile) !== null || mineAt(this.view.mines, tile) !== null;
    const radius = this.pickRadius() * (tight ? 0.6 : 1);
    const entries: { target: RepairMachineTarget; sx: number; sy: number; tall: number }[] = [];
    const groundEntries: { target: RepairMachineTarget; sx: number; sy: number; tall: number }[] = [];
    for (const u of this.view.own) {
      if (u.thrall || u.aboard || !isMachine(u.kind)) continue;
      const show = u.live ? { x: u.px + (u.x - u.px) * a, y: u.py + (u.y - u.py) * a } : { x: u.x, y: u.y };
      const p = this.renderer.tileToScreen(show);
      const target: RepairMachineTarget = { id: u.id, kind: u.kind, x: u.x, y: u.y, hp: u.hp, maxHp: u.maxHp, burrowed: u.burrowed, faction: this.view.faction, ally: false };
      entries.push({ target, ...this.bodyAt(u.kind, target.faction, p) });
      if (AIRCRAFT.has(u.kind)) groundEntries.push({ target, sx: p.x, sy: p.y, tall: 0 });
    }
    for (const u of this.view.allyUnits) {
      if (!isMachine(u.kind)) continue;
      const p = this.renderer.tileToScreen({ x: u.px + (u.x - u.px) * a, y: u.py + (u.y - u.py) * a });
      const target: RepairMachineTarget = { id: u.id, kind: u.kind, x: u.x, y: u.y, hp: u.hp, maxHp: u.maxHp, burrowed: u.burrowed, faction: u.faction, ally: true };
      entries.push({ target, ...this.bodyAt(u.kind, target.faction, p) });
      if (AIRCRAFT.has(u.kind)) groundEntries.push({ target, sx: p.x, sy: p.y, tall: 0 });
    }
    const hit = pickNearest(entries, sx, sy, radius) ?? pickNearest(groundEntries, sx, sy, radius);
    return hit ? hit.target : null;
  }

  /** Mitä klikkaus tässä kohdassa tarkoittaisi. 'smart' on tavallinen oikea klikkaus. */
  private targetAt(sx: number, sy: number, mode: 'smart' | 'move' | 'attack' | 'fight' | 'patrol', click = false): { type: 'move' | 'attack' | 'fight' | 'patrol'; at: Vec; foe: Foe | null; raze: Raze | null } {
    const seeksFoe = mode === 'smart' || mode === 'attack';
    const foe = seeksFoe && this.units().some((u) => (mode === 'attack' ? canAttack : attacksOnClick)(u.kind)) ? this.foeAt(sx, sy) ?? (click && mode === 'attack' ? this.fakeTreeAt(sx, sy) : null) : null;
    const type = mode === 'smart' ? (foe ? 'attack' : 'move') : mode;
    const raze = mode === 'attack' && !foe ? this.razeAt(sx, sy) : null;
    return { type, at: foe?.at ?? raze?.at ?? this.renderer.screenToTile(sx, sy), foe, raze };
  }

  /** Reitti, joka syntyisi, jos karttaa klikattaisiin nyt. Lasketaan uudestaan vain, kun jokin siihen vaikuttava muuttuu. */
  private updatePreview(): void {
    const aim = this.aimMode, { shift } = this.input;
    if (this.dragLine || this.dragArea || this.area || aim === 'rally' || aim === 'towerGround' || (!aim && !this.collected.length) || !this.input.hover || this.ended || this.menuOpen) {
      this.overlay.preview = null; this.previewKey = ''; this.unreachable = false;
      return;
    }
    let intent: StepIntent | null;
    if (this.picking) intent = null;
    else if (this.placing) intent = this.line?.tiles[0] ? { type: 'build', building: this.placing, at: this.line.tiles[0].at } : null;
    else if (aim === 'follow') {
      const friend = this.friendlyAt(this.input.x, this.input.y);
      intent = friend ? { type: 'follow', targetId: friend.id, targetKind: friend.kind, ally: friend.ally, at: friend.at } : null;
    } else if (aim === 'unload') {
      const p = clampToMap(this.renderer.screenToTile(this.input.x, this.input.y), this.mapSize);
      intent = { type: 'unload', at: { x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 } };
    } else if (aim === 'mine') {
      const { lay } = this.minePlan(this.input.x, this.input.y);
      intent = lay.length ? { type: 'mine', at: lay[0]!, tiles: lay } : null;
    } else if (aim === 'ground') {
      intent = this.groundIntent(clampToMap(this.renderer.screenToTile(this.input.x, this.input.y), this.mapSize));
    } else {
      const t = this.targetAt(this.input.x, this.input.y, aim ?? 'smart');
      const repairM = !aim && !t.foe && this.units().some((u) => isBuilder(u.kind) && !u.thrall) ? this.repairMachineAt(this.input.x, this.input.y) : null;
      const repairable = repairM && !repairM.burrowed && repairM.hp < repairM.maxHp ? repairM : null;
      const friend = !aim && !t.foe && !repairable ? this.friendlyAt(this.input.x, this.input.y) : null;
      intent = repairable
        ? { type: 'repair', targetId: repairable.id, at: { x: repairable.x, y: repairable.y } }
        : friend
          ? this.friendIntent(friend)
          : t.type === 'patrol' ? { type: 'patrol', at: { x: Math.floor(t.at.x) + 0.5, y: Math.floor(t.at.y) + 0.5 } }
            : { type: t.type, at: { x: Math.floor(t.at.x) + 0.5, y: Math.floor(t.at.y) + 0.5 } };
    }
    const steps = [...this.collected.map((c) => c.intent), ...(intent && !isEndless(this.collected) ? [intent] : [])];
    const last = steps[steps.length - 1];
    if (!last) { this.overlay.preview = null; this.previewKey = ''; this.unreachable = false; return; }
    const before = shift ? this.stops() : []; // jono alkaa siitä, mihin nykyiset käskyt päättyvät
    const points = [...before, ...steps.map(stepPlace)];
    const to = last.type === 'attack' && last.ground ? recipients(this.units(), 'ground') : recipients(this.units(), last.type, last.type === 'build' ? last.building : undefined);
    const from = middle(to); // joukon oma liike vaihtaa reitin alkua
    const key = [last.type, this.view.chartVersion, Math.floor(from.x), Math.floor(from.y), to.map((u) => u.id).join(), before.length,
      points.map((p) => `${p.x},${p.y}`).join(';'), this.view.own.flatMap((u) => (u.lift ? [`${u.id}${u.lift}`] : [])).join()].join('|'); // vapaat lautat
    if (key === this.previewKey) return;
    this.previewKey = key;
    const whole = this.game.planRoute(to.map((u) => u.id), points);
    const isles = this.view.mapKind === 'archipelago', group = isles ? this.ferried(to, last) : to;
    this.unreachable = routeMisses(whole, points[points.length - 1]!, last.type, shoreReach(to))
      && !(isles && takesFerry(group, points.slice(0, -1), last, this.shoreMap().map));
    const path = before.length ? pathFrom(whole, before[before.length - 1]!) : whole;
    const parts = isles ? ferryParts({ own: this.view.own, routes: this.view.routes, ...this.shoreMap(), route: (ids, pts, at) => this.game.planRoute(ids, pts, at) }, group, before.at(-1) ?? null, steps, shift || this.collected.length > 0) : null;
    if (parts && this.shores?.planner.stale) this.previewKey = ''; // rannat tarkentuvat, kun hiiri pysähtyy
    this.overlay.preview = parts || path.length ? { path: parts ? parts.flatMap((p) => p.path) : path, kind: last.type === 'attack' || last.type === 'fight' ? last.type : 'move', ...(parts ? { parts } : {}) } : null;
  }

  /** Pelaajan kartta saarten laskentaan. Saaret lasketaan uudestaan vain, kun kartta muuttuu. */
  private shoreMap(): { map: Uint8Array; planner: FerryPlanner } {
    const { chartVersion: version, chart } = this.view;
    if (this.shores?.version !== version) { const map = chart.terrain.slice(); this.shores = { version, map, planner: new FerryPlanner(map, undefined, this.shores?.planner) }; }
    return this.shores;
  }
  /** Ne, jotka klikkaus tässä veisi lautalle. Omaan varastoon kantavat vievät kuormansa, eikä se kutsu lauttaa jonossa: vain muut siirtyvät. */
  private ferried(units: OwnView[], last: StepIntent): OwnView[] {
    const job = this.aimMode || last.type !== 'move' ? null : this.jobAt(this.renderer.screenToTile(this.input.x, this.input.y));
    const laden = new Set(job && 'drop' in job ? recipients(units, 'deliver') : []);
    return withRiders(units.filter((u) => !laden.has(u)), this.view.own);
  }

  /** Työ, jonka oikea klikkaus tässä antaisi valituille rakentajille. */
  private jobAt(p: Vec): { site: BuildingView } | { damaged: BuildingView } | { drop: BuildingView } | { what: Resource } | null {
    const units = this.units();
    const b = buildingAt(this.view.buildings, p);
    if (b) return !units.some((u) => isBuilder(u.kind) && !u.thrall) ? null : b.progress < 1 ? { site: b } : recipients(units, 'deliver').some((u) => takesLoad(b, u.carrying!)) ? { drop: b } : isDamaged(b) ? { damaged: b } : null; // kuorma viedään ensin, sitten korjataan
    const what = units.some((u) => u.kind === 'worker' && !u.thrall) ? resourceAt(this.view, p) : null;
    return what && { what };
  }

  /** Voiko hiirellä vetää muodostelmaviivan (vähintään 2 käskettävää joukkoa valittuna). Laivat ja lentävät tekevät oman linjansa. */
  canLineDrag(mode: 'smart' | Exclude<Aim, null>): boolean {
    if (this.frozen || this.ended || this.menuOpen) return false;
    if (mode === 'follow' || mode === 'rally' || mode === 'unload' || mode === 'mine' || mode === 'patrol' || mode === 'ground' || mode === 'towerGround') return false;
    const tut = this.tutorialPerms();
    if (tut && !tut.commands.formation) return false;
    const type = mode === 'smart' ? 'move' : mode;
    return recipients(this.units(), type).length >= 2;
  }
  lineDragStart(sx: number, sy: number, mode: 'smart' | 'move' | 'attack' | 'fight'): void {
    if (!this.canLineDrag(mode)) return;
    const m = mode === 'smart' ? 'move' : mode;
    this.dragLine = { mode: m, raw: [clampToMap(this.renderer.screenToTile(sx, sy), this.mapSize)], key: '' };
    this.updateFormationPreview();
  }
  lineDragMove(sx: number, sy: number): void {
    if (!this.dragLine) return;
    const p = clampToMap(this.renderer.screenToTile(sx, sy), this.mapSize);
    const { raw } = this.dragLine, last = raw[raw.length - 1]!;
    if (Math.hypot(p.x - last.x, p.y - last.y) >= 0.35) {
      raw.push(p);
      if (raw.length > 120) {
        // Harvennetaan pitkää vetoa tasaisesti, jotta viiva pysyy kevyenä.
        this.dragLine.raw = raw.filter((_, i) => i === 0 || i === raw.length - 1 || i % 2 === 0);
      }
      this.dragLine.key = '';
    }
    this.updateFormationPreview();
  }
  lineDragEnd(shift: boolean): void {
    const drag = this.dragLine, slots = this.overlay.formation?.slots ?? [];
    this.cancelLineDrag();
    if (!drag || this.frozen || this.ended) return;
    const line = drag.raw;
    if (line.length < 2) {
      this.issue({ type: drag.mode, at: line[0]! }, shift);
      return;
    }
    this.tutorial?.notifyTutorial('formation');
    const at = curveCenter(line);
    this.lineOrders.drawn(drag.mode, line, slots, at);
    this.issue({ type: drag.mode, at, line }, shift);
  }
  cancelLineDrag(): void {
    this.dragLine = null;
    this.overlay.formation = null;
  }

  /** Voiko tavallisessa tähtäystilassa aloittaa BAR-tyylisen ympyrävedon suoraan hiirellä. */
  canDirectAreaDrag(): boolean {
    if (this.frozen || this.ended || this.menuOpen) return false;
    if (this.picking?.type === 'repair') return true;
    if ((this.aimMode === 'attack' || this.aimMode === 'fight') && !this.canLineDrag(this.aimMode)) return true;
    return false;
  }
  private activeAreaAction(): AreaAction | null {
    if (this.area) return this.area;
    if (this.picking?.type === 'repair') return 'repair';
    if (this.aimMode === 'attack' || this.aimMode === 'fight') return this.aimMode;
    return null;
  }
  areaDragStart(sx: number, sy: number): void {
    const action = this.activeAreaAction();
    if (!action || this.frozen || this.ended) return;
    const center = clampToMap(this.renderer.screenToTile(sx, sy), this.mapSize);
    this.dragArea = { action, center, cursor: center, radius: AREA_MIN_DRAG_RADIUS, scan: null, key: '' };
    this.updateAreaOverlay();
  }
  areaDragMove(sx: number, sy: number): void {
    if (!this.dragArea) return;
    const cursor = clampToMap(this.renderer.screenToTile(sx, sy), this.mapSize);
    const r = Math.hypot(cursor.x - this.dragArea.center.x, cursor.y - this.dragArea.center.y);
    this.dragArea.cursor = cursor;
    this.dragArea.radius = clampUiAreaRadius(r, this.mapSize);
    this.dragArea.key = '';
    this.updateAreaOverlay();
  }
  areaDragEnd(shift: boolean): void {
    const d = this.dragArea;
    this.cancelAreaDrag();
    if (!d || this.frozen || this.ended) return;
    this.issueArea(d.action, d.center, d.radius, shift);
  }
  areaClickAt(sx: number, sy: number, shift: boolean): void {
    if (!this.area || this.frozen || this.ended) return;
    const center = clampToMap(this.renderer.screenToTile(sx, sy), this.mapSize);
    this.issueArea(this.area, center, areaDefaultRadius(this.area), shift);
  }
  cancelAreaDrag(): void {
    this.dragArea = null;
    this.overlay.areaDrag = null;
  }
  private issueArea(action: AreaAction, center: Vec, radius: number, shift: boolean): void {
    const units = this.units();
    let groundTree = false;
    if (action === 'attack' && groundSplashOf(units) !== null && units.some((u) => fellsTrees(u.kind))) {
      const scan = scanAreaTargets(this.view, action, center, radius);
      if (scan.enemyCount === 0 && scan.enemyBldCount === 0 && scan.forestCount > 0) groundTree = true;
    }
    this.issue(areaStepIntent(action, center, radius, groundTree), shift);
  }
  private updateAreaOverlay(): void {
    const d = this.dragArea;
    if (!d || this.ended || this.menuOpen) { this.overlay.areaDrag = null; return; }
    const key = [d.action, d.center.x.toFixed(2), d.center.y.toFixed(2), d.radius.toFixed(2), this.view.tick, this.view.chartVersion].join('|');
    if (d.key !== key || !d.scan) {
      d.key = key;
      d.scan = scanAreaTargets(this.view, d.action, d.center, d.radius);
    }
    this.overlay.areaDrag = { action: d.action, center: d.center, radius: d.radius, cursor: d.cursor, highlights: d.scan.highlights };
  }
  private updateFormationPreview(): void {
    const drag = this.dragLine;
    if (!drag || this.ended || this.menuOpen) { this.overlay.formation = null; return; }
    const to = recipients(this.units(), drag.mode);
    if (to.length < 2) { this.cancelLineDrag(); return; }
    if (drag.raw.length < 2) {
      this.overlay.formation = { kind: drag.mode, curve: drag.raw, slots: [] };
      return;
    }
    const from = this.input.shift ? this.lastStop() ?? undefined : undefined;
    const key = [drag.mode, this.view.chartVersion, drag.raw.length, to.map((u) => u.id).join(), from ? `${from.x.toFixed(1)},${from.y.toFixed(1)}` : ''].join('|');
    if (drag.key === key && this.overlay.formation) return;
    drag.key = key;
    const slots = this.game.planFormation(to.map((u) => u.id), drag.raw, from);
    this.overlay.formation = { kind: drag.mode, curve: drag.raw, slots };
  }

  /** Onko ruudussa puu. Puuksi naamioitu ruutikärry käyttäytyy tähtäyksessä kuin oikea puu. */
  private treeAt(p: Vec): boolean {
    return resourceAt(this.view, p) === 'wood' || (this.view.fakeTrees ?? []).some((t) => Math.floor(t.x) === Math.floor(p.x) && Math.floor(t.y) === Math.floor(p.y));
  }

  /** G-käsky pisteeseen. Puita kaatavilla tähdätään metsässä puuruudun keskelle, jotta kohdepuu kaatuu. */
  private groundIntent(p: Vec): StepIntent {
    const snap = this.treeAt(p) && this.units().some((u) => fellsTrees(u.kind));
    return { type: 'attack', at: snap ? { x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 } : p, ground: true };
  }

  /** Tavallinen käskyklikkaus omaan joukkoon: kyytiin, jos se on oma kuljetus ja valituissa on nousijoita, muuten seuranta. */
  private friendIntent(friend: Friend): StepIntent {
    const target = this.view.own.find((u) => u.id === friend.id);
    return target && !friend.ally && boardsOnClick(this.units(), target)
      ? { type: 'board', targetId: friend.id, targetKind: friend.kind, at: friend.at }
      : { type: 'follow', targetId: friend.id, targetKind: friend.kind, ally: friend.ally, at: friend.at };
  }

  /** Klikkaus kartalla, joka antaa käskyn tai lisää sen jonoon. */
  commandAt(sx: number, sy: number, mode: 'smart' | 'move' | 'attack' | 'ground' | 'fight' | 'patrol' | 'follow' | 'unload', shift: boolean): void {
    if (this.frozen || !this.selected.size) return;
    const tut = this.tutorialPerms();
    if (mode === 'patrol') {
      this.issue({ type: 'patrol', at: clampToMap(this.renderer.screenToTile(sx, sy), this.mapSize) }, shift);
      return;
    }
    if (mode === 'ground') {
      this.issue(this.groundIntent(clampToMap(this.renderer.screenToTile(sx, sy), this.mapSize)), shift);
      return;
    }
    if (mode === 'unload') {
      this.issue({ type: 'unload', at: clampToMap(this.renderer.screenToTile(sx, sy), this.mapSize) }, shift, true);
      return;
    }
    if (mode === 'follow') {
      if (tut && !tut.commands.follow) { this.denyLocked(); return; }
      const friend = this.friendlyAt(sx, sy);
      if (!friend) { this.audio.play('uiError'); this.hud.nudge(); return; }
      this.issue({ type: 'follow', targetId: friend.id, targetKind: friend.kind, ally: friend.ally, at: friend.at }, shift);
      return;
    }
    const { type: rawType, at, foe: rawFoe, raze } = this.targetAt(sx, sy, mode, true);
    if (raze?.kept) { this.audio.play('uiError'); this.hud.say(TUTORIAL_KEPT()); return; }
    const allowAtk = !tut || tut.commands.attack;
    const foe = allowAtk ? rawFoe : null;
    const type = mode === 'smart' && !allowAtk ? 'move' : rawType;
    if (mode === 'smart') { this.setAimMode(null); this.setAreaMode(null); this.stopPlacing(); }
    if (mode === 'smart' && !foe && (!tut || tut.commands.repair) && this.units().some((u) => isBuilder(u.kind) && !u.thrall)) {
      const m = this.repairMachineAt(sx, sy);
      if (m && !m.burrowed && m.hp < m.maxHp) {
        this.issue({ type: 'repair', targetId: m.id, at: { x: m.x, y: m.y } }, shift, true);
        return;
      }
    }
    const friend = mode === 'smart' && !foe && (!tut || tut.commands.follow) ? this.friendlyAt(sx, sy) : null;
    if (friend) {
      this.issue(this.friendIntent(friend), shift);
      return;
    }
    const rawJob = mode === 'smart' && !foe ? this.jobAt(at) : null;
    const job = rawJob && tut
      ? ('site' in rawJob ? (tut.commands.assist ? rawJob : null)
        : 'damaged' in rawJob ? (tut.commands.repair ? rawJob : null)
          : (tut.commands.gather ? rawJob : null))
      : rawJob;
    if (!job) {
      if (type !== 'attack') this.issue({ type, at }, shift);
      else if (foe) this.issue({ type, at, targetId: foe.id }, shift);
      else if (raze) this.issue({ type, at, targetId: raze.id, own: raze.ally ? 'ally' : 'own' }, shift);
      else this.issue({ type, at }, shift); // A tyhjään kohtaan: hyökkäys alueelle kaikilla aseellisilla (maahan ampuminen on G)
    }
    else if ('site' in job) this.issue({ type: 'assist', buildingId: job.site.id, at: footprintCenter(job.site) }, shift, true);
    else if ('damaged' in job) this.issue({ type: 'repair', buildingId: job.damaged.id, at: footprintCenter(job.damaged) }, shift, true);
    else if ('drop' in job) this.issueDeliver(job.drop, shift);
    else this.issue({ type: 'gather', what: job.what, at: { x: Math.floor(at.x) + 0.5, y: Math.floor(at.y) + 0.5 } }, shift, true);
  }

  /** Oikea klikkaus minikartalla: kokoontumispiste rakennukselle tai liikkumis-/hyökkäyskäsky valituille joukoille. */
  private minimapRightClick(tile: Vec, shift: boolean): void {
    if (this.frozen || this.ended || this.menuOpen || this.editor) return;
    const p = clampToMap(tile, this.mapSize);
    if (this.aimMode === 'patrol' && this.selected.size) { // partio toimii myös pikakartalta
      this.issue({ type: 'patrol', at: p }, shift);
      this.minimap.ping(p, 'move');
      return;
    }
    if ((this.aimMode || this.area || this.placing || this.picking) && !shift) { this.cancelAim(); return; }
    if (this.canSetRally()) {
      const b = this.selectedBuilding();
      if (!b || !canRally(b.kind)) return;
      if (buildingAt(this.selectedBuildings(), p)) {
        this.setRallyAll(null);
        this.audio.play('orderMove');
      } else {
        const eb = enemyBuildingAt(this.view, p);
        const tb = eb ? null : buildingAt(this.view.buildings, p);
        const res = !eb && !tb ? resourceAt(this.view, p) : null;
        if (eb) {
          this.setRallyAll({ kind: 'attack', at: eb.at, buildingId: eb.id });
          this.flash(eb.at, 'attack');
          this.minimap.ping(eb.at, 'attack');
          this.audio.play('orderAttack');
        } else if (tb && tb.progress < 1) {
          const at = footprintCenter(tb);
          this.setRallyAll({ kind: 'assist', at, buildingId: tb.id });
          this.flash(at, 'build');
          this.minimap.ping(at, 'build');
          this.audio.play('orderBuild');
        } else if (tb && isDamaged(tb)) {
          const at = footprintCenter(tb);
          this.setRallyAll({ kind: 'repair', at, buildingId: tb.id });
          this.flash(at, 'build');
          this.minimap.ping(at, 'build');
          this.audio.play('orderBuild');
        } else if (res) {
          const at = resourceCenter(this.view, p);
          this.setRallyAll({ kind: 'gather', at, resource: res });
          this.flash(at, 'gather');
          this.minimap.ping(at, 'gather');
          this.audio.play('orderGather');
        } else {
          this.setRallyAll({ kind: 'move', at: p });
          this.flash(p, 'move');
          this.minimap.ping(p, 'move');
          this.audio.play('orderMove');
        }
      }
      if (this.aimMode === 'rally') this.setAimMode(null);
      this.reload();
      return;
    }
    if (!this.selected.size) return;
    const tut = this.tutorialPerms();
    const units = this.units();
    this.setAimMode(null);
    this.setAreaMode(null);
    this.stopPlacing();
    const allowAtk = !tut || tut.commands.attack;
    if (allowAtk && units.some((u) => attacksOnClick(u.kind))) {
      const eb = enemyBuildingAt(this.view, p);
      if (eb) {
        this.issue({ type: 'attack', at: eb.at, targetId: eb.id }, shift);
        this.minimap.ping(eb.at, 'attack');
        return;
      }
      const radius = Math.max(2.2, this.mapSize / 44);
      const visible = new Set([...this.view.enemies, ...this.view.own].map((e) => e.id));
      let best: { id: number; at: Vec; d: number } | null = null;
      for (const e of this.view.enemies) {
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        if (d <= radius && (!best || d < best.d)) best = { id: e.id, at: { x: e.x, y: e.y }, d };
      }
      for (const m of this.view.chart.marks.values()) {
        if (visible.has(m.id) || isLitAt(m.x, m.y, this.view.lights)) continue;
        const d = Math.hypot(m.x - p.x, m.y - p.y);
        if (d <= radius && (!best || d < best.d)) best = { id: m.id, at: { x: m.x, y: m.y }, d };
      }
      if (best) {
        this.issue({ type: 'attack', at: best.at, targetId: best.id }, shift);
        this.minimap.ping(best.at, 'attack');
        return;
      }
    }
    const rawJob = this.jobAt(p);
    const job = rawJob && tut
      ? ('site' in rawJob ? (tut.commands.assist ? rawJob : null)
        : 'damaged' in rawJob ? (tut.commands.repair ? rawJob : null)
          : (tut.commands.gather ? rawJob : null))
      : rawJob;
    if (job) {
      if ('site' in job) {
        const at = footprintCenter(job.site);
        this.issue({ type: 'assist', buildingId: job.site.id, at }, shift, true);
        this.minimap.ping(at, 'build');
      } else if ('damaged' in job) {
        const at = footprintCenter(job.damaged);
        this.issue({ type: 'repair', buildingId: job.damaged.id, at }, shift, true);
        this.minimap.ping(at, 'build');
      } else if ('drop' in job) {
        this.issueDeliver(job.drop, shift);
        this.minimap.ping(footprintCenter(job.drop), 'gather');
      } else {
        const at = { x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 };
        this.issue({ type: 'gather', what: job.what, at }, shift, true);
        this.minimap.ping(at, 'gather');
      }
      return;
    }
    this.issue({ type: 'move', at: p }, shift);
    this.minimap.ping(p, 'move');
  }

  private aimGuide(aim: Exclude<Aim, null>, units: readonly OwnView[]): string {
    if (aim === 'ground' && units.some((u) => fellsTrees(u.kind))) {
      return tr(`Click the map: where to fire? (Catapults and bombers fell a tree in ${CATAPULT_TREE_HITS} hits)`, `Klikkaa karttaa: mihin kohtaan ammutaan? (Katapultti ja pommittaja kaatavat puun ${CATAPULT_TREE_HITS} osumalla)`);
    }
    if (aim === 'towerGround') return `${AIM_TEXT.towerGround} ${tr(`A tree falls in ${CATAPULT_TREE_HITS} hits.`, `Puu kaatuu ${CATAPULT_TREE_HITS} osumalla.`)}`;
    if (aim === 'attack' && this.tutorialState) {
      return tr('Click an enemy or the map: whom or which area should the unit attack? Clicking your own building destroys it.', 'Klikkaa vihollista tai karttaa: kenen kimppuun tai mille alueelle joukko hyökkää? Oman rakennuksen klikkaus tuhoaa sen.');
    }
    return AIM_TEXT[aim];
  }

  // ---- Kamera ja hiiren teksti ----
  /** Siirtää alkunäkymää sen verran, ettei aloituskaivos jää paneelien alle. */
  private revealMine(): void {
    const at = nearestResource(this.view, this.view.commander, 'gold');
    if (!at) return;
    const p = this.renderer.tileToScreen(resourceCenter(this.view, at)), left = 470, right = innerWidth - 440, top = 130, bottom = innerHeight - 90;
    const over = (v: number, lo: number, hi: number): number => (v < lo ? v - lo : v > hi ? v - hi : 0);
    this.renderer.panBy(over(p.x, left, right), over(p.y, top, bottom));
  }
  centerBase(): void { this.tutorialPanTarget = null; this.lookAt(this.view.base); }
  panBy(dx: number, dy: number): void { this.tutorialPanTarget = null; this.renderer.panBy(dx, dy); }
  zoomAt(sx: number, sy: number, f: number): void { this.tutorialPanTarget = null; this.renderer.zoomAt(sx, sy, f); }

  private updateCursor(): void {
    const lines: CursorLine[] = [];
    if (this.editor && !this.menuOpen) {
      this.renderer.aimSpell(null);
      this.overlay.aimSplash = undefined;
      this.placeCursor(this.editor.frame(this.input.x, this.input.y, this.input.hover));
      return;
    }
    const verdict = this.input.hover && !this.menuOpen && !this.ended && !this.dragArea && !this.area ? this.judge(this.input.x, this.input.y) : null;
    this.renderer.aimSpell(verdict?.aim ?? null);
    if (verdict) lines.push(...verdict.lines.map((l) => ({ text: l.text, cls: l.bad ? 'attack' : this.picking?.type === 'cast' ? 'loitsu' : 'rakennus' })));
    const units = this.units(), armed = recipients(units, 'attack').length > 0;
    this.overlay.aimSplash = undefined;
    this.overlay.raze = null; this.overlay.mines = null;
    if (!this.ended && !this.menuOpen && (this.input.hover || this.dragArea)) {
      const fi = getLang() === 'fi';
      if (this.dragArea) {
        const d = this.dragArea;
        const catTrees = d.action === 'attack' && groundSplashOf(units) !== null && units.some((u) => fellsTrees(u.kind));
        const cls = d.action === 'attack' ? 'attack' : d.action === 'fight' ? 'fight' : d.action === 'repair' || d.action === 'assist' ? 'rakennus' : '';
        lines.push({ text: areaCursorText(d.action, d.scan, d.radius, true, catTrees), cls });
        const n = this.collected.length;
        if (n) lines.push({ text: fi ? `${n} ${n === 1 ? 'käsky' : 'käskyä'} jonoon. Lähtee, kun päästät Shiftin.` : `${n} ${n === 1 ? 'order' : 'orders'} queued. Sent when you release Shift.`, cls: 'reitti' });
        this.placeCursor(lines);
        return;
      }
      if (this.area) {
        const cls = this.area === 'attack' ? 'attack' : this.area === 'fight' ? 'fight' : this.area === 'repair' || this.area === 'assist' ? 'rakennus' : '';
        lines.push({ text: areaCursorText(this.area, null, 0, false), cls });
        const n = this.collected.length;
        if (n) lines.push({ text: fi ? `${n} ${n === 1 ? 'käsky' : 'käskyä'} jonoon. Lähtee, kun päästät Shiftin.` : `${n} ${n === 1 ? 'order' : 'orders'} queued. Sent when you release Shift.`, cls: 'reitti' });
        this.placeCursor(lines);
        return;
      }
      if (this.dragLine) {
        const n = this.overlay.formation?.slots.length || recipients(this.units(), this.dragLine.mode).length;
        const label = fi
          ? { move: 'Liiku linjaan', attack: 'Hyökkää linjaan', fight: 'Taistelulinjaan' }[this.dragLine.mode]
          : { move: 'Move in line', attack: 'Attack in line', fight: 'Fight in line' }[this.dragLine.mode];
        lines.push({ text: fi ? `${label}: ${n} joukkoa` : `${label}: ${n} units`, cls: this.dragLine.mode });
        this.placeCursor(lines);
        return;
      }
      const aim = this.aimMode;
      const foe = armed && (aim === 'attack' || units.some((u) => attacksOnClick(u.kind))) && !this.placing && !this.picking && (!aim || aim === 'attack') ? this.foeAt(this.input.x, this.input.y) : null;
      const raze = armed && aim === 'attack' && !foe && !this.placing && !this.picking ? this.razeAt(this.input.x, this.input.y) : null;
      this.overlay.raze = raze?.kept ? null : raze;
      const towers = aim === 'towerGround' ? this.aimableTowers() : [], tower = towers[0];
      const splash = aim === 'ground' ? groundAimSplash(units) : tower ? TOWERS[tower.kind]?.splash ?? null : null;
      if (splash !== null) this.overlay.aimSplash = splash;
      if (aim === 'ground' || tower) {
        const at = this.renderer.screenToTile(this.input.x, this.input.y);
        lines.push({ text: tr('Attack ground', 'Ammu kohtaan'), cls: 'attack' });
        const able = towers.filter((b) => towerReaches(b, at)).length;
        if (able > 0 && able < towers.length) lines.push({ text: tr(`In range of ${able}/${towers.length} towers`, `Kantamalla ${able}/${towers.length} tornilla`), cls: 'rakennus' });
        if (tower && !able) lines.push({ text: tr('Out of the tower\'s range', 'Tornin kantaman ulkopuolella'), cls: 'attack' });
        else if (this.treeAt(at) && (tower || units.some((u) => fellsTrees(u.kind)))) {
          lines.push({ text: tr(`Fells the tree in ${CATAPULT_TREE_HITS} hits`, `Kaataa puun ${CATAPULT_TREE_HITS} osumalla`), cls: 'rakennus' });
        }
      } else if (aim === 'rally') {
        const b = this.selectedBuilding();
        if (b && canRally(b.kind)) {
          const target = this.rallyTargetAt(this.input.x, this.input.y, b);
          lines.push({ text: target.hint, cls: target.cls });
        }
      } else if (aim === 'follow') {
        const friend = this.friendlyAt(this.input.x, this.input.y);
        lines.push({
          text: friend
            ? (fi
              ? `Seuraa ${friend.ally ? 'liittolaisen ' : ''}${KIND_NAMES[friend.kind][1]}`
              : `Follow ${friend.ally ? "ally's " : ''}${KIND_NAMES[friend.kind][0]}`)
            : tr('Point at a friendly or allied unit', 'Osoita omaa tai liittolaisen joukkoa'),
          cls: '',
        });
      } else if (aim === 'mine') {
        const plan = this.minePlan(this.input.x, this.input.y);
        this.overlay.mines = plan.spots;
        for (const l of mineLines(plan)) lines.push({ text: l.text, cls: l.bad ? 'attack' : 'rakennus' });
      } else if (aim === 'unload') {
        lines.push({ text: tr('Unload here', 'Pura tähän'), cls: '' });
        const carried = loadsOf(units.filter((u) => isCarrier(u.kind) && !u.thrall), this.view.own).reduce((n, l) => n + l.used, 0);
        if (!carried) lines.push({ text: tr('Nobody aboard yet', 'Kyydissä ei ole vielä ketään'), cls: 'attack' });
        else if (units.some((u) => isShip(u.kind) && !u.thrall)) {
          const warn = unloadWarning(unloadSpot(this.knownAt, this.renderer.screenToTile(this.input.x, this.input.y)));
          if (warn) lines.push({ text: warn, cls: 'attack' });
        }
      } else if (raze?.kept) {
        lines.push({ text: TUTORIAL_KEPT(), cls: 'attack' });
      } else if (raze) {
        const name = raze.building ? buildingInline(raze.building) : KIND_NAMES[raze.unit!][0];
        lines.push({ text: raze.ally ? `${tr("Attack your ally's", 'Hyökkää liittolaiseen')}${fi ? ':' : ''} ${name}` : `${tr('Destroy your own', 'Tuhoa oma')}${fi ? ':' : ''} ${name}`, cls: 'attack' });
      } else if (aim === 'move' || aim === 'attack' || aim === 'fight' || aim === 'patrol') {
        lines.push({
          text: fi
            ? { move: 'Liiku', attack: foe ? 'Hyökkää' : 'Hyökkää alueelle', fight: 'Taistele', patrol: 'Partioi' }[aim]
            : { move: 'Move', attack: foe ? 'Attack' : 'Attack area', fight: 'Fight', patrol: 'Patrol' }[aim],
          cls: aim,
        });
      }
      if (this.placing) lines.push({ text: BUILDING_NAMES[this.placing], cls: 'rakennus' });
      const plan = this.placing && this.line, removes = this.removesQueued(this.renderer.screenToTile(this.input.x, this.input.y));
      if (removes) lines.push({ text: tr('Click: remove from the queue', 'Klikkaus: poista jonosta'), cls: 'attack' });
      else if (plan && !plan.free && plan.tiles.every((t) => t.result === plan.tiles[0]!.result)) lines.push({ text: this.placeFail(plan.tiles[0]!), cls: 'attack' });
      else if (plan && this.placing === 'shipyard' && plan.tiles.length === 1 && plan.tiles[0]!.result === 'ok') {
        const where = dockHint(this.view, plan.tiles[0]!.at);
        if (where) lines.push({ text: where, cls: 'rakennus' });
      }
      else if (plan && this.placing && this.dragFrom) {
        const n = plan.build.length, { cost } = BUILDINGS[this.placing];
        const shape = this.dragShape();
        const shapeLabel = shape === 'hollow' ? (fi ? 'Kehä' : 'Hollow') : shape === 'rect' ? (fi ? 'Nelikulmio' : 'Rectangle') : '';
        const prefix = shapeLabel ? `${shapeLabel} · ` : '';
        lines.push({
          text: fi
            ? `${prefix}${n} kpl: ${grouped(n * cost.gold)} kultaa ja ${grouped(n * cost.wood)} puuta`
            : `${prefix}${n} ×: ${grouped(n * cost.gold)} gold and ${grouped(n * cost.wood)} wood`,
          cls: 'rakennus',
        });
        if (this.spacing > 0) lines.push({ text: fi ? `Väli: ${this.spacing}` : `Spacing: ${this.spacing}`, cls: 'rakennus' });
        const aff = plan.affordableCount ?? n;
        if (aff < n) {
          lines.push({
            text: fi
              ? `Varat eivät vielä riitä kaikille (${aff}/${n})`
              : `Resources not yet enough for all (${aff}/${n})`,
            cls: 'attack',
          });
        }
      } else if (plan && this.placing) {
        if (this.spacing > 0) lines.push({ text: fi ? `Väli: ${this.spacing}` : `Spacing: ${this.spacing}`, cls: 'rakennus' });
        const aff = plan.affordableCount ?? plan.build.length;
        if (plan.build.length > 0 && aff < plan.build.length) {
          lines.push({
            text: fi
              ? 'Varat eivät vielä riitä (menee jonoon)'
              : 'Not enough resources yet (will queue)',
            cls: 'attack',
          });
        }
      }
      if (!aim && !this.placing && !this.picking && !this.selected.size && this.canSetRally()) {
        const b = this.selectedBuilding();
        if (b) {
          const target = this.rallyTargetAt(this.input.x, this.input.y, b);
          if (target.special) {
            lines.push({ text: `${tr('Right-click', 'Oikea klikkaus')}: ${target.hint.toLowerCase()}`, cls: target.cls });
          }
        }
      }
      if (!aim && !this.placing && !this.picking && this.selected.size) {
        const tut = this.tutorialPerms();
        const repairM = !foe && (!tut || tut.commands.repair) && units.some((u) => isBuilder(u.kind) && !u.thrall)
          ? this.repairMachineAt(this.input.x, this.input.y) : null;
        if (repairM && !repairM.burrowed && repairM.hp < repairM.maxHp) {
          const cost = machineRepairCost(repairM, repairM.faction);
          const lack = shortage(unreserved(this.view.resources, this.collected), cost);
          lines.push({ text: `${tr('Right-click', 'Oikea klikkaus')}: ${tr('repair, about', 'korjaa, noin')} ${costText(cost)}`, cls: '' });
          if (lack) lines.push({ text: lack.text, cls: 'attack' });
        } else {
          const friend = foe ? null : this.friendlyAt(this.input.x, this.input.y);
          const board = friend && this.friendIntent(friend).type === 'board' ? this.view.own.find((u) => u.id === friend.id) : undefined;
          if (board) {
            const room = boardingRoom(units, board, this.view.own), load = loadOf(board, this.view.own);
            lines.push({ text: `${tr('Right-click: board', 'Oikea klikkaus: nouse kyytiin')} (${KIND_NAMES[board.kind][0]} ${load.used}/${load.slots})`, cls: '' });
            if (room.need > room.free) lines.push({ text: room.free > 0 ? tr(`Room for only ${room.free} more`, `Tilaa vain ${room.free} lisää`) : tr('Transport is full', 'Kuljetus on täynnä'), cls: 'attack' });
            const far = boardWarning(this.knownAt, board);
            if (far) lines.push({ text: far, cls: 'attack' });
          } else if (friend) {
            lines.push({
              text: fi
                ? `Oikea klikkaus: seuraa ${friend.ally ? 'liittolaisen ' : ''}${KIND_NAMES[friend.kind][1]}`
                : `Right-click: follow ${friend.ally ? "ally's " : ''}${KIND_NAMES[friend.kind][0]}`,
              cls: '',
            });
          } else if (!foe) {
            // Metsää on kaikkialla, joten siitä ei muistuteta.
            const pos = this.renderer.screenToTile(this.input.x, this.input.y);
            const job = this.jobAt(pos);
            const idle = units.some((u) => isBuilder(u.kind) && !u.thrall && u.job !== 'build');
            if (job && 'what' in job && job.what === 'gold') {
              const m = mineAt(this.view.mines, pos);
              if (m && m.gold <= 0) lines.push({ text: tr('Gold mine is empty', 'Kultakaivos on tyhjä'), cls: 'attack' });
              else if (m && m.workers >= m.maxWorkers) lines.push({ text: `${tr('Gold mine is full', 'Kultakaivos on täynnä')} (${m.workers}/${m.maxWorkers})`, cls: 'attack' });
              else lines.push({ text: `${tr('Right-click: gather gold', 'Oikea klikkaus: hae kultaa')}${m ? ` (${m.workers}/${m.maxWorkers})` : ''}`, cls: '' });
            } else {
              const hint = !job ? '' : 'damaged' in job ? `${tr('repair, about', 'korjaa, noin')} ${costText(repairCost(job.damaged))}` : 'site' in job ? (idle ? tr('help build', 'auta rakentamaan') : '') : 'drop' in job ? tr('return the load', 'palauta kuorma') : '';
              if (hint) lines.push({ text: `${tr('Right-click', 'Oikea klikkaus')}: ${hint}`, cls: '' });
            }
          }
        }
      }
      if (foe?.building) lines.push({ text: `${tr('Enemy', 'Vihollisen')} ${buildingInline(foe.building)}`, cls: 'attack' });
      const target = foe ?? (raze?.kept ? null : raze);
      const hitters = target && armed ? units.filter((u) => u.id !== target.id).map((u) => u.kind) : [];
      const why = target && armed ? cannotHitReason(hitters, { offshore: beyondWading(this.view.chart.terrain, hitters, target), unit: target.unit, rowing: target.rowing, landed: target.landed, building: !!target.building }) : null;
      if (why) lines.push({ text: why, cls: 'attack' });
      // Vain siirtymiskäsky: metsään, kaivokselle, kyytiin ja kohteen luo mennään maata pitkin.
      const walk = !foe && !raze && !this.placing && !this.picking && (aim === 'move' || aim === 'attack' || aim === 'fight' || aim === 'patrol' || (!aim && !this.friendlyAt(this.input.x, this.input.y)));
      if (walk && ordersIntoWater(this.view.chart.terrain, units, this.renderer.screenToTile(this.input.x, this.input.y), aim === 'attack', this.view.mapKind === 'archipelago')) lines.push({ text: wadingCost(), cls: 'attack' });
      if (this.unreachable) lines.push({ text: tr('Cannot reach here according to your map', 'Kartan mukaan tänne ei pääse'), cls: '' });
      const n = this.collected.length;
      if (n) {
        lines.push({
          text: fi
            ? `${n} ${n === 1 ? 'käsky' : 'käskyä'} jonoon. Lähtee, kun päästät Shiftin.`
            : `${n} ${n === 1 ? 'order' : 'orders'} queued. Sent when you release Shift.`,
          cls: 'reitti',
        });
      }
    }
    this.placeCursor(lines);
  }
  private placeCursor(lines: readonly CursorLine[]): void {
    // Ohje väistyy, kun tähdätään sen alle.
    this.hud.signs.classList.toggle('vaisty', this.input.hover && this.input.y < this.hud.signs.getBoundingClientRect().bottom + 30);
    this.hud.setCursor(lines, this.input.x, this.input.y);
  }
}

const localEnd = (result: 'won' | 'lost'): EndText => (result === 'won'
  ? { title: tr('Victory', 'Voitto'), tone: 'voitto', reason: tr('The enemy king is dead.', 'Vihollisen kuningas on kuollut.') }
  : { title: tr('Defeat', 'Tappio'), tone: 'tappio', reason: tr('Your king is dead.', 'Kuninkaasi on kuollut.') });

/** Vihollinen hiiren kohdalla: joukko tai rakennus. */
interface Foe { id: number; at: Vec; unit?: UnitKind; rowing?: boolean; landed?: boolean; building?: BuildingKind }
/** Oma tai liittolaisen kohde, jonka hyökkäysklikkaus tuhoaisi. r = korostusrenkaan säde. */
interface Raze extends Foe { ally: boolean; r: number; kept?: true }
/** Oma tai liittolaisen yksikkö hiiren kohdalla seurattavaksi. */
interface Friend { id: number; kind: UnitKind; ally: boolean; at: Vec }

function middle(units: readonly Vec[]): Vec {
  const n = Math.max(1, units.length);
  return { x: units.reduce((a, u) => a + u.x, 0) / n, y: units.reduce((a, u) => a + u.y, 0) / n };
}

function curveCenter(pts: readonly Vec[]): Vec {
  if (pts.length <= 1) return pts[0] ?? { x: 0.5, y: 0.5 };
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    if (acc + seg >= total / 2) {
      const t = seg > 1e-6 ? (total / 2 - acc) / seg : 0;
      return { x: pts[i - 1]!.x + (pts[i]!.x - pts[i - 1]!.x) * t, y: pts[i - 1]!.y + (pts[i]!.y - pts[i - 1]!.y) * t };
    }
    acc += seg;
  }
  return pts[pts.length - 1]!;
}

/** Joukon keskikohtaa lähin joukko. Keskikohta itse voi osua veteen tai metsään. */
function central(units: readonly OwnView[]): Vec {
  const m = middle(units), d = (u: OwnView): number => Math.hypot(u.x - m.x, u.y - m.y);
  return units.reduce((a, b) => (d(b) < d(a) ? b : a));
}
