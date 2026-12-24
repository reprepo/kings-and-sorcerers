// FFA: viimeisen vihollisen koti on tuhottu ja sen kuningas on paennut. Vaikean tekoälyn etsintä alkaa raunioilta (src/ai/mind.ts fledFrom)
// eikä tyhjistä aloituspaikoista, ja kuningas löytyy.
// Tilanne rakennetaan oikeaan otteluun: p2 kaadetaan heti, ja p0 saa valmiin armeijan, jolla se tiedustelee, hyökkää ja tuhoaa p1:n
// kodin itse. Kuningas siirretään piiloon ennen kuin armeija näkee sen, ja armeija siirretään kodin tuhon jälkeen kotiinsa. Näin sääntö
// ratkaisee, minne se lähtee seuraavaksi. Ennen tätä vahdittiin kokonaisella kolmen tekoälyn ottelulla, jonka siemen piti vaihtaa aina, kun
// tekoälyn muutos siirsi ottelun kulkua (docs/VAIHE6.md, Paennut kuningas rakennettuna tilanteena).
import { describe, expect, it } from 'vitest';
import { createAi } from '../src/ai/index';
import { fledFrom, type Mind } from '../src/ai/mind';
import { createLocalMatch } from '../src/sim/game';
import { OPEN } from '../src/sim/path';
import { TPS, type BuildingKind, type OwnView, type PlayerId, type UnitKind, type Vec } from '../src/sim/types';

const N = 166, MIN = 60 * TPS, HIDE = 16; // kuningas piiloutuu näin kauas raunioista
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const isSoldier = (u: OwnView): boolean => !['worker', 'commander', 'scout', 'messenger'].includes(u.kind);
const ring = (c: Vec, r: number, i: number, of: number): Vec => ({ x: c.x + r * Math.cos((i / of) * 2 * Math.PI), y: c.y + r * Math.sin((i / of) * 2 * Math.PI) });

/** Minuutit armeijan kotiinpaluusta: milloin se oli raunioilla ja milloin ottelu ratkesi (null = ei maxissa). */
function hunt(seed: string, max: number): { atRuins: number | null; won: number | null; known: boolean } {
  const { match, dev } = createLocalMatch({ seed, ffa: true, mapSize: N, players: (['noble', 'brute', 'noble'] as const).map((faction, i) => ({ faction, team: i as 0, control: 'seat' as const })) });
  const [me, foe, third] = ([0, 1, 2] as PlayerId[]).map((p) => match.seat(p)), ai = createAi({ seed: `${seed}/0`, level: 'hard' });
  const home = me.view().base, ruins = foe.view().base;
  const kingOf = (s: typeof me): number => s.view().own.find((u) => u.kind === 'commander')!.id;
  const build = (p: PlayerId, kind: BuildingKind, at: Vec): void => {
    for (let r = 0; r < 12; r++) for (let i = 0; i < 16; i++) { const c = ring(at, r, i, 16); if (dev.spawnBuilding(p, kind, { x: Math.floor(c.x), y: Math.floor(c.y) }) === 'ok') return; }
    throw new Error(`${kind} ei mahdu`);
  };
  /** Piilo: kävellen päästävissä, HIDE ruudun päässä raunioista ja mahdollisimman kaukana armeijasta ja aloituspaikoista. */
  const hideout = (m: Mind): Vec => {
    const { terrain } = dev.truth(me.view(), 0).chart, from = Math.floor(ruins.y) * N + Math.floor(ruins.x), seen = new Set([from]), army = me.view().own;
    for (const i of seen) for (const n of [i - 1, i + 1, i - N, i + N]) if (OPEN.walk[terrain[n]] === 1) seen.add(n);
    const room = (p: Vec): number => Math.min(...m.homeSpots.map((h) => gap(h, p)), ...army.map((u) => gap(u, p)));
    return [...seen].map((i) => ({ x: (i % N) + 0.5, y: Math.floor(i / N) + 0.5 })).filter((p) => Math.abs(gap(p, ruins) - HIDE) < 2 && Math.min(p.x, p.y, N - p.x, N - p.y) > 6).sort((a, b) => room(b) - room(a))[0];
  };
  /** Koko armeija kotiin. Yhden pisteen ympärille mahtuu vain osa, joten se siirretään pienissä ryhmissä kodin ympärille. */
  const recall = (): void => {
    const away = (): number[] => me.view().own.filter((u) => u.kind !== 'worker' && u.kind !== 'commander' && gap(u, home) > 32).map((u) => u.id);
    for (let i = 0; i < 84 && away().length > 0; i++) dev.teleport(away().slice(0, 6), ring(home, 5 + 3 * Math.floor(i / 12), i % 12, 12));
    expect(away()).toEqual([]);
  };

  const king = kingOf(foe);
  dev.kill([kingOf(third)]);
  build(0, 'fortress', { x: home.x - 2, y: home.y - 2 });
  build(0, 'barracks', { x: home.x + 5, y: home.y });
  build(1, 'main', { x: ruins.x - 2, y: ruins.y - 2 });
  for (const [kind, n] of [['swordsman', 24], ['archer', 16], ['spearman', 8], ['worker', 10], ['scout', 2]] as [UnitKind, number][]) dev.spawnUnits(0, kind, n, home);
  dev.addResources(0, 3000, 3000);

  let hidden = false, back = -1, atRuins: number | null = null, known = false;
  while (!match.over && match.tick < 30 * MIN && (back < 0 || match.tick < back + max * MIN)) {
    ai.step(me); match.step();
    const m = (ai.memory as { brain?: { m: Mind } }).brain?.m;
    if (match.tick % TPS !== 0 || !m) continue;
    const army = me.view().own.filter((u) => u.live && isSoldier(u)), near = (r: number): number => army.filter((u) => gap(u, ruins) < r).length;
    const stands = foe.view().buildings.some((b) => b.kind === 'main');
    if (!hidden && (near(24) > 3 || !stands)) { hidden = true; expect(dev.teleport([king], hideout(m))).toBe(1); }
    if (back < 0) { if (!stands) { recall(); back = match.tick; } continue; }
    known ||= fledFrom(m) !== null;
    if (atRuins === null && near(14) >= 8) atRuins = (match.tick - back) / MIN;
  }
  return { atRuins, known, won: back >= 0 && me.view().result === 'won' ? (match.tick - back) / MIN : null };
}

describe('FFA: viimeisen vihollisen kuningas on paennut tuhotusta kodistaan', () => {
  it.each(['a1', 'a3', 'a7'])('armeija lähtee kotoa suoraan raunioille ja löytää kuninkaan (%s)', (seed) => {
    const r = hunt(seed, 20);
    expect(r.known).toBe(true);
    expect(r.atRuins ?? Infinity).toBeLessThan(5);
    expect(r.won).not.toBeNull();
  }, 300_000);
});
