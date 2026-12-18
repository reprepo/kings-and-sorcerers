// Karttatyypin valinta (Klassinen / Saaristo): asetukset, koon ja vastustajan säännöt, huoneen näkymä ja tekstit.
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_LANG, MAP_KIND_NAMES, MAP_KIND_NAMES_EN, MAP_KIND_NAMES_FI, MAP_KIND_TEXTS, MAP_KIND_TEXTS_EN, MAP_KIND_TEXTS_FI,
  mapKindErrorText, mapKindName, setLang,
} from '../src/i18n';
import { LobbyClient, type SocketLike } from '../src/net/client';
import { LAYOUTS, parseClientMessage, type ClientMessage, type Mode, type RoomView, type SeatView } from '../src/net/protocol';
import { createScenario, practice } from '../src/sim/scenario';
import { MAP_KINDS, MAP_SIZES, type MapSizeKey } from '../src/sim/types';
import { isMapSizeAllowed, mapKindOf, mapSizeNote, mapSizeProblem } from '../src/ui/online';
import {
  DEFAULT_AI_OPPONENT, MAP_KIND_CHOICES, MAP_SIZE_LIST, OPPONENT_LIST, opponentAllowed, parseSettings, sizeAllowed, withMapKind, type Settings,
} from '../src/ui/settings';

afterEach(() => setLang(DEFAULT_LANG));

const base = (o: Partial<Settings> = {}): Settings => ({ ...parseSettings(null), ...o });

describe('asetukset: karttatyyppi säilyy ja pysyy sallittuna', () => {
  it('oletus on Klassinen, ja vieras arvo palautuu oletukseen', () => {
    expect(parseSettings(null).mapKind).toBe('classic');
    expect(parseSettings('{"mapKind":"archipelago","mapSize":"huge"}').mapKind).toBe('archipelago');
    expect(parseSettings('{"mapKind":"moon"}').mapKind).toBe('classic');
    expect(parseSettings('{"mapKind":7}').mapKind).toBe('classic');
  });
  it('tallennettu asetus kulkee JSONin läpi muuttumattomana', () => {
    const s = withMapKind(base({ mapSize: 'massive', enemies: [{ faction: 'noble', level: 'hard' }] }), 'archipelago').settings;
    expect(parseSettings(JSON.stringify(s))).toEqual(s);
  });
  it('rikkinäinen tallennus (Saaristo pienellä kartalla harjoitusvihollista vastaan) korjautuu luettaessa', () => {
    const s = parseSettings('{"mapKind":"archipelago","mapSize":"small","opponent":"practice"}');
    expect(s).toMatchObject({ mapKind: 'archipelago', mapSize: 'large', enemies: [{ faction: 'noble', level: DEFAULT_AI_OPPONENT }] });
  });
});

describe('Saariston säännöt valikossa', () => {
  it('vain pieni ja keskikokoinen kartta sekä harjoitusvihollinen ovat estettyjä', () => {
    expect(MAP_SIZE_LIST.filter((k) => !sizeAllowed('archipelago', k))).toEqual(['small', 'medium']);
    expect(MAP_SIZE_LIST.every((k) => sizeAllowed('classic', k))).toBe(true);
    expect(OPPONENT_LIST.filter((o) => !opponentAllowed('archipelago', o))).toEqual(['practice']);
    expect(OPPONENT_LIST.every((o) => opponentAllowed('classic', o))).toBe(true);
    expect(DEFAULT_AI_OPPONENT).toBe(parseSettings(null).enemies[0]!.level);
  });
  it('Saaristo vaihtaa pienen ja keskikokoisen kartan suureksi, isommat säilyvät', () => {
    for (const k of ['small', 'medium'] as MapSizeKey[]) {
      const fix = withMapKind(base({ mapSize: k }), 'archipelago');
      expect(fix).toMatchObject({ sizeChanged: true, opponentChanged: false });
      expect(fix.settings.mapSize).toBe('large');
    }
    for (const k of ['large', 'huge', 'massive'] as MapSizeKey[]) {
      const fix = withMapKind(base({ mapSize: k }), 'archipelago');
      expect(fix.sizeChanged).toBe(false);
      expect(fix.settings.mapSize).toBe(k);
    }
  });
  it('Saaristo vaihtaa harjoitusvihollisen oletustekoälyksi, tekoälyn taso säilyy', () => {
    const fix = withMapKind(base({ enemies: [{ faction: 'noble', level: 'practice' }], mapSize: 'huge' }), 'archipelago');
    expect(fix).toMatchObject({ sizeChanged: false, opponentChanged: true });
    expect(fix.settings.enemies[0]!.level).toBe('normal');
    for (const o of ['easy', 'normal', 'hard'] as const) expect(withMapKind(base({ enemies: [{ faction: 'noble', level: o }] }), 'archipelago').settings.enemies[0]!.level).toBe(o);
  });
  it('paluu Klassiseen ei muuta kokoa eikä vastustajaa, eikä muihin asetuksiin kosketa', () => {
    const arch = withMapKind(base({ mapSize: 'small', enemies: [{ faction: 'noble', level: 'practice' }], seed: 'abc', faction: 'noble', seasons: false }), 'archipelago').settings;
    const back = withMapKind(arch, 'classic');
    expect(back).toMatchObject({ sizeChanged: false, opponentChanged: false });
    expect(back.settings).toEqual({ ...arch, mapKind: 'classic' });
    expect(arch).toMatchObject({ seed: 'abc', faction: 'noble', seasons: false });
  });
  it('jokainen valikossa mahdollinen yhdistelmä kelpaa simulaatiolle', () => {
    for (const k of MAP_KINDS) for (const size of MAP_SIZE_LIST) for (const opponent of OPPONENT_LIST) {
      const s = withMapKind(base({ mapSize: size, enemies: [{ faction: 'noble', level: opponent }] }), k).settings;
      expect(sizeAllowed(s.mapKind, s.mapSize) && opponentAllowed(s.mapKind, s.enemies[0]!.level)).toBe(true);
    }
  });
});

const human = (name: string, o: Partial<SeatView> = {}): Partial<SeatView> => ({ kind: 'human', name, connected: true, ...o });
function room(seats: Partial<SeatView>[], o: Partial<RoomView> = {}): RoomView {
  const mode: Mode = o.mode ?? 'duel';
  return {
    code: 'ABCDE', phase: 'lobby', mode, modes: [mode], ai: false, speed: 1, mapSize: 'large', teamSpawn: 'sides', seasons: true, dayNight: true, you: 0, customSeed: false, seed: null,
    seats: LAYOUTS[mode].map((team, i) => ({ kind: 'open', name: '', faction: 'brute', level: null, ready: false, connected: false, host: i === 0, ...seats[i], team })), ...o,
  };
}

describe('verkkopelin huone: karttatyyppi', () => {
  it('puuttuva karttatyyppi on Klassinen (vanha palvelin)', () => {
    expect(mapKindOf(room([human('Aino')]))).toBe('classic');
    expect(mapKindOf(room([human('Aino')], { mapKind: 'archipelago' }))).toBe('archipelago');
  });
  it('Saaristossa pieni ja keskikokoinen kartta ovat estettyjä, ja syy kerrotaan', () => {
    setLang('fi');
    const r = room([human('Aino', { host: true })], { mapKind: 'archipelago' });
    expect(MAP_SIZE_LIST.filter((k) => !isMapSizeAllowed(r, k))).toEqual(['small', 'medium']);
    expect(mapSizeProblem(r, 'small')).toBe('Saaristo vaatii vähintään suuren kartan.');
    expect(mapSizeProblem(r, 'huge')).toBeNull();
    expect(mapSizeNote(r)).toBe('Saaristo vaatii vähintään suuren kartan.');
    const classic = room([human('Aino', { host: true })], { mapSize: 'small' });
    expect(MAP_SIZE_LIST.every((k) => isMapSizeAllowed(classic, k))).toBe(true);
    expect(mapSizeNote(classic)).toBe('');
  });
  it('Saariston ja 5–6 pelaajan säännöt yhdessä', () => {
    setLang('en');
    const five = [human('A', { host: true }), human('B'), human('C'), human('D'), human('E')];
    const r = room(five, { mode: 'ffa', mapKind: 'archipelago' });
    expect(MAP_SIZE_LIST.filter((k) => !isMapSizeAllowed(r, k))).toEqual(['small', 'medium']);
    expect(mapSizeProblem(r, 'medium')).toBe('Archipelago requires at least a large map.');
    expect(mapSizeNote(r)).toBe('Archipelago requires at least a large map. 5–6 players use at least a large map.');
    expect(mapSizeProblem(room(five, { mode: 'ffa' }), 'medium')).toBe('5–6 players require at least a large map.');
  });
  it('huoneen luonti ja karttatyypin vaihto lähettävät karttatyypin palvelimelle', () => {
    const sent: ClientMessage[] = [];
    const socket: SocketLike = { readyState: 1, binaryType: '', onmessage: null, onclose: null, send: (t) => { sent.push(JSON.parse(t) as ClientMessage); }, close: () => { /* testi */ } };
    const c = new LobbyClient({ store: null, connect: (first) => { sent.push(first); return socket; } });
    c.create('Aino', 'brute', 'huge', true, true, 'summer', false, 'normal', 'archipelago');
    expect(sent[0]).toMatchObject({ t: 'create', mapKind: 'archipelago', mapSize: 'huge' });
    expect(parseClientMessage(JSON.stringify(sent[0]))).toMatchObject({ mapKind: 'archipelago' });
    c.setMapKind('classic');
    expect(sent.at(-1)).toEqual({ t: 'mapKind', mapKind: 'classic' });
    c.leave();
  });
});

describe('tekstit molemmilla kielillä', () => {
  it('nimet ja valinnat vaihtuvat kielen mukana', () => {
    setLang('en');
    expect(MAP_KIND_CHOICES.map((c) => c.label)).toEqual(['Classic', 'Archipelago']);
    expect(MAP_KIND_NAMES.archipelago).toBe('Archipelago');
    expect(MAP_KIND_TEXTS.map).toBe('Map');
    setLang('fi');
    expect(MAP_KIND_CHOICES.map((c) => c.label)).toEqual(['Klassinen', 'Saaristo']);
    expect(MAP_KIND_NAMES.classic).toBe('Klassinen');
    expect(MAP_KIND_TEXTS.map).toBe('Kartta');
    expect(mapKindName('archipelago', 'en')).toBe('Archipelago');
  });
  it('jokaisella tekstillä on suomennos ja englanninnos, eivätkä ne ole samat', () => {
    expect(Object.keys(MAP_KIND_NAMES_FI)).toEqual(Object.keys(MAP_KIND_NAMES_EN));
    expect(Object.keys(MAP_KIND_NAMES_EN)).toEqual([...MAP_KINDS]);
    expect(Object.keys(MAP_KIND_TEXTS_FI)).toEqual(Object.keys(MAP_KIND_TEXTS_EN));
    for (const k of Object.keys(MAP_KIND_TEXTS_EN) as (keyof typeof MAP_KIND_TEXTS_EN)[]) {
      expect(MAP_KIND_TEXTS_EN[k].length).toBeGreaterThan(1);
      expect(MAP_KIND_TEXTS_FI[k]).not.toBe(MAP_KIND_TEXTS_EN[k]);
    }
  });
  it('simulaation virheet Saariston rajoista tunnistetaan ja käännetään', () => {
    const tooSmall = (() => {
      try { createScenario({ ...practice('x', 'brute', MAP_SIZES.medium), players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }], mapKind: 'archipelago' }); } catch (e) { return (e as Error).message; }
      return '';
    })();
    const noPractice = (() => {
      try { createScenario({ ...practice('x', 'brute', MAP_SIZES.large), mapKind: 'archipelago' }); } catch (e) { return (e as Error).message; }
      return '';
    })();
    expect(mapKindErrorText(tooSmall, 'en')).toBe('Archipelago requires at least a large map.');
    expect(mapKindErrorText(tooSmall, 'fi')).toBe(tooSmall);
    expect(mapKindErrorText(noPractice, 'en')).toBe('The practice enemy is not available on Archipelago.');
    expect(mapKindErrorText(noPractice, 'fi')).toBe(noPractice);
    expect(mapKindErrorText('Jotain muuta.')).toBeNull();
  });
});
