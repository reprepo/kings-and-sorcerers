// KAIKKI pelin kuvat nimettyinä tekstuureina. Muu piirtokoodi pyytää kuvia vain täältä.
//
// Kuvan vaihtaminen tiedostoksi: laita tiedosto kansioon public/art ja lisää rivi IMAGES-tauluun, esim.
//   'tree.0.colour': '/art/puu1.png',
// Kuva venytetään samaan laatikkoon (DEFS: w x h), joten pidä sivusuhde ja jätä tausta läpinäkyväksi.
// Ankkuri (ax, ay) on kohta, joka osuu ruudun keskelle: puulla tyvi, yksiköllä jalat.
import '@fontsource/im-fell-english/latin-400.css';
import { CanvasSource, Rectangle, Texture } from 'pixi.js';
import type { BuildingKind, Faction, SeaSide, SnowMarkKind, UnitKind } from '../sim/types';
import { BUILDINGS } from '../sim/data';
import { drawFolk, type Folk } from './casters';
import { drawCivic, type Civic } from './civic';
import { AIR_BOX, drawAircraft, FLAPS, flaps } from './aircraft';
import { drawAirComplex, drawRocketTower } from './airfield';
import * as d from './drawings';
import * as e from './effects-art';
import { drawManaFountain } from './fountain';
import { drawShipyard, HARBOUR_BOX, type DockArt } from './harbour';
import * as m from './magic-art';
import * as n from './naval-art';
import type { Ctx } from './pen';
import { drawFuturisticTech } from './radio';
import { CARGO_SHIPS, CREW_LEVELS, DIVED_BOX, drawRipple, drawRowboat, drawShip, drawSubmarineDived, drawWake, ROWBOAT, SHIP_BOX, SHIP_KINDS, WAKES, type CargoShip, type Rower } from './ships';
import * as s from './structures';
import * as t from './towers';
import { drawSwing, drawTroop, SWINGS, type Troop } from './troops';
import * as w from './workshops';

export { SPLASHES } from './naval-art';
export const WRECKS = 2;
export const TREES = 6, MOUNTAINS = 5, HOUSES = 4, TUFTS = 3, WAVES = 2, DASHES = 3, TRAILS = 3, BLASTS = 2, FIREBALLS = 3;

type Look = d.Look;
export type UnitLook = d.UnitLook;
export type Stage = s.Stage;
type Side = 'own' | 'enemy';
/** Vain yhdelle factionille kuuluvat erikoisyksiköt. Kaikilla muilla on oma Brute- ja Noble-mallinsa. */
type Special = 'giant' | 'flyingWagon' | 'spy' | 'mole' | 'fireShip' | 'submarine';
type Common = Exclude<UnitKind, Special>;
export type ArtName =
  | `${'tree' | 'mountain' | 'house' | 'tuft' | 'wave'}.${number}.${Look}`
  | `tree.${number}.${'autumn' | 'winter' | 'spring'}`
  | `mountain.${number}.winter` | `house.${number}.winter`
  | `tuft.${number}.${'autumn' | 'spring'}`
  | `snowmark.${SnowMarkKind}`
  | `bridge.${Look}` | `mine.${Look}` | `mineEmpty.${Look}` | `stump.${Look}`
  // Työmaan vaiheet, valmiit rakennukset sekä muurit ja portit aina factionin mukaan.
  | `site.${number}.${Faction}.${Look}` | `building.${BuildingKind}.${Faction}.${'frame' | 'almost'}.${Look}`
  | `building.${BuildingKind}.${Faction}.${Side}.${Look}`
  // Telakka merenpuoleisen sivun mukaan (länsi = itä peilattuna)
  | `building.shipyard.${Faction}.${'frame' | 'almost' | Side}.${Look}.${DockArt}`
  // Muurin numero: naapurit pohjoisessa 1, idässä 2, etelässä 4, lännessä 8
  | `wall.${number}.${Faction}.${'low' | Side}.${Look}` | `gate.${'h' | 'v'}.${Faction}.${'low' | Side}.${Look}`
  | `unit.${Special}.${UnitLook}` | `unit.${Common}.${Faction}.${UnitLook}`
  | `unit.worker.${Faction}.busy${'' | '.enemy'}` | `unit.worker.${Faction}.${'wood' | 'build'}.${'own' | 'ghost'}`
  | `unit.mole.under.${'own' | 'ghost'}` | `unit.catapult.brute.swing.${number}.${'own' | 'enemy'}`
  // Siipien räpytys: hävittäjät ja Bruten pommittaja, vain näkyvissä olevat
  | `unit.${'fighter' | 'bomber'}.${Faction}.flap${number}.${'own' | 'enemy'}`
  // Laivat: kyydissä olevat näkyvät omassa laivassa, soutava lähetti tai scout veneessä (kaksi airojen asentoa), vana ja vesirengas.
  | `unit.${CargoShip}.${Faction}.own.crew${number}` | `unit.${Rower}.${Faction}.row${0 | 1}.${UnitLook}` | `wake.${number}` | 'ripple'
  // Sukelluksissa oleva sukellusvene omistajalle ja liittolaiselle
  | 'unit.submarine.dived'
  | `stop.${'sent' | 'preview'}.${d.StopIcon}` | `digit.${number}` | 'glow'
  | `tool.${d.Tool}` | `carry.${'gold' | 'wood'}.${'own' | 'ghost'}` | `chips.${'gold' | 'wood' | 'stone'}`
  // Loitsut: kipinä, välähdys, parannus, hallinnan kehä ja merkki, valejoukon kupla ja valkoinen hohto. icon.* vain paneeliin.
  | 'spark' | 'magic.bolt' | 'energy.bolt' | 'magic.flash' | 'heal.bolt' | 'heal.cross' | 'ring.thrall' | 'badge.mind' | 'badge.looks' | 'glow.white' | `icon.${m.MagicIcon}`
  | 'smoke' | 'dust' | `flame.${number}` | 'ring.building'
  | 'ring' | 'badge.question' | 'badge.scroll' | 'badge.stop' | 'badge.mask' | 'arrow' | 'impact'
  | `splash.${number}` | 'foam' | `wreck.${number}` | 'badge.king' | 'aura.mark'
  | 'shot.cannon' | 'shot.stone' | 'shot.bomb' | 'shot.rocket' | 'tracer' | `shot.fireball.${number}` | `blast.${number}` | `fire.blast.${number}` | 'clods' | 'scorch' | 'muzzle' | `trail.${number}`
  | `route.dash.${number}` | 'route.halo' | `goal.preview.${'move' | 'attack' | 'fight'}`
  | `flag.rally.${Faction}.${'pole' | 'cloth'}`
  | 'goal.move' | 'goal.attack' | 'goal.lie' | 'stamp.lie' | 'stamp.lie.en' | 'white' | 'shadow';
export type GroundName = 'ground.parchment' | 'ground.grass' | 'ground.water';

/** Kuvatiedostot, jotka korvaavat koodilla piirretyn kuvan. Puuttuva tai rikkinäinen kuva korvataan piirroksella. */
export const IMAGES: Partial<Record<ArtName | GroundName, string>> = {};

interface Def {
  w: number; h: number;     // piirroksen koordinaatisto
  px: number;               // tekstuurin pikseleitä yhtä yksikköä kohti
  ax: number; ay: number;   // ankkuri 0..1
  tiles: number;            // leveys ruutuina, kun mittakaava on 1
  draw: (c: Ctx) => void;
}

const DEFS = new Map<ArtName, Def>();
const LOOKS = ['ink', 'colour'] as const, SIDES = ['own', 'enemy'] as const, FACTIONS = ['brute', 'noble'] as const;
const def = (name: ArtName, w: number, h: number, px: number, ax: number, ay: number, tiles: number, draw: Def['draw']): void => {
  DEFS.set(name, { w, h, px, ax: ax / w, ay: ay / h, tiles, draw });
};
const times = (n: number, f: (i: number) => void): void => { for (let i = 0; i < n; i++) f(i); };

for (const look of LOOKS) {
  times(TREES, (i) => def(`tree.${i}.${look}`, 128, 128, 1.25, 64, 112, 1.72, (c) => d.drawTree(c, look, i)));
  times(MOUNTAINS, (i) => def(`mountain.${i}.${look}`, 192, 160, 1.25, 96, 138, 2.1, (c) => d.drawMountain(c, look, i)));
  times(HOUSES, (i) => def(`house.${i}.${look}`, 128, 128, 1.5, 64, 100, 1.75, (c) => d.drawHouse(c, look, i)));
  times(TUFTS, (i) => def(`tuft.${i}.${look}`, 64, 48, 1, 32, 36, 0.6, (c) => d.drawTuft(c, look, i)));
  times(WAVES, (i) => def(`wave.${i}.${look}`, 64, 48, 1, 32, 28, 0.85, (c) => d.drawWave(c, look, i)));
  def(`mine.${look}`, 256, 256, 1.2, 128, 152, 3, (c) => s.drawMine(c, look));
  def(`mineEmpty.${look}`, 256, 256, 1.2, 128, 152, 3, (c) => s.drawMine(c, look, true));
  def(`stump.${look}`, 64, 48, 1, 32, 38, 0.62, (c) => s.drawStump(c, look));
  def(`bridge.${look}`, 384, 192, 1.1, 192, 96, 4, (c) => d.drawBridge(c, look));
}
for (const season of ['autumn', 'winter', 'spring'] as const) {
  times(TREES, (i) => def(`tree.${i}.${season}`, 128, 128, 1.25, 64, 112, 1.72, (c) => d.drawTree(c, 'colour', i, season)));
}
times(MOUNTAINS, (i) => def(`mountain.${i}.winter`, 192, 160, 1.25, 96, 138, 2.1, (c) => d.drawMountain(c, 'colour', i, true)));
times(HOUSES, (i) => def(`house.${i}.winter`, 128, 128, 1.5, 64, 100, 1.75, (c) => d.drawHouse(c, 'colour', i, true)));
for (const season of ['autumn', 'spring'] as const) {
  times(TUFTS, (i) => def(`tuft.${i}.${season}`, 64, 48, 1, 32, 36, 0.6, (c) => d.drawTuft(c, 'colour', i, season)));
}
for (const kind of ['foot', 'hoof', 'wheel', 'heavy', 'scuff', 'blood', 'arrow', 'scorch'] as const) {
  const tiles = kind === 'wheel' ? 0.92 : kind === 'heavy' ? 0.88 : kind === 'scuff' || kind === 'scorch' ? 1.15 : kind === 'arrow' ? 0.82 : 0.68;
  def(`snowmark.${kind}`, 64, 64, 1, 32, 32, tiles, (c) => d.drawSnowMark(c, kind));
}

// ---- Rakennukset ---- Ankkuri on rakennuksen ruutujen keskikohta.
interface House { w: number; h: number; ay: number; tiles: number; px: number; draw: (c: Ctx, st: s.Style, stage: Stage) => void }
const BIG = { w: 320, h: 320, ay: 200, tiles: 4.1, px: 1.1 }, SMALL = { w: 256, h: 256, ay: 150, tiles: 2.9, px: 1 }, TALL = { w: 256, h: 336, ay: 230, tiles: 2.9, px: 1 };
const HOUSE: Record<Exclude<BuildingKind, 'wall' | 'gate' | 'shipyard'>, House> = {
  main: { ...BIG, draw: s.drawTownHall }, fortress: { ...BIG, draw: s.drawFortress }, castle: { ...BIG, draw: s.drawCastle },
  barracks: { ...BIG, draw: s.drawBarracks }, workshop: { ...BIG, draw: w.drawWorkshop },
  farm: { ...SMALL, draw: s.drawFarm }, lumberMill: { ...SMALL, draw: w.drawLumberMill }, blacksmith: { ...SMALL, draw: w.drawBlacksmith },
  manaFountain: { ...SMALL, draw: drawManaFountain },
  futuristicTech: { ...BIG, draw: drawFuturisticTech },
  scoutTower: { w: 128, h: 288, ay: 222, tiles: 1.45, px: 1.1, draw: t.drawScoutTower },
  archerTower: { ...TALL, draw: t.drawArcherTower }, cannonTower: { ...TALL, draw: t.drawCannonTower },
  airComplex: { ...BIG, draw: drawAirComplex }, rocketTower: { ...TALL, draw: drawRocketTower },
};
const DOCKS: readonly DockArt[] = ['e', 's', 'n'];
/** Telakan kuvan suunta: länsi on itä peilattuna. Tuntematon sivu piirretään itään. */
export const dockArt = (dock: SeaSide | undefined): DockArt => (dock === 's' || dock === 'n' ? dock : 'e');
const isBlock = (kind: BuildingKind): kind is 'wall' | 'gate' => kind === 'wall' || kind === 'gate';
for (const look of LOOKS) {
  for (const faction of FACTIONS) {
    const plain: s.Style = { look, enemy: false, faction };
    for (const [kind, f] of Object.entries(HOUSE) as [keyof typeof HOUSE, House][]) {
      const add = (name: ArtName, st: s.Style, stage: Stage): void => def(name, f.w, f.h, f.px, f.w / 2, f.ay, f.tiles, (c) => f.draw(c, st, stage));
      // Päivitysrakennukset (cannon tower, fortress, castle) syntyvät vain päivittämällä, joten niillä ei ole työmaan vaiheita.
      if (kind === 'main' || kind === 'farm' || kind === 'scoutTower') add(`site.${BUILDINGS[kind].size}.${faction}.${look}`, plain, 'site');
      if (kind !== 'cannonTower' && kind !== 'rocketTower' && kind !== 'fortress' && kind !== 'castle') for (const stage of ['frame', 'almost'] as const) add(`building.${kind}.${faction}.${stage}.${look}`, plain, stage);
      for (const side of SIDES) add(`building.${kind}.${faction}.${side}.${look}`, { look, enemy: side === 'enemy', faction }, 'done');
    }
    for (const dock of DOCKS) {
      const H = HARBOUR_BOX, add = (name: ArtName, st: s.Style, stage: Stage): void => def(name, H.w, H.h, H.px, H.w / 2, H.ay, H.tiles, (c) => drawShipyard(c, st, stage, dock));
      for (const stage of ['frame', 'almost'] as const) add(`building.shipyard.${faction}.${stage}.${look}.${dock}`, plain, stage);
      for (const side of SIDES) add(`building.shipyard.${faction}.${side}.${look}.${dock}`, { look, enemy: side === 'enemy', faction }, 'done');
    }
    for (const side of ['low', ...SIDES] as const) {
      const st: s.Style = { look, enemy: side === 'enemy', faction }, low = side === 'low';
      times(16, (m) => def(`wall.${m}.${faction}.${side}.${look}`, 104, 144, 1.4, 52, 104, 104 / 64, (c) => t.drawWall(c, st, m, low)));
      for (const way of ['h', 'v'] as const) def(`gate.${way}.${faction}.${side}.${look}`, 104, 144, 1.4, 52, 104, 104 / 64, (c) => t.drawGate(c, st, way === 'v', low));
    }
  }
}

/** Rakennuksen kuva. links = muurin naapurit, dock = telakan merenpuoleinen sivu. Vihollisen keskeneräisellä ei ole joukkueen väriä. */
export function buildingArt(kind: BuildingKind, stage: Stage, look: Look, enemy: boolean, faction: Faction, links = 0, dock?: SeaSide): ArtName {
  const side: Side = enemy ? 'enemy' : 'own';
  if (stage === 'site') return `site.${BUILDINGS[kind].size}.${faction}.${look}`;
  if (kind === 'shipyard') return `building.shipyard.${faction}.${stage === 'done' ? side : enemy ? 'frame' : stage}.${look}.${dockArt(dock)}`;
  if (isBlock(kind)) {
    const upright = (links & 5) !== 0 && (links & 10) === 0;
    return kind === 'wall' ? `wall.${links}.${faction}.${stage === 'done' ? side : 'low'}.${look}` : `gate.${upright ? 'v' : 'h'}.${faction}.${stage === 'done' ? side : 'low'}.${look}`;
  }
  if (stage !== 'done') {
    if (kind === 'cannonTower' || kind === 'rocketTower') return buildingArt('archerTower', stage, look, enemy, faction);
    if (kind === 'fortress' || kind === 'castle') return buildingArt('main', stage, look, enemy, faction);
    return `building.${kind}.${faction}.${enemy ? 'frame' : stage}.${look}`;
  }
  return `building.${kind}.${faction}.${side}.${look}`;
}

// ---- Yksiköt ---- Ankkuri on jalkojen kohdalla.
const SIZE: Record<Extract<Civic, 'commander' | 'worker' | 'scout' | 'messenger'>, number> = { commander: 2.2, worker: 1.65, scout: 1.95, messenger: 1.7 };
/** Laatikko w x h, jalat (ax, ay), leveys ruutuina ja piirroksen siirto alas. */
const TROOP: Record<Troop | Folk, { w: number; h: number; ax: number; ay: number; tiles: number; dy?: number }> = {
  swordsman: { w: 128, h: 128, ax: 62, ay: 114, tiles: 1.75 }, archer: { w: 128, h: 128, ax: 62, ay: 114, tiles: 1.75 },
  spearman: { w: 128, h: 160, ax: 62, ay: 144, tiles: 1.75, dy: 32 }, minicommander: { w: 176, h: 208, ax: 86, ay: 188, tiles: 2.6, dy: 48 },
  cavalry: { w: 176, h: 204, ax: 86, ay: 186, tiles: 2.45, dy: 46 }, catapult: { w: 192, h: 168, ax: 94, ay: 148, tiles: 2.6 },
  giant: { w: 216, h: 240, ax: 102, ay: 216, tiles: 3 }, flyingWagon: { w: 232, h: 264, ax: 116, ay: 238, tiles: 3.5 },
  spy: { w: 128, h: 128, ax: 62, ay: 114, tiles: 1.7 }, mole: { w: 216, h: 168, ax: 98, ay: 148, tiles: 2.7 }, burrowed: { w: 160, h: 104, ax: 80, ay: 70, tiles: 2.1 },
  sorcerer: { w: 140, h: 172, ax: 62, ay: 155, tiles: 2.02, dy: 44 }, decoy: { w: 128, h: 128, ax: 62, ay: 114, tiles: 1.75 },
};
/** Bruten katapultti on korkea linko. Heiton aikana varsi nousee vielä ylemmäs, joten asennoilla on korkeampi laatikko. */
const SLING = { w: 208, h: 212, ax: 102, ay: 190, tiles: 2.82, dy: 0 }, SLING_UP = 84;
const isFolk = (k: Troop | Folk): k is Folk => k === 'sorcerer' || k === 'decoy';
const troop = (name: ArtName, kind: Troop | Folk, faction: Faction, look: UnitLook): void => { const f = kind === 'catapult' && faction === 'brute' ? SLING : TROOP[kind]; def(name, f.w, f.h, 1.4, f.ax, f.ay, f.tiles, (c) => (isFolk(kind) ? drawFolk(c, kind, faction, look, f.dy) : drawTroop(c, kind, faction, look, f.dy))); };
for (const look of ['own', 'enemy', 'ghost', 'mark'] as const) {
  for (const kind of ['commander', 'worker', 'scout', 'messenger'] as const) for (const f of FACTIONS) def(`unit.${kind}.${f}.${look}`, 128, 128, 1.5, 62, 114, SIZE[kind], (c) => drawCivic(c, kind, f, look));
  for (const kind of ['swordsman', 'spearman', 'archer', 'cavalry', 'minicommander', 'catapult', 'sorcerer', 'decoy'] as const) for (const f of FACTIONS) troop(`unit.${kind}.${f}.${look}`, kind, f, look);
  troop(`unit.giant.${look}`, 'giant', 'brute', look); troop(`unit.flyingWagon.${look}`, 'flyingWagon', 'brute', look);
  troop(`unit.spy.${look}`, 'spy', 'noble', look); troop(`unit.mole.${look}`, 'mole', 'noble', look);
  // Ilmajoukot: ankkuri koneen pohjassa, lentokorkeus lisätään piirrettäessä.
  for (const kind of ['fighter', 'bomber', 'airTransport'] as const) for (const f of FACTIONS) { const b = AIR_BOX[kind]; def(`unit.${kind}.${f}.${look}`, b.w, b.h, 1.4, b.ax, b.ay, b.tiles, (c) => drawAircraft(c, kind, f, look)); }
  // Laivat: ankkuri vesirajassa. Soutuvene korvaa lähetin ja scoutin vedessä.
  for (const kind of SHIP_KINDS) {
    const b = SHIP_BOX[kind];
    if (kind === 'fireShip' || kind === 'submarine') def(`unit.${kind}.${look}`, b.w, b.h, 1.4, b.ax, b.ay, b.tiles, (c) => drawShip(c, kind, kind === 'fireShip' ? 'brute' : 'noble', look));
    else for (const f of FACTIONS) def(`unit.${kind}.${f}.${look}`, b.w, b.h, 1.4, b.ax, b.ay, b.tiles, (c) => drawShip(c, kind, f, look));
  }
  for (const who of ['messenger', 'scout'] as const) for (const f of FACTIONS) for (const s of [0, 1] as const) {
    def(`unit.${who}.${f}.row${s}.${look}`, ROWBOAT.w, ROWBOAT.h, 1.4, ROWBOAT.ax, ROWBOAT.ay, ROWBOAT.tiles, (c) => drawRowboat(c, who, f, look, s));
  }
}
for (const kind of CARGO_SHIPS) for (const f of FACTIONS) for (let n = 1; n <= CREW_LEVELS; n++) {
  const b = SHIP_BOX[kind];
  def(`unit.${kind}.${f}.own.crew${n}`, b.w, b.h, 1.4, b.ax, b.ay, b.tiles, (c) => drawShip(c, kind, f, 'own', n));
}
times(WAKES, (i) => def(`wake.${i}`, 224, 80, 1, 212, 40, 2.6, (c) => drawWake(c, i)));
def('ripple', 192, 64, 1, 96, 32, 2.4, drawRipple);
def('unit.submarine.dived', DIVED_BOX.w, DIVED_BOX.h, 1.4, DIVED_BOX.ax, DIVED_BOX.ay, DIVED_BOX.tiles, (c) => drawSubmarineDived(c, 'own'));
for (const look of ['own', 'ghost'] as const) troop(`unit.mole.under.${look}`, 'burrowed', 'noble', look);
for (const look of SIDES) for (const kind of ['fighter', 'bomber'] as const) for (const f of FACTIONS) if (flaps(kind, f)) for (let i = 0; i < FLAPS; i++) {
  const b = AIR_BOX[kind];
  def(`unit.${kind}.${f}.flap${i}.${look}`, b.w, b.h, 1.4, b.ax, b.ay, b.tiles, (c) => drawAircraft(c, kind, f, look, i));
}
for (const look of SIDES) for (let i = 0; i < SWINGS; i++) def(`unit.catapult.brute.swing.${i}.${look}`, SLING.w, SLING.h + SLING_UP, 1.4, SLING.ax, SLING.ay + SLING_UP * 0.94, SLING.tiles, (c) => drawSwing(c, i, look, SLING_UP));
const SPECIAL: ReadonlySet<UnitKind> = new Set<UnitKind>(['giant', 'flyingWagon', 'spy', 'mole', 'fireShip', 'submarine']);
/** Yksikön kuva. Kaikilla yhteisillä yksiköillä on oma Brute- ja Noble-mallinsa. */
export const unitArt = (kind: UnitKind, faction: Faction, look: UnitLook): ArtName => (SPECIAL.has(kind) ? `unit.${kind as Special}.${look}` : `unit.${kind as Common}.${faction}.${look}`);
// Työnteko: hahmo ilman työkalua, erikseen heilahtava työkalu (ankkuri otteessa) ja lastut. Kantamus kiinnittyy olalle.
for (const f of FACTIONS) {
  def(`unit.worker.${f}.busy`, 128, 128, 1.5, 62, 114, SIZE.worker, (c) => drawCivic(c, 'workerBusy', f, 'own'));
  def(`unit.worker.${f}.busy.enemy`, 128, 128, 1.5, 62, 114, SIZE.worker, (c) => drawCivic(c, 'workerBusy', f, 'enemy')); // hallittu työläinen
  for (const l of ['own', 'ghost'] as const) {
    def(`unit.worker.${f}.wood.${l}`, 128, 128, 1.5, 62, 114, SIZE.worker, (c) => drawCivic(c, 'workerWood', f, l));
    def(`unit.worker.${f}.build.${l}`, 128, 128, 1.5, 62, 114, SIZE.worker, (c) => drawCivic(c, 'workerBuild', f, l));
  }
}
for (const t of ['pick', 'axe', 'hammer'] as const) def(`tool.${t}`, 80, 96, 1.5, 40, 78, (SIZE.worker * 80) / 128, (c) => d.drawTool(c, t));
for (const g of ['gold', 'wood'] as const) for (const l of ['own', 'ghost'] as const) def(`carry.${g}.${l}`, 72, 64, 1.5, 44, 40, (SIZE.worker * 72) / 128, (c) => d.drawCarry(c, g, l));
for (const g of ['gold', 'wood', 'stone'] as const) def(`chips.${g}`, 64, 64, 1, 32, 40, 0.9, (c) => s.drawChips(c, g));
def('spark', 64, 64, 1, 32, 32, 0.5, m.drawSpark);
def('magic.bolt', 112, 48, 1, 92, 24, 1.3, m.drawBolt);
def('magic.flash', 128, 128, 1, 64, 64, 1.5, m.drawFlash);
def('energy.bolt', 88, 40, 1, 72, 20, 0.85, m.drawEnergyBolt);
def('heal.bolt', 112, 48, 1, 92, 24, 1.3, m.drawHealBolt);
def('heal.cross', 64, 64, 1, 32, 32, 0.55, m.drawHealCross);
def('ring.thrall', 128, 80, 1, 64, 40, 1.62, m.drawThrallRing);
def('badge.mind', 64, 64, 1, 32, 32, 0.7, m.drawMindBadge);
def('badge.looks', 96, 96, 1, 48, 42, 1.05, m.drawLooksBadge);
def('glow.white', 64, 64, 1, 32, 32, 1, m.drawGlow);
for (const i of m.MAGIC_ICONS) def(`icon.${i}`, 128, 128, 1, 64, 64, 1, (c) => m.drawIcon(c, i));
def('smoke', 64, 64, 1, 32, 32, 1, (c) => s.drawPuff(c, true));
def('dust', 64, 64, 1, 32, 32, 1, (c) => s.drawPuff(c, false));
times(3, (i) => def(`flame.${i}`, 64, 80, 1, 32, 74, 0.8, (c) => s.drawFlame(c, i)));
def('ring.building', 384, 288, 1, 192, 144, 1, s.drawWideRing);
for (const f of FACTIONS) {
  def(`flag.rally.${f}.pole`, 112, 128, 1.5, 34, 116, 1.25, (c) => s.drawRallyFlag(c, f, 'pole'));
  def(`flag.rally.${f}.cloth`, 112, 128, 1.5, 34, 116, 1.25, (c) => s.drawRallyFlag(c, f, 'cloth'));
}
def('ring', 128, 80, 1, 64, 40, 1.35, d.drawRing);
def('badge.mask', 64, 64, 1, 32, 32, 0.55, e.drawMask);
times(TRAILS, (i) => def(`trail.${i}`, 112, 72, 1, 56, 38, 1.5, (c) => e.drawTrail(c, i)));
times(BLASTS, (i) => def(`blast.${i}`, 192, 192, 1, 96, 96, 2, (c) => e.drawBlast(c, i)));
times(BLASTS, (i) => def(`fire.blast.${i}`, 256, 256, 1, 128, 128, 2.35, (c) => e.drawFireBlast(c, i)));
def('clods', 192, 144, 1, 96, 120, 2, e.drawClods);
// Merisota: vesipatsas, vaahtorengas, palava hylky, kuninkaan viiri laivassa ja lippulaivan vahvistuksen merkki.
times(n.SPLASHES, (i) => def(`splash.${i}`, 128, 128, 1, 64, 116, 1.5, (c) => n.drawSplash(c, i)));
def('foam', 128, 64, 1, 64, 32, 1.6, n.drawFoam);
times(WRECKS, (i) => def(`wreck.${i}`, 96, 64, 1, 48, 44, 1.1, (c) => n.drawWreck(c, i)));
def('badge.king', 80, 96, 1.2, 20, 92, 0.78, n.drawKingBanner);
def('aura.mark', 64, 48, 1, 32, 24, 0.62, n.drawAuraMark);
def('scorch', 192, 128, 0.7, 96, 64, 2, e.drawScorch);
def('muzzle', 112, 80, 1, 8, 40, 1.1, e.drawMuzzle);
for (const b of ['cannon', 'stone', 'bomb'] as const) def(`shot.${b}`, 64, 64, 1, 32, 36, b === 'stone' ? 0.72 : 0.6, (c) => e.drawBall(c, b));
def('shot.rocket', 64, 32, 1, 32, 16, 0.62, e.drawRocket);
def('tracer', 96, 16, 1, 88, 8, 0.9, e.drawTracer);
times(FIREBALLS, (i) => def(`shot.fireball.${i}`, 160, 96, 1, 116, 48, 1.55, (c) => e.drawFireball(c, i)));
for (const b of ['question', 'scroll', 'stop'] as const) def(`badge.${b}`, 64, 64, 1, 32, 32, 0.55, (c) => d.drawBadge(c, b));
def('arrow', 96, 24, 1, 48, 12, 0.95, d.drawArrow);
def('impact', 96, 96, 1, 48, 48, 0.9, d.drawImpact);
def('goal.move', 64, 64, 1, 32, 32, 0.8, (c) => d.drawCross(c, '#3b2818'));
for (const [kind, color] of [['move', '#fffbe6'], ['attack', '#ffb7a3'], ['fight', '#ffdf7d']] as const) {
  def(`goal.preview.${kind}`, 64, 64, 1, 32, 32, 0.95, (c) => d.drawPreviewGoal(c, color));
}
// Käskyjono: merkin ankkuri on numeron keskellä.
for (const k of d.STOP_ICONS) {
  def(`stop.sent.${k}`, 112, 100, 1.2, 46, 56, 1.45, (c) => d.drawStop(c, k, false));
  def(`stop.preview.${k}`, 112, 100, 1.2, 46, 56, 1.45, (c) => d.drawStop(c, k, true));
}
times(10, (i) => def(`digit.${i}`, 40, 48, 1.2, 20, 24, 0.4, (c) => d.drawDigit(c, i)));
def('glow', 64, 64, 1, 32, 32, 1, (c) => {
  const g = c.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,214,120,.95)'); g.addColorStop(0.4, 'rgba(255,186,80,.5)'); g.addColorStop(1, 'rgba(255,170,60,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
});
// Valkoisia: reitin väri annetaan piirrettäessä.
times(DASHES, (i) => def(`route.dash.${i}`, 64, 12, 1, 32, 6, 0.5, (c) => d.drawDash(c, i)));
def('route.halo', 64, 16, 1, 32, 8, 0.5, d.drawDashHalo);
def('goal.lie', 64, 64, 1, 32, 32, 0.8, (c) => d.drawCross(c, '#b01d10'));
def('goal.attack', 96, 96, 1, 48, 48, 1.15, d.drawSwords);
def('stamp.lie', 320, 112, 1.2, 160, 56, 5, (c) => d.drawStamp(c, 'Väärennös'));
def('stamp.lie.en', 320, 112, 1.2, 160, 56, 5, (c) => d.drawStamp(c, 'Forgery'));
def('white', 8, 8, 1, 4, 4, 1, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 8, 8); });
def('shadow', 64, 32, 1, 32, 16, 1, (c) => {
  c.scale(1, 0.5);
  const g = c.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(30,22,10,.5)'); g.addColorStop(1, 'rgba(30,22,10,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
});

const GROUND: Record<GroundName, (c: Ctx, size: number) => void> = {
  'ground.parchment': d.drawParchment, 'ground.grass': d.drawGrass, 'ground.water': d.drawWater,
};

/** Kuva ja sen luontainen paikka: w = leveys ruutuina, ax ja ay = ankkuri. */
export interface Piece { texture: Texture; w: number; h: number; ax: number; ay: number }

export interface Art {
  get(name: ArtName): Piece;
  /** Valkoinen pehmeä hohtoreunus kuvan ympärille näkymättömille joukoille. Tehdään vasta tarvittaessa. */
  aura(name: ArtName): Piece;
  /** Talviversio rakennuksen/muurin/kaivoksen kuvasta: lisää lunta katoille ja yläreunoille. Tehdään vasta tarvittaessa. */
  winter(name: ArtName): Piece;
  ground: Record<GroundName, CanvasSource>;
  atlases: CanvasSource[];
  destroy(): void;
}

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  return [el, el.getContext('2d', { willReadFrequently: true })!]; // piirretään heti suorittimella: muuten työ kasautuu näytönohjaimelle
}

async function loadImage(name: ArtName | GroundName): Promise<HTMLImageElement | null> {
  const url = IMAGES[name];
  if (!url) return null;
  const img = new Image();
  img.src = url;
  try { await img.decode(); return img; } catch { console.warn(`Kuvaa ei saatu: ${name} (${url})`); return null; }
}

/** Kuvan ääriviivan ulkopuolinen reunus. Keskusta jää tyhjäksi, jotta läpikuultava hahmo näkyy puhtaana. */
function outlineOf(p: Piece): Piece {
  const f = p.texture.frame, k = 0.75, pad = 14, w = Math.ceil(f.width * k) + pad * 2, h = Math.ceil(f.height * k) + pad * 2;
  const [el, c] = canvas(w, h), from = p.texture.source.resource as HTMLCanvasElement;
  const stamp = (r: number, alpha: number): void => {
    c.globalAlpha = alpha;
    for (let i = 0; i < 16; i++) c.drawImage(from, f.x, f.y, f.width, f.height, pad + Math.cos(i * 0.3927) * r, pad + Math.sin(i * 0.3927) * r, f.width * k, f.height * k);
  };
  for (const [r, a] of [[11, 0.03], [8, 0.05], [5.5, 0.1]]) stamp(r, a);
  stamp(3, 1);
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-in'; c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
  c.globalCompositeOperation = 'destination-out'; c.drawImage(from, f.x, f.y, f.width, f.height, pad, pad, f.width * k, f.height * k);
  const texture = new Texture({ source: new CanvasSource({ resource: el, autoGenerateMipmaps: true, scaleMode: 'linear', alphaMode: 'premultiply-alpha-on-upload' }) });
  const unit = p.w / (f.width * k);
  return { texture, w: w * unit, h: h * unit, ax: (pad + p.ax * f.width * k) / w, ay: (pad + p.ay * f.height * k) / h };
}

/** Lisää talvisen lumikerroksen valmiin rakennuksen, muurin, portin tai kaivoksen katoille ja yläreunoille. */
function snowRoofOf(p: Piece, name: ArtName): Piece {
  const f = p.texture.frame;
  const padTop = 4;
  const w = Math.ceil(f.width), h = Math.ceil(f.height) + padTop;
  const [el, c] = canvas(w, h);
  const from = p.texture.source.resource as HTMLCanvasElement;
  c.drawImage(from, f.x, f.y, f.width, f.height, 0, padTop, f.width, f.height);
  const img = c.getImageData(0, 0, w, h);
  const data = img.data;

  const alphaAt = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : data[(y * w + x) * 4 + 3]);
  let minY = h, maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 140) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const spanH = Math.max(1, maxY - minY);
  const isWall = name.startsWith('wall.') || name.startsWith('gate.');
  const isMine = name.startsWith('mine');
  const isTower = name.includes('Tower');
  const baseFrac = isWall ? 0.14 : isMine ? 0.14 : isTower ? 0.15 : 0.15;
  const maxYFrac = isWall ? 0.50 : isMine ? 0.56 : isTower ? 0.44 : 0.62;
  const yCapLimit = minY + spanH * maxYFrac;

  let seed = 0;
  for (let i = 0; i < name.length; i++) seed = (seed * 31 + name.charCodeAt(i)) & 0xffff;
  const wave = (x: number): number =>
    0.5 + 0.30 * Math.sin(x * 0.085 + seed * 0.17) + 0.20 * Math.sin(x * 0.19 + seed * 0.41);

  const spanWidth = (x: number, y: number): number => {
    if (alphaAt(x, y) <= 120) return 0;
    let l = 0, r = 0;
    while (l < 14 && alphaAt(x - l - 1, y) > 120) l++;
    while (r < 14 && alphaAt(x + r + 1, y) > 120) r++;
    return 1 + l + r;
  };
  /** Palauttaa y-koordinaatin, johon hypätään, jos (x, y) kuuluu ilmassa liehuvaan lippuun tai ohueen tankoon. */
  const skipFloating = (x: number, y: number): number => {
    if (isWall || isMine || isTower || y > minY + spanH * 0.34) return -1;
    let thin = 0;
    const lim = Math.min(yCapLimit, y + 44);
    for (let yy = y + 3; yy <= lim; yy++) {
      if (spanWidth(x, yy) <= 8) {
        thin++;
        if (thin >= 6) {
          let end = yy;
          while (end <= yCapLimit && spanWidth(x, end) <= 8) end++;
          return end - 1;
        }
      } else thin = 0;
    }
    return -1;
  };

  // Etsi jokaisesta sarakkeesta ylin leveä kattopinta (ohittaa ohuet tangot ja ilmassa liehuvat liput)
  const rawTop = new Int32Array(w).fill(-1);
  for (let x = 0; x < w; x++) {
    for (let y = minY; y <= yCapLimit; y++) {
      if (alphaAt(x, y) <= 150) continue;
      if (spanWidth(x, y + 2) >= 7) {
        const jump = skipFloating(x, y);
        if (jump >= 0) { y = jump; continue; }
        rawTop[x] = y;
        break;
      }
    }
  }
  // Pehmeä mediaanisuodatus yhden pikselin piikeille säilyttäen sakarat ja tornit
  const topY = new Int32Array(w).fill(-1);
  for (let x = 0; x < w; x++) {
    const a = x > 0 ? rawTop[x - 1] : rawTop[x], b = rawTop[x], d0 = x + 1 < w ? rawTop[x + 1] : rawTop[x];
    if (b < 0) continue;
    if (a >= 0 && d0 >= 0) topY[x] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), d0));
    else topY[x] = b;
  }

  // Erottele kapeat katon yläpuolelle nousevat ulokkeet (esim. savupiiput) yhtenäisestä kattolinjasta,
  // jotta katon harjalumi jatkuu niiden ohi luontevasti eikä katkea jyrkkään suorakulmaiseen pykälään.
  const roofY = Int32Array.from(topY);
  const bumpW = new Int32Array(w);
  const bumpEdge = new Float32Array(w);
  if (!isWall && !isMine && !isTower) {
    const isDropL = (i: number): boolean => i >= 4 && i + 1 < w && topY[i - 4] >= 0 && topY[i + 1] >= 0 && topY[i - 4] - topY[i + 1] >= 9;
    const isDropR = (i: number): boolean => i >= 1 && i + 4 < w && topY[i + 4] >= 0 && topY[i - 1] >= 0 && topY[i + 4] - topY[i - 1] >= 9;
    let x = 4;
    while (x < w - 5) {
      if (!isDropL(x)) { x++; continue; }
      const xL = x - 4;
      let xR = -1;
      for (let r = x + 4; r <= Math.min(w - 5, x + 46); r++) {
        if (topY[r] < 0) break;
        if (isDropR(r)) { xR = r + 4; break; }
      }
      if (xR > 0 && xR - xL <= 54 && Math.abs(topY[xL] - topY[xR]) <= 16) {
        const yL = topY[xL], yR = topY[xR];
        const span = xR - xL;
        for (let i = xL + 1; i < xR; i++) {
          const t = (i - xL) / span;
          const base = Math.round(yL + (yR - yL) * t);
          if (topY[i] >= 0 && base > topY[i] && alphaAt(i, base) > 120) {
            roofY[i] = base;
            if (base - topY[i] >= 6) {
              bumpW[i] = span;
              // 0 ulokkeen reunoilla, 1 keskellä (pyöristää savupiipun lumilakin kulmat)
              bumpEdge[i] = Math.sin(Math.PI * t);
            }
          }
        }
        x = xR;
      } else {
        x++;
      }
    }
  }

  const snowMask = new Float32Array(w * h);
  const shadowMask = new Uint8Array(w * h);
  const markCap = (x: number, startY: number, thick: number, crown: boolean, yLim: number): void => {
    const t = Math.max(4, thick);
    const y0 = crown ? Math.max(1, startY - 2) : startY;
    const y1 = Math.min(h - 2, Math.floor(Math.min(yLim, startY + t)));
    for (let y = y0; y <= y1; y++) {
      const idx = y * w + x;
      if (y >= startY && data[idx * 4 + 3] <= 125) continue;
      const depth = Math.max(0.08, Math.min(1, (y1 - y + 1) / (t + (crown ? 2 : 0))));
      if (depth > snowMask[idx]) snowMask[idx] = depth;
    }
    for (let dy = 1; dy <= 2; dy++) {
      const sy = y1 + dy;
      if (sy < h && data[(sy * w + x) * 4 + 3] > 140) shadowMask[sy * w + x] = 1;
    }
  };

  // Vaihe A: ylin katto-/harjapinta jokaiselle rakennukselle, muurille, portille ja kaivokselle
  const maxBase = isWall ? 14 : isMine ? 22 : isTower ? 19 : 21;
  const baseThick = Math.max(6, Math.min(maxBase, spanH * baseFrac));
  for (let x = 0; x < w; x++) {
    const ry = roofY[x];
    if (ry < 0) continue;
    const xl = x >= 2 && roofY[x - 2] >= 0 ? roofY[x - 2] : ry;
    const xr = x + 2 < w && roofY[x + 2] >= 0 ? roofY[x + 2] : ry;
    const slope = Math.abs(xr - xl) * 0.25;
    const slopeScale = Math.max(0.28, Math.min(1, 1 - (slope - 1.5) * 0.32));
    const thick = Math.max(5, baseThick * (0.62 + 0.68 * wave(x))) * slopeScale;
    markCap(x, ry, thick, slope < 2.2, yCapLimit);
    // Kapea savupiippu tms. uloke saa yläreunaansa vain pienen pyöreän lumilakin
    if (bumpW[x] > 0 && topY[x] >= 0 && ry - topY[x] >= 6) {
      const capThick = Math.max(4, Math.min(10, (ry - topY[x]) * 0.42)) * (0.45 + 0.55 * bumpEdge[x]);
      markCap(x, topY[x], capThick, true, ry - 2);
    }
  }

  // Vaihe B: alemmat katonlappeet (joukkueen katon väri + mahdolliset sivusiivet tyhjän välin alla)
  const isTeamRoof = (idx4: number): boolean => {
    const r = data[idx4], g = data[idx4 + 1], b = data[idx4 + 2], a = data[idx4 + 3];
    if (a < 180) return false;
    // Sininen oma katto tai punainen viholliskatto (jättää räystään alareunan näkyviin joukkuevärin tunnistamiseksi)
    const blueRoof = b > 110 && b > r + 26 && b > g + 6 && r < 115;
    const redRoof = r > 125 && r > g + 34 && r > b + 34 && g < 110;
    return blueRoof || redRoof;
  };
  if (!isWall && !isMine) {
    const secLim = minY + spanH * 0.65;
    for (let x = 0; x < w; x++) {
      const ty = roofY[x];
      if (ty < 0) continue;
      // 1) Sivusiipi/uloke tyhjän välin alla
      let gap = 0;
      for (let y = ty + 6; y <= secLim; y++) {
        if (alphaAt(x, y) < 80) gap++;
        else if (gap >= 4) {
          let solid = 0;
          for (let dx = -2; dx <= 2; dx++) if (alphaAt(x + dx, y + 2) > 130) solid++;
          if (solid >= 4) {
            const thick = Math.max(5, Math.min(22, spanH * 0.11 * (0.75 + 0.55 * wave(x + 19))));
            markCap(x, y, thick, true, secLim);
          }
          gap = 0;
        } else gap = 0;
      }
      // 2) Joukkueväriset alempien kerrosten katot (peitetään vain yläosa ~52%, jotta joukkueväri pysyy selvänä)
      let y = Math.floor(ty + 4);
      while (y <= secLim) {
        if (!isTeamRoof((y * w + x) * 4)) { y++; continue; }
        const start = y;
        while (y <= secLim && isTeamRoof((y * w + x) * 4)) y++;
        const runH = y - start;
        if (runH >= 9) {
          const cover = runH * (0.46 + 0.18 * wave(x + 37));
          markCap(x, start, Math.min(26, cover), false, start + runH * 0.72);
        }
      }
    }
  }

  // Vaihe C: piirrä lumikerros, pehmeä viileä varjoreuna ja yläreunan ohut musteviiva
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x, o = idx * 4;
      const sm = snowMask[idx];
      if (sm > 0) {
        const edgeMix = Math.max(0, Math.min(1, (sm - 0.12) / 0.34));
        const jitter = (Math.sin(x * 0.7 + y * 1.1 + seed) * 0.5 + 0.5) * 6 - 3;
        const sr = Math.min(255, Math.max(0, 204 + (246 - 204) * edgeMix + jitter));
        const sg = Math.min(255, Math.max(0, 222 + (250 - 222) * edgeMix + jitter));
        const sb = Math.min(255, Math.max(0, 238 + (254 - 238) * edgeMix + jitter * 0.6));
        const a0 = data[o + 3];
        if (a0 < 120) {
          data[o] = sr; data[o + 1] = sg; data[o + 2] = sb; data[o + 3] = 242;
        } else {
          const lum = 0.3 * data[o] + 0.59 * data[o + 1] + 0.11 * data[o + 2];
          // Säilytä tummien musteviivojen rakenne kevyesti läpikuultavana
          const blend = lum < 58 ? 0.58 + 0.28 * edgeMix : 0.90 + 0.06 * edgeMix;
          data[o] = data[o] + (sr - data[o]) * blend;
          data[o + 1] = data[o + 1] + (sg - data[o + 1]) * blend;
          data[o + 2] = data[o + 2] + (sb - data[o + 2]) * blend;
          data[o + 3] = Math.max(a0, 245);
        }
      } else if (shadowMask[idx] && data[o + 3] > 140) {
        data[o] *= 0.78;
        data[o + 1] *= 0.82;
        data[o + 2] *= 0.90;
      }
    }
  }
  // Ohut satukirjamainen mustereuna uuden lumikinoksen yläpuolella
  for (let y = 1; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (snowMask[idx] > 0.6 && snowMask[idx - w] === 0) {
        const up = (idx - w) * 4;
        if (data[up + 3] < 90) {
          data[up] = 66; data[up + 1] = 56; data[up + 2] = 48; data[up + 3] = 175;
        }
      }
    }
  }
  c.putImageData(img, 0, 0);

  const texture = new Texture({
    source: new CanvasSource({ resource: el, autoGenerateMipmaps: true, scaleMode: 'linear', alphaMode: 'premultiply-alpha-on-upload' }),
  });
  const unit = p.w / f.width;
  return { texture, w: w * unit, h: h * unit, ax: p.ax, ay: (padTop + p.ay * f.height) / h };
}

/** Kaikkien kuvien nimet, testisivua varten. */
export const artNames = (): ArtName[] => [...DEFS.keys()];

/** Puuttuva kuva ei saa kaataa ottelua: virhe kerrotaan kerran konsolissa ja tilalle tulee kysymysmerkki. */
const told = new Set<string>();
function missing(name: ArtName): ArtName {
  if (!told.has(name)) { told.add(name); console.error(`Kuvaa ei ole: ${name}`); }
  return 'badge.question';
}

/** Piirtää yhden kuvan omalle kankaalleen. */
export function paint(name: ArtName, scale = 1): HTMLCanvasElement {
  const f = DEFS.get(name) ?? DEFS.get(missing(name));
  if (!f) throw new Error(`Kuvaa ei ole: ${name}`);
  const [el, c] = canvas(Math.round(f.w * f.px * scale), Math.round(f.h * f.px * scale));
  c.scale(f.px * scale, f.px * scale);
  f.draw(c);
  return el;
}

/** ParticleContainer vaatii, että nämä ovat samassa atlaksessa. */
const FLAT = /^(tree|mountain|house|tuft|wave|stump|bridge|mine|white|route)/;

/** Piirtää kaikki kuvat muutamaan atlakseen, jotta ne voi näyttää harvoilla piirtokutsuilla. */
export async function loadArt(): Promise<Art> {
  await document.fonts.load('54px "IM Fell English"').catch(() => undefined);
  const PAD = 8, SIZE = 4096;
  const items = [...DEFS].filter(([name]) => !name.startsWith('icon.')).map(([name, f]) => ({ name, f, flat: FLAT.test(name), w: Math.round(f.w * f.px), h: Math.round(f.h * f.px), x: 0, y: 0, page: 0 }));
  items.sort((a, b) => Number(b.flat) - Number(a.flat) || b.h - a.h || b.w - a.w);
  const heights: number[] = [];
  let x = PAD, y = PAD, row = 0;
  for (const it of items) {
    if (x + it.w + PAD > SIZE || it.h > row && row) { x = PAD; y += row + PAD; row = 0; }
    if (y + it.h + PAD > SIZE) { x = y = PAD; row = 0; heights.push(0); }
    it.x = x; it.y = y; x += it.w + PAD; row = Math.max(row, it.h);
    if (!heights.length) heights.push(0);
    it.page = heights.length - 1; heights[it.page] = Math.max(heights[it.page], y + it.h + PAD);
  }
  const sheets = heights.map((h) => canvas(SIZE, h));
  const files = await Promise.all(items.map((it) => loadImage(it.name)));
  let breath = performance.now();
  for (const [i, { name, w, h, x: ix, y: iy, page }] of items.entries()) {
    const img = files[i];
    sheets[page][1].drawImage(img ?? paint(name), ix, iy, w, h);
    if (performance.now() - breath > 30) { await new Promise((ok) => { setTimeout(ok); }); breath = performance.now(); } // sivu ei jähmety
  }
  const atlases = sheets.map(([resource]) => new CanvasSource({ resource, autoGenerateMipmaps: true, scaleMode: 'linear', alphaMode: 'premultiply-alpha-on-upload' }));
  const pieces = new Map<ArtName, Piece>();
  for (const { name, f, w, h, x: ix, y: iy, page } of items) {
    pieces.set(name, {
      texture: new Texture({ source: atlases[page], frame: new Rectangle(ix, iy, w, h) }),
      w: f.tiles, h: f.tiles * f.h / f.w, ax: f.ax, ay: f.ay,
    });
  }
  const ground = {} as Art['ground'];
  for (const name of Object.keys(GROUND) as GroundName[]) {
    const [el, c] = canvas(1024, 1024);
    const img = await loadImage(name);
    if (img) c.drawImage(img, 0, 0, 1024, 1024); else GROUND[name](c, 1024);
    ground[name] = new CanvasSource({ resource: el, autoGenerateMipmaps: true, scaleMode: 'linear', addressMode: 'repeat' });
  }
  const get = (name: ArtName): Piece => pieces.get(name) ?? pieces.get(missing(name))!;
  const auras = new Map<ArtName, Piece>();
  const winters = new Map<ArtName, Piece>();
  return {
    atlases, ground, get,
    aura: (name) => {
      let p = auras.get(name);
      if (!p) { p = outlineOf(get(name)); auras.set(name, p); }
      return p;
    },
    winter: (name) => {
      let p = winters.get(name);
      if (!p) { p = snowRoofOf(get(name), name); winters.set(name, p); }
      return p;
    },
    destroy: () => {
      for (const p of auras.values()) p.texture.destroy(true);
      for (const p of winters.values()) p.texture.destroy(true);
      for (const p of pieces.values()) p.texture.destroy();
      for (const a of atlases) a.destroy();
      for (const g of Object.values(ground)) g.destroy();
    },
  };
}
