import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
beforeAll(() => setLang('fi'));
afterAll(() => setLang(DEFAULT_LANG));
import { canTrain, train } from '../src/sim/buildings';
import { TRAINING, trainInfo } from '../src/sim/data';
import { makeOrder, receiveOrder } from '../src/sim/orders';
import { COMMAND_RADIUS, TPS } from '../src/sim/types';
import type { Unit } from '../src/sim/world';
import { arena, gap, type Arena } from './arena';

/** Käskymatkalla olevat viestinviejät. */
const activeCouriers = (a: Arena): Unit[] => a.w.units.filter((u) => u.kind === 'messenger' && u.courier !== null);
/** Asettaa vapaan viestinviejän kuninkaan viereen. */
const addMessenger = (a: Arena, dx = 0.5, dy = 0): Unit => a.put(0, 'messenger', a.me.king.x + dx, a.me.king.y + dy);
const kill = (u: Unit): void => { u.hp = 0; u.dead = true; };

describe('käsky lähelle ja kauas', () => {
  it('lähellä oleva joukko tottelee heti ilman viestinviejää', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 20.5, 20.5);
    a.command({ unitIds: [u.id], points: [{ x: 30.5, y: 20.5 }] });
    expect(a.own(u)).toMatchObject({ live: true, state: 'moving', awaiting: false });
    expect(activeCouriers(a)).toHaveLength(0);
    expect(a.view().pending).toHaveLength(0);
    a.run(20);
    expect(u.x).toBeGreaterThan(21.5);
  });

  it('kauas käsky kulkee viestinviejän mukana, tieto tulee palattua ja viestinviejä jää eloon vapaaksi', () => {
    const a = arena();
    const m = addMessenger(a);
    const u = a.put(0, 'swordsman', 45.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 45.5, y: 40.5 }], stance: 'dontAttack' });
    expect(activeCouriers(a)).toEqual([m]);
    expect(a.own(m)).toMatchObject({ live: true, busy: true });
    expect(a.own(u)).toMatchObject({ live: false, awaiting: true });
    expect(a.view().pending[0]).toMatchObject({ kind: 'move', unitIds: [u.id] });
    a.run(20);
    expect(u.active).toBeNull();
    a.until(() => u.active !== null);
    const at = { x: u.x, y: u.y };
    a.run(40);
    expect(gap(u, at)).toBeGreaterThan(3);
    expect(a.own(u)).toMatchObject({ x: 45.5, y: 15.5, awaiting: true, stance: 'fireAtWill' }); // pelaaja ei tiedä vielä
    a.until(() => activeCouriers(a).length === 0);
    const seen = a.own(u)!;
    expect(seen).toMatchObject({ live: false, awaiting: false, missing: false, stance: 'dontAttack', state: 'moving' });
    expect(gap(seen, at)).toBeLessThan(0.5); // paikka on toimitushetkeltä, ei nykyhetkeltä
    expect(seen.seenAt).toBeLessThan(a.w.tick - 40);
    expect(a.view().pending).toHaveLength(0);
    expect(a.texts()).toContain('Viestinviejä palasi: käsky meni perille.');
    // Viestinviejä jää henkiin komentajan luo ja on taas vapaa.
    expect(m.dead).toBe(false);
    expect(m.courier).toBeNull();
    expect(gap(m, a.me.king)).toBeLessThan(3);
    expect(a.own(m)).toMatchObject({ live: true });
    expect(a.own(m)!.busy).toBeUndefined();
  });

  it('yksi viestinviejä kiertää kaikki käskyn kaukaiset joukot', () => {
    const a = arena();
    addMessenger(a);
    const us = [a.put(0, 'swordsman', 40.5, 15.5), a.put(0, 'archer', 45.5, 30.5), a.put(0, 'swordsman', 15.5, 45.5)];
    a.command({ unitIds: us.map((u) => u.id), kind: 'stop', stance: 'whenAttacked' });
    expect(activeCouriers(a)).toHaveLength(1);
    a.until(() => activeCouriers(a).length === 0);
    for (const u of us) expect(u.stance).toBe('whenAttacked');
    expect(a.texts()).toContain('Viestinviejä palasi: käsky meni perille 3 joukolle.');
  });

  it('kun muu ryhmä on löytynyt, yhtä kuollutta ei etsitä kaukaa, vaan muiden tiedot tuodaan', () => {
    const a = arena();
    addMessenger(a);
    const us = [0, 1, 2].map((i) => a.put(0, 'swordsman', 20.5, 15.5 + i));
    a.command({ unitIds: us.map((u) => u.id), points: [{ x: 85.5, y: 15.5 }] });
    a.until(() => us.every((u) => u.x > 35));
    kill(us[1]);
    a.command({ unitIds: us.map((u) => u.id), kind: 'stop' });
    const c = activeCouriers(a)[0];
    let far = 0;
    a.until(() => { far = Math.max(far, c.x); return activeCouriers(a).length === 0; });
    expect(far).toBeLessThan(us[0].x + 17);
    expect(a.own(us[0])).toMatchObject({ missing: false, state: 'idle' });
    expect(a.own(us[1])).toMatchObject({ missing: true });
  });

  it('viestinviejä tavoittaa matkalla olevan joukon reitin varrelta', () => {
    const a = arena();
    addMessenger(a);
    const u = a.put(0, 'swordsman', 20.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 85.5, y: 15.5 }] });
    a.until(() => gap(u, a.me.king) > COMMAND_RADIUS + 15);
    expect(a.own(u)!.live).toBe(false);
    a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 40.5 }] });
    a.until(() => activeCouriers(a).length === 0);
    expect(u.orderSeq).toBe(2);
    expect(a.own(u)).toMatchObject({ missing: false, awaiting: false });
  });

  it('yhteyteen palaava joukko saa odottavan käskyn suoraan', () => {
    const a = arena();
    addMessenger(a);
    const u = a.put(0, 'swordsman', 32.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 32.5, y: 60.5 }] });
    kill(activeCouriers(a)[0]);
    u.x = 25.5;
    a.run(1);
    expect(a.own(u)).toMatchObject({ live: true, awaiting: false, state: 'moving' });
  });
});

describe('epävarma tieto', () => {
  it('kaukana kuolleen haamu jää paikalleen eikä mikään näkymässä muutu', () => {
    const [a, c] = [arena(), arena()];
    const ua = a.put(0, 'swordsman', 45.5, 15.5);
    const uc = c.put(0, 'swordsman', 45.5, 15.5);
    for (const x of [a, c]) x.run(10);
    kill(ua);
    expect(uc.dead).toBe(false);
    for (let i = 0; i < 200; i++) { a.run(1); c.run(1); expect(a.view()).toEqual(c.view()); }
    expect(a.own(ua)).toMatchObject({ live: false, x: 45.5, y: 15.5, missing: false });
    expect(a.texts()).toEqual([]);
  });

  it('lähellä kuolleesta kerrotaan ja se poistuu', () => {
    const a = arena();
    const u = a.put(0, 'archer', 20.5, 18.5);
    kill(u);
    a.run(1);
    expect(a.own(u)).toBeUndefined();
    expect(a.texts()).toEqual(['Jousimies kaatui.']);
  });

  it('kuolleesta viestinviejästä ei kerrota pimeässä: käsky jää vahvistamatta', () => {
    const a = arena();
    addMessenger(a);
    const u = a.put(0, 'swordsman', 50.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 50.5, y: 30.5 }] });
    const before = a.texts();
    a.until(() => gap(activeCouriers(a)[0], a.me.king) > COMMAND_RADIUS + 3);
    kill(activeCouriers(a)[0]);
    a.run(10 * TPS);
    expect(a.texts()).toEqual(before);
    expect(a.own(u)).toMatchObject({ awaiting: true, missing: false });
    expect(a.view().pending).toHaveLength(1);
  });

  it('löytymätön joukko merkitään kateissa olevaksi', () => {
    const a = arena();
    addMessenger(a);
    const u = a.put(0, 'swordsman', 45.5, 15.5);
    kill(u);
    a.run(1);
    a.command({ unitIds: [u.id], points: [{ x: 50.5, y: 30.5 }] });
    expect(a.own(u)!.missing).toBe(false);
    a.until(() => activeCouriers(a).length === 0);
    expect(a.own(u)).toMatchObject({ missing: true, awaiting: false, x: 45.5 });
    expect(a.texts().at(-1)).toBe('Viestinviejä palasi, mutta ei löytänyt joukkoa.');
  });

  it('tilannekysely ei muuta joukon tekemisiä mutta tuo tiedot', () => {
    const a = arena();
    addMessenger(a);
    const u = a.put(0, 'swordsman', 20.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 85.5, y: 15.5 }] });
    a.until(() => u.x > 32);
    a.command({ unitIds: [u.id], kind: 'none' });
    a.until(() => activeCouriers(a).length === 0);
    expect(u.orderSeq).toBe(1);
    expect(a.own(u)!.x).toBeGreaterThan(32);
    expect(a.texts().at(-1)).toMatch(/^Viestinviejä kertoo: joukko oli matkalla, perille oli noin \d+ ruutua\.$/);
    a.until(() => !u.active);
    expect(u.x).toBeCloseTo(85.5, 0);
  });
});

describe('käskyjen järjestys', () => {
  it('vanhempi käsky ei kumoa uudempaa, ja asetukset seurataan erikseen', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 45.5, 45.5);
    const make = (x: number, extra = {}) => makeOrder(a.w, 0, { unitIds: [u.id], kind: 'move', points: [{ x, y: 45.5 }], ...extra }, [u], a.w.ground[0]);
    const first = make(60.5, { stance: 'dontAttack' }), second = make(30.5);
    receiveOrder(a.w, u, second);
    receiveOrder(a.w, u, first);
    expect(u.active!.points[0].x).toBe(30.5);
    expect(u.stance).toBe('dontAttack'); // uudempi käsky ei koskenut käytöstilaan
  });

  it('uusi liikekäsky korvaa vahvistamattoman, pelkkä asetus ei', () => {
    const a = arena();
    addMessenger(a, 0.5, 0);
    addMessenger(a, 0.5, 0.5);
    addMessenger(a, 0.5, -0.5);
    const u = a.put(0, 'swordsman', 60.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 30.5 }] });
    a.command({ unitIds: [u.id], kind: 'none', hold: true });
    expect(a.view().pending.map((p) => p.seq)).toEqual([1, 2]);
    a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 40.5 }] });
    expect(a.view().pending.map((p) => p.seq)).toEqual([2, 3]);
    a.until(() => activeCouriers(a).length === 0);
    expect(u.hold).toBe(true);
    expect(u.orderSeq).toBe(3);
  });
});

describe('koulutettava viestinviejä ja kohtaaminen', () => {
  it('koulutetaan päärakennuksesta 25 kullalla, 0 ruoalla ja 8 sekunnissa molemmilla kansoilla', () => {
    expect(TRAINING.messenger).toEqual({ cost: { gold: 25, wood: 0 }, food: 0, seconds: 8 });
    expect(trainInfo('messenger', 'brute')).toEqual(TRAINING.messenger);
    expect(trainInfo('messenger', 'noble')).toEqual(TRAINING.messenger);

    const a = arena();
    a.me.gold = 25;
    const main = a.w.buildings[0]!;
    expect(canTrain(a.w, 0, main.id, 'messenger', 150)).toBe('ok'); // 0 ruokaa -> onnistuu vaikka ruoka täynnä
    expect(train(a.w, 0, main.id, 'messenger', 150)).toBe('ok');
    expect(a.me.gold).toBe(0);
    a.run(8 * TPS + 1);
    const trained = a.w.units.find((u) => u.kind === 'messenger');
    expect(trained).toBeDefined();
    expect(a.own(trained!)).toMatchObject({ live: true, kind: 'messenger' });
    expect(a.own(trained!)!.busy).toBeUndefined();
  });

  it('ilman vapaata viestinviejää kaukokäskyä ei lähetetä ja lokiin tulee ilmoitus', () => {
    const a = arena();
    const u = a.put(0, 'swordsman', 50.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 50.5, y: 30.5 }] });
    expect(a.view().pending).toHaveLength(0);
    expect(a.own(u)!.awaiting).toBe(false);
    expect(a.texts()).toContain('Ei vapaita viestinviejiä. Kouluta lisää päärakennuksessa.');

    setLang('en');
    a.command({ unitIds: [u.id], kind: 'none' });
    expect(a.texts().at(-1)).toBe('No free messengers. Train more at the town hall.');
    setLang('fi');
  });

  it('pimeässä kuollutta viestinviejää ei löydy: haamu merkitään kadonneeksi, eikä kuningas hae sitä uudelleen', () => {
    // FFA h4-f0: kuollut viestinviejä jäi vapaaksi haamuksi. Kuningas kävi hakemassa sitä joka käskyllä, eikä yksikään käsky lähtenyt.
    const a = arena();
    const king = a.me.king;
    const m = a.put(0, 'messenger', king.x + 24, king.y);
    a.run(5);
    expect(a.own(m)!.live).toBe(false);
    kill(m);
    const u = a.put(0, 'swordsman', 55.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 55.5, y: 30.5 }] });
    expect(king.dispatches).toHaveLength(1);
    a.until(() => king.dispatches.length === 0, 2000);
    expect(a.own(m)).toMatchObject({ missing: true, lost: true });

    a.command({ unitIds: [u.id], points: [{ x: 55.5, y: 35.5 }] });
    expect(king.dispatches).toHaveLength(0);
    expect(a.texts().at(-1)).toBe('Ei vapaita viestinviejiä. Kouluta lisää päärakennuksessa.');
  });

  it('kuningas ja viestinviejä kävelevät toisiaan vastaan, ojentavat käskyn ja viestinviejä palaa uudelleen käytettäväksi', () => {
    const a = arena();
    const king = a.me.king;
    const m = a.put(0, 'messenger', 25.5, 15.5); // 8 ruudun päässä kuninkaasta, yhä käskyalueella
    const u = a.put(0, 'swordsman', 55.5, 15.5);
    const kingStartX = king.x, mStartX = m.x;

    a.command({ unitIds: [u.id], points: [{ x: 55.5, y: 30.5 }] });
    expect(activeCouriers(a)).toHaveLength(0); // ei ole vielä lähtenyt, kävelevät vastaan
    expect(king.dispatches).toHaveLength(1);
    expect(m.meetChiefId).toBe(king.id);
    expect(a.own(m)!.busy).toBe(true);
    expect(a.own(u)!.awaiting).toBe(true);

    a.run(10);
    // Molemmat liikkuvat toisiaan kohti!
    expect(king.x).toBeGreaterThan(kingStartX + 0.3);
    expect(m.x).toBeLessThan(mStartX - 0.5);

    a.until(() => m.courier !== null, 200);
    expect(king.dispatches).toHaveLength(0);
    expect(m.meetChiefId).toBe(0);
    expect(a.texts()).toContain('Viestinviejä lähti viemään käskyä.');

    a.until(() => m.courier === null, 2000);
    expect(u.orderSeq).toBe(1);
    expect(m.dead).toBe(false);
    expect(a.own(m)!.busy).toBeUndefined();

    // Samaa viestinviejää voi käyttää uudelleen heti paluun jälkeen!
    a.command({ unitIds: [u.id], kind: 'stop' });
    expect(m.courier).not.toBeNull();
  });

  it('vapaa viestinviejä tottelee omia liikekäskyjä, mutta matkalla tai noudossa oleva ei', () => {
    const a = arena();
    const m = a.put(0, 'messenger', 20.5, 15.5);
    a.command({ unitIds: [m.id], points: [{ x: 24.5, y: 15.5 }] });
    expect(m.active).not.toBeNull();
    a.until(() => !m.active, 200);
    expect(gap(m, { x: 24.5, y: 15.5 })).toBeLessThan(0.8);

    // Kaukokäsky varaa viestinviejän -> oma liikekäsky ei keskeytä sitä.
    const u = a.put(0, 'swordsman', 60.5, 15.5);
    a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 30.5 }] });
    expect(a.own(m)!.busy).toBe(true);
    a.command({ unitIds: [m.id], points: [{ x: 10.5, y: 15.5 }] });
    expect(m.active).toBeNull(); // busy-viestinviejää ei voi käskeä
  });

  it('kuninkaan oma liikekäsky peruu noudon ja vapauttaa viestinviejän', () => {
    const a = arena();
    const king = a.me.king;
    const m = a.put(0, 'messenger', 26.5, 15.5);
    const u = a.put(0, 'swordsman', 60.5, 15.5);

    a.command({ unitIds: [u.id], points: [{ x: 60.5, y: 30.5 }] });
    expect(king.dispatches).toHaveLength(1);
    expect(a.view().pending).toHaveLength(1);
    expect(a.own(m)!.busy).toBe(true);

    a.command({ unitIds: [king.id], points: [{ x: 12.5, y: 15.5 }] });
    expect(king.dispatches).toHaveLength(0);
    expect(m.meetChiefId).toBe(0);
    expect(a.own(m)!.busy).toBeUndefined();
    expect(a.view().pending).toHaveLength(0);
    expect(a.own(u)!.awaiting).toBe(false);
  });

  it('useampi kaukokäsky jonoutuu kuninkaalle, kun viestinviejiä on useita', () => {
    const a = arena();
    const king = a.me.king;
    const m1 = a.put(0, 'messenger', 24.5, 15.5);
    const m2 = a.put(0, 'messenger', 25.5, 17.5);
    const u1 = a.put(0, 'swordsman', 55.5, 15.5);
    const u2 = a.put(0, 'swordsman', 55.5, 30.5);

    a.command({ unitIds: [u1.id], points: [{ x: 60.5, y: 15.5 }] });
    a.command({ unitIds: [u2.id], points: [{ x: 60.5, y: 30.5 }] });
    expect(king.dispatches).toHaveLength(2);
    expect([m1.meetChiefId, m2.meetChiefId]).toEqual([king.id, king.id]);

    a.until(() => m1.courier !== null && m2.courier !== null, 300);
    expect(king.dispatches).toHaveLength(0);
    a.until(() => m1.courier === null && m2.courier === null, 2000);
    expect([u1.orderSeq, u2.orderSeq]).toEqual([1, 2]);
  });

  it('lähin komentaja ja sen lähin vapaa viestinviejä valitaan kaukokäskyyn', () => {
    const a = arena();
    const mini = a.put(0, 'minicommander', 45.5, 15.5);
    const mKing = a.put(0, 'messenger', a.me.king.x + 1, a.me.king.y);
    const mMini = a.put(0, 'messenger', mini.x + 1, mini.y);
    const u = a.put(0, 'swordsman', 70.5, 15.5);

    a.command({ unitIds: [u.id], points: [{ x: 70.5, y: 25.5 }] });
    expect(mMini.courier).not.toBeNull();
    expect(mKing.courier).toBeNull();
  });
});
