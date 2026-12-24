// KAIKKI pelin kuvat nimettyinä piirroksina. Muu piirtokoodi pyytää ne tekstuureina atlas.ts:stä (Art.get).
// Tätä tiedostoa käyttää myös kuvia taustalla maalaava säie (paint-worker.ts), joten täällä ei ole PixiJS:ää eikä DOMia.
//
// Kuvan vaihtaminen tiedostoksi: laita tiedosto kansioon public/art ja lisää rivi IMAGES-tauluun, esim.
//   'tree.0.colour': '/art/puu1.png',
// Kuva venytetään samaan laatikkoon (DEFS: w x h), joten pidä sivusuhde ja jätä tausta läpinäkyväksi.
// Ankkuri (ax, ay) on kohta, joka osuu ruudun keskelle: puulla tyvi, yksiköllä jalat.
import type { BuildingKind, Faction, SeaSide, SnowMarkKind, UnitKind } from '../sim/types';
import { BUILDINGS } from '../sim/data';
import { drawFolk, type Folk } from './casters';
import { drawCivic, type Civic } from './civic';
import { AIR_BOX, drawAircraft, FLAPS, flaps, type Flapper } from './aircraft';
import { drawAirComplex, drawRocketTower } from './airfield';
import { BEAST_BOX, drawBeast, type Beast } from './beasts';
import * as d from './drawings';
import * as e from './effects-art';
import { drawFallen, FALLEN_UNIT, fallenOf } from './fallen';
import { drawManaFountain } from './fountain';
import { drawShipyard, HARBOUR_BOX, type DockArt } from './harbour';
import * as l from './life-art';
import * as m from './magic-art';
import * as n from './naval-art';
import { newCanvas, type Ctx } from './pen';
import { colorIndex, DEFAULT_COLOR, withTeam, type TeamSide } from './tint';
import { drawSeaMine } from './mines-art';
import { drawFuturisticTech } from './radio';
import { drawRecruit, RECRUIT_BOX, type Recruit } from './recruits';
import { CARGO_SHIPS, CREW_LEVELS, DIVED_BOX, drawRipple, drawRowboat, drawShip, drawSubmarineDived, drawWake, ROWBOAT, SHIP_BOX, SHIP_KINDS, WAKES, type CargoShip, type Rower } from './ships';
import * as s from './structures';
import * as t from './towers';
import { drawSwing, drawTroop, SWINGS, type Troop } from './troops';
import { drawKnowledgeTower } from './knowledge';
import { drawStable } from './stable';
import * as w from './workshops';

export type { Art, Piece } from './atlas';
export { SPLASHES } from './naval-art';
export const WRECKS = 2;
export const TREES = 6, MOUNTAINS = 5, HOUSES = 4, TUFTS = 3, WAVES = 2, DASHES = 3, TRAILS = 3, BLASTS = 2, FIREBALLS = 3;

type Look = d.Look;
export type UnitLook = d.UnitLook;
export type Stage = s.Stage;
type Side = 'own' | 'enemy';
/** Vain yhdelle factionille kuuluvat erikoisyksiköt. Kaikilla muilla on oma Brute- ja Noble-mallinsa. */
type Special = 'giant' | 'flyingWagon' | 'spy' | 'mole' | 'fireShip' | 'submarine' | 'powderCart' | 'necromancer' | 'griffinRider' | 'weatherMage';
type Common = Exclude<UnitKind, Special>;
type BaseArt =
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
  | `unit.worker.${Faction}.busy${'' | '.enemy'}` | `unit.worker.${Faction}.${'wood' | 'build'}.${'own' | 'ghost' | 'enemy'}`
  | `fallen.${UnitKind}.${Faction}.${Side | 'snow'}`
  | `unit.mole.under.${'own' | 'ghost'}` | `unit.catapult.brute.swing.${number}.${'own' | 'enemy'}`
  // Siipien räpytys: hävittäjät, Bruten pommittaja, kyyhky ja griippi, vain näkyvissä olevat. Maassa lepäävä griippi siivet supussa.
  | `unit.${'fighter' | 'bomber' | 'pigeon'}.${Faction}.flap${number}.${'own' | 'enemy'}` | `unit.griffinRider.flap${number}.${'own' | 'enemy'}`
  | `unit.griffinRider.landed.${UnitLook}`
  // Laivat: kyydissä olevat näkyvät kannella (oma, liittolaisen ja vihollisen laiva), soutava lähetti tai scout veneessä (kaksi airojen asentoa), vana ja vesirengas.
  | `unit.${CargoShip}.${Faction}.${Side}.crew${number}` | `unit.${Rower}.${Faction}.row${0 | 1}.${UnitLook}` | `unit.scout.${Faction}.row${0 | 1}.pupil.${UnitLook}` | `wake.${number}` | 'ripple'
  // Sukelluksissa oleva sukellusvene omistajalle ja liittolaiselle
  | 'unit.submarine.dived'
  // Merimiina: oma, nähty vihollisen ja musteella muokkaustilassa.
  | `seamine.${'own' | 'foe' | 'ink'}`
  | `stop.${'sent' | 'preview'}.${d.StopIcon}` | `digit.${number}` | 'glow'
  | `tool.${d.Tool}` | `carry.${'gold' | 'wood'}.${'own' | 'ghost'}` | `chips.${'gold' | 'wood' | 'stone'}`
  // Loitsut: kipinä, välähdys, parannus, hallinnan kehä ja merkki, valejoukon kupla ja valkoinen hohto. icon.* vain paneeliin.
  | 'spark' | 'magic.bolt' | 'energy.bolt' | 'magic.flash' | 'heal.bolt' | 'heal.cross' | 'ring.thrall' | 'badge.mind' | 'badge.looks' | 'glow.white' | `icon.${m.MagicIcon}`
  | 'smoke' | 'dust' | `flame.${number}` | 'ring.building'
  | 'ring' | 'badge.question' | 'badge.scroll' | 'badge.stop' | 'badge.mask' | 'arrow' | 'impact'
  | `splash.${number}` | 'foam' | `wreck.${number}` | 'badge.king' | 'aura.mark'
  | 'shot.cannon' | 'shot.stone' | 'shot.bomb' | 'shot.rocket' | 'tracer' | `shot.fireball.${number}` | `blast.${number}` | `fire.blast.${number}` | 'clods' | 'scorch' | 'muzzle' | `trail.${number}`
  | `route.dash.${number}` | 'route.halo' | `goal.preview.${'move' | 'attack' | 'fight'}` | 'ferry.preview'
  | `flag.rally.${Faction}.${'pole' | 'cloth'}`
  // Rakennusten elämä (building-life.ts): kuvasta leikatut kohdat, joissa osa liikkuu, irralliset osat ja kehityksistä kertovat lisät
  | `life.${PatchName}.${number}` | `life.${'flag' | 'rag' | 'sock'}.${number}` | `life.${'pole' | 'bracket' | 'camp' | 'prop' | 'tread' | 'winch' | 'star.noble' | 'star.brute' | 'signal' | 'starlet'}`
  | `life.gear.${l.GearArt}.${number}` | `life.lore.${l.LoreArt}`
  | 'goal.move' | 'goal.attack' | 'goal.lie' | 'stamp.lie' | 'stamp.lie.en' | 'white' | 'shadow';
declare const TEAM_ART: unique symbol;
/** Sama kuva pelaajan värissä n: perusnimi ja pääte @n (PLAYER_COLORS). Vain teamArt tekee näitä. */
export type TeamArtName = `${string}@${number}` & { readonly [TEAM_ART]: true };
/** Kuvan nimi. Ilman @-päätettä oletusväri: oma sininen, vihollinen ja kartan leima punainen. */
export type ArtName = BaseArt | TeamArtName;
export type GroundName = 'ground.parchment' | 'ground.grass' | 'ground.water';

/** Kuvatiedostot, jotka korvaavat koodilla piirretyn kuvan. Puuttuva tai rikkinäinen kuva korvataan piirroksella. */
export const IMAGES: Partial<Record<ArtName | GroundName, string>> = {};

export interface Def {
  w: number; h: number;     // piirroksen koordinaatisto
  px: number;               // tekstuurin pikseleitä yhtä yksikköä kohti
  ax: number; ay: number;   // ankkuri 0..1
  tiles: number;            // leveys ruutuina, kun mittakaava on 1
  draw: (c: Ctx) => void;
}

export const DEFS = new Map<ArtName, Def>();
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
  barracks: { ...BIG, draw: s.drawBarracks }, workshop: { ...BIG, draw: w.drawWorkshop }, stable: { ...BIG, draw: drawStable },
  farm: { ...SMALL, draw: s.drawFarm }, lumberMill: { ...SMALL, draw: w.drawLumberMill }, blacksmith: { ...SMALL, draw: w.drawBlacksmith },
  manaFountain: { ...SMALL, draw: drawManaFountain },
  futuristicTech: { ...BIG, draw: drawFuturisticTech },
  scoutTower: { w: 128, h: 288, ay: 222, tiles: 1.45, px: 1.1, draw: t.drawScoutTower },
  archerTower: { ...TALL, draw: t.drawArcherTower }, cannonTower: { ...TALL, draw: t.drawCannonTower },
  knowledgeTower: { ...TALL, draw: drawKnowledgeTower },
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

// ---- Rakennusten elämä ----
/** Rakennuksen kuvan kohta, joka piirretään uudelleen osan eri asennoissa. poly rajaa sen piirroksen koordinaateissa läpinäkymättömään
 *  osaan, jossa ei ole joukkueen väriä: silloin sama kuva sopii jokaisen pelaajan rakennuksen päälle ja reuna osuu huomaamatta kohdalleen. */
interface Patch { kind: keyof typeof HOUSE; faction: Faction; frames: number; poly: readonly (readonly [number, number])[]; at: readonly [number, number] }
const box = (x0: number, y0: number, x1: number, y1: number): Patch['poly'] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const patch = (kind: Patch['kind'], faction: Faction, frames: number, poly: Patch['poly']): Patch => ({ kind, faction, frames, poly, at: [Math.min(...poly.map((q) => q[0])), Math.min(...poly.map((q) => q[1]))] });
export const PATCHES = {
  'saw.noble': patch('lumberMill', 'noble', 9, box(110, 134, 188, 194)),
  'saw.brute': patch('lumberMill', 'brute', 10, [[165, 124.5], [195, 124.5], [207, 139], [207, 162], [192, 178.5], [168, 178.5], [152, 162], [152, 139]]),
  'forge.noble': patch('blacksmith', 'noble', 8, box(158, 154, 197, 188)),
  'forge.brute': patch('blacksmith', 'brute', 8, box(154, 152, 200, 188)),
  'stable.noble': patch('stable', 'noble', 10, box(152, 178, 266, 212)),
  'stable.brute': patch('stable', 'brute', 10, box(152, 178, 266, 210)),
  'gears.noble': patch('workshop', 'noble', 6, [[66, 108], [102, 108], [136, 146], [136, 166], [66, 166]]),
  'gears.brute': patch('workshop', 'brute', 6, [[66, 110], [102, 110], [138, 150], [138, 169], [66, 169]]),
  field: patch('farm', 'noble', 8, [[112, 192], [222, 177], [241, 219], [119, 240]]),
  boars: patch('farm', 'brute', 10, [[112, 191], [220, 178], [239, 221], [120, 240]]),
} satisfies Record<string, Patch>;
export type PatchName = keyof typeof PATCHES;
for (const [name, q] of Object.entries(PATCHES) as [PatchName, Patch][]) {
  const f = HOUSE[q.kind], [x0, y0] = q.at, w = Math.ceil(Math.max(...q.poly.map((p) => p[0])) - x0), h = Math.ceil(Math.max(...q.poly.map((p) => p[1])) - y0);
  times(q.frames, (i) => def(`life.${name}.${i}`, w, h, f.px, 0, 0, (w * f.tiles) / f.w, (c) => {
    c.translate(-x0, -y0);
    c.beginPath(); q.poly.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.clip();
    f.draw(c, { look: 'colour', enemy: false, faction: q.faction, pose: i / q.frames }, 'done');
  }));
}
/** Irrallisen osan mittakaava: tämän verran piirroksen yksiköitä ruutua kohti. */
const LIFE_UNIT = 80;
const part = (name: ArtName, w: number, h: number, ax: number, ay: number, draw: Def['draw']): void => def(name, w, h, 1, ax, ay, w / LIFE_UNIT, draw);
times(l.WAVES_OF_CLOTH, (i) => {
  part(`life.flag.${i}`, 64, 52, 6, 12, (c) => l.drawCloth(c, false, i)); part(`life.rag.${i}`, 64, 52, 6, 12, (c) => l.drawCloth(c, true, i));
  part(`life.sock.${i}`, 64, 64, 6, 30, (c) => l.drawSock(c, i));
});
part('life.pole', 16, 48, 8, 44, l.drawPole); part('life.bracket', 32, 40, 16, 12, l.drawBracket); part('life.camp', 64, 48, 32, 26, l.drawCamp);
part('life.prop', 48, 48, 24, 24, l.drawProp); part('life.tread', 80, 80, 40, 40, (c) => l.drawSpinWheel(c, false)); part('life.winch', 80, 80, 40, 40, (c) => l.drawSpinWheel(c, true));
for (const f of FACTIONS) part(`life.star.${f}`, 64, 64, 32, 32, (c) => l.drawStarWheel(c, f === 'brute'));
part('life.signal', 96, 96, 48, 48, l.drawSignal); part('life.starlet', 32, 32, 16, 16, l.drawStarlet);
for (const g of l.GEAR_ART) for (const tier of [1, 2, 3]) part(`life.gear.${g}.${tier}`, 64, 64, 32, 58, (c) => l.drawGear(c, g, tier));
for (const g of l.LORE_ART) part(`life.lore.${g}`, 64, 64, 32, g === 'forbiddenMagic' ? 32 : 58, (c) => l.drawLore(c, g));

/** Rakennuksen kuva. links = muurin naapurit, dock = telakan merenpuoleinen sivu. Vihollisen keskeneräisellä ei ole joukkueen väriä.
 *  color = omistajan aulaväri: valmis rakennus ja oman tai liittolaisen keskeneräinen piirretään sillä. Ilman väriä oma on sininen ja vihollinen punainen. */
export function buildingArt(kind: BuildingKind, stage: Stage, look: Look, enemy: boolean, faction: Faction, links = 0, dock?: SeaSide, color?: number): ArtName {
  const name = plainBuildingArt(kind, stage, look, enemy, faction, links, dock);
  return stage !== 'done' && enemy ? name : teamArt(name, color);
}
function plainBuildingArt(kind: BuildingKind, stage: Stage, look: Look, enemy: boolean, faction: Faction, links: number, dock?: SeaSide): BaseArt {
  const side: Side = enemy ? 'enemy' : 'own';
  if (stage === 'site') return `site.${BUILDINGS[kind].size}.${faction}.${look}`;
  if (kind === 'shipyard') return `building.shipyard.${faction}.${stage === 'done' ? side : enemy ? 'frame' : stage}.${look}.${dockArt(dock)}`;
  if (isBlock(kind)) {
    const upright = (links & 5) !== 0 && (links & 10) === 0;
    return kind === 'wall' ? `wall.${links}.${faction}.${stage === 'done' ? side : 'low'}.${look}` : `gate.${upright ? 'v' : 'h'}.${faction}.${stage === 'done' ? side : 'low'}.${look}`;
  }
  if (stage !== 'done') {
    if (kind === 'cannonTower' || kind === 'rocketTower') return plainBuildingArt('archerTower', stage, look, enemy, faction, 0);
    if (kind === 'fortress' || kind === 'castle') return plainBuildingArt('main', stage, look, enemy, faction, 0);
    return `building.${kind}.${faction}.${enemy ? 'frame' : stage}.${look}`;
  }
  return `building.${kind}.${faction}.${side}.${look}`;
}

// ---- Pelaajan väri ----

/** Kenen sävyillä kuva on piirretty: oma (sininen), vihollinen (punainen) tai kartan leima (punainen). null = ei joukkueen väriä.
 *  Keskeneräiset ja työmaat piirretään oman puolen tyylillä. */
export function teamOf(name: ArtName): TeamSide | null {
  if (name.includes('@')) return null;
  const parts = name.split('.'), head = parts[0];
  if (head === 'site') return 'own';
  if (head !== 'building' && head !== 'wall' && head !== 'gate' && head !== 'unit' && head !== 'fallen') return null;
  if (parts.includes('enemy')) return 'enemy';
  if (parts.includes('mark')) return 'mark';
  if (parts.includes('own') || parts.includes('frame') || parts.includes('almost') || parts.includes('low')) return 'own';
  return name.startsWith('unit.worker.') && parts[3] === 'busy' ? 'own' : null; // työtä tekevä oma työläinen
}
/** Kuva omistajan aulavärissä. Oletusväri (oma sininen, vihollinen ja leima punainen) ja tuntematon väri pitävät nimen ennallaan. */
export function teamArt(name: ArtName, color: number | undefined): ArtName {
  const side = color === undefined ? null : teamOf(name);
  if (side === null || color === undefined) return name;
  const c = colorIndex(color);
  return c === DEFAULT_COLOR[side] ? name : (`${name}@${c}` as TeamArtName);
}
/** Kuvan perusnimi ja väri: building.main.noble.own.colour@4 = violetti oma kaupungintalo. */
export function splitArt(name: ArtName): { base: BaseArt; color: number | null } {
  const at = name.lastIndexOf('@');
  return at < 0 ? { base: name as BaseArt, color: null } : { base: name.slice(0, at) as BaseArt, color: Number(name.slice(at + 1)) };
}
/** Kuvan määritys: värillinen kuva käyttää perusnimensä määritystä. */
export const defOf = (name: ArtName): Def | undefined => DEFS.get(splitArt(name).base);

// ---- Yksiköt ---- Ankkuri on jalkojen kohdalla.
const SIZE: Record<Extract<Civic, 'commander' | 'worker' | 'scout' | 'messenger'>, number> = { commander: 2.2, worker: 1.65, scout: 1.95, messenger: 1.7 };
/** Räpyttävän lentäjän kuva siiven iskun asennossa frame. */
export function flapArt(kind: Flapper, faction: Faction, frame: number, side: Side): ArtName {
  return kind === 'griffinRider' ? `unit.griffinRider.flap${frame}.${side}` : `unit.${kind}.${faction}.flap${frame}.${side}`;
}
/** Joukot, joista jää maahan ruumis (leavesCorpse). */
export const FALLEN_KINDS = ['worker', 'swordsman', 'archer', 'spearman', 'shieldBearer', 'cavalry', 'centaur', 'scout', 'messenger', 'minicommander', 'sorcerer', 'apprentice', 'giant', 'spy', 'necromancer', 'weatherMage', 'griffinRider'] as const satisfies readonly UnitKind[];
export const fallenArt = (kind: UnitKind, faction: Faction, side: Side | 'snow'): ArtName => `fallen.${kind}.${faction}.${side}`;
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
const recruit = (name: ArtName, kind: Recruit, faction: Faction, look: UnitLook): void => { const b = RECRUIT_BOX[kind]; def(name, b.w, b.h, 1.4, b.ax, b.ay, b.tiles, (c) => drawRecruit(c, kind, faction, look)); };
const beast = (name: ArtName, kind: Beast, faction: Faction, look: UnitLook, flap: number | null = null): void => { const b = BEAST_BOX[kind]; def(name, b.w, b.h, 1.4, b.ax, b.ay, b.tiles, (c) => drawBeast(c, kind, faction, look, flap)); };
for (const look of ['own', 'enemy', 'ghost', 'mark'] as const) {
  for (const kind of ['commander', 'worker', 'scout', 'messenger'] as const) for (const f of FACTIONS) def(`unit.${kind}.${f}.${look}`, 128, 128, 1.5, 62, 114, SIZE[kind], (c) => drawCivic(c, kind, f, look));
  for (const kind of ['swordsman', 'spearman', 'archer', 'cavalry', 'minicommander', 'catapult', 'sorcerer', 'decoy'] as const) for (const f of FACTIONS) troop(`unit.${kind}.${f}.${look}`, kind, f, look);
  troop(`unit.giant.${look}`, 'giant', 'brute', look); troop(`unit.flyingWagon.${look}`, 'flyingWagon', 'brute', look);
  troop(`unit.spy.${look}`, 'spy', 'noble', look); troop(`unit.mole.${look}`, 'mole', 'noble', look);
  for (const kind of ['shieldBearer', 'apprentice', 'skeleton', 'skeletonArcher', 'skeletonRider'] as const) for (const f of FACTIONS) recruit(`unit.${kind}.${f}.${look}`, kind, f, look);
  recruit(`unit.powderCart.${look}`, 'powderCart', 'brute', look); recruit(`unit.necromancer.${look}`, 'necromancer', 'brute', look); recruit(`unit.weatherMage.${look}`, 'weatherMage', 'noble', look);
  for (const kind of ['centaur', 'pigeon'] as const) for (const f of FACTIONS) beast(`unit.${kind}.${f}.${look}`, kind, f, look);
  beast(`unit.griffinRider.${look}`, 'griffinRider', 'noble', look); beast(`unit.griffinRider.landed.${look}`, 'griffinLanded', 'noble', look);
  // Ilmajoukot: ankkuri koneen pohjassa, lentokorkeus lisätään piirrettäessä.
  for (const kind of ['fighter', 'bomber', 'airTransport', 'scoutPlane'] as const) for (const f of FACTIONS) { const b = AIR_BOX[kind]; def(`unit.${kind}.${f}.${look}`, b.w, b.h, 1.4, b.ax, b.ay, b.tiles, (c) => drawAircraft(c, kind, f, look)); }
  // Laivat: ankkuri vesirajassa. Soutuvene korvaa lähetin ja scoutin vedessä.
  for (const kind of SHIP_KINDS) {
    const b = SHIP_BOX[kind];
    if (kind === 'fireShip' || kind === 'submarine') def(`unit.${kind}.${look}`, b.w, b.h, 1.4, b.ax, b.ay, b.tiles, (c) => drawShip(c, kind, kind === 'fireShip' ? 'brute' : 'noble', look));
    else for (const f of FACTIONS) def(`unit.${kind}.${f}.${look}`, b.w, b.h, 1.4, b.ax, b.ay, b.tiles, (c) => drawShip(c, kind, f, look));
  }
  for (const who of ['messenger', 'scout'] as const) for (const f of FACTIONS) for (const s of [0, 1] as const) {
    def(`unit.${who}.${f}.row${s}.${look}`, ROWBOAT.w, ROWBOAT.h, 1.4, ROWBOAT.ax, ROWBOAT.ay, ROWBOAT.tiles, (c) => drawRowboat(c, who, f, look, s));
    if (who === 'scout') def(`unit.scout.${f}.row${s}.pupil.${look}`, ROWBOAT.w, ROWBOAT.h, 1.4, ROWBOAT.ax, ROWBOAT.ay, ROWBOAT.tiles, (c) => drawRowboat(c, who, f, look, s, true));
  }
}
for (const kind of CARGO_SHIPS) for (const f of FACTIONS) for (const side of SIDES) for (let n = 1; n <= CREW_LEVELS; n++) {
  const b = SHIP_BOX[kind];
  def(`unit.${kind}.${f}.${side}.crew${n}`, b.w, b.h, 1.4, b.ax, b.ay, b.tiles, (c) => drawShip(c, kind, f, side, n));
}
// Kaatuneet maassa: ankkuri kohdassa, jossa joukko kuoli.
for (const kind of FALLEN_KINDS) for (const f of FACTIONS) {
  const b = fallenOf(kind, f);
  if (b) for (const look of [...SIDES, 'snow'] as const) def(fallenArt(kind, f, look), b.w, b.h, 1.4, b.ax, b.ay, b.w / FALLEN_UNIT, (c) => drawFallen(c, kind, f, look));
}
times(WAKES, (i) => def(`wake.${i}`, 224, 80, 1, 212, 40, 2.6, (c) => drawWake(c, i)));
def('ripple', 192, 64, 1, 96, 32, 2.4, drawRipple);
def('unit.submarine.dived', DIVED_BOX.w, DIVED_BOX.h, 1.4, DIVED_BOX.ax, DIVED_BOX.ay, DIVED_BOX.tiles, (c) => drawSubmarineDived(c, 'own'));
for (const look of ['own', 'ghost'] as const) troop(`unit.mole.under.${look}`, 'burrowed', 'noble', look);
for (const look of SIDES) for (const kind of ['fighter', 'bomber'] as const) for (const f of FACTIONS) if (flaps(kind, f)) for (let i = 0; i < FLAPS; i++) {
  const b = AIR_BOX[kind];
  def(`unit.${kind}.${f}.flap${i}.${look}`, b.w, b.h, 1.4, b.ax, b.ay, b.tiles, (c) => drawAircraft(c, kind, f, look, i));
}
for (const look of SIDES) for (let i = 0; i < FLAPS; i++) {
  for (const f of FACTIONS) beast(flapArt('pigeon', f, i, look), 'pigeon', f, look, i);
  beast(flapArt('griffinRider', 'noble', i, look), 'griffinRider', 'noble', look, i);
}
for (const look of SIDES) for (let i = 0; i < SWINGS; i++) def(`unit.catapult.brute.swing.${i}.${look}`, SLING.w, SLING.h + SLING_UP, 1.4, SLING.ax, SLING.ay + SLING_UP * 0.94, SLING.tiles, (c) => drawSwing(c, i, look, SLING_UP));
const SPECIAL: ReadonlySet<UnitKind> = new Set<UnitKind>(['giant', 'flyingWagon', 'spy', 'mole', 'fireShip', 'submarine', 'powderCart', 'necromancer', 'griffinRider', 'weatherMage']);
/** Yksikön kuva. Kaikilla yhteisillä yksiköillä on oma Brute- ja Noble-mallinsa. */
export const unitArt = (kind: UnitKind, faction: Faction, look: UnitLook): ArtName =>
  SPECIAL.has(kind) ? `unit.${kind as Special}.${look}` : `unit.${kind as Common}.${faction}.${look}`;
// Työnteko: hahmo ilman työkalua, erikseen heilahtava työkalu (ankkuri otteessa) ja lastut. Kantamus kiinnittyy olalle.
for (const f of FACTIONS) {
  def(`unit.worker.${f}.busy`, 128, 128, 1.5, 62, 114, SIZE.worker, (c) => drawCivic(c, 'workerBusy', f, 'own'));
  def(`unit.worker.${f}.busy.enemy`, 128, 128, 1.5, 62, 114, SIZE.worker, (c) => drawCivic(c, 'workerBusy', f, 'enemy')); // hallittu työläinen
  for (const l of ['own', 'ghost', 'enemy'] as const) {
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
for (const l of ['own', 'foe', 'ink'] as const) def(`seamine.${l}`, 96, 88, 1.2, 48, 46, 0.95, (c) => drawSeaMine(c, l));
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
def('ferry.preview', 64, 64, 1, 32, 32, 0.95, d.drawPreviewFerry);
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

export const GROUND: Record<GroundName, (c: Ctx, size: number) => void> = {
  'ground.parchment': d.drawParchment, 'ground.grass': d.drawGrass, 'ground.water': d.drawWater,
};

/** Kaikkien kuvien nimet. */
export const artNames = (): ArtName[] => [...DEFS.keys()];

/** Puuttuva kuva ei saa kaataa ottelua: virhe kerrotaan kerran konsolissa ja tilalle tulee kysymysmerkki. */
const told = new Set<string>();
export function missing(name: ArtName): ArtName {
  if (!told.has(name)) { told.add(name); console.error(`Kuvaa ei ole: ${name}`); }
  return 'badge.question';
}

/** Piirtää yhden kuvan omalle kankaalleen. */
export function paint(name: ArtName, scale = 1): HTMLCanvasElement { return paintTeam(name, scale).el; }

/** Piirtää kuvan ja kertoo, käyttikö värillinen kuva joukkueen väriä lainkaan (team). Jos ei, se on sama kuin perusnimen kuva. */
export function paintTeam(name: ArtName, scale = 1): { el: HTMLCanvasElement; team: boolean } {
  const { base, color } = splitArt(name), side = color === null ? null : teamOf(base);
  const f = DEFS.get(base) ?? DEFS.get(missing(name));
  if (!f) throw new Error(`Kuvaa ei ole: ${name}`);
  const [el, c] = newCanvas(Math.round(f.w * f.px * scale), Math.round(f.h * f.px * scale));
  c.scale(f.px * scale, f.px * scale);
  if (side === null || color === null) { f.draw(c); return { el, team: false }; }
  return { el, team: withTeam(side, color, () => f.draw(c)).used };
}

/** ParticleContainer vaatii, että nämä ovat samassa atlaksessa. */
export const FLAT = /^(tree|mountain|house|tuft|wave|stump|bridge|mine|white|route)/;

/** Kuvan paikka atlaksen sivulla pikseleinä. */
export interface Slot { name: ArtName; x: number; y: number; w: number; h: number }

/** Piirtää yhden kuvan paikalleen atlaksen sivulle. */
export function paintSlot(c: Ctx, s: Slot): void { c.drawImage(paint(s.name), s.x, s.y, s.w, s.h); }
