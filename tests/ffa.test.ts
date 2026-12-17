// FFA-pelimuoto (2–6 pelaajaa): kartat, putoaminen, katsojatilat, huoneen asetukset ja käyttöliittymälogiikka.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { createAi } from '../src/ai/index';
import { LobbyClient, type TokenStore } from '../src/net/client';
import { LAYOUTS, type RoomView, type SeatView } from '../src/net/protocol';
import { startHost, type Host, type HostOptions } from '../src/server/host';
import { addBuilding, finishBuilding } from '../src/sim/buildings';
import { createMatch } from '../src/sim/game';
import { generateMap } from '../src/sim/mapgen';
import { createScenario } from '../src/sim/scenario';
import { stepScenario } from '../src/sim/sim';
import { DEFAULT_SPECTATOR, MAP_SIZES, T, idx, type Faction, type MatchSetup, type PlayerId, type Team } from '../src/sim/types';
import { addUnit, dist } from '../src/sim/world';
import { eliminatedText, endText, isLargeMapRequired, isMapSizeAllowed, rematch, seatGroups, spectatorSummary, waitingFor } from '../src/ui/online';

const hosts: Host[] = [], clients: LobbyClient[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  for (const h of hosts.splice(0)) await h.close();
});

const host = async (o: Partial<HostOptions> = {}): Promise<Host> => {
  const h = await startHost({
    port: 0, address: '127.0.0.1', dist: null, createMatch,
    modes: ['duel', 'teams', 'ffa'],
    createAi: (game, level, seed) => { const ai = createAi({ seed, level }); return { think: () => ai.step(game) }; },
    ...o,
  });
  hosts.push(h);
  return h;
};
const memory = (): TokenStore => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };
const client = (h: Host): LobbyClient => {
  const c = new LobbyClient({ url: `ws://127.0.0.1:${h.port}/ws`, store: memory() });
  clients.push(c);
  return c;
};
async function until(cond: () => unknown, what: string, ms = 6000): Promise<void> {
  const end = performance.now() + ms;
  while (!cond()) {
    if (performance.now() > end) throw new Error(`Ei tapahtunut ajoissa: ${what}`);
    await new Promise((ok) => setTimeout(ok, 5));
  }
}

const ffaSetup = (seed: string, count: number, mapSize = count > 4 ? MAP_SIZES.large : MAP_SIZES.medium): MatchSetup => ({
  seed, mapSize, ffa: true,
  players: Array.from({ length: count }, (_, i) => ({
    faction: (i % 2 === 0 ? 'brute' : 'noble') as Faction,
    team: i as Team,
    control: 'seat' as const,
    color: i,
    name: `Pelaaja ${i + 1}`,
  })),
});

describe('FFA-kartta ja skenaario', () => {
  it('luo 3–6 aloituspaikkaa ja omat kaivokset sekä hylkää 5–6 pelaajaa pienillä kartoilla', () => {
    const m4 = generateMap('ffa-4', false, MAP_SIZES.medium, 'sides', 4);
    expect(m4.bases).toHaveLength(4);
    for (let i = 0; i < 4; i++) {
      const mine = m4.mines[i];
      const d = dist(m4.bases![i], { x: mine.x + 1, y: mine.y + 1 });
      expect(d).toBeGreaterThanOrEqual(5);
      expect(d).toBeLessThanOrEqual(7.1);
    }

    const m6 = generateMap('ffa-6', false, MAP_SIZES.large, 'sides', 6);
    expect(m6.bases).toHaveLength(6);
    for (let a = 0; a < 6; a++) {
      for (let b = a + 1; b < 6; b++) {
        expect(dist(m6.bases![a], m6.bases![b])).toBeGreaterThanOrEqual(30);
      }
      const mine = m6.mines[a];
      const d = dist(m6.bases![a], { x: mine.x + 1, y: mine.y + 1 });
      expect(d).toBeGreaterThanOrEqual(5);
      expect(d).toBeLessThanOrEqual(7.1);
    }

    expect(() => createScenario(ffaSetup('liian-pieni', 5, MAP_SIZES.medium))).toThrow(/vähintään suuren kartan/);
    expect(() => createScenario(ffaSetup('liian-pieni-6', 6, MAP_SIZES.small))).toThrow(/vähintään suuren kartan/);
  });

  it('6 pelaajan FFA: putoajan joukot ja rakennukset tuhoutuvat, muut jatkavat, ja katsojatilat toimivat', () => {
    const match = createMatch(ffaSetup('ffa-sim-6', 6, MAP_SIZES.large));
    const v0 = match.seat(0).view();
    expect(v0.ffa).toBe(true);
    expect(v0.playerColor).toBe(0);
    expect(v0.players).toHaveLength(6);
    expect(v0.players!.every((p) => p.alive)).toBe(true);

    // Pelaaja 1 luovuttaa: ottelu jatkuu 5 pelaajalla.
    match.resign(1);
    match.step();
    expect(match.over).toBe(false);
    expect(match.seat(1).view().eliminated).toBe(true);
    expect(match.seat(1).view().result).toBe('lost');
    expect(match.seat(0).view().result).toBeNull();
    expect(match.seat(0).view().players![1].alive).toBe(false);

    // Katsojatila 1: kaikkinäkevä näkee muiden elävät joukot väreineen ja puolineen.
    const omni = match.spectatorView!(1, 'omniscient');
    expect(omni.omniscient).toBe(true);
    expect(omni.spectating).toBe(true);
    expect(omni.own).toHaveLength(0);
    expect(omni.enemies.length).toBeGreaterThanOrEqual(5);
    expect(new Set(omni.enemies.map((e) => e.color)).size).toBe(5);
    expect(new Set(omni.enemies.map((e) => e.faction))).toEqual(new Set(['brute', 'noble']));

    // Katsojatila 2: oma viimeinen kartta ei paljasta uusia vihollisia eikä valoja.
    const own = match.spectatorView!(1, 'own');
    expect(own.omniscient).toBe(false);
    expect(own.spectating).toBe(true);
    expect(own.lights).toHaveLength(0);
    expect(own.enemies).toHaveLength(0);
    expect(own.spectateMode).toBe('own');

    // Katsojatila 3: elossa olevan pelaajan näkymä.
    const follow2 = match.spectatorView!(1, 'follow', 2);
    expect(follow2.spectating).toBe(true);
    expect(follow2.omniscient).toBe(false);
    expect(follow2.spectateMode).toBe('follow');
    expect(follow2.spectateTarget).toBe(2);
    expect(follow2.playerColor).toBe(2);
    expect(follow2.own.length).toBeGreaterThan(0);

    // Pudotetaan pelaajat 2, 3, 4, 5 -> pelaaja 0 voittaa!
    for (const id of [2, 3, 4, 5] as PlayerId[]) {
      match.resign(id);
      match.step();
    }
    expect(match.over).toBe(true);
    expect(match.seat(0).view().result).toBe('won');
    expect(match.seat(1).view().result).toBe('lost');
    const rev = match.seat(0).reveal();
    expect(rev.units.some((u) => u.color === 0 && u.faction === 'brute')).toBe(true);
  });

  it('putoajan joukot ja rakennukset todella katoavat maailmasta kesken ottelun', () => {
    const s = createScenario(ffaSetup('ffa-raze', 3, MAP_SIZES.medium));
    const w = s.world;
    const p1 = w.players[1];
    const bx = Math.floor(p1.base.x) - 1, by = Math.floor(p1.base.y) - 1;
    const b = addBuilding(w, 1, 'main', bx, by);
    finishBuilding(w, b);
    addUnit(w, 1, 'swordsman', { x: p1.base.x + 2, y: p1.base.y });
    expect(w.buildings.some((x) => x.owner === 1)).toBe(true);
    expect(w.units.filter((u) => u.owner === 1).length).toBeGreaterThan(1);

    p1.king.hp = 0;
    p1.king.dead = true;
    const over = stepScenario(s);
    expect(over).toBe(false);
    expect(p1.eliminated).toBe(true);
    expect(w.units.some((u) => u.owner === 1)).toBe(false);
    expect(w.buildings.some((x) => x.owner === 1)).toBe(false);
    expect(w.ground[0][idx(bx, by, w.mapSize)]).toBe(T.GRASS);
    expect(w.occupied[idx(bx, by, w.mapSize)]).toBe(0);
  });
});

describe('FFA huone ja verkko-ottelu', () => {
  it('6 paikkaa, vajaalla määrällä aloitus, karttakoon lukitus 5–6 pelaajalla, putoaminen ja katsojatilan vaihto', async () => {
    const h = await host();
    const a = client(h), b = client(h), c = client(h);
    a.create('Aino', 'brute', 'medium');
    await until(() => a.state.room, 'huone');
    a.setMode('ffa');
    await until(() => a.state.room?.mode === 'ffa', 'ffa-tila');
    expect(a.state.room!.seats).toHaveLength(6);
    expect(a.state.room!.spectator).toEqual(DEFAULT_SPECTATOR);

    // 5–6 pelaajalla kartta vaihtuu automaattisesti suureksi ja pienen/keskikoon valinta estetään.
    a.setAi(1, 'easy', 'noble');
    a.setAi(2, 'easy', 'brute');
    a.setAi(3, 'easy', 'noble');
    a.setAi(4, 'easy', 'brute');
    await until(() => a.state.room!.seats.filter((s) => s.kind !== 'open').length === 5, '5 paikkaa');
    expect(a.state.room!.mapSize).toBe('large');
    a.setMapSize('medium');
    await until(() => a.state.error, 'medium estetty 5 pelaajalla');
    expect(a.state.room!.mapSize).toBe('large');
    a.clearError();

    // Poistetaan botit ja liitytään 3 ihmispelaajalla (tyhjät paikat jäävät pois!).
    for (const i of [1, 2, 3, 4]) a.clearSeat(i);
    await until(() => a.state.room!.seats.filter((s) => s.kind !== 'open').length === 1, '1 paikka');
    const code = a.state.room!.code;
    b.join(code, 'Eero', 'noble');
    c.join(code, 'Sini', 'brute');
    await until(() => a.state.room!.seats.filter((s) => s.kind === 'human').length === 3, '3 pelaajaa');
    // Sini siirtyy paikalle 5 (oma väri!).
    c.takeSeat(5);
    await until(() => a.state.room!.seats[5].kind === 'human', 'paikka 5');

    // Katsojatilasta estetään kaikkinäkevä, jätetään oma kartta ja pelaajan näkymä päälle.
    a.setSpectator({ omniscient: false, own: true, follow: true });
    await until(() => a.state.room!.spectator?.omniscient === false, 'spectator-asetus');

    // Kaikki 3 valmiiksi -> ottelu alkaa ilman että paikat 2, 3, 4 on täytetty!
    b.setReady(true); c.setReady(true);
    await until(() => a.state.room!.seats.filter((s) => s.kind === 'human').every((s) => s.ready), 'muut valmiita');
    a.begin();
    await until(() => a.state.game && b.state.game && c.state.game, 'ffa-ottelu alkoi');
    expect(a.state.matchPlayers).toHaveLength(3);
    expect(c.state.game!.view().playerColor).toBe(5);

    // Eero (b) luovuttaa -> saa heti eliminated-ilmoituksen, mutta ottelu jatkuu Ainolle ja Sinille!
    b.resign();
    await until(() => b.state.eliminated !== null, 'b putosi');
    expect(b.state.eliminated!.reason).toBe('resign');
    expect(b.state.eliminated!.allowed).toEqual({ omniscient: false, own: true, follow: true });
    expect(b.state.end).toBeNull();
    expect(a.state.end).toBeNull();

    // Eero yrittää kiellettyä kaikkinäkevää tilaa -> palvelin ei vaihda siihen.
    b.setSpectate('omniscient');
    await new Promise((ok) => setTimeout(ok, 60));
    b.state.game!.step();
    expect(b.state.game!.view().omniscient).toBeFalsy();

    // Eero vaihtaa seuraamaan Siniä (ottelupaikka 2) ja sitten omaan karttaansa.
    b.setSpectate('follow', 2);
    await until(() => { b.state.game!.step(); return b.state.game!.view().spectateMode === 'follow' && b.state.game!.view().spectateTarget === 2; }, 'follow Sini');
    b.setSpectate('own');
    await until(() => { b.state.game!.step(); return b.state.game!.view().spectateMode === 'own'; }, 'oma kartta');
    expect(b.state.game!.view().enemies).toHaveLength(0);

    // Sini luovuttaa -> ottelu päättyy kaikille ja Aino (0) voittaa!
    c.resign();
    await until(() => a.state.end && b.state.end && c.state.end, 'ottelu päättyi');
    expect(a.state.end!.result).toBe('won');
    expect(a.state.end!.winner).toBe(0);
    expect(b.state.end!.result).toBe('lost');
    expect(c.state.end!.result).toBe('lost');
  });
});

describe('FFA-käyttöliittymälogiikka', () => {
  const human = (name: string, o: Partial<SeatView> = {}): Partial<SeatView> => ({ kind: 'human', name, connected: true, ...o });
  function ffaRoom(seats: Partial<SeatView>[], o: Partial<RoomView> = {}): RoomView {
    return {
      code: 'ABCDE', phase: 'lobby', mode: 'ffa', modes: ['duel', 'teams', 'ffa'], ai: true, speed: 1, mapSize: 'medium', teamSpawn: 'sides', seasons: true, dayNight: true,
      spectator: { ...DEFAULT_SPECTATOR }, you: 0, customSeed: false, seed: null,
      seats: LAYOUTS.ffa.map((team, i) => ({ kind: 'open', name: '', faction: 'brute', level: null, ready: false, connected: false, host: i === 0, ...seats[i], team })),
      ...o,
    };
  }

  it('paikat, odotusteksti, karttakokorajoitus, uusintaottelu ja putoamistekstit', () => {
    const r2 = ffaRoom([human('Aino', { host: true }), human('Eero')]);
    const groups = seatGroups(r2);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.rows).toHaveLength(6);
    expect(groups[0]!.rows[0]!.color).toBeTruthy();
    expect(groups[0]!.rows[2]!.canTake).toBe(true);
    expect(waitingFor(ffaRoom([human('Aino', { host: true })]))).toMatch(/vähintään yhtä vastustajaa/);
    expect(waitingFor(r2)).toBe('Odotetaan, että Eero on valmis.');
    expect(isLargeMapRequired(r2)).toBe(false);
    expect(isMapSizeAllowed(r2, 'small')).toBe(true);

    const r5 = ffaRoom([human('Aino', { host: true }), human('Eero'), human('Sini'), human('Kalle'), human('Liisa')]);
    expect(isLargeMapRequired(r5)).toBe(true);
    expect(isMapSizeAllowed(r5, 'small')).toBe(false);
    expect(isMapSizeAllowed(r5, 'medium')).toBe(false);
    expect(isMapSizeAllowed(r5, 'large')).toBe(true);

    expect(rematch({ connection: 'online', room: ffaRoom([human('Aino'), human('Eero')], { phase: 'over' }), error: null }).enabled).toBe(true);
    expect(spectatorSummary({ omniscient: false, own: true, follow: true })).toBe('Oma kartta, Pelaajan näkymä');
    expect(spectatorSummary({ omniscient: false, own: false, follow: false })).toBe('Ei käytössä');
    expect(eliminatedText({ reason: 'king', by: null, allowed: DEFAULT_SPECTATOR }).title).toBe('Tappio');
    expect(endText({ result: 'lost', reason: 'king', by: null, winner: 0, seed: 's' }, 1, ['Aino', 'Eero', 'Sini']).reason).toBe('Aino voitti ottelun.');
  });
});
