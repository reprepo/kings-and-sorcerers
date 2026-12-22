// Verkkopelin käyttöliittymän logiikka: koodi, kutsu, huoneen rivit, kyltit ja lopun tekstit.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { LobbyClient } from '../src/net/client';
import { LAYOUTS, type MatchStatus, type Mode, type RoomView, type SeatView } from '../src/net/protocol';
import { TEAM_SPAWN_NAMES, canBegin, codeFromHash, codeProblem, endText, explainError, inviteLink, mapSizeName, matchNotice, pausesText, rematch, seatGroups, speedName, tidyCode, waitingFor, type NetNow } from '../src/ui/online';

const human = (name: string, o: Partial<SeatView> = {}): Partial<SeatView> => ({ kind: 'human', name, connected: true, ...o });
function room(seats: Partial<SeatView>[], o: Partial<RoomView> = {}): RoomView {
  const mode: Mode = o.mode ?? 'duel';
  return {
    code: 'ABCDE', phase: 'lobby', mode, modes: [mode], ai: false, speed: 1, mapSize: 'medium', teamSpawn: 'sides', seasons: true, dayNight: true, you: 0, customSeed: false, seed: null,
    seats: LAYOUTS[mode].map((team, i) => ({ kind: 'open', name: '', faction: 'brute', level: null, ready: false, connected: false, host: i === 0, ...seats[i], team })), ...o,
  };
}

describe('huoneeseen liittyminen', () => {
  it('koodi siistitään, ja väärän pituisesta kerrotaan', () => {
    expect(tidyCode(' ab-c dé3fgh')).toBe('ABCDF');
    expect(codeProblem('abcde')).toBeNull();
    expect(codeProblem('abc')).toMatch(/5 kirjainta/);
  });
  it('kutsuosoite on vain osoitteelle, johon kaverikin pääsee', () => {
    expect(inviteLink({ origin: 'http://192.168.1.5:8080', hostname: '192.168.1.5' }, 'ABCDE')).toBe('http://192.168.1.5:8080/#ABCDE');
    for (const hostname of ['localhost', '127.0.0.1', '[::1]']) expect(inviteLink({ origin: 'x', hostname }, 'ABCDE')).toBeNull();
    expect(codeFromHash('#abcde')).toBe('ABCDE');
    for (const h of ['', '#', '#abc', '#abcdef', '#<b>xx']) expect(codeFromHash(h)).toBe('');
  });
  it('kun palvelin ei vastaa, neuvotaan, mitä tehdä', async () => {
    const c = new LobbyClient({ url: 'ws://127.0.0.1:1/ws', store: null });
    c.create('Aino', 'brute');
    const end = performance.now() + 5000;
    while (!c.state.error && performance.now() < end) await new Promise((ok) => setTimeout(ok, 10));
    expect(explainError(c.state.error)).toMatch(/npm run host/);
    expect(explainError('Huone on täynnä.')).toBe('Huone on täynnä.');
    expect(explainError(null)).toBe('');
  });
});

describe('odotushuone', () => {
  it('kahden pelaajan huone: omat ja vapaat rivit ilman tekoälyä', () => {
    const [g, e] = seatGroups(room([human('Aino', { host: true, ready: true })]));
    expect([g!.title, e!.title]).toEqual([null, null]);
    expect(g!.rows[0]).toMatchObject({ title: 'Aino', note: 'sinä, huoneen luoja', own: true, host: true, state: 'ready' });
    expect(e!.rows[0]).toMatchObject({ title: 'Vapaa paikka', state: 'open', canTake: false, canAddAi: false });
  });
  it('neljän paikan huone: puolet, paikan vaihto ja tekoälyt vain luojalle', () => {
    const seats = [human('Aino', { host: true }), {}, human('Eero', { connected: false }), { kind: 'ai' as const, name: 'Vaikea tekoäly', level: 'hard' as const, ready: true, connected: true }];
    const mine = seatGroups(room(seats, { mode: 'teams', ai: true }));
    expect(mine.map((g) => [g.title, g.rows.length])).toEqual([['Oma puoli', 2], ['Vastustajat', 2]]);
    expect(mine[0]!.rows[1]).toMatchObject({ canTake: true, canAddAi: true });
    expect(mine[1]!.rows.map((r) => [r.state, r.ai])).toEqual([['lost', null], ['ready', 'hard']]);
    const other = seatGroups(room(seats, { mode: 'teams', ai: true, you: 2 }));
    expect(other[0]!.rows[1]).toMatchObject({ canTake: true, canAddAi: false });
    expect(other[1]!.rows[1]!.ai).toBeNull();
  });
  it('kertoo, mitä ottelun alku odottaa', () => {
    expect(waitingFor(room([human('Aino')]))).toMatch(/toista pelaajaa/);
    // Odotushuoneessa luoja (Aino) aloittaa pelin, kun muut ovat valmiita.
    const lobby = (eero: boolean, you = 0) => room([human('Aino', { host: true, ready: true }), human('Eero', { ready: eero })], { you });
    expect(waitingFor(lobby(false))).toBe('Odotetaan, että Eero on valmis.');
    expect(canBegin(lobby(false))).toBe(false);
    expect(waitingFor(lobby(true))).toMatch(/Aloita peli/);
    expect(canBegin(lobby(true))).toBe(true);
    expect(waitingFor(lobby(false, 1))).toMatch(/Paina Valmis\. Huoneen luoja aloittaa/);
    expect(waitingFor(lobby(true, 1))).toBe('Odotetaan, että Aino aloittaa pelin.');
    expect(canBegin(lobby(true, 1))).toBe(false); // vain luoja aloittaa
    expect(canBegin(room([human('Aino', { host: true, ready: true })]))).toBe(false); // vapaa paikka
    expect(canBegin(room([human('Aino', { host: true, ready: true }), human('Eero', { ready: true, connected: false })]))).toBe(false);
    // Ottelun jälkeen uusintaottelu alkaa, kun kaikki pyytävät sitä.
    expect(waitingFor(room([human('Aino'), human('Eero')], { phase: 'over', you: 1 }))).toMatch(/kaikki/);
    expect(waitingFor(room([human('Aino'), human('Eero', { ready: true })], { phase: 'over', you: 1 }))).toBe('Odotetaan, että Aino on valmis.');
    expect(waitingFor(room([human('Aino', { ready: true }), human('Eero')], { phase: 'over', you: 1 }))).toMatch(/painat Valmis/);
    expect(waitingFor(room([human('Aino'), human('Eero')], { phase: 'match' }))).toBe('Ottelu alkaa…');
    expect(speedName(1.5)).toBe('Nopea');
    expect(mapSizeName('small')).toBe('Pieni');
    expect(mapSizeName('medium')).toBe('Keskikoko');
    expect(mapSizeName('large')).toBe('Suuri');
    expect(mapSizeName('huge')).toBe('Hyvin suuri');
    expect(TEAM_SPAWN_NAMES).toEqual({ sides: 'Tiimit omilla puolillaan', random: 'Satunnaiset paikat' });
  });
});

describe('ottelun kyltit', () => {
  const net = (status: Partial<MatchStatus> | null, o: Partial<NetNow> = {}): NetNow =>
    ({ connection: 'online', status: status && { paused: null, waiting: [], pausesLeft: 3, ...status }, at: 1000, lostAt: null, names: ['Aino', 'Eero'], you: 0, ...o });
  it('pelin kulkiessa kylttiä ei ole', () => { expect(matchNotice(net({}), 2000)).toBeNull(); expect(matchNotice(net(null), 2000)).toBeNull(); });
  it('oman tauon saa päättää heti, toisen vasta hetken päästä', () => {
    expect(matchNotice(net({ paused: { by: 0, othersMayResumeIn: 30_000 } }), 1000)).toMatchObject({ title: 'Tauko', button: 'resume', enabled: true });
    const other = net({ paused: { by: 1, othersMayResumeIn: 30_000 } });
    expect(matchNotice(other, 11_000)).toMatchObject({ enabled: false, text: 'Eero pyysi taukoa. Voit jatkaa peliä 20 s päästä.' });
    expect(matchNotice(other, 31_000)!.enabled).toBe(true);
  });
  it('katkoksen laskuri kulkee, ja oma katkos on tärkein', () => {
    const s = { waiting: [{ seat: 1, left: 60_000 }], paused: { by: 1, othersMayResumeIn: 0 } };
    expect(matchNotice(net(s), 16_000)).toMatchObject({ title: 'Peli odottaa', text: 'Eero menetti yhteyden. Aikaa palata 45 s.', button: null });
    expect(matchNotice(net(s), 99_000)!.text).toMatch(/ 0 s/);
    expect(matchNotice(net(s, { connection: 'retrying', lostAt: 5000 }), 15_000)).toMatchObject({ title: 'Yhteys katkesi', button: 'leave', text: expect.stringMatching(/50 s/) });
  });
  it('hiljaiseksi jäänyttä luojaa odotetaan, mutta katkos menee edelle', () => {
    expect(matchNotice(net({}, { hostQuiet: true }), 2000)).toMatchObject({ title: 'Odotetaan huoneen luojaa…', button: 'leave', enabled: true });
    expect(matchNotice(net({}, { hostQuiet: true, connection: 'retrying', lostAt: 0 }), 2000)?.title).toBe('Yhteys katkesi');
  });
  it('tauot taipuvat', () => { expect([3, 1, 0].map(pausesText)).toEqual(['Voit pyytää taukoa vielä 3 kertaa.', 'Voit pyytää taukoa vielä 1 kerran.', 'Olet käyttänyt kaikki taukosi.']); });
});

describe('ottelun loppu', () => {
  const names = ['Aino', 'Eero'], end = (o: object) => ({ result: 'won' as const, reason: 'king' as const, by: null, seed: 's', ...o });
  it('syy kerrotaan kummankin puolelta', () => {
    expect(endText(end({}), 0, names)).toEqual({ title: 'Voitto', tone: 'voitto', reason: 'Vihollisen kuningas on kuollut.' });
    expect(endText(end({ reason: 'resign', by: 1 }), 0, names).reason).toBe('Eero luovutti ottelun.');
    expect(endText(end({ result: 'lost', reason: 'resign', by: 1 }), 1, names)).toMatchObject({ title: 'Tappio', reason: 'Luovutit ottelun.' });
    expect(endText(end({ reason: 'timeout', by: 1 }), 0, names).reason).toMatch(/eikä palannut ajoissa/);
    expect(endText(end({ reason: 'timeout', by: 1 }), 0, []).reason).toMatch(/^Toinen pelaaja/);
    expect(endText(end({ result: null, reason: 'error' }), 0, names)).toMatchObject({ title: 'Ottelu keskeytyi', tone: 'kesken' });
  });
  it('uusinta on mahdollinen vain, kun toinen on yhä huoneessa', () => {
    const st = (r: RoomView | null, o = {}) => ({ connection: 'online' as const, room: r, error: null, ...o });
    expect(rematch(st(room([human('Aino'), human('Eero')], { phase: 'over' })))).toMatchObject({ label: 'Uusintaottelu', enabled: true, ready: false });
    expect(rematch(st(room([human('Aino'), human('Eero', { ready: true })], { phase: 'over' }))).text).toBe('Eero haluaa pelata uudestaan.');
    expect(rematch(st(room([human('Aino', { ready: true }), human('Eero')], { phase: 'over' })))).toMatchObject({ label: 'Peru uusintaottelu', ready: true, text: 'Odotetaan, että Eero on valmis.' });
    expect(rematch(st(room([human('Aino')], { phase: 'over' })))).toMatchObject({ enabled: false, room: true });
    expect(rematch(st(null, { error: 'Yhteys palvelimeen katkesi.' }))).toMatchObject({ enabled: false, room: false, text: 'Yhteys palvelimeen katkesi.' });
  });
});
