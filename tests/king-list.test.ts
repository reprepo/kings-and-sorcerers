// Elossa olevat kuninkaat pelaajan tietojen mukaan: luvut, lista ja ilmoitukset.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { TPS, type PlayerId } from '../src/sim/types';
import { addBuilding, finishBuilding } from '../src/sim/buildings';
import { kingSides, seenText } from '../src/ui/king-list';
import { arena, FOUR, type Arena } from './arena';

beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));

const kill = (a: Arena, id: PlayerId): void => { const k = a.w.players[id]!.king; k.hp = 0; k.dead = true; };
const told = (a: Arena, of: PlayerId, k: string): number => a.w.players[of]!.belief!.log.filter((l) => l.msg?.k === k).length;
const counts = (a: Arena, of: PlayerId): [number, number] => { const s = kingSides(a.view(of))!; return [s.ownAlive, s.foesAlive]; };
const four = (): Arena => arena('true', undefined, undefined, { seats: FOUR }); // 0 ja 2 vastaan 1 ja 3

describe('kuningasluvut', () => {
  it('laskee oman puolen kuninkaat omalla mukaan lukien ja kaikki viholliset', () => {
    const a = four();
    a.run(1);
    expect(counts(a, 0)).toEqual([2, 2]);
    kill(a, 0); a.run(2);
    expect(counts(a, 0)).toEqual([1, 2]);
    expect(counts(a, 2)).toEqual([1, 2]);
  });

  it('näkymättömissä kaatunut vihollisen kuningas pysyy luvussa eikä siitä kerrota', () => {
    const a = four();
    a.run(1);
    kill(a, 1); a.run(TPS * 2);
    expect(counts(a, 0)).toEqual([2, 2]);
    expect(told(a, 0, 'enemyKingFell')).toBe(0);
    expect(counts(a, 3)).toEqual([1, 2]); // omat tietävät heti
  });

  it('nähty kaatuminen muuttaa luvun ja kertoo siitä kerran, myös liittolaiselle', () => {
    const a = four(), king = a.w.players[1]!.king;
    a.me.king.x = king.x - 3; a.me.king.y = king.y;
    a.run(2);
    kill(a, 1); a.run(TPS * 2);
    for (const of of [0, 2] as const) {
      expect(counts(a, of)).toEqual([2, 1]);
      expect(told(a, of, 'enemyKingFell')).toBe(1);
    }
  });

  it('kaukana olevat joukot kertovat näkemänsä kaatumisen vasta, kun ovat yhteydessä', () => {
    const a = four(), king = a.w.players[1]!.king;
    const near = a.put(0, 'swordsman', king.x - 3, king.y);
    a.run(1);
    kill(a, 1); a.run(TPS * 2);
    expect(counts(a, 0)).toEqual([2, 2]);
    expect(told(a, 0, 'enemyKingFell')).toBe(0);
    near.x = a.me.king.x + 2; near.y = a.me.king.y;
    a.run(2);
    expect(counts(a, 0)).toEqual([2, 1]);
    expect(told(a, 0, 'enemyKingFell')).toBe(1);
  });

  it('lista kertoo nimet, oman ensin, ja milloin vihollisen kuningas on nähty', () => {
    const a = four(), king = a.w.players[1]!.king, mine = a.w.players[2]!.king, home = { x: mine.x, y: mine.y };
    mine.x = king.x - 3; mine.y = king.y;
    a.run(TPS);
    const s = kingSides(a.view(2))!;
    expect(s.own.map((r) => [r.id, r.note])).toEqual([[2, 'sinä'], [0, '']]);
    expect(s.foes.find((r) => r.id === 1)!.note).toBe('näkyy nyt');
    mine.x = home.x; mine.y = home.y;
    a.run(TPS * 5);
    expect(kingSides(a.view(2))!.foes.find((r) => r.id === 1)!.note).toBe('nähty alle minuutti sitten');
    expect(seenText(null, 0, false)).toBe('ei vielä nähty');
    expect(seenText(0, TPS * 60 * 3, false)).toBe('nähty 3 min sitten');
  });
});

it('vihollisen rakennuksen tuhoutumisesta ei tule tapahtumaa, omasta tulee', () => {
  const a = four();
  for (const owner of [0, 1] as const) {
    const o = addBuilding(a.w, owner, 'farm', 24, 24 + owner * 4);
    finishBuilding(a.w, o);
    a.put(0, 'swordsman', 22, 24 + owner * 4);
    a.run(2);
    const before = a.b.log.length;
    o.hp = 0;
    a.run(2);
    expect(a.b.log.slice(before).filter((l) => /tuhoutui/.test(l.text)).length).toBe(owner === 0 ? 1 : 0);
  }
});
