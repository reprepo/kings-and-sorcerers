// Pelimaailman ääniseuraaja: vertailee peräkkäisiä GameView-näkymiä ja laukaisee
// taistelu-, liike-, rakennus-, koulutus-, loitsu- ja ilmoitusäänet.
import { AIRCRAFT, FIRE_SHIP, isShip } from '../sim/data';
import { T, type AllyView, type BuildingKind, type EnemyView, type GameView, type HitView, type OwnView, type SpellAreaView, type UnitKind, type Vec } from '../sim/types';
import { Alarms, type Alarm, type Threat } from './alarms';
import type { PlayOptions, SfxName } from './sfx';
import { panTo, spatialize, type CameraView } from './spatial';

export interface WorldSoundSink {
  play(name: SfxName, opts?: PlayOptions): void;
  playWorld(name: SfxName, pos: Vec, cam: CameraView, opts?: PlayOptions): void;
}

const HIT_SFX: Record<HitView['kind'], SfxName> = {
  melee: 'melee',
  arrow: 'arrow',
  cannon: 'cannon',
  stone: 'stone',
  bomb: 'bomb',
  magic: 'magic',
  heal: 'spellHeal',
  fireball: 'fireball',
  bolt: 'energyBolt',
  gun: 'gun',
  rocket: 'rocket',
  lightning: 'thunder',
};

const HOOF_KINDS: ReadonlySet<UnitKind> = new Set(['cavalry', 'scout', 'messenger', 'minicommander', 'centaur', 'skeletonRider']);
const SKELETONS: ReadonlySet<UnitKind> = new Set(['skeleton', 'skeletonArcher', 'skeletonRider']);
const CLIMATE_LOG_KINDS: ReadonlySet<string> = new Set(['dawnBroke', 'nightFell', 'iceThawWarning']);
/** Lokin merkinnät hyökkäyksistä: niistä soi varoitus (alarms.ts), ei tavallinen ilmoitus. */
const ATTACK_LOG: Partial<Record<string, Alarm>> = { kingAttacked: 'kingAttacked', buildingAttacked: 'baseAttacked', allyAttacks: 'baseAttacked' };
const KING_LOST: ReadonlySet<string> = new Set(['kingFellPlayOn', 'kingFellEliminated', 'allyKingFell']);
const NEARBY_LOG_KINDS: ReadonlySet<string> = new Set(['enemiesNearBase', 'enemiesNearKing', 'enemiesNearUnits']);

/** Näin lähellä omaa rakennusta (ruutuina sen keskeltä) lyöty joukko tarkoittaa hyökkäystä tukikohtaan. Sama raja kuin lokin ilmoituksessa vihollisista tukikohdan lähellä. */
const HOME_RANGE = 14;
const center = (b: { x: number; y: number; size: number }): Vec => ({ x: b.x + b.size / 2, y: b.y + b.size / 2 });
/** Laivan tykit, jotka osuvat heti (ei lentävää ammusta): ääni sen mukaan, kuka ampui. */
const SHIP_GUN_SFX: Partial<Record<UnitKind, SfxName>> = { fighterShip: 'shipGun', antiAirShip: 'shipGun', transportShip: 'shipGun', flagship: 'broadside' };
/** Railon rikkoutumisen ääni enintään näin usein (askelina): laiva rikkoo jäätä joka askeleella. */
const ICE_CRACK_TICKS = 8;
/** Säävelhon alueen ääni sen alkaessa. Jääsilta ritisee jäätyessään korkeammalta kuin haljetessaan. */
const AREA_SFX: Record<SpellAreaView['kind'], [SfxName, PlayOptions?]> = { iceBridge: ['iceCrack', { pitch: 1.5, gain: 0.8 }], fog: ['fogHiss'], mud: ['mudSplash'], headwind: ['windGust'] };

/** Näkyvä laiva iskun lähtöpisteessä (oma, liittolaisen tai vihollisen), jos sellainen on. */
export function shooterShip(view: Pick<GameView, 'own' | 'allyUnits' | 'enemies'>, from: Vec): UnitKind | null {
  let best: UnitKind | null = null, d = 0.9;
  const near = (k: UnitKind, x: number, y: number): void => { const q = Math.hypot(x - from.x, y - from.y); if (isShip(k) && q < d) { d = q; best = k; } };
  for (const u of view.own) if (u.live && !u.aboard) near(u.kind, u.x, u.y);
  for (const a of view.allyUnits) near(a.kind, a.x, a.y);
  for (const e of view.enemies) near(e.kind, e.x, e.y);
  return best;
}

/** Räjähdys ilman ampujaa: tulilaiva, merimiina tai ruutikärry. Räjähtänyt on jo poissa näkymästä, joten laji päätellään säteestä ja paikasta. */
const blastsInPlace = (h: HitView): boolean => h.kind === 'fireball' && h.z === undefined && h.from.x === h.to.x && h.from.y === h.to.y;
/** Manaajan räjäyttämä ruumis: kuin maassa räjähtänyt ammus, joka ei lentänyt. */
const corpseBursts = (h: HitView): boolean => h.kind === 'fireball' && h.z === 0 && h.from.x === h.to.x && h.from.y === h.to.y;
/** Räjähtää itse: katoaminen kuuluu räjähdyksenä eikä lisäksi kaatumisena tai uppoamisena. */
const SELF_BLASTING: ReadonlySet<UnitKind> = new Set(['powderCart', 'fireShip']);

/** Iskun ääni: laivojen tykit, räjähdykset paikallaan, torjunta ja syöksy erotetaan muista. air = kohde on lentävä. */
export function hitSound(h: HitView, shooter: UnitKind | null, air: boolean, wet: boolean): SfxName {
  if (h.blocked) return 'shieldParry';
  if (h.dive) return 'griffinDive';
  if (blastsInPlace(h)) return h.splash === FIRE_SHIP.radius ? 'fireShipBlast' : wet ? 'mineBlast' : 'powderBlast';
  if (corpseBursts(h)) return 'corpseBlast';
  if (h.kind === 'cannon' && h.z === undefined && shooter && SHIP_GUN_SFX[shooter]) return air ? 'flak' : SHIP_GUN_SFX[shooter]!;
  if (h.kind === 'cannon' && h.splash > 0 && wet) return 'waterSplash';
  return HIT_SFX[h.kind];
}
const upgradeCount = (v: GameView): number => Object.values(v.upgrades).reduce((n, level) => n + level, v.research?.length ?? 0);
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const inLights = (p: Vec, lights: GameView['lights']): boolean =>
  lights.some((l) => Math.hypot(p.x - l.x, p.y - l.y) <= l.r + 0.5);

interface PrevOwn {
  id: number;
  kind: UnitKind;
  x: number;
  y: number;
  hp: number;
  live: boolean;
  burrowed: boolean;
  hidden: OwnView['hidden'];
  thrall: boolean;
  busy: boolean;
  cargo: number;   // kuljetuksen kyydissä olevien määrä
  rowing: boolean; // lähetti tai scout soutaa
  submerged: boolean; // oma sukellusvene sukelluksissa
}

/** Näkyvissä ollut joukko, kenen tahansa: mitä siinä muuttui, kuullaan vain jos sen näki myös edellisellä askeleella. */
interface PrevPose { stunned: boolean; landed: boolean }

interface PrevEnemy {
  id: number;
  kind: UnitKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
}

interface PrevBuilding {
  id: number;
  kind: BuildingKind;
  x: number;
  y: number;
  size: number;
  hp: number;
  progress: number;
}

/** Joukot, jotka pelaaja näkee juuri nyt. Kaukana olevasta omasta tulee tietoa vasta viestinviejältä, joten siitä ei kuulu mitään. */
const seenUnits = (view: GameView): (OwnView | AllyView | EnemyView)[] => [...view.own.filter((u) => u.live && !u.aboard), ...view.allyUnits, ...view.enemies];

export class WorldAudioTracker {
  private initialized = false;
  private prevTick = -1;
  private prevOwn = new Map<number, PrevOwn>();
  private prevEnemies = new Map<number, PrevEnemy>();
  private prevBuildings = new Map<number, PrevBuilding>();
  private prevEnemyBuildings = new Map<number, PrevBuilding>();
  private prevPoses = new Map<number, PrevPose>();
  private prevSeaMines = new Set<number>();
  private prevAreas = new Map<number, boolean>(); // säävelhon alueet: halkeileeko jää jo
  private prevLights: GameView['lights'] = [];
  private prevShots = new Set<number>(); // jo kuullut ammukset
  private prevRazed: readonly number[] = []; // omat kohteet, joita omat joukot tuhosivat käskystä
  private prevUpgrades = 0; // valmiit kehitystasot ja viisaiden tornin kehitykset yhteensä
  private prevIsNight: boolean | null = null;
  private prevThawWarning = false;
  private lastLogId = -1;
  private lastStepTick = -100;
  private lastWorkTick = -100;
  private alarms = new Alarms();
  private lastCrackTick = -100;

  constructor(private sink: WorldSoundSink) {}

  reset(): void {
    this.initialized = false;
    this.prevTick = -1;
    this.prevOwn.clear();
    this.prevEnemies.clear();
    this.prevBuildings.clear();
    this.prevEnemyBuildings.clear();
    this.prevPoses.clear();
    this.prevSeaMines.clear();
    this.prevAreas.clear();
    this.prevLights = [];
    this.prevShots.clear();
    this.prevRazed = [];
    this.prevUpgrades = 0;
    this.prevIsNight = null;
    this.prevThawWarning = false;
    this.lastLogId = -1;
    this.lastStepTick = -100;
    this.lastWorkTick = -100;
    this.alarms.reset();
    this.lastCrackTick = -100;
  }

  /** Päivittää tilan uuden GameView-näkymän perusteella. Ensimmäinen kutsu alustaa perustilan äänettömästi. */
  update(view: GameView, cam: CameraView): void {
    if (!this.initialized) {
      this.snapshot(view);
      this.initialized = true;
      return;
    }

    const freshLog = view.log.filter((e) => e.id > this.lastLogId);
    const caught = view.result === null ? freshLog.filter((e) => e.msg?.k === 'preyCaught') : []; // automaattihallinnan saaliit: yksi oma ääni
    const stepped = view.tick > this.prevTick;
    if (stepped) {
      this.checkHits(view, cam, caught);
      this.checkShots(view, cam);
      this.checkIceBreaks(view, cam);
      this.checkClimate(view);
      this.checkUnits(view, cam, caught);
      this.checkPoses(view, cam);
      this.checkSeaMines(view, cam);
      this.checkAreas(view, cam);
      this.checkBuildings(view, cam);
      this.checkUpgrades(view);
      this.checkAmbientMovement(view, cam);
      this.checkAmbientWork(view, cam);
      this.checkUnderAttack(view, cam, freshLog);
    }
    this.checkCatch(caught, cam);
    this.checkLog(view, caught.length ? freshLog.filter((e) => !caught.includes(e)) : freshLog, cam);
    this.snapshot(view);
  }

  private checkHits(view: GameView, cam: CameraView, caught: GameView['log']): void {
    if (!view.hits.length) return;
    // Loitsun oma ääni korvaa yleisen taian äänen: automaattihallinnan kaappaus, ruumiin räjäytys ja itse nostettu luuranko.
    const spoken = [...caught.flatMap((e) => e.at ?? []), ...view.hits.filter(corpseBursts).map((h) => h.to), ...view.own.filter((u) => u.raised && !this.prevOwn.has(u.id))];
    const all = spoken.length ? view.hits.filter((h) => h.kind !== 'magic' || !spoken.some((p) => gap(p, h.to) < 0.9)) : view.hits;
    // Priorisoidaan näyttävimmät ja kameraa lähimmät iskut, jos samalla askeleella on paljon osumia.
    const rank = (h: HitView): number => (h.blocked || h.dive || h.kind === 'lightning' || blastsInPlace(h) || corpseBursts(h) ? 0 : 1);
    const hits = all.length <= 6 ? all : [...all].sort((a, b) => rank(a) - rank(b) || gap(a.to, cam) - gap(b.to, cam)).slice(0, 6);
    const N = Math.round(Math.sqrt(view.chart.terrain.length));
    const wet = (p: Vec): boolean => view.chart.terrain[Math.floor(p.y) * N + Math.floor(p.x)] === T.WATER;
    for (const h of hits) {
      const pos = h.kind === 'arrow' || h.kind === 'bolt' || h.kind === 'gun' ? { x: (h.from.x + h.to.x) / 2, y: (h.from.y + h.to.y) / 2 } : h.to;
      const ship = h.kind === 'cannon' || h.kind === 'fireball' ? shooterShip(view, h.from) : null;
      const air = ship !== null && [...view.enemies, ...view.own].some((u) => AIRCRAFT.has(u.kind) && Math.hypot(u.x - h.to.x, u.y - h.to.y) < 0.6);
      const sfx = hitSound(h, ship, air, wet(h.to));
      // Laivan tykki kuuluu ampujan kohdalta.
      if (sfx === 'shipGun' || sfx === 'broadside') { this.sink.playWorld(sfx, h.from, cam); continue; }
      // Nopean kanuunan pieni räjähdys on hiljaisempi, jottei tiheä tuli peitä muuta taistelua.
      if (h.kind === 'cannon' && h.z !== undefined && h.splash < 1) { this.sink.playWorld(sfx, pos, cam, { gain: 0.4 }); continue; }
      this.sink.playWorld(sfx, pos, cam);
    }
  }

  /** Tykki jysähtää jo laukaistessa. Räjähdys kuuluu vasta osumasta (checkHits). */
  private checkShots(view: GameView, cam: CameraView): void {
    const shots = view.shots ?? [];
    for (const s of shots) {
      if (s.kind === 'cannon' && s.from && !this.prevShots.has(s.id) && Math.hypot(s.x - s.from.x, s.y - s.from.y) <= 3) {
        // Taistelulaivan raskas tykki jyrähtää laivatykin tapaan, lippulaivan nopea kanuuna lyhyesti.
        const ship = shooterShip(view, s.from);
        if (ship === 'flagship') this.sink.playWorld('quickCannon', s.from, cam);
        else if (ship === 'battleship') this.sink.playWorld('broadside', s.from, cam, { gain: 0.8 });
        else this.sink.playWorld('cannon', s.from, cam, { gain: 0.6 });
      }
    }
    this.prevShots = new Set(shots.map((s) => s.id));
  }

  private checkIceBreaks(view: GameView, cam: CameraView): void {
    const breaks = view.iceBreaks;
    if (!breaks || !breaks.length) return;
    // Laivan rikkoma railo ja tyhjän jääsillan sulaminen rouskuvat hillitysti ja harvakseltaan. Jos joku hukkuu, kuuluu täysi murtuminen.
    const leads = breaks.filter((b) => b.drowned === 0), rest = breaks.filter((b) => b.drowned > 0);
    if (leads.length && view.tick - this.lastCrackTick >= ICE_CRACK_TICKS) {
      this.lastCrackTick = view.tick;
      const near = leads.reduce((a, b) => (Math.hypot(a.x - cam.x, a.y - cam.y) <= Math.hypot(b.x - cam.x, b.y - cam.y) ? a : b));
      this.sink.playWorld('iceCrack', { x: near.x, y: near.y }, cam);
    }
    const picked = rest.length <= 3
      ? rest
      : [...rest].sort((a, b) =>
          Math.hypot(a.x - cam.x, a.y - cam.y) - Math.hypot(b.x - cam.x, b.y - cam.y)).slice(0, 3);
    for (const br of picked) {
      this.sink.playWorld('iceBreak', { x: br.x, y: br.y }, cam);
    }
  }

  private checkClimate(view: GameView): void {
    const c = view.climate;
    if (!c || view.result !== null) return;
    if (c.thawWarning && !this.prevThawWarning) {
      this.sink.play('iceThaw');
    }
    if (c.dayNight && this.prevIsNight !== null && c.isNight !== this.prevIsNight) {
      this.sink.play(c.isNight ? 'dusk' : 'dawn');
    }
  }

  /** Näkyvän joukon tainnutus alkaa tai griippi laskeutuu. Kumpikin kuuluu askeleella enintään kerran, kameraa lähimmästä. */
  private checkPoses(view: GameView, cam: CameraView): void {
    let dazed: Vec | null = null, down: Vec | null = null;
    const nearer = (u: Vec, than: Vec | null): boolean => !than || gap(u, cam) < gap(than, cam);
    for (const u of seenUnits(view)) {
      const prev = this.prevPoses.get(u.id);
      if (!prev) continue;
      if (u.stunned && !prev.stunned && nearer(u, dazed)) dazed = u;
      if (u.landed && !prev.landed && nearer(u, down)) down = u;
    }
    if (dazed) this.sink.playWorld('stun', dazed, cam, { gain: 0.8 });
    if (down) this.sink.playWorld('griffinLand', down, cam);
  }

  /** Oma tai liittolaisen miinalaiva laski miinan. Vihollisen miina tulee kartalle vasta huomattuna, eikä siitä kuulu mitään. */
  private checkSeaMines(view: GameView, cam: CameraView): void {
    let best: Vec | null = null;
    for (const m of view.seaMines ?? []) if (!this.prevSeaMines.has(m.id) && (!best || gap(m, cam) < gap(best, cam))) best = m;
    if (best) this.sink.playWorld('mineDrop', best, cam);
  }

  /** Säävelhon loitsut: alkaminen ja jääsillan halkeilu, lajista askeleella yksi ääni. Alue, jonka luo vasta tultiin, on jo vanha eikä kuulu. */
  private checkAreas(view: GameView, cam: CameraView): void {
    const told = new Set<SfxName>();
    for (const a of view.spellAreas ?? []) {
      const was = this.prevAreas.get(a.id), cracks = was === false && a.cracking;
      if (!cracks && (was !== undefined || a.cracking || !(view.omniscient || this.prevLights.some((l) => gap(l, a) <= l.r + a.r - 1)))) continue;
      const [name, opts] = cracks ? ['iceCrack' as const] : AREA_SFX[a.kind];
      if (told.has(name)) continue;
      told.add(name);
      this.sink.playWorld(name, a, cam, opts);
    }
  }

  /** Oma velho kaappasi viestintuojan itse. Ilmoitus kuuluu, vaikka kamera olisi muualla. */
  private checkCatch(caught: GameView['log'], cam: CameraView): void {
    const at = caught[0]?.at;
    if (caught.length) this.sink.play('autocastCatch', at ? { pan: spatialize(at, cam).pan } : undefined);
  }

  private checkUnits(view: GameView, cam: CameraView, caught: GameView['log']): void {
    const ownIds = new Set<number>();
    const enemyIds = new Set<number>();
    for (const u of view.own) ownIds.add(u.id);
    for (const e of view.enemies) enemyIds.add(e.id);

    // Uudet yksiköt, loitsut ja M.O.L.E:n kaivautuminen
    for (const u of view.own) {
      const prev = this.prevOwn.get(u.id);
      if (!prev) {
        if (u.thrall) {
          if (!caught.some((e) => e.unitId === u.id)) this.sink.playWorld('spellMindControl', u, cam);
        } else if (SKELETONS.has(u.kind)) { // luurankoja ei kouluteta, ne nostetaan kaatuneista
          this.sink.playWorld('raiseDead', u, cam);
        } else if (u.kind === 'pigeon') {
          this.sink.playWorld('pigeonWings', u, cam);
        } else if (u.kind !== 'messenger' || !u.busy) {
          const mix = spatialize(u, cam), sfx: SfxName = u.kind === 'flagship' ? 'flagshipHorn' : isShip(u.kind) ? 'shipLaunch' : 'trainComplete';
          if (mix.gain > 0.3) this.sink.playWorld(sfx, u, cam);
          else this.sink.play(sfx, { gain: 0.7, pan: mix.pan });
        }
        continue;
      }
      if (u.burrowed !== prev.burrowed) {
        this.sink.playWorld('burrow', u, cam);
      }
      // Oma sukellusvene: vain omistaja kuulee sukelluksen (view.own). Vihollisen sukeltanutta ei näy eikä kuulu.
      if (u.kind === 'submarine' && u.live && !!u.submerged !== prev.submerged) this.sink.playWorld(u.submerged ? 'subDive' : 'subSurface', u, cam);
      // Kuljetukseen nousu ja purku kuuluvat kuljetuksen kohdalta.
      const cargo = u.cargo?.length ?? 0;
      if (cargo !== prev.cargo && u.live) this.sink.playWorld(cargo > prev.cargo ? 'board' : 'unload', u, cam, { gain: 0.8 });
      // Veneeseen tai maihin: loiskahdus
      if (!!u.rowing !== prev.rowing && u.live) this.sink.playWorld('rowing', u, cam, { gain: 1.1 });
      if (u.hidden !== prev.hidden && u.hidden === 'cloak') {
        const passiveNightSpy = u.kind === 'spy' && Boolean(view.climate?.isNight);
        if (!passiveNightSpy) {
          this.sink.playWorld('spellCloak', u, cam);
        }
      }
    }

    // Kaatuneet omat yksiköt (ei matkalla katoavia viestinviejiä eikä vapautettuja hallittuja)
    for (const prev of this.prevOwn.values()) {
      if (ownIds.has(prev.id)) continue;
      if ((prev.kind === 'messenger' && prev.busy) || prev.thrall) continue;
      if (prev.kind === 'pigeon') { // perille tai kotiin päässytkin katoaa: putoaminen kuuluu vain, jos pelaaja näki osuman
        if (this.hitNear(view, prev)) this.sink.playWorld('pigeonFall', prev, cam);
        continue;
      }
      if (this.blewUp(view, prev)) continue;
      this.sink.playWorld(isShip(prev.kind) ? 'shipSink' : 'unitDeath', prev, cam);
    }

    // Näkyvissä kaatuneet viholliset
    for (const prev of this.prevEnemies.values()) {
      if (enemyIds.has(prev.id) || ownIds.has(prev.id)) continue;
      if (!inLights(prev, view.lights) || this.blewUp(view, prev)) continue;
      const hitNear = this.hitNear(view, prev);
      // Vihollisen sukellusvene katoaa näkyvistä myös sukeltaessaan: uppoaminen kuuluu vain, jos siihen osui juuri nyt.
      // Samoin kyyhky voi vain kadota linnoitukseensa.
      if (prev.kind === 'submarine' || prev.kind === 'pigeon' ? hitNear : prev.hp < prev.maxHp || hitNear) {
        this.sink.playWorld(prev.kind === 'pigeon' ? 'pigeonFall' : isShip(prev.kind) ? 'shipSink' : 'unitDeath', prev, cam);
      }
    }
  }

  /** Räjähtikö ruutikärry tai tulilaiva itse, jolloin sen katoaminen on jo kuultu (checkHits). */
  private blewUp(view: GameView, prev: { kind: UnitKind; x: number; y: number }): boolean {
    return SELF_BLASTING.has(prev.kind) && view.hits.some((h) => blastsInPlace(h) && gap(h.to, prev) < 0.9);
  }

  /** Osuiko jokin näkyvä isku juuri nyt tähän kohtaan. */
  private hitNear(view: GameView, at: Vec): boolean {
    return view.hits.some((h) => h.kind !== 'heal' && Math.hypot(h.to.x - at.x, h.to.y - at.y) <= Math.max(1.5, h.splash + 1));
  }

  private checkBuildings(view: GameView, cam: CameraView): void {
    const ownIds = new Set<number>();
    for (const b of view.buildings) {
      ownIds.add(b.id);
      const prev = this.prevBuildings.get(b.id);
      const pos = center(b);
      if (!prev) {
        this.sink.playWorld(b.progress >= 1 ? 'buildComplete' : 'buildStart', pos, cam);
      } else if ((prev.progress < 1 && b.progress >= 1) || (prev.kind !== b.kind && (b.kind === 'cannonTower' || b.kind === 'rocketTower'))) {
        // Rakennuksen valmistuminen kuuluu aina selvästi, vaikka kamera olisi muualla.
        const mix = spatialize(pos, cam), sfx: SfxName = b.kind === 'shipyard' ? 'harbourBell' : 'buildComplete';
        if (mix.gain > 0.35) this.sink.playWorld(sfx, pos, cam);
        else this.sink.play(sfx, { gain: 0.72, pan: mix.pan });
      }
    }

    // Tuhoutuneet omat rakennukset
    for (const prev of this.prevBuildings.values()) {
      if (!ownIds.has(prev.id)) {
        const pos = center(prev);
        const mix = spatialize(pos, cam);
        if (mix.gain > 0.3) this.sink.playWorld('buildingDestroy', pos, cam);
        else this.sink.play('buildingDestroy', { gain: 0.68 });
      }
    }

    // Näkyvissä tuhoutuneet vihollisrakennukset
    const enemyIds = new Set(view.enemyBuildings.map((b) => b.id));
    for (const prev of this.prevEnemyBuildings.values()) {
      if (!enemyIds.has(prev.id) && inLights(center(prev), view.lights)) {
        this.sink.playWorld('buildingDestroy', center(prev), cam);
      }
    }
  }

  private checkUpgrades(view: GameView): void {
    if (upgradeCount(view) > this.prevUpgrades) this.sink.play('upgradeComplete');
  }

  /** Kaikki tämän askeleen hyökkäykset omia vastaan, ja niistä tärkeimmästä varoitus (alarms.ts). */
  private checkUnderAttack(view: GameView, cam: CameraView, freshLog: GameView['log']): void {
    if (view.result !== null) return;
    const threats: Threat[] = [];
    const razed = new Set([...this.prevRazed, ...(view.razed ?? [])]); // itse käsketty tuhoaminen ei ole hyökkäys

    // Hyökkäys alkaa yleensä työläisistä ja puolustajista: tukikohdan hätäkello soi jo niistä eikä vasta rakennuksen osumasta. Muuri ja portti voivat olla kaukana kotoa.
    const atHome = (p: Vec): boolean => view.buildings.some((b) => b.progress >= 1 && b.kind !== 'wall' && b.kind !== 'gate' && gap(center(b), p) <= HOME_RANGE);

    // 1. Oma elävä yksikkö (ei hallittu vihollinen) menetti elinvoimaa.
    for (const u of view.own) {
      if (!u.live || u.thrall || razed.has(u.id)) continue;
      const prev = this.prevOwn.get(u.id);
      if (prev && prev.live && u.hp < prev.hp) threats.push({ alarm: u.kind === 'commander' ? 'kingAttacked' : atHome(u) ? 'baseAttacked' : 'underAttack', at: { x: u.x, y: u.y } });
    }

    // 2. Oma valmis rakennus menetti elinvoimaa.
    for (const b of view.buildings) {
      if (b.progress < 1 || razed.has(b.id)) continue;
      const prev = this.prevBuildings.get(b.id);
      if (prev && b.hp < prev.hp) threats.push({ alarm: 'baseAttacked', at: center(b) });
    }

    // 3. Oma elävä yksikkö kaatui suoraan osumaan näköetäisyydellä (ei jäähän hukkumalla).
    if (view.hits.length > 0) {
      const ownIds = new Set(view.own.map((u) => u.id));
      for (const prev of this.prevOwn.values()) {
        if (!prev.live || prev.thrall || prev.kind === 'pigeon' || (prev.kind === 'messenger' && prev.busy)) continue;
        if (ownIds.has(prev.id) || razed.has(prev.id) || this.blewUp(view, prev)) continue; // oma räjähdys ei ole hyökkäys
        const drowned = view.iceBreaks?.some((br) => Math.hypot(br.x - prev.x, br.y - prev.y) <= 1.2) ?? false;
        if (!drowned && this.hitNear(view, prev)) threats.push({ alarm: atHome(prev) ? 'baseAttacked' : 'underAttack', at: { x: prev.x, y: prev.y } });
      }
    }

    // 4. Loki-ilmoitus kuninkaan tai rakennuksen kimppuun hyökkäämisestä.
    for (const e of freshLog) {
      const alarm = e.msg && ATTACK_LOG[e.msg.k];
      if (alarm) threats.push({ alarm, ...(e.at ? { at: e.at } : {}) });
    }

    const next = threats.length ? this.alarms.pick(threats, view.tick, cam) : null;
    if (next) this.sink.play(next.alarm, next.opts);
  }

  private checkLog(view: GameView, freshLog: GameView['log'], cam: CameraView): void {
    if (!freshLog.length) return;
    // Ottelun päättyessä soitetaan erillinen voitto-/tappiofanfaari, ei lokiääntä päälle.
    if (view.result !== null) return;
    // Ilmastoviesteillä ja hyökkäyksillä on omat äänet. Vihollisen näkyminen on vanha uutinen, jos samasta paikasta juuri soi hyökkäysvaroitus.
    const playable = freshLog.filter((e) => {
      const k = e.msg?.k;
      return !k || !(CLIMATE_LOG_KINDS.has(k) || ATTACK_LOG[k] || (NEARBY_LOG_KINDS.has(k) && this.alarms.recent(view.tick, e.at)));
    });
    if (!playable.length) return;
    // Jos samalla askeleella tulee useampi merkintä, valitaan tärkein: oman puolen kuninkaan kaatuminen ennen muita.
    if (playable.some((e) => e.msg && KING_LOST.has(e.msg.k))) { this.sink.play('noticeBad'); return; }
    const lost = playable.find((e) => e.msg?.k === 'buildingDestroyed'), near = playable.find((e) => e.msg && NEARBY_LOG_KINDS.has(e.msg.k));
    const warned = lost ?? near;
    if (warned) { this.sink.play(lost ? 'buildingLost' : 'enemySpotted', warned.at ? { pan: panTo(warned.at, cam) } : undefined); return; }
    const chosen = playable.find((e) => e.tone === 'bad')
      ?? playable.find((e) => e.tone === 'good')
      ?? playable[playable.length - 1]!;
    this.sink.play(chosen.tone === 'bad' ? 'noticeBad' : chosen.tone === 'good' ? 'noticeGood' : 'noticeInfo');
  }

  /** Hienovarainen marssi-/kavioääni kameraa lähimmille liikkuville joukoille. */
  private checkAmbientMovement(view: GameView, cam: CameraView): void {
    if (view.tick - this.lastStepTick < 10) return;

    let best: { kind: UnitKind; pos: Vec; gain: number; rowing: boolean } | null = null;
    let movers = 0;

    const consider = (kind: UnitKind, x: number, y: number, px: number, py: number, burrowed = false, rowing = false): void => {
      if (burrowed) return;
      if (Math.hypot(x - px, y - py) < 0.025) return;
      const mix = spatialize({ x, y }, cam);
      if (mix.gain < 0.25) return;
      movers++;
      if (!best || mix.gain > best.gain) best = { kind, pos: { x, y }, gain: mix.gain, rowing };
    };

    for (const u of view.own) {
      if (!u.live || u.aboard) continue; // kyydissä oleva ei astele
      consider(u.kind, u.x, u.y, u.px, u.py, u.burrowed, !!u.rowing);
    }
    for (const e of view.enemies) {
      consider(e.kind, e.x, e.y, e.px, e.py, false, !!e.rowing);
    }

    if (!best) return;
    this.lastStepTick = view.tick;
    const picked = best as { kind: UnitKind; pos: Vec; gain: number; rowing: boolean };
    const sfx: SfxName = picked.rowing ? 'rowing' : isShip(picked.kind) ? 'shipSail' : picked.kind === 'pigeon' || picked.kind === 'griffinRider' ? 'pigeonWings' : AIRCRAFT.has(picked.kind) ? 'airHum' : picked.kind === 'giant' ? 'giantStep' : HOOF_KINDS.has(picked.kind) ? 'hoofStep' : 'marchStep';
    // Useampi joukko marssii hieman täyteläisemmin, mutta ääni pysyy aina hillittynä.
    const groupScale = Math.min(1.15, 0.72 + Math.min(movers, 6) * 0.07);
    this.sink.playWorld(sfx, picked.pos, cam, { gain: groupScale, ...(picked.kind === 'griffinRider' ? { pitch: 0.5 } : null) }); // griipin siivet ovat isot ja matalat
  }

  /** Työläisten hakkuu-, louhinta- ja vasarointiäänet ruudulla. */
  private checkAmbientWork(view: GameView, cam: CameraView): void {
    if (view.tick - this.lastWorkTick < 15) return;

    let best: { job: NonNullable<OwnView['job']>; pos: Vec; gain: number } | null = null;
    for (const u of view.own) {
      if (!u.live || !u.job) continue;
      // Liikkeessä oleva työläinen ei vielä hakkaa tai louhi.
      if (Math.hypot(u.x - u.px, u.y - u.py) > 0.03) continue;
      const mix = spatialize(u, cam);
      if (mix.gain < 0.28) continue;
      if (!best || mix.gain > best.gain) best = { job: u.job, pos: { x: u.x, y: u.y }, gain: mix.gain };
    }

    if (!best) return;
    this.lastWorkTick = view.tick;
    const sfx: SfxName = best.job === 'wood' ? 'chopWood' : best.job === 'gold' ? 'mineGold' : 'hammerBuild';
    this.sink.playWorld(sfx, best.pos, cam, { gain: 0.8 });
  }

  private snapshot(view: GameView): void {
    this.prevTick = view.tick;
    this.prevRazed = view.razed ?? [];
    this.prevOwn.clear();
    for (const u of view.own) {
      this.prevOwn.set(u.id, {
        id: u.id, kind: u.kind, x: u.x, y: u.y, hp: u.hp, live: u.live,
        burrowed: u.burrowed, hidden: u.hidden, thrall: u.thrall !== null, busy: Boolean(u.busy), cargo: u.cargo?.length ?? 0, rowing: !!u.rowing, submerged: !!u.submerged,
      });
    }
    this.prevPoses.clear();
    for (const u of seenUnits(view)) this.prevPoses.set(u.id, { stunned: !!u.stunned, landed: !!u.landed });
    this.prevSeaMines = new Set(view.seaMines?.map((m) => m.id));
    this.prevAreas = new Map(view.spellAreas?.map((a) => [a.id, a.cracking]));
    this.prevLights = view.lights;
    this.prevEnemies.clear();
    for (const e of view.enemies) {
      this.prevEnemies.set(e.id, { id: e.id, kind: e.kind, x: e.x, y: e.y, hp: e.hp, maxHp: e.maxHp });
    }
    this.prevBuildings.clear();
    for (const b of view.buildings) {
      this.prevBuildings.set(b.id, { id: b.id, kind: b.kind, x: b.x, y: b.y, size: b.size, hp: b.hp, progress: b.progress });
    }
    this.prevEnemyBuildings.clear();
    for (const b of view.enemyBuildings) {
      this.prevEnemyBuildings.set(b.id, { id: b.id, kind: b.kind, x: b.x, y: b.y, size: b.size, hp: b.hp, progress: b.progress });
    }
    this.prevUpgrades = upgradeCount(view);
    this.prevIsNight = view.climate ? view.climate.isNight : null;
    this.prevThawWarning = Boolean(view.climate?.thawWarning);
    const last = view.log[view.log.length - 1];
    if (last && last.id > this.lastLogId) this.lastLogId = last.id;
  }
}
