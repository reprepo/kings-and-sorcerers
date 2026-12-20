// Saaristotutoriaalin vaiheiden pohja: yhteiset apurit (tutorial-steps.ts) ja meren, saarten ja laivojen omat (SeaKit).
// Luvut ovat omissa tiedostoissaan (tutorial-sea-ch1..4.ts) ja ohjaaja tiedostossa tutorial-sea.ts.
import { planningMap } from './belief';
import { canPlaceOn } from './buildings';
import { isMain, isShip } from './data';
import { makeOrder, receiveOrder } from './orders';
import { slotsAround } from './path';
import { islandAt, isSea } from './regions';
import { HARBOUR, HOME_SEA, ISLANDS, KNOWLEDGE_SPOT, MEADOW, PLAYER_BASE, type SeaIsland } from './tutorial-sea-map';
import { StepKit, chk, type FoeOptions, type StepCard, type StepNeed, type TutorialStep } from './tutorial-steps';
import { idx, inMap, type BuildingKind, type Faction, type TutorialPermissions, type Vec } from './types';
import { flies } from './units';
import { dist, type Building, type Unit, type World } from './world';

/** Vaiheiden järjestys ja tunnisteet. Indeksi on TutorialState.stepIndex. */
export const SEA_STEPS = [
  'row', 'shipyard', 'transport', 'sea_orders',
  'convoy', 'enemy_landing', 'ship_repair', 'sea_forgery', 'special_ship',
  'air_defense', 'air_complex', 'air_battle', 'island_capture',
  'winter_ice', 'bombardment', 'final_battle',
] as const;
export type SeaStepId = (typeof SEA_STEPS)[number];
export const seaStep = (id: SeaStepId): number => SEA_STEPS.indexOf(id);
export const SEA_FINALE = SEA_STEPS.length - 1;

export type SeaNeed = StepNeed;
export type SeaCard = StepCard;
export type SeaStep = TutorialStep<SeaKit, SeaStepId>;
export { chk, type FoeOptions };

const STRAY_SECONDS = 5;

export class SeaKit extends StepKit {
  /** Montako sekuntia viestinviejä on ollut joutilaana yhteyden ulkopuolella (recallMessengers). */
  private strays = new Map<number, number>();

  constructor(w: World, faction: Faction, perms: () => TutorialPermissions) {
    super(w, faction, perms, { name: 'Saaristotutoriaali', mapKind: 'archipelago', base: PLAYER_BASE, meadow: MEADOW, knowledge: KNOWLEDGE_SPOT });
  }

  /** Noblella sukellusvene, Brutella tulilaiva. */
  get specialShip(): 'fireShip' | 'submarine' { return this.faction === 'brute' ? 'fireShip' : 'submarine'; }

  /** Kehitys, jonka se vaatii viisaiden tornissa. */
  get specialResearch(): 'explosives' | 'diving' { return this.faction === 'brute' ? 'explosives' : 'diving'; }

  /** Pelaajan valmis päärakennus, joka on annetulla saarella. */
  mainOn(island: SeaIsland): Building | undefined {
    return this.w.buildings.find((b) => b.owner === 0 && b.hp > 0 && b.done && isMain(b.kind) && this.islandOf({ x: b.x + 1.5, y: b.y + 1.5 }) === island);
  }

  // ---- Paikat ----

  islandOf(p: Vec): SeaIsland | null {
    const id = islandAt(this.w.regions, p);
    if (id === 0) return null;
    for (const key of Object.keys(ISLANDS) as SeaIsland[]) if (islandAt(this.w.regions, ISLANDS[key].at) === id) return key;
    return null;
  }
  /** Seisooko joukko saaren maalla (ei kyydissä, ei soutamassa, ei ilmassa). */
  ashore(u: Unit, island: SeaIsland): boolean {
    return u.aboard === 0 && !u.rowing && !isShip(u.kind) && !flies(u.kind) && this.islandOf(u) === island;
  }
  /** Lähin vesiruutu pisteen luota (laivojen synnyinpaikat ja käskyt). */
  seaNear(p: Vec): Vec {
    return slotsAround(this.w.ground[0]!, p, 1, undefined, false, 'sail')[0] ?? p;
  }

  /**
   * Kertoo pelaajalle joukoista, jotka purettiin maihin yhteyden ulkopuolella. Muuten ne näkyisivät hänelle yhä kyydissä
   * olevina, eikä niitä voisi valita eikä käskeä ennen kuin komentaja tulee niiden luo.
   */
  noteLandings(): void {
    const b = this.me.belief;
    if (!b) return;
    for (const g of b.ghosts.values()) {
      const u = g.live || g.aboard === 0 ? undefined : this.w.byId.get(g.id);
      if (u && !u.dead && u.aboard === 0) this.tellWhere(u);
    }
  }
  /**
   * Toiselle saarelle yhteyden ulkopuolelle jäänyt joutilas viestinviejä soutaa kotiin. Näin käy, kun kuningas käskee laivasta ja
   * purjehtii pois: ilman tätä ainoa viestinviejä jäisi saarelle, eikä yksikään kaukainen käsky lähtisi enää matkaan.
   * Kutsutaan kerran sekunnissa.
   */
  recallMessengers(): void {
    const b = this.me.belief;
    if (!b) return;
    for (const u of this.own('messenger')) {
      const stray = !u.courier && !u.active && u.aboard === 0 && !b.ghosts.get(u.id)?.live && !this.ashore(u, 'home');
      const idle = stray ? (this.strays.get(u.id) ?? 0) + 1 : 0;
      this.strays.set(u.id, idle);
      if (idle < STRAY_SECONDS) continue;
      this.strays.delete(u.id);
      receiveOrder(this.w, u, makeOrder(this.w, 0, { unitIds: [u.id], kind: 'move', points: [PLAYER_BASE] }, [u], planningMap(b)));
    }
  }

  protected override siteFor(kind: BuildingKind, near: Vec): Vec { return kind === 'shipyard' ? this.yardSpot(near) : super.siteFor(kind, near); }
  ensureShipyard(): Building { return this.ensureBuilding('shipyard', HARBOUR); }
  /** Telakan paikka pisteen lähellä: sääntöjen mukainen, kokonaan maalla jos mahdollista. */
  yardSpot(near: Vec): Vec {
    const w = this.w, N = w.mapSize, g = w.ground[0]!;
    let best: Vec = { x: 24, y: 58 }, score = Infinity;
    for (let y = Math.floor(near.y) - 8; y <= near.y + 8; y++) for (let x = Math.floor(near.x) - 8; x <= near.x + 8; x++) {
      if (canPlaceOn(g, 'shipyard', { x, y }, 'archipelago') !== 'ok') continue;
      let wet = 0;
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) if (inMap(x + dx, y + dy, N) && isSea(g[idx(x + dx, y + dy, N)]!)) wet++;
      const s = dist({ x: x + 1.5, y: y + 1.5 }, near) + wet;
      if (s < score) { best = { x, y }; score = s; }
    }
    return best;
  }
  /** Vähintään n sotilasta saarella: puuttuvat siirretään oman saaren sotilaista tai luodaan. Kuningas ja velho eivät lähde. */
  ensureSoldiersOn(island: SeaIsland, n: number, near: Vec): void {
    const isSoldier = (u: Unit): boolean => u.kind === 'swordsman' || u.kind === 'spearman' || u.kind === 'archer' || u.kind === 'cavalry';
    let have = this.own().filter((u) => isSoldier(u) && this.ashore(u, island)).length;
    for (const u of this.own().filter((o) => isSoldier(o) && !this.ashore(o, island))) {
      if (have >= n) break;
      this.place(u, this.freeSpot(u.kind, near));
      have++;
    }
    for (; have < n; have++) { this.foodRoom(2); this.giveUnit('swordsman', near); }
    this.syncBelief();
  }

  /** Vihollisen pystyssä olevat rakennukset annetulla saarella. */
  foeBuildings(island: SeaIsland): Building[] {
    return this.w.buildings.filter((b) => b.owner === 1 && b.hp > 0 && this.islandOf({ x: b.x + b.size / 2, y: b.y + b.size / 2 }) === island);
  }
  /** Kuningas on merellä, jos hän ei ole millään saarella. */
  protected override adrift(p: Vec): boolean { return this.islandOf(p) === null; }

  /** Laivojen odotuspaikka telakan edustalla. */
  get harbourSea(): Vec { return HOME_SEA; }
}
