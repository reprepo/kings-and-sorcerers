// Yksinpelin chat-komennot ja istunto ilman selainta.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAi } from '../src/ai/index';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { createLocalMatch } from '../src/sim/game';
import { TPS, type PlayerId } from '../src/sim/types';
import { Commands, type CommandHost } from '../src/ui/commands';
import { shortage } from '../src/ui/economy';
import { LocalSession } from '../src/ui/local';
import { affordable } from '../src/ui/walls';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

const players = [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] as const;
const session = (seed = 'istunto'): LocalSession => {
  const { match, dev } = createLocalMatch({ seed, forgedStart: false, players: [...players] });
  return new LocalSession(match, dev, [{ seat: 1, level: 'normal', ai: createAi({ seed: `${seed}/ai`, level: 'normal' }) }], 0, 'Aino');
};

describe('komennot', () => {
  let said: string[], did: string[], time: number, over: boolean, c: Commands;
  const view = createLocalMatch({ seed: 'komento', forgedStart: false, players: [...players] }).match.seat(0).view();
  beforeEach(() => {
    said = []; did = []; time = 0; over = false;
    let paused = false, muted = false, speed = 1;
    const host: CommandHost = {
      seed: 'abc123', get over() { return over; }, get speed() { return speed; }, view: () => view, now: () => time,
      echo: () => { /* oma viesti */ }, reply: (t) => said.push(t),
      togglePause: () => (paused = !paused), setSpeed: (v) => { speed = v; did.push(`speed ${v}`); }, toggleMute: () => (muted = !muted),
      setLanguage: (l) => { setLang(l); did.push(`lang ${l}`); }, copy: (t) => did.push(`copy ${t}`), clear: () => did.push('clear'),
      centerKing: () => { did.push('ping'); return true; }, leave: (how) => did.push(how), devmode: () => did.push('devmode'),
    };
    c = new Commands(host);
    setLang('fi');
  });

  it('/help luettelee komennot mutta ei kerro devmodesta kummallakaan kielellä', () => {
    for (const lang of ['fi', 'en'] as const) {
      setLang(lang);
      c.run('/help');
      for (const name of ['pause', 'speed', 'time', 'stats', 'info', 'ping', 'seed', 'mute', 'lang', 'clear', 'restart', 'new', 'resign', 'quit']) expect(said.at(-1)).toContain(`/${name}`);
      expect(said.at(-1)!.toLowerCase()).not.toContain('dev');
    }
    c.run('/devmode');
    expect(did).toEqual(['devmode']);
  });
  it('nopeuden voi antaa nimellä tai luvulla', () => {
    for (const [word, v] of [['hidas', 0.5], ['tavallinen', 1], ['nopea', 1.5], ['Hyvin nopea', 2], ['very fast', 2], ['1.5', 1.5], ['2x', 2]] as const) {
      c.run(`/speed ${word}`);
      expect(did.at(-1)).toBe(`speed ${v}`);
    }
    const n = did.length;
    c.run('/speed 16'); c.run('/speed');
    expect(did).toHaveLength(n);
    expect(said.at(-1)).toContain('hyvin nopea');
  });
  it('ottelun lopettava komento pitää vahvistaa samalla komennolla ajoissa', () => {
    for (const name of ['restart', 'new', 'resign', 'quit']) {
      did.length = 0;
      c.run(`/${name}`);
      c.run('/time');
      c.run(`/${name}`);
      expect(did).toEqual([]);
      time += 16_000;
      c.run(`/${name}`);
      expect(did).toEqual([]);
      time += 5_000;
      c.run(`/${name}`);
      expect(did).toEqual([name]);
    }
    over = true;
    c.run('/quit');
    expect(did.at(-1)).toBe('quit');
  });
  it('/info tuntee joukot ja rakennukset nimillä', () => {
    c.run('/info jousimies');
    expect(said.at(-1)).toContain('60 kultaa ja 30 puuta');
    c.run('/info archer tower'); c.run('/info kuningas'); c.run('/info parakit'); c.run('/info catapult');
    expect(said.every((s) => !s.includes('ei ole'))).toBe(true);
    c.run('/info lohikäärme');
    expect(said.at(-1)).toContain('ei ole');
  });
  it('muut komennot, tavallinen viesti ja tuntematon komento', () => {
    c.run('/seed'); c.run('/clear'); c.run('/ping'); c.run('/lang en'); c.run('/lang fi');
    expect(did).toEqual(['copy abc123', 'clear', 'ping', 'lang en', 'lang fi']);
    c.run('/pause'); expect(said.at(-1)).toBe('Tauko.');
    c.run('/mute'); expect(said.at(-1)).toBe('Äänet pois.');
    c.run('/stats'); expect(said.at(-1)).toContain('Kultaa 550');
    c.run('/time'); expect(said.at(-1)).toContain('0:00');
    const n = said.length;
    c.run('hei'); expect(said).toHaveLength(n);
    c.run('/hups'); expect(said.at(-1)).toContain('Tuntematon komento /hups');
  });
});

describe('istunto', () => {
  it('devmoden sulkeminen palauttaa säännöt mutta jättää varat ja joukot', () => {
    const s = session();
    expect(s.toggleDev()).toBe(true);
    s.set('free', true); s.set('god', true); s.set('reveal', true); s.speed = 8;
    s.dev.addResources(0, 5000, 5000);
    s.dev.spawnUnits(0, 'archer', 5, s.game().view().base);
    s.dev.setClimate({ season: 'winter' });
    s.switchSeat(1);
    expect(s.dev.rules).toMatchObject({ who: 1, free: true, god: true });
    expect(s.toggleDev()).toBe(false);
    expect([s.dev.rules, s.seat, s.speed, s.used, Object.values(s.toggles).some(Boolean)]).toEqual([null, 0, null, true, false]);
    const v = s.game().view();
    expect([v.resources.gold, v.own.filter((u) => u.kind === 'archer').length, v.climate?.season]).toEqual([5550, 5, 'summer']);
  });
  it('ohjatun paikan botti odottaa, ja pysäytetyt botit eivät tee mitään', () => {
    const played = (stop: (s: LocalSession) => void): number => {
      const s = session();
      s.toggleDev();
      stop(s);
      for (let i = 0; i < 40 * TPS; i++) s.step();
      return s.match.seat(1 as PlayerId).view().buildings.length;
    };
    expect(played(() => { /* botti pelaa */ })).toBeGreaterThan(0);
    expect(played((s) => s.switchSeat(1))).toBe(0);
    expect(played((s) => s.set('botsOff', true))).toBe(0);
  });
  it('tallennus palauttaa myös ohjatun paikan', () => {
    const s = session();
    s.toggleDev();
    s.switchSeat(1);
    const x = s.save();
    s.switchSeat(0);
    for (let i = 0; i < 50; i++) s.step();
    expect(s.load(x.id)).not.toBeNull();
    expect([s.seat, s.match.tick, s.dev.rules?.who]).toEqual([1, 0, 1]);
  });
  it('luovutus päättää ottelun myös päättymättömässä tilassa', () => {
    const s = session();
    s.toggleDev();
    s.set('endless', true);
    s.resign();
    s.step();
    expect(s.game().view().result).toBe('lost');
  });
  it('ilmaisuus ohittaa varojen tarkistukset', () => {
    const poor = { gold: 0, wood: 0, foodUsed: 5, foodCap: 5 };
    expect(shortage(poor, { gold: 1, wood: 1, food: 1 })).not.toBeNull();
    expect(shortage({ ...poor, free: true }, { gold: 1, wood: 1, food: 1 })).toBeNull();
    expect([affordable(poor, 'barracks'), affordable({ ...poor, free: true }, 'barracks')]).toEqual([0, Infinity]);
  });
});
