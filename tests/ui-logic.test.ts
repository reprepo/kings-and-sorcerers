import { describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import type { OwnView, UnitKind } from '../src/sim/types';
import {
  advance, allSoldiers, applySelection, buildCommand, canHit, formatTime, idleUnits, isSoldier, KIND_ORDER, nearestLeader, nextBurrow, nextHold, nextIdle, nextLeader, selectableIds,
  nextReturnHome, noteRequest, pickBox, pickNearest, pressed, pruneRequests, randomSeed, routeMisses, summarize, type Requested,
} from '../src/ui/logic';
import { bodyHeight, bodyReach, swingPose } from '../src/render/units';
import { KIND_NAMES, leaderFrom } from '../src/ui/names';
import { DEFAULT_MUSIC_VOLUME, DEFAULT_SFX_VOLUME, parseSettings } from '../src/ui/settings';

let id = 0;
const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false,
  returnHome: false, repeat: false, job: null, carrying: null, followId: null, live: true, seenAt: 0, missing: false, awaiting: false, queue: [], burrowed: false, mana: null, hidden: null, looks: null, thrall: null, ...o,
});

describe('valinta', () => {
  const at = (id: number, kind: UnitKind, sx: number, sy: number, busy = false) => ({ id, kind, sx, sy, ...(busy ? { busy: true } : {}) });

  it('laatikko toimii kaikkiin suuntiin ja jättää matkalla olevan viestinviejän pois, ja kuninkaan, kun mukana on muita', () => {
    const units = [at(1, 'swordsman', 10, 10), at(2, 'commander', 12, 12), at(3, 'messenger', 14, 14, true), at(4, 'scout', 90, 90)];
    expect(pickBox(units, { x0: 20, y0: 20, x1: 0, y1: 0 })).toEqual([1]);
    expect(pickBox(units, { x0: 11, y0: 11, x1: 20, y1: 20 })).toEqual([2]);
    expect(pickBox([units[1]!, units[3]!], { x0: 0, y0: 0, x1: 99, y1: 99 })).toEqual([4]);
    expect(pickBox([units[2]!], { x0: 0, y0: 0, x1: 99, y1: 99 })).toEqual([]);
    // Vapaa viestinviejä voidaan valita laatikolla, kun mukana ei ole sotilaita.
    expect(pickBox([at(5, 'messenger', 10, 10)], { x0: 0, y0: 0, x1: 99, y1: 99 })).toEqual([5]);
    expect(pickBox([at(1, 'swordsman', 10, 10), at(5, 'messenger', 12, 12)], { x0: 0, y0: 0, x1: 99, y1: 99 })).toEqual([1]);
  });
  it('laatikko suosii sotilaita: työläiset jäävät pois vain, jos mukana on sotilaita', () => {
    const all = { x0: 0, y0: 0, x1: 99, y1: 99 }, at1 = (i: number, k: UnitKind) => at(i, k, 10, 10);
    expect(pickBox([at1(1, 'worker'), at1(2, 'archer'), at1(3, 'commander')], all)).toEqual([2]);
    expect(pickBox([at1(1, 'worker'), at1(3, 'commander')], all)).toEqual([1]);
    expect(pickBox([at1(1, 'worker'), at1(2, 'archer'), at1(4, 'scout')], all)).toEqual([2, 4]);
    expect(pickBox([at1(1, 'worker'), at1(3, 'commander'), at1(4, 'scout')], all)).toEqual([1]);
  });
  it('laatikko valitsee minikomentajan sotilaiden tavoin, mutta suojaa kuninkaan', () => {
    const all = { x0: 0, y0: 0, x1: 99, y1: 99 }, at1 = (i: number, k: UnitKind) => at(i, k, 10, 10);
    expect(pickBox([at1(1, 'minicommander'), at1(2, 'spearman'), at1(3, 'commander')], all)).toEqual([1, 2]);
    expect(pickBox([at1(1, 'minicommander'), at1(4, 'scout'), at1(3, 'commander')], all)).toEqual([1, 4]);
    expect(pickBox([at1(1, 'minicommander'), at1(3, 'commander')], all)).toEqual([1]);
    expect(pickBox([at1(1, 'minicommander'), at1(5, 'worker'), at1(6, 'messenger')], all)).toEqual([1]);
    expect(pickBox([at1(3, 'commander')], all)).toEqual([3]);
  });
  it('komentajat käydään läpi vuorotellen, kuningas ensin', () => {
    const mini = unit('minicommander', { x: 50 }), boss = unit('commander'), mini2 = unit('minicommander', { x: 80 });
    const own = [mini, unit('archer'), boss, mini2];
    expect(nextLeader(own, new Set())?.id).toBe(boss.id);
    expect(nextLeader(own, new Set([boss.id]))?.id).toBe(mini.id);
    expect(nextLeader(own, new Set([mini2.id]))?.id).toBe(boss.id);
    expect(nextLeader([], new Set())).toBeNull();
    expect(nearestLeader(own, { x: 60, y: 10 })?.id).toBe(mini.id);
    expect(nearestLeader([unit('archer')], { x: 60, y: 10 })).toBeNull();
  });
  it('klikkaus osuu lähimpään säteen sisällä', () => {
    const units = [at(1, 'scout', 10, 10), at(2, 'scout', 16, 10)];
    expect(pickNearest(units, 14, 10, 10)?.id).toBe(2);
    expect(pickNearest(units, 100, 10, 10)).toBeNull();
  });
  it('lähekkäin seisovista osuu edessä piirretty, jos klikkaus on sen kohdalla', () => {
    // Vakooja seisoo jousimiehen edessä (jalat alempana). Klikkaus vakoojan pään kohdalle on lähempänä jousimiehen keskikohtaa.
    const archer = { ...at(1, 'archer', 100, 87), fy: 101 }, spy = { ...at(2, 'spy', 100, 103), fy: 114 };
    expect(pickNearest([spy, archer], 100, 94, 14)?.id).toBe(2);
    expect(pickNearest([archer, spy], 100, 94, 14)?.id).toBe(2);
    // Selvästi takana olevan keskelle klikattaessa osuu se.
    expect(pickNearest([spy, archer], 100, 86, 14)?.id).toBe(1);
  });
  it('korkeaan hahmoon osuu koko sen korkeudelta', () => {
    const units = [{ ...at(1, 'giant', 10, 50), tall: 20 }, at(2, 'archer', 40, 50)];
    expect(pickNearest(units, 10, 78, 10)?.id).toBe(1);
    expect(pickNearest(units, 10, 81, 10)).toBeNull();
    expect(pickNearest(units, 40, 78, 10)).toBeNull();
  });
  it('sama nappi peruu valinnan, mutta Shift pohjassa jono jatkuu', () => {
    expect(pressed(null, 'farm', false)).toBe('farm');
    expect(pressed('farm', 'farm', false)).toBeNull();
    expect(pressed('farm', 'farm', true)).toBe('farm');
    expect(pressed('farm', 'barracks', true)).toBe('barracks');
  });
  it('viestinviejän lähtöpaikka on oikeassa sijamuodossa', () => {
    setLang('fi');
    expect(['commander' as const, 'minicommander' as const, undefined].map(leaderFrom)).toEqual(['kuninkaan', 'komentajan', 'kuninkaan']);
    setLang('en');
    expect(['commander' as const, 'minicommander' as const, undefined].map(leaderFrom)).toEqual(['king', 'commander', 'king']);
    setLang(DEFAULT_LANG);
  });
  it('flying wagonin osumakohta on ilmassa, mutta kartan merkinnän maassa', () => {
    expect(bodyHeight('flyingWagon', 'brute')).toBeGreaterThan(2.5);
    expect(bodyHeight('flyingWagon', 'brute', true)).toBeLessThan(1.5);
    expect(bodyReach('giant', 'brute')).toBeGreaterThan(bodyReach('worker', 'brute'));
  });
  it('Bruten korkeaan linkoon osuu ylempää kuin Noblen katapulttiin', () => {
    expect(bodyHeight('catapult', 'brute')).toBeGreaterThan(bodyHeight('catapult', 'noble'));
    expect(bodyReach('catapult', 'brute')).toBeGreaterThan(bodyReach('catapult', 'noble'));
  });
  it('lingon varsi nousee laukaisussa, laskeutuu takaisin ja on lopuksi ladattu', () => {
    const top = 7, at = (ms: number): number | null => swingPose(ms);
    expect(at(-1)).toBeNull();
    expect(at(0)).not.toBeNull();
    expect([130, 200, 400].map(at)).toContain(top);
    const back = [500, 800, 1100, 1400, 1700].map((ms) => at(ms) ?? -1);
    expect([...back].sort((a, b) => b - a)).toEqual(back);
    expect(at(2500)).toBeNull();
  });
  it('Shift lisää, ja poistaa vasta kun kaikki osutut olivat valittuina', () => {
    const cur = new Set([1, 2]);
    expect([...applySelection(cur, [3], false)]).toEqual([3]);
    expect([...applySelection(cur, [2, 3], true)]).toEqual([1, 2, 3]);
    expect([...applySelection(cur, [2], true)]).toEqual([1]);
    expect([...applySelection(cur, [], true)]).toEqual([1, 2]);
  });
  it('joutilaat scoutit käydään läpi vuorotellen', () => {
    const a = unit('scout'), b = unit('scout'), far = unit('scout', { live: false }), busy = unit('scout', { state: 'moving' });
    const own = [a, far, busy, b];
    expect(nextIdle(own, 'scout', new Set())?.id).toBe(a.id);
    expect(nextIdle(own, 'scout', new Set([a.id]))?.id).toBe(b.id);
    expect(nextIdle(own, 'scout', new Set([b.id]))?.id).toBe(a.id);
    expect(nextIdle([busy], 'scout', new Set())).toBeNull();
  });
  it.each(['worker', 'scout'] as const)('saman kuljetuksen vapaat matkustajat ovat kierrossa yksi kohta, eikä kierto jää siihen: %s', (kind) => {
    const ship = unit('transportShip'), a = unit(kind, { aboard: ship.id }), b = unit(kind), c = unit(kind, { aboard: ship.id }), d = unit(kind), own = [ship, a, b, c, d], seen: number[] = [];
    let selected = new Set<number>();
    for (let i = 0; i < 4; i++) { selected = new Set(selectableIds(own, [nextIdle(own, kind, selected)!.id])); seen.push([...selected][0]!); }
    expect(seen).toEqual([ship.id, b.id, d.id, ship.id]);
  });
  it('vapaa työläinen on paikallaan, ilman työtä ja yhteydessä', () => {
    const free = unit('worker'), digging = unit('worker', { job: 'gold' }), far = unit('worker', { live: false });
    expect(idleUnits([digging, far, free], 'worker')).toEqual([free]);
  });

  it('lautan matkustaja ja lautan odottaja eivät ole vapaita, mutta joutilaaseen kuljetukseen jäänyt on', () => {
    const next = { kind: 'move' as const, at: { x: 5, y: 5 } }, ship = unit('transportShip', { state: 'moving' }), rider = unit('worker', { aboard: ship.id }), waiting = unit('worker', { queue: [next] });
    expect(idleUnits([ship, rider, waiting], 'worker')).toEqual([]);
    expect(idleUnits([{ ...ship, state: 'idle' }, rider], 'worker')).toEqual([rider]);
    const loaded = { ...rider, queue: [next] }; // pysäytetyn lautan matkustaja: vienti odottaa purkua
    expect(idleUnits([{ ...ship, state: 'idle' }, loaded], 'worker')).toEqual([loaded]);
    expect(idleUnits([{ ...ship, state: 'idle', duty: 'riders' }, loaded], 'worker')).toEqual([]); // lautta odottaa muita rannassa
  });
});

describe('käskyt', () => {
  const sword = unit('swordsman'), scout = unit('scout'), boss = unit('commander'), mess = unit('messenger');
  const far = unit('archer', { live: false });
  const all = [sword, scout, boss, mess, far];

  it('tilannetta kysytään vain kaukaisilta', () => {
    expect(buildCommand(all, { type: 'query' })).toEqual({ unitIds: [far.id], kind: 'none', points: [] });
    expect(buildCommand([sword], { type: 'query' })).toBeNull();
  });
  it('käytöstila, paikan pitäminen ja seis', () => {
    expect(buildCommand(all, { type: 'stance', stance: 'dontAttack' })).toMatchObject({ kind: 'none', stance: 'dontAttack', unitIds: [sword.id, boss.id, far.id] });
    expect(buildCommand(all, { type: 'hold', on: false })).toMatchObject({ kind: 'none', hold: false });
    expect(buildCommand(all, { type: 'stop' })).toMatchObject({ kind: 'stop', points: [] });
  });
  it('palaa kotiin on asetus kaikille käskettäville lajeille', () => {
    const worker = unit('worker'), busyMess = unit('messenger', { busy: true });
    expect(buildCommand([worker, scout, mess, busyMess], { type: 'returnHome', on: true })).toEqual({ unitIds: [worker.id, scout.id, mess.id], kind: 'none', points: [], returnHome: true });
  });
});

describe('pikavalinnat ja esikatselu', () => {
  it('kaikki sotilaat: myös haamut, ei kuningasta, työläisiä, scouteja eikä lähettejä', () => {
    const a = unit('swordsman'), b = unit('archer', { live: false, missing: true });
    expect(allSoldiers([a, unit('commander'), unit('worker'), unit('scout'), unit('messenger'), b])).toEqual([a.id, b.id]);
  });
  it('kaikki taistelevat lajit ovat sotilaita, vakooja ja komentajat eivät', () => {
    expect(KIND_ORDER.filter(isSoldier)).toEqual(['swordsman', 'shieldBearer', 'spearman', 'archer', 'cavalry', 'centaur', 'catapult', 'giant', 'griffinRider', 'flyingWagon', 'fighter', 'bomber', 'mole']);
  });
  it('paneeli tuntee kaikki lajit', () => {
    expect([...KIND_ORDER].sort()).toEqual(Object.keys(KIND_NAMES).sort());
  });
  it('lentävään osuvat joukoista vain jousimiehet', () => {
    expect(canHit('archer', 'flyingWagon')).toBe(true);
    expect(canHit('giant', 'flyingWagon')).toBe(false);
    expect(canHit('giant', 'mole')).toBe(true);
    expect(canHit('scout', 'archer')).toBe(false);
    expect(canHit('spy', 'archer')).toBe(true);
    expect(canHit('worker', 'flyingWagon')).toBe(false);
  });
  it('kertoo, jos reitti päättyy selvästi muualle kuin pyydettiin', () => {
    const to = { x: 10, y: 10 }, path = (x: number) => [{ x: 0, y: 10 }, { x, y: 10 }];
    expect(routeMisses([], to, 'move')).toBe(true);
    expect(routeMisses(path(9), to, 'move')).toBe(false);
    expect(routeMisses(path(6), to, 'fight')).toBe(true);
    expect(routeMisses(path(6), to, 'attack')).toBe(false); // alueelle pääsee
    expect(routeMisses(path(3), to, 'attack')).toBe(true);
  });
});

describe('yhteenveto', () => {
  it('kertoo sekalaisen käytöstilan ja yhteyden', () => {
    const s = summarize([
      unit('swordsman', { stance: 'fireAtWill', hold: true }), unit('swordsman', { live: false, awaiting: true }),
      unit('archer', { live: false, missing: true }), unit('scout', { stance: 'fireAtWill' }),
    ]);
    expect(s).toMatchObject({ total: 4, live: 2, known: 1, missing: 1, awaiting: 1, armed: 3 });
    expect(s.stance.fireAtWill).toMatchObject({ count: 1, tally: 'some' });
    expect(s.stance.dontAttack.tally).toBe('none');
    expect(s.hold).toMatchObject({ count: 1, tally: 'some' });
    expect(s.kinds.map((k) => k.kind)).toEqual(['swordsman', 'archer', 'scout']);
  });
  it('muistaa kaukaiselle lähetetyn muutoksen vahvistukseen asti', () => {
    const near = unit('swordsman'), far = unit('swordsman', { live: false });
    const req = new Map<number, Requested>();
    const spec = buildCommand([near, far], { type: 'stance', stance: 'fireAtWill' })!;
    noteRequest(req, [near, far], spec);
    expect([...req.keys()]).toEqual([far.id]);
    far.awaiting = true;
    pruneRequests(req, [near, far]);
    expect(summarize([near, far], req).stance.fireAtWill.onWay).toBe(1);
    const other = new Map(req);
    pruneRequests(other, [near, { ...far, stance: 'fireAtWill' }]); // toinen käsky on yhä matkalla
    expect(other.size).toBe(0);
    noteRequest(req, [near, far], spec);
    far.awaiting = false;
    pruneRequests(req, [near, far]);
    expect(req.size).toBe(0);
  });
  it('palaa kotiin: sekalainen valinta, matkalla oleva muutos ja vahvistus', () => {
    const near = unit('swordsman'), far = unit('scout', { live: false, returnHome: true, awaiting: true });
    const req = new Map<number, Requested>();
    expect(summarize([near, far]).returnHome).toMatchObject({ count: 1, of: 2, tally: 'some' });
    expect(nextReturnHome([near, far], req)).toBe(true);
    expect(nextReturnHome([far], req)).toBe(false);
    noteRequest(req, [near, far], buildCommand([near, far], { type: 'returnHome', on: false })!);
    expect(nextReturnHome([far], req)).toBe(true);
    expect(summarize([near, far], req).returnHome).toMatchObject({ onWayOn: 0, onWayOff: 1 });
    pruneRequests(req, [near, { ...far, returnHome: false }]);
    expect(req.size).toBe(0);
  });
  it('kaivautuminen koskee vain M.O.L.E:a, ja kaukaisen pyyntö muistetaan', () => {
    const up = unit('mole'), far = unit('mole', { live: false, awaiting: true }), other = unit('archer');
    const spec = buildCommand([up, far, other], { type: 'burrow', on: true })!;
    expect(spec).toEqual({ unitIds: [up.id, far.id], kind: 'none', points: [], burrow: true });
    expect(buildCommand([other], { type: 'burrow', on: true })).toBeNull();
    const req = new Map<number, Requested>();
    expect(nextBurrow([up, far, other], req)).toBe(true);
    noteRequest(req, [up, far], spec);
    expect(nextBurrow([far], req)).toBe(false);
    expect(summarize([up, far, other], req).burrow).toMatchObject({ of: 2, count: 0, onWayOn: 1 });
    pruneRequests(req, [{ ...far, burrowed: true }]);
    expect(req.size).toBe(0);
  });
  it('työ ja seuranta näkyvät liikkumisen sijasta, mutta taistelu ja este ensin', () => {
    const s = summarize([
      unit('worker', { job: 'gold', state: 'moving' }),
      unit('worker', { job: 'gold' }),
      unit('worker', { job: 'wood', state: 'blocked' }),
      unit('commander', { job: 'build' }),
      unit('swordsman', { followId: 9, state: 'moving' }),
    ]);
    expect(s.states).toEqual([{ state: 'blocked', count: 1 }, { state: 'build', count: 1 }, { state: 'gold', count: 2 }, { state: 'follow', count: 1 }]);
    expect(idleUnits([unit('worker', { followId: 9 }), unit('worker')], 'worker')).toHaveLength(1);
  });
  it('paikan pitäminen kytkeytyy ensin kaikille ja vasta sitten pois', () => {
    const a = unit('swordsman', { hold: true }), b = unit('swordsman');
    expect(nextHold([a, b], new Map())).toBe(true);
    expect(nextHold([a, b], new Map([[b.id, { hold: true }]]))).toBe(false);
    expect(nextHold([a, unit('scout')], new Map())).toBe(false);
  });
});

describe('aika ja asetukset', () => {
  it('askeleet kertyvät nopeuden mukaan, eikä pitkä tauko kasaudu', () => {
    expect(advance(0, 0.05, 1)).toEqual({ steps: 1, acc: 0 });
    expect(advance(0.5, 0.0125, 1).steps).toBe(0);
    expect(advance(0, 0.05, 2).steps).toBe(2);
    expect(advance(0, 60, 1).steps).toBe(5);
    let acc = 0, n = 0;
    for (let i = 0; i < 600; i++) { const a = advance(acc, 1 / 60, 1.5); acc = a.acc; n += a.steps; }
    expect(Math.abs(n - 300)).toBeLessThanOrEqual(1);
  });
  it('kello ja seed', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(20 * 754)).toBe('12:34');
    expect(randomSeed()).toMatch(/^[a-z2-9]{7}$/);
  });
  it('vanhan version asetukset latautuvat: puuttuvat kentät saavat oletuksen ja tuntemattomat jäävät pois', () => {
    const old = parseSettings('{"seed":"vanha","speed":2,"faction":"noble","language":"fi","poistettu":{"a":1}}');
    expect(old).toEqual({ ...parseSettings('{}'), seed: 'vanha', speed: 2, faction: 'noble', language: 'fi', enemies: old.enemies, rivals: old.rivals });
    expect(old.enemies.length).toBeGreaterThan(0);
  });
  it('rikkinäiset asetukset palautuvat oletukseen', () => {
    const def = { seed: '', speed: 1, faction: 'brute', playMode: 'teams', allies: [], enemies: [{ faction: 'noble', level: 'normal' }], rivals: [{ faction: 'noble', level: 'normal' }], teamSpawn: 'sides', mapKind: 'classic', mapSize: 'medium', name: '', musicVolume: DEFAULT_MUSIC_VOLUME, sfxVolume: DEFAULT_SFX_VOLUME, muted: false, language: 'en', seasons: true, dayNight: true, startSeason: 'summer', startNight: false, climatePace: 'normal', autoFullscreen: true, kingNames: true, onlinePlayers: 2, onlineServer: 'cloudflare' };
    expect(parseSettings('{oops')).toEqual(def);
    expect(parseSettings('null')).toEqual(def);
    expect(parseSettings('{"seed":"äö","speed":7}')).toEqual({ ...def, seed: 'äö' });
    expect(parseSettings('{"seed":"x","speed":1.5}')).toEqual({ ...def, seed: 'x', speed: 1.5 });
    expect(parseSettings('{"autoFullscreen":false}').autoFullscreen).toBe(false);
    expect(parseSettings('{"autoFullscreen":"no"}').autoFullscreen).toBe(true);
    expect(parseSettings('{"faction":"noble"}').faction).toBe('noble');
    expect(parseSettings('{"faction":"orc"}').faction).toBe('brute');
    // Vanha yhden vastustajan asetus siirtyy kokoonpanoon vastakkaisella puolella.
    expect(parseSettings('{"opponent":"practice"}').enemies).toEqual([{ faction: 'noble', level: 'practice' }]);
    expect(parseSettings('{"opponent":"hard","faction":"noble"}').enemies).toEqual([{ faction: 'brute', level: 'hard' }]);
    expect(parseSettings('{"opponent":"boss"}').enemies).toEqual([{ faction: 'noble', level: 'normal' }]);
    expect(parseSettings('{"mapSize":"small"}').mapSize).toBe('small');
    expect(parseSettings('{"mapSize":"medium"}').mapSize).toBe('medium');
    expect(parseSettings('{"mapSize":"large"}').mapSize).toBe('large');
    expect(parseSettings('{"mapSize":"huge"}').mapSize).toBe('huge');
    expect(parseSettings('{"mapSize":"massive"}').mapSize).toBe('massive');
    expect(parseSettings('{"mapSize":"giant"}').mapSize).toBe('medium');
    expect(parseSettings('{"mapSize":96}').mapSize).toBe('medium');
    expect(parseSettings('{"mapSize":null}').mapSize).toBe('medium');
    expect(parseSettings('{"name":"Aino"}').name).toBe('Aino');
    expect(parseSettings('{"name":5}').name).toBe('');
    expect(parseSettings('{"musicVolume":0.2,"sfxVolume":0.9,"muted":true}')).toEqual({ ...def, musicVolume: 0.2, sfxVolume: 0.9, muted: true });
    expect(parseSettings('{"musicVolume":-5,"sfxVolume":4,"muted":"yes"}')).toEqual({ ...def, musicVolume: 0, sfxVolume: 1, muted: false });
    expect(parseSettings('{"language":"fi"}').language).toBe('fi');
    expect(parseSettings('{"language":"en"}').language).toBe('en');
    expect(parseSettings('{"language":"sv"}').language).toBe('en');
    expect(parseSettings('{"startSeason":"winter","startNight":true,"climatePace":"short"}')).toEqual({ ...def, startSeason: 'winter', startNight: true, climatePace: 'short' });
    expect(parseSettings('{"startSeason":"monsoon","startNight":"yes","climatePace":"turbo"}')).toEqual(def);
  });
});
