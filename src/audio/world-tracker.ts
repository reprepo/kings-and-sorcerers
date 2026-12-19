// Pelimaailman ääniseuraaja: vertailee peräkkäisiä GameView-näkymiä ja laukaisee
// taistelu-, liike-, rakennus-, koulutus-, loitsu- ja ilmoitusäänet.
import { AIRCRAFT, isShip } from '../sim/data';
import { T, TPS, type BuildingKind, type GameView, type HitView, type OwnView, type UnitKind, type Vec } from '../sim/types';
import type { PlayOptions, SfxName } from './sfx';
import { spatialize, type CameraView } from './spatial';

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
  volley: 'rapidGun',
  rocket: 'rocket',
};

const HOOF_KINDS: ReadonlySet<UnitKind> = new Set(['cavalry', 'scout', 'messenger', 'minicommander']);
/** Hyökkäysvaroituksen jäähdytys simulaatioaskelina (11 s @ 20 TPS). */
export const UNDER_ATTACK_COOLDOWN_TICKS = 11 * TPS;
const CLIMATE_LOG_KINDS: ReadonlySet<string> = new Set(['dawnBroke', 'nightFell', 'iceThawWarning']);
const ATTACK_LOG_KINDS: ReadonlySet<string> = new Set(['kingAttacked', 'buildingAttacked', 'allyAttacks']);

const center = (b: { x: number; y: number; size: number }): Vec => ({ x: b.x + b.size / 2, y: b.y + b.size / 2 });
/** Laivan tykit, jotka osuvat heti (ei lentävää ammusta): ääni sen mukaan, kuka ampui. */
const SHIP_GUN_SFX: Partial<Record<UnitKind, SfxName>> = { fighterShip: 'shipGun', antiAirShip: 'shipGun', transportShip: 'shipGun', flagship: 'broadside' };
/** Railon rikkoutumisen ääni enintään näin usein (askelina): laiva rikkoo jäätä joka askeleella. */
const ICE_CRACK_TICKS = 8;

/** Näkyvä laiva iskun lähtöpisteessä (oma, liittolaisen tai vihollisen), jos sellainen on. */
export function shooterShip(view: Pick<GameView, 'own' | 'allyUnits' | 'enemies'>, from: Vec): UnitKind | null {
  let best: UnitKind | null = null, d = 0.9;
  const near = (k: UnitKind, x: number, y: number): void => { const q = Math.hypot(x - from.x, y - from.y); if (isShip(k) && q < d) { d = q; best = k; } };
  for (const u of view.own) if (u.live && !u.aboard) near(u.kind, u.x, u.y);
  for (const a of view.allyUnits) near(a.kind, a.x, a.y);
  for (const e of view.enemies) near(e.kind, e.x, e.y);
  return best;
}

/** Iskun ääni: laivojen tykit ja tulilaivan räjähdys erotetaan muista. air = kohde on lentävä. */
export function hitSound(h: HitView, shooter: UnitKind | null, air: boolean, wet: boolean): SfxName {
  if (h.kind === 'fireball' && h.from.x === h.to.x && h.from.y === h.to.y && shooter === 'fireShip') return 'fireShipBlast';
  if (h.kind === 'cannon' && h.z === undefined && shooter && SHIP_GUN_SFX[shooter]) return air ? 'flak' : SHIP_GUN_SFX[shooter]!;
  if (h.kind === 'cannon' && h.splash > 0 && wet) return 'waterSplash';
  return HIT_SFX[h.kind];
}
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

export class WorldAudioTracker {
  private initialized = false;
  private prevTick = -1;
  private prevOwn = new Map<number, PrevOwn>();
  private prevEnemies = new Map<number, PrevEnemy>();
  private prevBuildings = new Map<number, PrevBuilding>();
  private prevEnemyBuildings = new Map<number, PrevBuilding>();
  private prevShots = new Set<number>(); // jo kuullut ammukset
  private prevRazed: readonly number[] = []; // omat kohteet, joita omat joukot tuhosivat käskystä
  private prevUpgrades = { weapons: 0, armor: 0 };
  private prevIsNight: boolean | null = null;
  private prevThawWarning = false;
  private lastLogId = -1;
  private lastStepTick = -100;
  private lastWorkTick = -100;
  private lastUnderAttackTick = -UNDER_ATTACK_COOLDOWN_TICKS;
  private lastCrackTick = -100;

  constructor(private sink: WorldSoundSink) {}

  reset(): void {
    this.initialized = false;
    this.prevTick = -1;
    this.prevOwn.clear();
    this.prevEnemies.clear();
    this.prevBuildings.clear();
    this.prevEnemyBuildings.clear();
    this.prevShots.clear();
    this.prevRazed = [];
    this.prevUpgrades = { weapons: 0, armor: 0 };
    this.prevIsNight = null;
    this.prevThawWarning = false;
    this.lastLogId = -1;
    this.lastStepTick = -100;
    this.lastWorkTick = -100;
    this.lastUnderAttackTick = -UNDER_ATTACK_COOLDOWN_TICKS;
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
    let underAttackPlayed = false;
    const stepped = view.tick > this.prevTick;
    if (stepped) {
      this.checkHits(view, cam);
      this.checkShots(view, cam);
      this.checkIceBreaks(view, cam);
      this.checkClimate(view);
      this.checkUnits(view, cam);
      this.checkBuildings(view, cam);
      this.checkUpgrades(view);
      this.checkAmbientMovement(view, cam);
      this.checkAmbientWork(view, cam);
      underAttackPlayed = this.checkUnderAttack(view, freshLog);
    }
    this.checkLog(view, freshLog, underAttackPlayed);
    this.snapshot(view);
  }

  private checkHits(view: GameView, cam: CameraView): void {
    if (!view.hits.length) return;
    // Priorisoidaan näyttävimmät ja kameraa lähimmät iskut, jos samalla askeleella on paljon osumia.
    const hits = view.hits.length <= 6
      ? view.hits
      : [...view.hits].sort((a, b) =>
          Math.hypot(a.to.x - cam.x, a.to.y - cam.y) - Math.hypot(b.to.x - cam.x, b.to.y - cam.y)).slice(0, 6);
    const N = Math.round(Math.sqrt(view.chart.terrain.length));
    const wet = (p: Vec): boolean => view.chart.terrain[Math.floor(p.y) * N + Math.floor(p.x)] === T.WATER;
    for (const h of hits) {
      const pos = h.kind === 'arrow' || h.kind === 'bolt' || h.kind === 'gun' ? { x: (h.from.x + h.to.x) / 2, y: (h.from.y + h.to.y) / 2 } : h.to;
      const ship = h.kind === 'cannon' || h.kind === 'fireball' ? shooterShip(view, h.from) : null;
      const air = ship !== null && [...view.enemies, ...view.own].some((u) => AIRCRAFT.has(u.kind) && Math.hypot(u.x - h.to.x, u.y - h.to.y) < 0.6);
      const sfx = hitSound(h, ship, air, wet(h.to));
      // Lippulaivan pikatykki ja laivan tykki kuuluvat ampujan kohdalta, osuma vain hiljaa perillä.
      if (sfx === 'shipGun' || sfx === 'broadside' || sfx === 'rapidGun') { this.sink.playWorld(sfx, h.from, cam); continue; }
      this.sink.playWorld(sfx, pos, cam);
    }
  }

  /** Tykki jysähtää jo laukaistessa. Räjähdys kuuluu vasta osumasta (checkHits). */
  private checkShots(view: GameView, cam: CameraView): void {
    const shots = view.shots ?? [];
    for (const s of shots) {
      if (s.kind === 'cannon' && s.from && !this.prevShots.has(s.id) && Math.hypot(s.x - s.from.x, s.y - s.from.y) <= 3) {
        // Taistelulaivan raskas tykki jyrähtää laivatykin tapaan.
        if (shooterShip(view, s.from) === 'battleship') this.sink.playWorld('broadside', s.from, cam, { gain: 0.8 });
        else this.sink.playWorld('cannon', s.from, cam, { gain: 0.6 });
      }
    }
    this.prevShots = new Set(shots.map((s) => s.id));
  }

  private checkIceBreaks(view: GameView, cam: CameraView): void {
    const breaks = view.iceBreaks;
    if (!breaks || !breaks.length) return;
    // Laivan rikkoma railo rouskuu hillitysti ja harvakseltaan. Jos joku hukkuu, kuuluu täysi murtuminen.
    const leads = breaks.filter((b) => b.lead && b.drowned === 0), rest = breaks.filter((b) => !b.lead || b.drowned > 0);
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

  private checkUnits(view: GameView, cam: CameraView): void {
    const ownIds = new Set<number>();
    const enemyIds = new Set<number>();
    for (const u of view.own) ownIds.add(u.id);
    for (const e of view.enemies) enemyIds.add(e.id);

    // Uudet yksiköt, loitsut ja M.O.L.E:n kaivautuminen
    for (const u of view.own) {
      const prev = this.prevOwn.get(u.id);
      if (!prev) {
        if (u.thrall) {
          this.sink.playWorld('spellMindControl', u, cam);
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
      this.sink.playWorld(isShip(prev.kind) ? 'shipSink' : 'unitDeath', prev, cam);
    }

    // Näkyvissä kaatuneet viholliset
    for (const prev of this.prevEnemies.values()) {
      if (enemyIds.has(prev.id) || ownIds.has(prev.id)) continue;
      if (!inLights(prev, view.lights)) continue;
      const hitNear = view.hits.some((h) => h.kind !== 'heal' && Math.hypot(h.to.x - prev.x, h.to.y - prev.y) <= Math.max(1.5, h.splash + 1));
      // Vihollisen sukellusvene katoaa näkyvistä myös sukeltaessaan: uppoaminen kuuluu vain, jos siihen osui juuri nyt.
      if (prev.kind === 'submarine' ? hitNear : prev.hp < prev.maxHp || hitNear) {
        this.sink.playWorld(isShip(prev.kind) ? 'shipSink' : 'unitDeath', prev, cam);
      }
    }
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
    if (view.upgrades.weapons > this.prevUpgrades.weapons || view.upgrades.armor > this.prevUpgrades.armor) {
      this.sink.play('upgradeComplete');
    }
  }

  private checkUnderAttack(view: GameView, freshLog: GameView['log']): boolean {
    if (view.result !== null) return false;
    if (view.tick - this.lastUnderAttackTick < UNDER_ATTACK_COOLDOWN_TICKS) return false;

    let attacked = false;
    const razed = new Set([...this.prevRazed, ...(view.razed ?? [])]); // itse käsketty tuhoaminen ei ole hyökkäys

    // 1. Oma elävä yksikkö (ei hallittu vihollinen) menetti elinvoimaa.
    for (const u of view.own) {
      if (!u.live || u.thrall || razed.has(u.id)) continue;
      const prev = this.prevOwn.get(u.id);
      if (prev && prev.live && u.hp < prev.hp) {
        attacked = true;
        break;
      }
    }

    // 2. Oma valmis rakennus menetti elinvoimaa.
    if (!attacked) {
      for (const b of view.buildings) {
        if (b.progress < 1 || razed.has(b.id)) continue;
        const prev = this.prevBuildings.get(b.id);
        if (prev && b.hp < prev.hp) {
          attacked = true;
          break;
        }
      }
    }

    // 3. Oma elävä yksikkö kaatui suoraan osumaan näköetäisyydellä (ei jäähän hukkumalla).
    if (!attacked && view.hits.length > 0) {
      const ownIds = new Set(view.own.map((u) => u.id));
      for (const prev of this.prevOwn.values()) {
        if (!prev.live || prev.thrall || (prev.kind === 'messenger' && prev.busy)) continue;
        if (ownIds.has(prev.id) || razed.has(prev.id)) continue;
        const drowned = view.iceBreaks?.some((br) => Math.hypot(br.x - prev.x, br.y - prev.y) <= 1.2) ?? false;
        if (drowned) continue;
        const hitNear = view.hits.some((h) => h.kind !== 'heal' && Math.hypot(h.to.x - prev.x, h.to.y - prev.y) <= Math.max(1.5, h.splash + 1));
        if (hitNear) {
          attacked = true;
          break;
        }
      }
    }

    // 4. Loki-ilmoitus kuninkaan tai rakennuksen kimppuun hyökkäämisestä.
    if (!attacked) {
      attacked = freshLog.some((e) => e.msg && ATTACK_LOG_KINDS.has(e.msg.k));
    }

    if (!attacked) return false;
    this.lastUnderAttackTick = view.tick;
    this.sink.play('underAttack');
    return true;
  }

  private checkLog(view: GameView, freshLog: GameView['log'], underAttackPlayed: boolean): void {
    if (!freshLog.length) return;
    // Ottelun päättyessä soitetaan erillinen voitto-/tappiofanfaari, ei lokiääntä päälle.
    if (view.result !== null) return;
    // Ilmastoviesteillä on omat äänet; samalla askeleella soinut hyökkäysvaroitus korvaa lokivaroituksen.
    const playable = freshLog.filter((e) => {
      const k = e.msg?.k;
      if (!k) return true;
      if (CLIMATE_LOG_KINDS.has(k)) return false;
      if (underAttackPlayed && ATTACK_LOG_KINDS.has(k)) return false;
      return true;
    });
    if (!playable.length) return;
    // Jos samalla askeleella tulee useampi merkintä, valitaan tärkein.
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
    const sfx: SfxName = picked.rowing ? 'rowing' : isShip(picked.kind) ? 'shipSail' : AIRCRAFT.has(picked.kind) ? 'airHum' : picked.kind === 'giant' ? 'giantStep' : HOOF_KINDS.has(picked.kind) ? 'hoofStep' : 'marchStep';
    // Useampi joukko marssii hieman täyteläisemmin, mutta ääni pysyy aina hillittynä.
    const groupScale = Math.min(1.15, 0.72 + Math.min(movers, 6) * 0.07);
    this.sink.playWorld(sfx, picked.pos, cam, { gain: groupScale });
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
    this.prevUpgrades = { weapons: view.upgrades.weapons, armor: view.upgrades.armor };
    this.prevIsNight = view.climate ? view.climate.isNight : null;
    this.prevThawWarning = Boolean(view.climate?.thawWarning);
    const last = view.log[view.log.length - 1];
    if (last && last.id > this.lastLogId) this.lastLogId = last.id;
  }
}
