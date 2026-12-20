// Velhon automaattiloitsut (UUDET_JOUKOT.md, luku 6): hallinta tiedon kantajiin, parannus, asetuksen kulku ja se, ettei tieto vuoda.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { pack, unpack } from '../src/net/codec';
import { parseClientMessage } from '../src/net/protocol';
import { forgeLetter, openLetter } from '../src/sim/deceit';
import { FORGE, HEAL_AMOUNT, SPELLS } from '../src/sim/data';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { permissionsForStep } from '../src/sim/tutorial';
import { seaPermissions } from '../src/sim/tutorial-sea';
import { TPS, type AutoSpell, type GameView, type OwnView, type PlayerId, type UnitKind } from '../src/sim/types';
import { maxHpOf, type Unit } from '../src/sim/world';
import { autocastOf, buildCommand, nextAutocast, noteRequest, pruneRequests, type Requested } from '../src/ui/logic';
import { DUEL, arena, gap, type Arena } from './arena';

const duel = (chart: 'true' | 'blank' = 'true'): Arena => arena(chart, undefined, undefined, { seats: DUEL });
/** Pelaajan 1 velho, jolla loitsut ovat automaattisia. Toimii myös kaukana kuninkaasta. */
function autoMage(a: Arena, x: number, y: number, mana = 100, spells: AutoSpell[] = ['mindControl']): Unit {
  const u = a.put(1, 'sorcerer', x, y);
  u.mana = mana; u.stance = 'dontAttack';
  u.autocast = { mindControl: spells.includes('mindControl'), heal: spells.includes('heal'), raiseDead: false, repair: false };
  return u;
}
const set = (a: Arena, u: Unit, spell: AutoSpell, on: boolean): void => a.command({ unitIds: [u.id], kind: 'none', autocast: { spell, on } }, u.owner);
const said = (a: Arena, id: PlayerId): string[] => a.texts(id).filter((t) => !t.includes('näkyy vihollisia'));

describe('automaattinen hallinta', () => {
  it.each(['messenger', 'scout', 'pigeon'] as const)('kaappaa kantamalle tulevan: %s', (kind) => {
    const a = duel(), m = autoMage(a, 50.5, 50.5), t = a.put(0, kind, 55.5, 50.5);
    if (kind === 'pigeon') a.raise('fortress', 70, 49, 0); // koditon kyyhky katoaisi heti, kotimatkalla olevan ehtii kaapata
    a.run(1);
    expect(t.thrall?.by).toBe(m.id);
    expect(t.thrall!.until - a.w.tick).toBe(SPELLS.mindControl.cheapSeconds * TPS);
    expect(m.mana).toBeCloseTo(75, 0);
  });

  it('ei kaappaa muita joukkoja eikä kantaman ulkopuolelta, eikä lähde perään', () => {
    const a = duel(), m = autoMage(a, 50.5, 50.5);
    const kinds: UnitKind[] = ['swordsman', 'worker', 'spy', 'apprentice', 'decoy', 'sorcerer', 'flyingWagon', 'griffinRider'];
    const near = kinds.map((k, i) => { const u = a.put(0, k, 47.5 + i, 46.5); u.stance = 'dontAttack'; return u; });
    const far = a.put(0, 'messenger', 50.5 + SPELLS.mindControl.range + 0.5, 50.5);
    a.run(3 * TPS);
    expect([...near, far].filter((u) => u.thrall)).toEqual([]);
    expect([m.mana, m.x, m.y]).toEqual([100, 50.5, 50.5]);
  });

  it('odottaa 55 manaa ja jättää aina vähintään 30, mutta itse loitsittua raja ei koske', () => {
    const a = duel(), m = autoMage(a, 50.5, 50.5, 50), t = a.put(0, 'messenger', 54.5, 50.5);
    a.until(() => t.thrall !== null, 30 * TPS);
    expect(m.mana).toBeGreaterThanOrEqual(30);
    expect(m.mana).toBeLessThan(31);
    const t2 = a.put(0, 'scout', 47.5, 50.5);
    let least = 100;
    a.run(20 * TPS, () => { least = Math.min(least, m.mana); });
    expect(t2.thrall).toBeNull();
    expect(least).toBeGreaterThanOrEqual(30);

    const b = duel(), own = b.put(1, 'sorcerer', 78.5, 74.5), prey = b.put(0, 'messenger', 74.5, 74.5);
    own.mana = 26;
    b.run(1);
    b.command({ unitIds: [own.id], kind: 'cast', spell: 'mindControl', targetId: prey.id }, 1);
    b.until(() => prey.thrall !== null, 5 * TPS);
    expect(prey.thrall!.wait).toBeUndefined(); // itse kaapattu ei lähde kävelemään velhon luo
  });

  it('ei näe näkymätöntä, ja sama koskee itse loitsittua', () => {
    const a = duel(), m = autoMage(a, 50.5, 50.5), t = a.put(0, 'messenger', 54.5, 50.5);
    t.cloakUntil = 5 * TPS;
    a.run(5 * TPS - 2);
    expect([t.thrall, m.mana]).toEqual([null, 100]);
    a.run(TPS);
    expect(t.thrall).not.toBeNull();
  });

  it('saalis odottaa velhon luona, ilmoitus vie siihen, ja väärentäminen onnistuu kohta', () => {
    const a = duel(), far = a.put(0, 'swordsman', 60.5, 15.5), t = a.put(0, 'messenger', 18.5, 15.5), m = autoMage(a, 36.5, 20.5);
    for (const u of [a.me.king, far]) u.stance = 'dontAttack';
    a.command({ unitIds: [far.id], kind: 'move', points: [{ x: 60.5, y: 30.5 }] });
    a.until(() => t.thrall !== null, 30 * TPS);
    a.run(1);
    expect(t.thrall).not.toBeNull();
    const entry = a.view(1).log.find((e) => e.msg?.k === 'preyCaught')!;
    expect(entry).toMatchObject({ unitId: t.id, msg: { kind: 'messenger' }, tone: 'good' });
    expect(entry.text).toContain('viestinviejä');
    a.until(() => gap(m, t) <= FORGE.radius - 1, 5 * TPS);
    expect(a.view(1).own.find((u) => u.id === t.id)!.thrall!.edit).toEqual({ what: 'order' });
    a.run(5 * TPS);
    expect(gap(m, t)).toBeLessThanOrEqual(FORGE.radius);
    m.mana = 20; // väärentämiseen riittää 15, ja juuri siihen jätetään varaa
    expect(openLetter(a.w, 1, t.id)).not.toBeNull();
    expect(forgeLetter(a.w, 1, t.id, { kind: 'move', at: { x: 60.5, y: 5.5 } })).toBe('ok');
    a.until(() => far.goal !== null || far.current !== null, 120 * TPS); // vapautunut viestinviejä vie väärennöksen perille
    expect(far.current!.dest.y).toBeLessThan(10);
  });

  it('isännän käsky vie saaliin muualle, eikä se palaa velhon luo', () => {
    const a = duel(), m = autoMage(a, 70.5, 74.5), t = a.put(0, 'messenger', 66.5, 74.5);
    a.run(2);
    a.command({ unitIds: [t.id], kind: 'move', points: [{ x: 56.5, y: 74.5 }] }, 1);
    a.run(10 * TPS);
    expect(t.thrall).not.toBeNull();
    expect(gap(m, t)).toBeGreaterThan(10);
  });

  it('60 sekunnin jälkeen saalis vapautuu eikä sama velho kaappaa sitä heti uudestaan', () => {
    const a = duel(), m = autoMage(a, 50.5, 50.5), t = a.put(0, 'messenger', 54.5, 50.5);
    a.run(1);
    a.until(() => t.thrall === null, 61 * TPS);
    expect(m.mana).toBeGreaterThan(55);
    a.run(10 * TPS);
    expect(t.thrall).toBeNull();
    expect(t.team).toBe(0);
  });

  it('pelaajan oma loitsukäsky menee edelle eikä mana huku automaattiin', () => {
    const a = duel(), m = autoMage(a, 74.5, 74.5, 72, []), sword = a.put(0, 'swordsman', 67.5, 74.5), t = a.put(0, 'scout', 70.5, 78.5);
    for (const u of [sword, a.foe.king]) u.stance = 'dontAttack';
    a.run(1);
    a.command({ unitIds: [m.id], kind: 'cast', spell: 'mindControl', targetId: sword.id }, 1);
    set(a, m, 'mindControl', true); // asetus ei katkaise loitsua, joka odottaa manaa
    a.run(2 * TPS);
    expect([m.current?.kind, t.thrall]).toEqual(['cast', null]);
    a.until(() => sword.thrall !== null, 10 * TPS);
    expect(t.thrall).toBeNull();
  });

  it('tainnutettu velho ei loitsi', () => {
    const a = duel(), m = autoMage(a, 50.5, 50.5), t = a.put(0, 'messenger', 54.5, 50.5);
    m.stunUntil = 2 * TPS;
    a.run(2 * TPS - 2);
    expect(t.thrall).toBeNull();
    a.run(4);
    expect(t.thrall).not.toBeNull();
  });
});

describe('automaattinen parannus', () => {
  it('valitsee pahimmin haavoittuneen eikä tuhlaa pieneen vaurioon', () => {
    const a = duel(), m = autoMage(a, 74.5, 74.5, 35, ['heal']);
    const giant = a.put(1, 'giant', 77.5, 74.5), sword = a.put(1, 'swordsman', 72.5, 74.5), scratched = a.put(1, 'giant', 74.5, 77.5);
    giant.hp = maxHpOf(a.w, giant) - HEAL_AMOUNT - 60;
    sword.hp = maxHpOf(a.w, sword) * 0.3;
    scratched.hp = maxHpOf(a.w, scratched) - HEAL_AMOUNT + 5;
    a.run(1);
    expect(sword.hp).toBe(maxHpOf(a.w, sword));
    expect(m.mana).toBeLessThan(7);
    m.mana = 100;
    a.run(5 * TPS);
    expect(giant.hp).toBeGreaterThan(maxHpOf(a.w, giant) - 61); // yksi parannus, ei toista
    expect(scratched.hp).toBeLessThan(maxHpOf(a.w, scratched) - 10);
    expect(m.mana).toBeGreaterThan(65);
  });

  it('ei paranna kantaman ulkopuolelta, vihollista eikä konetta, eikä paljasta näkymätöntä velhoa', () => {
    const a = duel(), m = autoMage(a, 74.5, 74.5, 100, ['heal']);
    const far = a.put(1, 'swordsman', 74.5 - SPELLS.heal.range - 0.5, 74.5), foe = a.put(0, 'swordsman', 76.5, 72.5), machine = a.put(1, 'catapult', 76.5, 76.5);
    for (const u of [far, foe, machine]) { u.hp = 10; u.stance = 'dontAttack'; }
    a.foe.king.stance = 'dontAttack';
    a.run(2 * TPS);
    expect(m.mana).toBe(100);
    const hurt = a.put(1, 'swordsman', 73.5, 74.5);
    hurt.hp = 10; m.cloakUntil = a.w.tick + 2 * TPS;
    a.run(2 * TPS - 2);
    expect([m.mana, hurt.hp < 20]).toEqual([100, true]);
    a.run(4);
    expect(hurt.hp).toBeGreaterThan(60);
  });
});

describe('asetuksen kulku', () => {
  it('lähellä oleva velho vaihtaa tilaa heti, muut kuin velhot eivät koskaan', () => {
    const a = duel(), m = a.put(1, 'sorcerer', 78.5, 76.5), p = a.put(1, 'apprentice', 76.5, 76.5), s = a.put(1, 'swordsman', 75.5, 76.5);
    expect(a.own(m)!.autocast).toEqual({ mindControl: false, heal: false, raiseDead: false, repair: false });
    a.command({ unitIds: [m.id, p.id, s.id], kind: 'none', autocast: { spell: 'heal', on: true } }, 1);
    a.command({ unitIds: [m.id], kind: 'none', autocast: { spell: 'mindControl', on: true } }, 1);
    expect(a.own(m)!.autocast).toEqual({ mindControl: true, heal: true, raiseDead: false, repair: false });
    expect([p.autocast.heal, s.autocast.heal, 'autocast' in a.own(p)!]).toEqual([false, false, false]);
    a.command({ unitIds: [m.id], kind: 'none', autocast: { spell: 'mindControl', on: false } }, 1);
    expect(m.autocast).toEqual({ mindControl: false, heal: true, raiseDead: false, repair: false });
  });

  it('kaukaisen velhon tila vaihtuu vasta viestinviejän tuodessa käskyn, ja omistaja kuulee siitä tämän palattua', () => {
    const a = duel('blank'), m = a.put(1, 'sorcerer', 50.5, 80.5), k = a.foe.king;
    a.put(1, 'messenger', k.x, k.y);
    set(a, m, 'mindControl', true);
    expect([m.autocast.mindControl, a.own(m)!.awaiting, a.own(m)!.autocast!.mindControl]).toEqual([false, true, false]);
    a.until(() => m.autocast.mindControl, 60 * TPS);
    expect(a.own(m)!.autocast!.mindControl).toBe(false);
    a.until(() => a.own(m)!.autocast!.mindControl, 60 * TPS);
    expect(a.own(m)!.awaiting).toBe(false);
  });

  it('kaukaiselle oppilaalle annettu automaattikäsky ei lähetä viestinviejää', () => {
    const a = duel('blank'), p = a.put(1, 'apprentice', 50.5, 80.5), mess = a.put(1, 'messenger', a.foe.king.x, a.foe.king.y);
    set(a, p, 'mindControl', true);
    expect([a.own(p)!.awaiting, mess.courier, mess.meetChiefId]).toEqual([false, null, 0]);
  });

  it('vanhempi käsky ei kumoa uudempaa, ja eri loitsut eivät sekoitu', () => {
    const a = duel('blank'), m = a.put(1, 'sorcerer', 50.5, 80.5), k = a.foe.king;
    a.put(1, 'messenger', k.x, k.y); a.put(1, 'messenger', k.x, k.y);
    set(a, m, 'heal', true);
    set(a, m, 'mindControl', true);
    expect(a.view(1).pending).toHaveLength(2);
    a.until(() => m.autocast.heal && m.autocast.mindControl, 60 * TPS);
  });

  it('kulkee verkon yli, ja väärä arvo hylätään', () => {
    const cmd = (autocast: unknown): string => JSON.stringify({ t: 'cmd', spec: { unitIds: [1], kind: 'none', points: [], autocast } });
    const ok = parseClientMessage(cmd({ spell: 'heal', on: true }));
    expect(ok).toMatchObject({ spec: { autocast: { spell: 'heal', on: true } } });
    for (const bad of [{ spell: 'fireball', on: true }, { spell: 'heal', on: 1 }, { spell: 'heal' }, true, null]) expect(parseClientMessage(cmd(bad))).toBeNull();
    const a = duel(), m = autoMage(a, 78.5, 76.5);
    a.run(1);
    expect((unpack(pack(a.view(1))) as GameView).own.find((u) => u.id === m.id)!.autocast).toEqual({ mindControl: true, heal: false, raiseDead: false, repair: false });
  });

  it('tutoriaalissa tila on lukossa, kunnes loitsu avautuu', () => {
    expect(permissionsForStep(0, 'noble').spells).not.toContain('mindControl');
    expect(seaPermissions(0, 'noble').products).not.toContain('apprentice');
  });
});

describe('tieto ei vuoda', () => {
  it('uhri ei näe kaappausta, ilmoitusta eikä velhon tilaa', () => {
    const a = duel(), m = autoMage(a, 22.5, 20.5), t = a.put(0, 'messenger', 18.5, 20.5);
    for (const u of [a.me.king, m]) u.stance = 'dontAttack';
    a.run(1);
    expect(t.thrall).not.toBeNull();
    const seen = a.view(0);
    expect(seen.enemies.map((e) => e.id)).toContain(m.id);
    expect(JSON.stringify([seen.enemies, seen.own])).not.toContain('"mindControl":true');
    expect(seen.own.find((u) => u.id === t.id)).toMatchObject({ thrall: null, state: 'idle' });
    expect(said(a, 0)).toEqual([]);
  });

  it('kaapatun velhon automaattitila ei toimi kaappaajalle, näyttää omistajalle entiseltä ja palaa hallinnan loputtua', () => {
    const a = duel(), mine = a.put(0, 'sorcerer', 22.5, 15.5), thief = a.put(1, 'sorcerer', 27.5, 15.5);
    for (const u of [mine, thief, a.me.king]) u.stance = 'dontAttack';
    mine.autocast = { mindControl: true, heal: true, raiseDead: false, repair: false }; mine.mana = 100; thief.mana = 100;
    a.run(1);
    // Suoraan velholle, vaikka se on kaukana kuninkaastaan.
    receiveOrder(a.w, thief, makeOrder(a.w, 1, { unitIds: [thief.id], kind: 'cast', spell: 'mindControl', targetId: mine.id, points: [{ x: 22.5, y: 15.5 }] }, [thief], a.w.ground[1].slice()));
    a.until(() => mine.thrall !== null, 5 * TPS);
    expect(a.own(mine)!.autocast).toEqual({ mindControl: true, heal: true, raiseDead: false, repair: false }); // omistaja luulee entistä
    expect(a.own(mine)!.thrall).toBeNull();
    const seen = a.view(1).own.find((u) => u.id === mine.id)!;
    expect([seen.thrall !== null, seen.autocast]).toEqual([true, undefined]); // kaappaaja ei saa tietää tilaa
    const own = a.put(0, 'messenger', 20.5, 13.5), prey = a.put(1, 'messenger', 24.5, 12.5);
    a.run(3 * TPS);
    expect([own.thrall, prey.thrall]).toEqual([null, null]);
    a.until(() => mine.thrall === null, 61 * TPS);
    expect(mine.autocast).toEqual({ mindControl: true, heal: true, raiseDead: false, repair: false });
  });

  it('sama alku ja samat käskyt tuottavat saman ottelun', () => {
    const play = (): string => {
      const a = duel(), m = autoMage(a, 50.5, 50.5, 100, ['mindControl', 'heal']);
      const us = [a.put(0, 'messenger', 43.5, 50.5), a.put(0, 'scout', 57.5, 50.5), a.put(0, 'pigeon', 50.5, 43.5), a.put(1, 'swordsman', 52.5, 52.5)];
      us[3].hp = 5;
      a.run(30 * TPS);
      return JSON.stringify([m, ...us].map((u) => [u.x, u.y, u.hp, u.mana, u.thrall?.until ?? 0]));
    };
    expect(play()).toBe(play());
  });
});

describe('käyttöliittymän tila', () => {
  let id = 0;
  const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
    id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'fireAtWill', hold: true, returnHome: false, repeat: false, job: null, carrying: null, followId: null,
    queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: 50, hidden: null, looks: null, thrall: null,
    ...(kind === 'sorcerer' ? { autocast: { mindControl: false, heal: false, raiseDead: false, repair: false } } : {}), ...o,
  });
  it('sekavalinnassa klikkaus kytkee kaikille päälle, ja oppilaat jäävät ulkopuolelle', () => {
    const on = unit('sorcerer', { autocast: { mindControl: true, heal: false, raiseDead: false, repair: false } }), off = unit('sorcerer'), p = unit('apprentice'), none = new Map<number, Requested>();
    expect(autocastOf([on, off, p], none, 'mindControl')).toMatchObject({ tally: 'some', count: 1, of: 2 });
    expect(nextAutocast([on, off, p], none, 'mindControl')).toBe(true);
    expect(nextAutocast([on, p], none, 'mindControl')).toBe(false);
    expect(autocastOf([p], none, 'mindControl')).toBeNull();
    expect(buildCommand([on, off, p], { type: 'autocast', spell: 'mindControl', on: true })).toEqual({ unitIds: [on.id, off.id], kind: 'none', points: [], autocast: { spell: 'mindControl', on: true } });
    expect(buildCommand([p], { type: 'autocast', spell: 'heal', on: true })).toBeNull();
  });
  it('kaukaisen velhon matkalla oleva muutos muistetaan, kunnes se vahvistuu', () => {
    const far = unit('sorcerer', { live: false, awaiting: true }), req = new Map<number, Requested>();
    noteRequest(req, [far], { unitIds: [far.id], kind: 'none', points: [], autocast: { spell: 'heal', on: true } });
    expect(autocastOf([far], req, 'heal')).toMatchObject({ tally: 'none', onWayOn: 1 });
    expect(nextAutocast([far], req, 'heal')).toBe(false);
    pruneRequests(req, [far]);
    expect(req.size).toBe(1);
    pruneRequests(req, [{ ...far, autocast: { mindControl: false, heal: true, raiseDead: false, repair: false } }]);
    expect(req.size).toBe(0);
  });
});
