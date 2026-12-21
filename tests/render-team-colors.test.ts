// Rakennukset ja joukot omistajan aulavärissä. Oletusväri (oma sininen, vihollinen punainen) pysyy kuvissa ennallaan.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildingArt, DEFS, fallenArt, paintTeam, splitArt, teamArt, teamOf, unitArt, type ArtName } from '../src/render/art';
import { PALS, teamPal } from '../src/render/drawings';
import { shiftShade } from '../src/render/tint';
import { PLAYER_COLORS } from '../src/sim/types';

// Piirtoalusta, joka vain muistaa käytetyt värit. Node-ympäristössä ei ole canvasia.
let seen = new Set<string>();
const gradient = { addColorStop: (_: number, c: string) => { seen.add(c); } };
function fakeContext(canvas: { width: number; height: number }): unknown {
  const state: Record<string | symbol, unknown> = { canvas };
  return new Proxy(state, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (k === 'createRadialGradient' || k === 'createLinearGradient' || k === 'createPattern') return () => gradient;
      if (k === 'getImageData' || k === 'createImageData') return () => ({ data: new Uint8ClampedArray(4) });
      if (k === 'measureText') return () => ({ width: 10 });
      return () => undefined;
    },
    set(t, k, v) {
      if ((k === 'fillStyle' || k === 'strokeStyle' || k === 'shadowColor') && typeof v === 'string') seen.add(v);
      t[k] = v;
      return true;
    },
  });
}
class FakeCanvas {
  constructor(public width: number, public height: number) {}
  private ctx = fakeContext(this);
  getContext(): unknown { return this.ctx; }
  transferToImageBitmap(): unknown { return {}; }
}
const had = (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas;
beforeAll(() => { (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = FakeCanvas; });
afterAll(() => { (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = had; });

const colorsOf = (name: ArtName): { colors: Set<string>; team: boolean } => {
  seen = new Set();
  const { team } = paintTeam(name, 0.25);
  return { colors: seen, team };
};

const PURPLE = 4, BLUE = 0, RED = 1, GREEN = 2;

describe('aulavärin sävyt', () => {
  it('oletusväri pitää vanhan sinisen ja punaisen paletin täsmälleen', () => {
    expect(teamPal('own', BLUE)).toEqual(PALS.own);
    expect(teamPal('enemy', RED)).toEqual(PALS.enemy);
    expect(teamPal('mark', RED)).toEqual(PALS.mark);
    expect(teamPal('own', null)).toBe(PALS.own);
    for (const c of ['#3465a8', 'rgba(18,30,60,.55)', '#3f74bd', '#28508c']) expect(shiftShade(c, 'own', BLUE)).toBe(c);
    for (const c of ['#b23a2c', 'rgba(64,14,10,.55)', '#c4402f', '#8c2519']) expect(shiftShade(c, 'enemy', RED)).toBe(c);
  });
  it('muu väri siirtää joukkueen sävyt pelaajan väriin', () => {
    const hue = (css: string): number => {
      const n = parseInt(css.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const h = mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
      return (h * 60 + 360) % 360;
    };
    const near = (a: number, b: number): boolean => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) < 12;
    for (const color of [RED, GREEN, 3, PURPLE, 5]) {
      const target = hue('#' + PLAYER_COLORS[color].toString(16).padStart(6, '0'));
      expect(near(hue(teamPal('own', color).main), target)).toBe(true);
      expect(near(hue(shiftShade('#3465a8', 'own', color)), target)).toBe(true);
    }
    const purple = hue('#8c44c9');
    expect(near(hue(teamPal('enemy', PURPLE).main), purple)).toBe(true);
    expect(near(hue(teamPal('enemy', BLUE).main), hue('#2e6bd9'))).toBe(true);
    expect(shiftShade('rgba(18,30,60,.55)', 'own', PURPLE)).toMatch(/^rgba\(\d+,\d+,\d+,\.55\)$/);
    // Lähes harmaa (musteen katto) ei saa väriä.
    expect(shiftShade('#c5c5b4', 'own', PURPLE)).toBe('#c5c5b4');
    // Ei-joukkueen osat pysyvät: iho, teräs ja puu.
    for (const q of ['skin', 'steel', 'wood', 'gold'] as const) expect(teamPal('own', PURPLE)[q]).toBe(PALS.own[q]);
  });
});

describe('kuvan nimi omistajan värissä', () => {
  it('oletusväri ja tuntematon väri pitävät nimen ennallaan', () => {
    expect(buildingArt('barracks', 'done', 'colour', false, 'noble')).toBe('building.barracks.noble.own.colour');
    expect(buildingArt('barracks', 'done', 'colour', false, 'noble', 0, undefined, BLUE)).toBe('building.barracks.noble.own.colour');
    expect(buildingArt('barracks', 'done', 'ink', true, 'brute', 0, undefined, RED)).toBe('building.barracks.brute.enemy.ink');
    expect(teamArt(unitArt('swordsman', 'noble', 'own'), undefined)).toBe('unit.swordsman.noble.own');
    expect(teamArt(unitArt('swordsman', 'noble', 'enemy'), RED)).toBe('unit.swordsman.noble.enemy');
    expect(teamArt(unitArt('archer', 'brute', 'mark'), RED)).toBe('unit.archer.brute.mark');
  });
  it('violetin pelaajan rakennukset, muurit, joukot ja kaatuneet saavat oman värinsä', () => {
    expect(buildingArt('barracks', 'done', 'colour', false, 'noble', 0, undefined, PURPLE)).toBe('building.barracks.noble.own.colour@4');
    expect(buildingArt('main', 'done', 'ink', true, 'brute', 0, undefined, PURPLE)).toBe('building.main.brute.enemy.ink@4');
    expect(buildingArt('wall', 'done', 'colour', true, 'noble', 5, undefined, BLUE)).toBe('wall.5.noble.enemy.colour@0');
    expect(buildingArt('shipyard', 'done', 'colour', false, 'noble', 0, 's', PURPLE)).toBe('building.shipyard.noble.own.colour.s@4');
    expect(buildingArt('cannonTower', 'almost', 'colour', false, 'noble', 0, undefined, PURPLE)).toBe('building.archerTower.noble.almost.colour@4');
    expect(teamArt(unitArt('swordsman', 'noble', 'own'), PURPLE)).toBe('unit.swordsman.noble.own@4');
    expect(teamArt(unitArt('giant', 'brute', 'enemy'), GREEN)).toBe('unit.giant.enemy@2');
    expect(teamArt(unitArt('archer', 'brute', 'mark'), PURPLE)).toBe('unit.archer.brute.mark@4');
    expect(teamArt('unit.worker.noble.busy', PURPLE)).toBe('unit.worker.noble.busy@4');
    expect(teamArt(fallenArt('archer', 'noble', 'enemy'), PURPLE)).toBe('fallen.archer.noble.enemy@4');
    // Vihollisen keskeneräinen ei kerro väriään, haamu ja lumi eivät ole joukkueen värisiä.
    expect(buildingArt('barracks', 'almost', 'colour', true, 'noble', 0, undefined, PURPLE)).toBe('building.barracks.noble.frame.colour');
    expect(teamArt(unitArt('swordsman', 'noble', 'ghost'), PURPLE)).toBe('unit.swordsman.noble.ghost');
    expect(teamArt(fallenArt('archer', 'noble', 'snow'), PURPLE)).toBe('fallen.archer.noble.snow');
    expect(teamArt('seamine.own', PURPLE)).toBe('seamine.own');
    expect(teamOf('unit.submarine.dived')).toBeNull();
    expect(splitArt(teamArt('unit.giant.enemy', GREEN))).toEqual({ base: 'unit.giant.enemy', color: GREEN });
  });
  it('jokaisella värillisellä nimellä on perusnimen kuva', () => {
    for (const name of DEFS.keys()) {
      const side = teamOf(name);
      if (side) expect(DEFS.has(splitArt(teamArt(name, PURPLE)).base)).toBe(true);
    }
  });
});

describe('maalaus pelaajan värissä', () => {
  const BLUE_HOUSE = ['#3465a8', 'rgba(18,30,60,.55)'], RED_HOUSE = ['#b23a2c', 'rgba(64,14,10,.55)'];
  it('oletusvärinen rakennus käyttää vanhoja sinisiä ja punaisia', () => {
    for (const f of ['noble', 'brute'] as const) {
      const own = colorsOf(buildingArt('barracks', 'done', 'colour', false, f));
      expect(BLUE_HOUSE.some((c) => own.colors.has(c))).toBe(true);
      expect(own.team).toBe(false);
      const foe = colorsOf(buildingArt('barracks', 'done', 'colour', true, f));
      expect(RED_HOUSE.some((c) => foe.colors.has(c))).toBe(true);
    }
  });
  it('violetti rakennus ei sisällä joukkueen sinistä eikä punaista', () => {
    const kinds = ['main', 'barracks', 'farm', 'stable', 'workshop', 'lumberMill', 'blacksmith', 'archerTower', 'scoutTower', 'airComplex', 'knowledgeTower', 'futuristicTech', 'manaFountain', 'castle', 'fortress', 'shipyard', 'wall', 'gate'] as const;
    for (const f of ['noble', 'brute'] as const) for (const kind of kinds) for (const enemy of [false, true]) for (const look of ['colour', 'ink'] as const) {
      const name = buildingArt(kind, 'done', look, enemy, f, 5, 's', PURPLE);
      const { colors, team } = colorsOf(name);
      expect(team, name).toBe(true);
      for (const c of [...BLUE_HOUSE, ...RED_HOUSE, '#5a7396', '#b0473a']) expect(colors.has(c), `${name} ${c}`).toBe(false);
      if (look === 'colour') expect(colors.has(shiftShade(enemy ? '#b23a2c' : '#3465a8', enemy ? 'enemy' : 'own', PURPLE)), name).toBe(true);
    }
  });
  it('violetit joukot: tunika violetti, ei sinistä eikä punaista tunikaa', () => {
    const kinds = ['worker', 'swordsman', 'archer', 'spearman', 'cavalry', 'catapult', 'sorcerer', 'scout', 'messenger', 'commander', 'shieldBearer', 'centaur', 'fighter', 'transportShip', 'giant', 'spy'] as const;
    for (const kind of kinds) for (const look of ['own', 'enemy'] as const) {
      const f = kind === 'giant' ? 'brute' : 'noble';
      const name = teamArt(unitArt(kind, f, look), PURPLE);
      const { colors, team } = colorsOf(name);
      expect(team, name).toBe(true);
      expect(colors.has(PALS.own.main), name).toBe(false);
      expect(colors.has(PALS.enemy.main), name).toBe(false);
      expect(colors.has(teamPal(look, PURPLE).main), name).toBe(true);
    }
    const dead = colorsOf(teamArt(fallenArt('swordsman', 'noble', 'own'), PURPLE));
    expect(dead.team).toBe(true);
  });
  it('kartan leima on kokonaan omistajan värinen', () => {
    const stamp = ['#c2503f', '#a03325', '#962a1e', '#b5503f'];
    for (const name of ['unit.archer.noble.mark', 'unit.griffinRider.mark', 'unit.cavalry.brute.mark'] as const) {
      const old = colorsOf(name).colors, now = colorsOf(teamArt(name, PURPLE)).colors;
      expect(stamp.some((c) => old.has(c)), name).toBe(true);
      for (const c of stamp) expect(now.has(c), `${name} ${c}`).toBe(false);
    }
  });
  it('kuva ilman joukkueen värisiä osia jää perusnimelleen', () => {
    expect(teamArt('chips.gold', PURPLE)).toBe('chips.gold');
    expect(colorsOf(teamArt('unit.worker.noble.wood.ghost', PURPLE)).team).toBe(false);
  });
});
