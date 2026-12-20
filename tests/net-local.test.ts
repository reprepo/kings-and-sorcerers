// Selaimen paikalliset kyselyt vastaavat palvelimen vastauksia, ja näkymäpuskuri toistaa tasaisesti.
import { describe, expect, it } from 'vitest';
import { localRules } from '../src/net/local';
import type { GameMessage } from '../src/net/protocol';
import { RemoteGame } from '../src/net/remote-game';
import { BUILDINGS, RESEARCH, TRAINING, UPGRADES } from '../src/sim/data';
import { createMatch } from '../src/sim/game';
import { TPS, type BuildingKind, type GameView, type OwnView, type PlayerId, type ProductKind } from '../src/sim/types';
import { isQuotaMode, productClick } from '../src/ui/economy';
import { SENSIBLE, playMatch } from './bot';

const duel = (seed: string) => createMatch({ seed, players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }] });

describe('paikalliset kyselyt', () => {
  it('canPlace, missingFor, canTrain ja planRoute vastaavat samaa kuin simi koko ottelun ajan', () => {
    const m = duel('paikallinen'), answers = new Set<string>();
    const kinds = Object.keys(BUILDINGS) as BuildingKind[], products = [...Object.keys(TRAINING), ...Object.keys(UPGRADES), ...Object.keys(RESEARCH), 'cannonTower', 'rocketTower', 'fortress', 'castle'] as ProductKind[];
    let seed = 3;
    const rnd = (n: number): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
    let routes = 0;
    playMatch(m, 'paikallinen', [{ ...SENSIBLE, workshop: true }, { ...SENSIBLE, faction: 'noble' }], 13, (views) => {
      if (m.tick % 150 !== 0) return;
      views.forEach((v, i) => {
        const g = m.seat(i as PlayerId), l = localRules(v);
        for (const k of kinds) expect(l.missingFor(k)).toBe(g.missingFor(k));
        for (const b of v.buildings) for (const p of products) { const a = g.canTrain(b.id, p); answers.add(a); expect(l.canTrain(b.id, p), `${b.kind} ${p}`).toBe(a); }
        for (let n = 0; n < 60; n++) {
          const k = kinds[rnd(kinds.length)], at = { x: Math.floor(v.base.x) + rnd(40) - 20, y: Math.floor(v.base.y) + rnd(40) - 20 }, a = g.canPlace(k, at);
          answers.add(a);
          expect(l.canPlace(k, at)).toBe(a);
        }
        for (let n = 0; n < 4; n++) {
          const ids = v.own.filter(() => rnd(3) === 0).map((u) => u.id), points = Array.from({ length: 1 + rnd(2) }, () => ({ x: rnd(960) / 10, y: rnd(960) / 10 }));
          const a = g.planRoute(ids, points);
          if (a.length > 1) routes++;
          expect(l.planRoute(ids, points)).toEqual(a);
        }
      });
    });
    expect(routes).toBeGreaterThan(50);
    for (const a of ['ok', 'blocked', 'unknown', 'gold', 'notPossible', 'requires', 'limit']) expect(answers, a).toContain(a);
  }, 60_000);
});

const base = duel('puskuri').seat(0).view();
const at = (tick: number, patch: Partial<GameView> = {}): GameView => ({ ...base, tick, hits: [{ kind: 'arrow', from: { x: tick, y: 0 }, to: { x: 0, y: 0 }, splash: 0 }], ...patch });

describe('näkymäpuskuri', () => {
  it('epätasaisesti tulevat näkymät toistetaan tasaisesti, eikä lyöntejä katoa', () => {
    const g = new RemoteGame(at(0), 0, 1, () => {}), hits: number[] = [];
    let seed = 5, pushed = 0;
    const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    const due = Array.from({ length: 400 }, (_, i) => (i + 1) * 50 + rnd() * 60).map((t, i, all) => Math.max(t, ...all.slice(0, i))); // jopa 60 ms myöhässä
    let last = 0, still = 0;
    for (let now = 0; now < 20_000; now += 16) {
      while (pushed < due.length && due[pushed] <= now) g.push(at(++pushed));
      const f = g.frame(now), head = g.view().tick - 1 + f.alpha;
      if (f.steps) hits.push(...g.view().hits.map((h) => h.from.x));
      if (now > 2000) {
        expect(head).toBeGreaterThanOrEqual(last);
        expect(head - last).toBeLessThan(1);
        if (head === last) still++;
      }
      last = head;
    }
    expect(still).toBeLessThan(15);
    expect(last).toBeGreaterThan(395 - 10);
    expect(hits).toEqual(hits.map((_, i) => i + 1));
  });

  it('taustalta palaava hyppää kiinni, ja lopputulos odottaa totuutta', () => {
    const g = new RemoteGame(at(0), 0, 1, () => {});
    g.frame(0);
    for (let i = 1; i <= 500; i++) g.push(at(i));
    g.frame(25_000);
    expect(g.view().tick).toBeGreaterThan(490);
    g.push(at(501, { result: 'won' }));
    for (let i = 1; i < 100; i++) g.frame(25_000 + i * 16);
    expect(g.view()).toMatchObject({ tick: 500, result: null });
    expect(g.seed).toBe('');
    expect(() => g.reveal()).toThrow();
    g.finish({ result: 'won', reason: 'king', by: null, seed: 'abc' });
    for (let i = 100; i < 110; i++) g.frame(25_000 + i * 16);
    expect(g.view()).toMatchObject({ tick: 501, result: 'won' });
    expect(g.seed).toBe('abc');
  });

  it('luovutuksessa tulos tulee ilman uutta näkymää', () => {
    const g = new RemoteGame(at(7), 0, 1, () => {});
    g.frame(0);
    g.finish({ result: 'lost', reason: 'resign', by: 0, seed: 'abc' });
    g.frame(16);
    g.frame(100);
    expect(g.view()).toMatchObject({ tick: 7, result: 'lost' });
    expect(g.canReveal).toBe(false);
  });
});

describe('käskyt ja väärentäminen selaimessa', () => {
  const thrall = (edit: NonNullable<OwnView['thrall']>['edit']): GameView => at(1, { own: [{ ...base.own[0], id: 77, kind: 'scout', thrall: { until: 99, total: 1200, edit } }] });
  const game = (v: GameView): { g: RemoteGame; sent: GameMessage[] } => { const sent: GameMessage[] = []; return { g: new RemoteGame(v, 0, 1, (m) => sent.push(m)), sent }; };

  it('piirros on null, kunnes vastaus tulee, eikä sitä pyydetä turhaan', () => {
    const { g, sent } = game(thrall({ what: 'sketch' }));
    expect([g.openSketch(77), g.openSketch(77), g.openLetter(77)]).toEqual([null, null, null]);
    expect(sent).toEqual([{ t: 'openSketch', unitId: 77 }]);
    g.setSketch(77, base.chart);
    expect(g.openSketch(77)).toBe(base.chart);
    expect(sent).toHaveLength(1);
    expect(g.forgeSketch(77, [{ type: 'removeMark', id: 1 }])).toBe('ok');
    expect(sent[1]).toEqual({ t: 'forgeSketch', unitId: 77, edits: [{ type: 'removeMark', id: 1 }] });
    g.push(at(2)); g.step();
    expect(g.openSketch(77)).toBeNull(); // yksikkö ei ole enää hallinnassa
  });
  it('avattu muokkaus ehtii vielä kerran lähteä, vaikka hallinta tai kantama loppui', () => {
    const open = (v: GameView) => { const x = game(v); x.g.openSketch(77); x.sent.length = 0; return x; };
    const edit = { type: 'removeMark', id: 1 } as const, lost = open(thrall({ what: 'sketch' }));
    lost.g.push(at(2)); lost.g.step();
    expect([lost.g.forgeSketch(77, [edit]), lost.g.forgeSketch(77, [edit])]).toEqual(['ok', 'notPossible']);
    expect(lost.sent).toEqual([{ t: 'forgeSketch', unitId: 77, edits: [edit] }]);
    const letter = { kind: 'move', at: { x: 3, y: 4 }, recipients: [5] } as const, order = game(thrall({ what: 'order' }));
    order.g.openLetter(77);
    order.g.push({ ...thrall(null), tick: 2 }); order.g.step();
    expect([order.g.forgeSketch(77, [edit]), order.g.forgeLetter(77, { ...letter, recipients: [5] }), order.g.forgeLetter(77, { ...letter, recipients: [5] })]).toEqual(['far', 'ok', 'far']);
    expect(order.sent.at(-1)).toEqual({ t: 'forgeLetter', unitId: 77, letter });
    const freed = open(thrall({ what: 'sketch' }));
    freed.g.release(77);
    freed.g.push(at(2)); freed.g.step();
    expect(freed.g.forgeSketch(77, [edit])).toBe('notPossible');
  });
  it('nopeat kiintiöklikkaukset ja tilan vaihdot lasketaan edellisen lähetetyn päältä, kunnes palvelin vahvistaa', () => {
    const br = { ...base.buildings[0], id: 500, kind: 'barracks' as const, queue: [] };
    const v = (tick: number, patch: Partial<typeof br> = {}): GameView => at(tick, { buildings: [{ ...br, ...patch }] });
    const { g, sent } = game(v(1));
    const shown = () => g.view().buildings.find((b) => b.id === 500)!;
    const click = (right: boolean, shift: boolean) => {
      const c = productClick(shown(), 'swordsman', right, shift);
      if (c?.type === 'quota') g.setQuota(500, c.kind, c.target);
    };
    // Kaksi vaihtoa ennen palvelimen vastausta: takaisin jonotilaan.
    g.setProdMode(500, isQuotaMode(shown()) ? 'queue' : 'quota');
    expect(shown().prodMode).toBe('quota');
    g.setProdMode(500, isQuotaMode(shown()) ? 'queue' : 'quota');
    g.setProdMode(500, isQuotaMode(shown()) ? 'queue' : 'quota');
    expect(sent.map((m) => m.t === 'prodMode' && m.mode)).toEqual(['quota', 'queue', 'quota']);
    // Kaksi vasenta ja Shift-klikkaus ennen kuin palvelin ehtii vastata: 1 + 1 + 5.
    click(false, false); click(false, false); click(false, true);
    expect(sent.filter((m) => m.t === 'quota').map((m) => m.t === 'quota' && m.target)).toEqual([1, 2, 7]);
    expect(shown().quota).toEqual({ swordsman: 7 });
    // Vanha näkymä ja välivaihe eivät pyyhi odottavaa arvoa.
    g.push(v(1)); g.step();
    g.push(v(2, { prodMode: 'quota', quota: { swordsman: 2 } })); g.step();
    expect(shown()).toMatchObject({ prodMode: 'quota', quota: { swordsman: 7 } });
    click(true, false);
    expect(sent.at(-1)).toEqual({ t: 'quota', buildingId: 500, kind: 'swordsman', target: 6 });
    // Kun palvelin näyttää saman arvon, näytetään taas suoraan palvelimen näkymä.
    const confirmed = v(3, { prodMode: 'quota', quota: { swordsman: 6 } });
    g.push(confirmed); g.step();
    expect(g.view()).toBe(confirmed);
    // Palvelimen hylkäämä muutos unohtuu ajan kanssa.
    g.setQuota(500, 'swordsman', 9);
    expect(shown().quota).toEqual({ swordsman: 9 });
    const late = v(4 + 3 * TPS, { prodMode: 'quota', quota: { swordsman: 6 } });
    g.push(late); g.step();
    expect(g.view()).toBe(late);
  });
  it('kielletty muutos ei lähde palvelimelle', () => {
    const { g, sent } = game(thrall({ what: 'sketch' })), mark = { type: 'removeMark', id: 1 } as const;
    expect(g.forgeLetter(77, { kind: 'stop', at: null })).toBe('far');
    expect(game(thrall(null)).g.forgeSketch(77, [mark])).toBe('far');
    expect(game(at(1)).g.forgeSketch(77, [mark])).toBe('notPossible');
    expect(g.train(12345, 'worker')).toBe('notPossible');
    expect(sent).toEqual([]);
    g.command({ unitIds: [77], kind: 'stop', points: [] });
    expect(sent).toHaveLength(1);
  });
});
