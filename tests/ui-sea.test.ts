// Merelle lähtemisen käyttöliittymä: telakan sijoitus ja suunta, rantavihjeet, pikanäppäimet, rakennusvalikko karttatyypin mukaan
// ja se, että jokaisella yksiköllä ja rakennuksella on kuva (puuttuva kuva kaatoi ennen ottelun).
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { artNames, buildingArt, unitArt, type ArtName } from '../src/render/art';
import { dockSides } from '../src/render/dock';
import { CARGO_SHIPS, CREW_LEVELS, WAKES } from '../src/render/ships';
import { bodyHeight, bodyReach, crewLevel } from '../src/render/units';
import { BUILDINGS, FACTIONS, TRANSPORT_SLOTS } from '../src/sim/data';
import { MAP_SIZE, T, type BuildingKind, type Faction, type GameView, type OwnView, type SeaSide, type UnitKind } from '../src/sim/types';
import { BUILD_GROUPS, buildOptions, dockHint, shipyardFail } from '../src/ui/economy';
import { BUILD_KEYS, BUILD_TAB_KEYS, BUILDING_ACTION_KEYS, CARRIER_KEYS, COMBAT_KEYS, PRODUCT_KEYS, UNIT_KEYS, WORKER_KEYS } from '../src/ui/hotkeys';
import { BUILDING_NAMES, KIND_NAMES } from '../src/ui/names';
import { allShips, boardWarning, cannotDig, nearestSea, ordersIntoWater, shipAtShore, unloadSpot, unloadWarning, wadingCost, wadingCount, type KnownAt } from '../src/ui/sea';

afterEach(() => setLang(DEFAULT_LANG));

const N = 32;
/** Pieni kartta: ruohoa, ja x >= 20 merta. */
function terrain(edit?: (t: Uint8Array) => void): Uint8Array {
  const t = new Uint8Array(N * N).fill(T.GRASS);
  for (let y = 0; y < N; y++) for (let x = 20; x < N; x++) t[y * N + x] = T.WATER;
  edit?.(t);
  return t;
}
const knownOf = (t: Uint8Array): KnownAt => (x, y) => (x < 0 || y < 0 || x >= N || y >= N ? T.UNKNOWN : t[y * N + x]!);
/** Näkymä, jossa koko kartta on piirretty eikä valoa ole. */
const viewOf = (t: Uint8Array): Pick<GameView, 'chart' | 'lights' | 'liveTerrain'> & { mapSize: number } => ({
  mapSize: N, lights: [], liveTerrain: new Uint8Array(N * N).fill(T.UNKNOWN),
  chart: { terrain: t, seenAt: new Int32Array(N * N), marks: new Map(), buildings: new Map() } as unknown as GameView['chart'],
});

let id = 0;
const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false, returnHome: false, repeat: false,
  job: null, carrying: null, followId: null, queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: null, hidden: null, looks: null, thrall: null, ...o,
});

describe('jokaisella yksiköllä ja rakennuksella on kuva', () => {
  const names = new Set<ArtName>(artNames());
  const factions = Object.keys(FACTIONS) as Faction[];

  it('jokainen yksikkölaji kummallekin factionille kaikissa ilmeissä', () => {
    const missing: string[] = [];
    for (const kind of Object.keys(KIND_NAMES) as UnitKind[]) for (const f of factions) for (const look of ['own', 'enemy', 'ghost', 'mark'] as const) {
      const name = unitArt(kind, f, look);
      if (!names.has(name)) missing.push(name);
    }
    expect(missing).toEqual([]);
  });

  it('jokainen rakennus kaikissa vaiheissa, ilmeissä ja telakka kaikkiin suuntiin', () => {
    const missing: string[] = [];
    for (const kind of Object.keys(BUILDING_NAMES) as BuildingKind[]) for (const f of factions) for (const look of ['ink', 'colour'] as const) for (const enemy of [false, true]) {
      for (const stage of ['site', 'frame', 'almost', 'done'] as const) for (const dock of [undefined, 'n', 'e', 's', 'w'] as (SeaSide | undefined)[]) {
        for (const links of kind === 'wall' || kind === 'gate' ? [0, 5, 10, 15] : [0]) {
          const name = buildingArt(kind, stage, look, enemy, f, links, dock);
          if (!names.has(name)) missing.push(name);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('laivoilla on kansikuorma, soutajilla vene ja vedellä vana ja rengas', () => {
    for (const kind of CARGO_SHIPS) for (const f of factions) for (let n = 1; n <= CREW_LEVELS; n++) expect(names.has(`unit.${kind}.${f}.own.crew${n}`)).toBe(true);
    for (const who of ['messenger', 'scout'] as const) for (const f of factions) for (const s of [0, 1] as const) for (const look of ['own', 'enemy', 'ghost', 'mark'] as const) {
      expect(names.has(`unit.${who}.${f}.row${s}.${look}`)).toBe(true);
    }
    for (let i = 0; i < WAKES; i++) expect(names.has(`wake.${i}`)).toBe(true);
    expect(names.has('ripple')).toBe(true);
  });

  it('telakan suunnat: länsi on idän peilikuva, tuntematon piirretään itään', () => {
    expect(buildingArt('shipyard', 'done', 'colour', false, 'noble', 0, 'w')).toBe(buildingArt('shipyard', 'done', 'colour', false, 'noble', 0, 'e'));
    expect(buildingArt('shipyard', 'done', 'colour', false, 'noble', 0, undefined)).toBe('building.shipyard.noble.own.colour.e');
    expect(buildingArt('shipyard', 'frame', 'ink', true, 'brute', 0, 's')).toBe('building.shipyard.brute.frame.ink.s');
  });
});

describe('laivan kuva ja osuma-alue', () => {
  it('kannella näkyvä kuorma kasvaa kyydissä olevien mukana', () => {
    expect(crewLevel(0)).toBe(0);
    expect(crewLevel(1)).toBe(1);
    expect(crewLevel(TRANSPORT_SLOTS.transportShip ?? 10)).toBe(CREW_LEVELS);
    for (let n = 1; n <= 10; n++) expect(crewLevel(n)).toBeGreaterThanOrEqual(crewLevel(n - 1));
  });
  it('laivaan osuu rungosta: keskikohta on matala ja alue riittää koko laivalle', () => {
    expect(bodyHeight('transportShip', 'noble')).toBeGreaterThan(0);
    expect(bodyHeight('transportShip', 'noble')).toBeLessThan(1.2);
    expect(bodyReach('transportShip', 'noble')).toBeGreaterThan(0.5);
  });
});

describe('rakennusvalikko ja pikanäppäimet', () => {
  it('telakka on valikossa vain Saaristossa', () => {
    const builders = [unit('worker')];
    expect(buildOptions(builders)).not.toContain('shipyard');
    expect(buildOptions(builders, 'classic')).not.toContain('shipyard');
    expect(buildOptions(builders, 'archipelago')).toContain('shipyard');
    expect(buildOptions([unit('commander')], 'archipelago')).toEqual(['main']);
  });

  it('telakan näppäin ei törmää Kehitys-välilehdellä eikä rakentajan muihin näppäimiin', () => {
    const tech = BUILD_GROUPS.find((g) => g.kinds.includes('shipyard'))!.kinds.map((k) => BUILD_KEYS[k]);
    expect(new Set(tech).size).toBe(tech.length);
    const builder = [...Object.values(WORKER_KEYS), ...Object.values(UNIT_KEYS), ...BUILD_TAB_KEYS];
    expect(builder).not.toContain(BUILD_KEYS.shipyard);
  });

  it('telakan paneelin näppäimet ovat erilliset ja purku (T) ei törmää yksikköjen näppäimiin', () => {
    const yard = [...Object.values(PRODUCT_KEYS.shipyard ?? {}), ...Object.values(BUILDING_ACTION_KEYS)];
    expect(new Set(yard).size).toBe(yard.length);
    expect(PRODUCT_KEYS.shipyard?.transportShip).toBe('t');
    const units = [...Object.values(UNIT_KEYS), ...Object.values(COMBAT_KEYS)];
    expect(units).not.toContain(CARRIER_KEYS.unload);
  });
});

describe('telakan sijoitus', () => {
  it('merenpuoleinen sivu löytyy samassa järjestyksessä kuin simulaatiossa (n, e, s, w)', () => {
    const t = terrain();
    expect(dockSides((i) => t[i]!, N, 17, 5).dock).toBe('e'); // itäsivu x = 20 on merta
    expect(dockSides((i) => t[i]!, N, 10, 5).dock).toBeNull();
    const lake = terrain((m) => { for (let x = 4; x < 9; x++) m[3 * N + x] = T.WATER; for (let y = 4; y < 9; y++) m[y * N + 3] = T.WATER; });
    const both = dockSides((i) => lake[i]!, N, 4, 4);
    expect(both.sides.n).toBe('sea'); expect(both.sides.w).toBe('sea');
    expect(both.dock).toBe('n'); // pohjoinen ennen länttä
  });

  it('osin tuntematon ranta on mahdollinen mutta ei varma', () => {
    const t = terrain((m) => { m[6 * N + 20] = T.UNKNOWN; });
    const d = dockSides((i) => t[i]!, N, 17, 5);
    expect(d.dock).toBeNull();
    expect(d.maybe).toBe('e');
    expect(d.sides.e).toBe('unknown');
  });

  it('syyteksti kertoo, miksi telakka ei sovi, ja hyvä paikka kertoo laivojen suunnan', () => {
    setLang('en');
    expect(shipyardFail(viewOf(terrain()), { x: 10, y: 5 })).toMatch(/whole side \(3 tiles\) against the sea/);
    expect(shipyardFail(viewOf(terrain()), { x: 17, y: 5 })).toBeNull();
    expect(shipyardFail(viewOf(terrain((m) => { m[6 * N + 20] = T.UNKNOWN; })), { x: 17, y: 5 })).toMatch(/not on your map/);
    // Ala ei ole ruohoa eikä merta
    expect(shipyardFail(viewOf(terrain((m) => { m[5 * N + 17] = T.FOREST; })), { x: 17, y: 5 })).toMatch(/clear grass or open sea/);
    // Veteen ulottuva telakka käy, kokonaan vedessä oleva ei, eikä luoto, jolle rakentaja ei pääse maalta
    expect(shipyardFail(viewOf(terrain()), { x: 19, y: 5 })).toBeNull();
    expect(shipyardFail(viewOf(terrain()), { x: 20, y: 5 })).toMatch(/at least one tile/i);
    expect(shipyardFail(viewOf(terrain((m) => { m[20 * N + 26] = T.GRASS; })), { x: 26, y: 20 })).toMatch(/from land/);
    expect(dockHint(viewOf(terrain()), { x: 17, y: 5 })).toBe('Ships launch to the east');
    expect(dockHint(viewOf(terrain()), { x: 10, y: 5 })).toBeNull();
    setLang('fi');
    expect(shipyardFail(viewOf(terrain()), { x: 10, y: 5 })).toMatch(/merta vasten/);
    expect(dockHint(viewOf(terrain()), { x: 17, y: 5 })).toBe('Laivat lähtevät itään');
  });

  it('telakka on 3×3', () => { expect(BUILDINGS.shipyard.size).toBe(3); expect(MAP_SIZE).toBeGreaterThan(N); });
});

describe('ranta laivan kyytiin noustessa ja purettaessa', () => {
  const known = knownOf(terrain());

  it('laiva rannan tuntumassa kelpaa, kaukana merellä ei', () => {
    expect(shipAtShore(known, { x: 21.5, y: 10.5 })).toBe(true);
    expect(shipAtShore(known, { x: 28.5, y: 10.5 })).toBe(false);
    setLang('en');
    expect(boardWarning(known, { kind: 'transportShip', x: 28.5, y: 10.5 })).toMatch(/too far from shore/);
    expect(boardWarning(known, { kind: 'transportShip', x: 21.5, y: 10.5 })).toBeNull();
    expect(boardWarning(known, { kind: 'airTransport', x: 28.5, y: 10.5 })).toBeNull(); // ilmakuljetus lastaa missä vain
  });

  it('purkukohta: rannan vesi käy, keskellä merta ei ole rantaa ja syvällä sisämaassa laiva pysähtyy rantaan', () => {
    expect(unloadSpot(known, { x: 21.5, y: 10.5 })).toBe('ok');
    expect(unloadSpot(known, { x: 18.5, y: 10.5 })).toBe('ok');
    expect(unloadSpot(known, { x: 29.5, y: 10.5 })).toBe('noShore');
    expect(unloadSpot(known, { x: 5.5, y: 10.5 })).toBe('inland');
    setLang('en');
    expect(unloadWarning('noShore')).toMatch(/No shore nearby/);
    expect(unloadWarning('inland')).toMatch(/nearest shore/);
    expect(unloadWarning('ok')).toBeNull();
  });

  it('pelkkien laivojen käskymerkki siirtyy lähimpään veteen', () => {
    expect(allShips([unit('transportShip')])).toBe(true);
    expect(allShips([unit('transportShip'), unit('swordsman')])).toBe(false);
    expect(allShips([])).toBe(false);
    expect(nearestSea(known, { x: 17.5, y: 4.5 })).toEqual({ x: 20.5, y: 4.5 });
    expect(nearestSea(known, { x: 25.2, y: 4.3 })).toEqual({ x: 25.2, y: 4.3 });
    expect(nearestSea(known, { x: 2.5, y: 4.5 }, 6)).toBeNull();
  });
});

describe('kahlaaminen näkyy pelaajalle', () => {
  const at = (kind: UnitKind, x: number, extra: Partial<OwnView> = {}): OwnView => ({ id: 1, kind, x, y: 10.5, live: true, burrowed: false, ...extra } as OwnView);
  const t = terrain(), wet = { x: 20.5, y: 10.5 };

  it('kursori varoittaa vain, kun käsky vie jonkun rantaveteen', () => {
    const into = (kinds: UnitKind[], p = wet, attack = false, boats = false): boolean => ordersIntoWater(t, kinds.map((kind) => ({ kind })), p, attack, boats);
    expect(into(['swordsman'])).toBe(true);
    expect(into(['catapult', 'archer'])).toBe(true);           // jousimies kahlaa, katapultti jää rannalle
    expect(into(['catapult', 'powderCart'])).toBe(false);
    expect(into(['fighterShip', 'griffinRider'])).toBe(false);
    expect(into(['archer'], wet, true)).toBe(false);           // hyökkäyskäsky ei vie ampujia veteen
    expect(into(['swordsman'], wet, true)).toBe(true);
    expect(into(['swordsman'], { x: 19.5, y: 10.5 })).toBe(false); // ranta
    expect(into(['swordsman'], { x: 22.5, y: 10.5 })).toBe(false); // ulappa
    expect(into(['swordsman'], { x: -1, y: 10.5 })).toBe(false);
    expect(into(['scout'], wet, false, true)).toBe(false);     // Saaristossa scout soutaa
    expect(into(['scout'])).toBe(true);
  });

  it('tilarivi laskee vain vedessä seisovat, joihin on yhteys', () => {
    const known = knownOf(t);
    expect(wadingCount(known, [at('swordsman', 20.5), at('archer', 19.5)])).toBe(1);
    expect(wadingCount(known, [at('swordsman', 20.5, { live: false }), at('swordsman', 20.5, { aboard: 5 }), at('scout', 20.5, { rowing: true }), at('fighterShip', 20.5)])).toBe(0);
  });

  it('kaivautuminen estyy vain, kun jokainen pinnalla oleva M.O.L.E on vedessä tai jäällä', () => {
    const known = knownOf(terrain((m) => { m[10 * N + 21] = T.ICE; }));
    expect(cannotDig(known, [at('mole', 20.5), at('mole', 21.5), at('swordsman', 5.5)])).toBe(true);
    expect(cannotDig(known, [at('mole', 20.5), at('mole', 19.5)])).toBe(false);
    expect(cannotDig(known, [at('mole', 20.5, { live: false })])).toBe(false); // vanha tieto: käsky lähtee
    expect(cannotDig(known, [at('mole', 19.5, { burrowed: true })])).toBe(false);
    expect(cannotDig(known, [at('swordsman', 20.5)])).toBe(false);
  });

  it('haitat luetaan säännöistä', () => {
    setLang('fi');
    expect(wadingCost()).toBe('Rantavedessä 50 % hitaampi ja kärsii 25 % enemmän vahinkoa');
  });
});
