import { describe, expect, it } from 'vitest';
import { DEFAULT_LANG, formatLogMsg, setLang, shownName } from '../src/i18n';
import type { RoomView } from '../src/net/protocol';
import { BOT_NAMES, botTitle, pickBotNames } from '../src/sim/bot-names';
import { embark } from '../src/sim/transport';
import { PLAYER_COLOR_HEX, type PlayerId } from '../src/sim/types';
import { kingLabels } from '../src/ui/king-names';
import { seatGroups } from '../src/ui/online';
import { parseSettings } from '../src/ui/settings';
import { arena, DUEL, FOUR } from './arena';

describe('bottien nimet', () => {
  it('sama siemen antaa samat eri nimet, ja ihmisen nimeä ei arvota botille', () => {
    const a = pickBotNames('abc', 5), b = pickBotNames('abc', 5);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(5);
    for (const n of a) expect(BOT_NAMES).toContain(n);
    expect(pickBotNames('toinen', 5)).not.toEqual(a);
    const human = a[0]!.toUpperCase();
    expect(pickBotNames('abc', 5, [human]).map((n) => n.toLowerCase())).not.toContain(human.toLowerCase());
  });
  it('nimet eivät lopu kesken', () => {
    const many = pickBotNames('x', BOT_NAMES.length + 2, ['Duck']);
    expect(new Set(many).size).toBe(many.length);
  });
});

describe('botin taso nimessä', () => {
  it('taso näkyy lukijan kielellä, eikä ihmisen nimi muutu', () => {
    const name = botTitle('Burp', 'hard');
    expect(shownName(name, 'fi')).toBe('Burp (vaikea)');
    expect(shownName(name, 'en')).toBe('Burp (hard)');
    expect(shownName('Aino (kova)', 'fi')).toBe('Aino (kova)');
    expect(formatLogMsg({ k: 'playerEliminated', name }, 'fi')).toBe('Burp (vaikea) on pudonnut ottelusta.');
  });
});

describe('nimet kuninkaiden päällä', () => {
  it('oman kuninkaan päällä ei ole nimeä, liittolaisen on, ja vihollisen vasta kun se näkyy', () => {
    const a = arena('true', undefined, undefined, { seats: FOUR });
    const ally = a.w.players[2]!;
    let labels = kingLabels(a.view(0), 1);
    expect(labels.map((l) => l.id)).toEqual([ally.king.id]);
    expect(labels[0]).toMatchObject({ name: ally.name, color: PLAYER_COLOR_HEX[ally.color], kind: 'commander' });
    // Vihollisen kuningas kävelee näkyviin.
    const foe = a.foe.king;
    foe.x = foe.px = a.me.king.x + 3; foe.y = foe.py = a.me.king.y;
    a.run(2);
    labels = kingLabels(a.view(0), 1);
    expect(labels.find((l) => l.id === foe.id)).toMatchObject({ name: a.foe.name, color: PLAYER_COLOR_HEX[a.foe.color] });
    expect(labels.some((l) => l.id === a.me.king.id)).toBe(false);
  });

  it('kaksinpelissäkin vihollisen nimi näkyy, kun kuningas on näkyvissä', () => {
    const a = arena('true', undefined, undefined, { seats: DUEL });
    expect(kingLabels(a.view(0), 1)).toEqual([]);
    const foe = a.foe.king;
    foe.x = foe.px = a.me.king.x + 3; foe.y = foe.py = a.me.king.y;
    a.run(2);
    expect(kingLabels(a.view(0), 1).map((l) => [l.id, l.name])).toEqual([[foe.id, a.foe.name]]);
  });

  it('kaksinpelissä vihollisen nimi on punainen kummankin paikan näkymässä', () => {
    for (const id of [0, 1] as const) {
      const a = arena('true', undefined, undefined, { seats: DUEL });
      const me = a.w.players[id]!, foe = a.w.players[1 - id]!;
      foe.king.x = foe.king.px = me.king.x + 3; foe.king.y = foe.king.py = me.king.y;
      a.run(2);
      expect(kingLabels(a.view(id), 1).map((l) => [l.name, l.color])).toEqual([[foe.name, PLAYER_COLOR_HEX[1]]]);
    }
  });

  it('kuljetuksen kyydissä olevan kuninkaan nimen näkee liittolainen, mutta ei vihollinen', () => {
    const a = arena('true', undefined, undefined, { seats: FOUR });
    const ally = a.w.players[2]!, plane = a.put(2, 'airTransport', a.me.king.x + 2, a.me.king.y + 2);
    embark(plane, ally.king);
    a.run(2);
    expect(kingLabels(a.view(0), 1).map((l) => [l.id, l.name])).toEqual([[plane.id, ally.name]]);
    // Vihollinen näkee kuljetuksen, mutta ei tiedä, kuka kyydissä on.
    const foe = a.foe.king, enemyId = a.foe.id as PlayerId;
    foe.x = foe.px = plane.x + 2; foe.y = foe.py = plane.y;
    a.run(2);
    const seen = a.w.players[enemyId]!.belief!;
    expect(seen.enemies.some((e) => e.id === plane.id)).toBe(true);
    expect(kingLabels(a.view(enemyId), 1).some((l) => l.id === plane.id)).toBe(false);
  });
});

describe('huone ja asetus', () => {
  it('botit ovat huoneessa numeroituina, ja taso näkyy lisätietona', () => {
    setLang('fi');
    const seat = { team: 0 as const, faction: 'brute' as const, ready: true, connected: true, host: false };
    const r = {
      mode: 'ffa', you: 0, phase: 'lobby', ai: true,
      seats: [
        { ...seat, kind: 'human', name: 'Aino', level: null, host: true },
        { ...seat, kind: 'ai', name: '', level: 'hard' },
        { ...seat, kind: 'open', name: '', level: null },
        { ...seat, kind: 'ai', name: '', level: 'easy' },
      ],
    } as unknown as RoomView;
    const rows = seatGroups(r)[0]!.rows;
    expect(rows.map((x) => x.title)).toEqual(['Aino', 'Botti 1', 'Vapaa paikka', 'Botti 2']);
    expect(rows[1]!.note).toBe('Vaikea tekoäly');
    setLang(DEFAULT_LANG);
  });
  it('kuninkaiden nimet ovat oletuksena päällä, ja valinta säilyy', () => {
    expect(parseSettings(null).kingNames).toBe(true);
    expect(parseSettings(JSON.stringify({ kingNames: false })).kingNames).toBe(false);
  });
});
