// Kausisysteemin, päivä–yö-järjestelmän, jään, lumijälkien, mudan, vakoojan, äänten ja koodekin testit.
import { describe, expect, it } from 'vitest';
import type { PlayOptions, SfxName } from '../src/audio/sfx';
import type { CameraView } from '../src/audio/spatial';
import { WorldAudioTracker, type WorldSoundSink } from '../src/audio/world-tracker';
import { same, ViewDecoder, ViewEncoder } from '../src/net/codec';
import { parseClientMessage } from '../src/net/protocol';
import { Hub, type Conn } from '../src/server/hub';
import {
  buildingLight, commandRadius, computeNightFactor, effectiveSpeed, iceCostOf, inMud, isNightSpy, unitSight,
} from '../src/sim/climate';
import {
  BUILDINGS, DAY_CYCLE_TICKS, DAY_TICKS, FOG_SIGHT_MUL, HIDDEN_TRACK_INTERVAL, ICE_PATH_COST,
  MINI_RADIUS, MUD_SPEED_MUL, NIGHT_LIGHT_MUL, NIGHT_SIGHT_MUL, SEASON_TICKS,
  SNOW_MARK_TICKS, THAW_WARNING_TICKS,
} from '../src/sim/data';
import { createMatch } from '../src/sim/game';
import { findPath } from '../src/sim/path';
import { COMMAND_RADIUS, T, idx, type GameView, type Vec } from '../src/sim/types';
import { STATS } from '../src/sim/units';
import { createSeasonBag } from '../src/ui/showcase';
import { arena, river } from './arena';

const CAM: CameraView = { x: 20, y: 20, halfW: 16, halfH: 10, zoom: 32 };

class SpySink implements WorldSoundSink {
  events: { kind: 'ui' | 'world'; name: SfxName; pos?: Vec; opts?: PlayOptions }[] = [];
  play(name: SfxName, opts?: PlayOptions): void { this.events.push({ kind: 'ui', name, opts }); }
  playWorld(name: SfxName, pos: Vec, _cam: CameraView, opts?: PlayOptions): void { this.events.push({ kind: 'world', name, pos, opts }); }
  names(): SfxName[] { return this.events.map((e) => e.name); }
  clear(): void { this.events = []; }
}

/** Hyppää suoraan halutun askeleen kynnykselle ja askeltaa yhden askeleen sen yli. */
function jumpTo(a: ReturnType<typeof arena>, targetTick: number): void {
  a.w.tick = targetTick - 1;
  a.run(1);
}

describe('päivä–yö-järjestelmä ja näkyvyys', () => {
  it('ottelu alkaa päivästä, vuorokausi on 5 min (3000 + 3000) ja hämärä siirtyy pehmeästi', () => {
    const a = arena();
    const v0 = a.view();
    expect(v0.climate?.isNight).toBe(false);
    expect(v0.climate?.season).toBe('summer');
    expect(v0.climate?.nightFactor).toBe(0);
    expect(v0.climate?.sightMul).toBe(1);
    expect(v0.climate?.lightMul).toBe(1);
    expect(v0.climate?.commandMul).toBe(1);

    // Päivän puolivälissä edelleen täysi päivä
    expect(computeNightFactor(1500, true)).toBe(0);
    // Iltahämärän puolivälissä (askel 3000) siirtymä on puolivälissä
    expect(computeNightFactor(DAY_TICKS, true)).toBeCloseTo(0.5, 4);
    // Täysi yö
    expect(computeNightFactor(DAY_TICKS + 400, true)).toBe(1);
    // Aamunkoitto takaisin päivään
    expect(computeNightFactor(DAY_CYCLE_TICKS, true)).toBeCloseTo(0.5, 4);
    expect(computeNightFactor(DAY_CYCLE_TICKS + 400, true)).toBe(0);

    // Askel 3000 vaihtaa yöksi
    jumpTo(a, DAY_TICKS);
    expect(a.view().climate?.isNight).toBe(true);
    expect(a.view().climate?.sightMul).toBeCloseTo(NIGHT_SIGHT_MUL, 5);
    expect(a.view().climate?.lightMul).toBeCloseTo(NIGHT_LIGHT_MUL, 5);
    expect(a.view().climate?.commandMul).toBeCloseTo(NIGHT_LIGHT_MUL, 5);

    // Askel 6000 vaihtaa takaisin päiväksi
    jumpTo(a, DAY_CYCLE_TICKS);
    expect(a.view().climate?.isNight).toBe(false);
    expect(a.view().climate?.sightMul).toBe(1);
  });

  it('yöllä yksiköiden näkö on 75 % sekä rakennusten valo ja käskyalue 90 %', () => {
    const a = arena('true', undefined, undefined, { main: true });
    const mini = a.put(0, 'minicommander', 20.5, 15.5);
    const scout = a.put(0, 'scout', 18.5, 15.5);
    a.run(1);

    const dayView = a.view();
    const dayCmd = dayView.commandAreas.find((c) => Math.abs(c.x - a.me.king.x) < 0.2)!;
    const dayMini = dayView.commandAreas.find((c) => Math.abs(c.x - mini.x) < 0.2)!;
    expect(dayCmd.r).toBeCloseTo(COMMAND_RADIUS, 4);
    expect(dayMini.r).toBeCloseTo(MINI_RADIUS, 4);

    // Siirrytään yöhön
    jumpTo(a, DAY_TICKS + 200);
    expect(unitSight(a.w, 'scout')).toBeCloseTo(STATS.scout.sight * 0.75, 5);
    expect(buildingLight(a.w, 'main')).toBeCloseTo(BUILDINGS.main.light * 0.90, 5);
    expect(commandRadius(a.w, 'commander')).toBeCloseTo(COMMAND_RADIUS * 0.90, 5);
    expect(commandRadius(a.w, 'minicommander')).toBeCloseTo(MINI_RADIUS * 0.90, 5);

    const nightView = a.view();
    const nightCmd = nightView.commandAreas.find((c) => Math.abs(c.x - a.me.king.x) < 0.2)!;
    const nightMini = nightView.commandAreas.find((c) => Math.abs(c.x - mini.x) < 0.2)!;
    const nightScoutLight = nightView.lights.find((l) => Math.abs(l.x - scout.x) < 0.2 && Math.abs(l.y - scout.y) < 0.2)!;
    const nightMainLight = nightView.lights.find((l) => Math.abs(l.x - 15.5) < 0.2 && Math.abs(l.y - 15.5) < 0.2)!;
    expect(nightCmd.r).toBeCloseTo(COMMAND_RADIUS * 0.90, 4);
    expect(nightMini.r).toBeCloseTo(MINI_RADIUS * 0.90, 4);
    expect(nightScoutLight.r).toBeCloseTo(STATS.scout.sight * 0.75, 4);
    expect(nightMainLight.r).toBeCloseTo(BUILDINGS.main.light * 0.90, 4);
  });

  it('Noblen vakooja on yöllä täysin näkymätön edes kuninkaan ja tornin vieressä', () => {
    const a = arena('true', undefined, undefined, { faction: 'brute', seats: [{ team: 0, base: { x: 15.5, y: 15.5 } }, { team: 1, base: { x: 80.5, y: 80.5 } }] });
    a.raise('scoutTower', 19, 15, 0);
    // Vihollisen (Noble, id 1) vakooja aivan oman kuninkaan ja tähystystornin vieressä
    const spy = a.put(1, 'spy', 18.0, 15.5);
    a.run(2);
    // Päivällä kuningas/torni paljastaa vakoojan
    expect(a.view(0).enemies.some((e) => e.id === spy.id)).toBe(true);
    expect(spy.exposedUntil).toBeGreaterThan(a.w.tick);

    // Päivältä jäänyt exposedUntil ei saa paljastaa vakoojaa yöllä
    spy.exposedUntil = DAY_TICKS + 500;
    jumpTo(a, DAY_TICKS + 10);
    expect(isNightSpy(a.w, spy)).toBe(true);
    expect(a.view(0).enemies.some((e) => e.id === spy.id)).toBe(false);
    // Omistajalle näkyy cloak-tila yöllä
    const spyOwn = a.view(1).own.find((u) => u.id === spy.id);
    expect(spyOwn?.hidden).toBe('cloak');

    // Aamun koittaessa kuningas paljastaa vakoojan taas
    spy.exposedUntil = 0;
    jumpTo(a, DAY_CYCLE_TICKS + 10);
    expect(a.view(0).enemies.some((e) => e.id === spy.id)).toBe(true);
  });
});

describe('vuodenajat, syksyn sumu ja asetukset', () => {
  it('kaudet kiertävät Kesä → Syksy → Talvi → Kevät → Kesä 9000 askeleen välein', () => {
    const a = arena();
    expect(a.view().climate?.season).toBe('summer');
    jumpTo(a, SEASON_TICKS);
    expect(a.view().climate?.season).toBe('autumn');
    jumpTo(a, SEASON_TICKS * 2);
    expect(a.view().climate?.season).toBe('winter');
    jumpTo(a, SEASON_TICKS * 3);
    expect(a.view().climate?.season).toBe('spring');
    jumpTo(a, SEASON_TICKS * 4);
    expect(a.view().climate?.season).toBe('summer');
  });

  it('syksyllä syntyy 2–3 determinististä sade-/sumujaksoa, jotka pienentävät näköä 15 % ja kertyvät yön kanssa', () => {
    const a = arena();
    jumpTo(a, SEASON_TICKS);
    expect(a.w.climate.fogSpans.length).toBeGreaterThanOrEqual(2);
    expect(a.w.climate.fogSpans.length).toBeLessThanOrEqual(3);
    const span = a.w.climate.fogSpans[0]!;
    expect(span.end - span.start).toBeGreaterThanOrEqual(60 * 20);
    expect(span.end - span.start).toBeLessThanOrEqual(120 * 20);

    // Determinismi: toinen samalla siemenellä luotu ottelu saa täsmälleen samat sumujaksot
    const b = arena();
    jumpTo(b, SEASON_TICKS);
    expect(b.w.climate.fogSpans).toEqual(a.w.climate.fogSpans);

    // Sumujakso päivällä vs. yöllä (syksy alkaa askel 9000 = yö 9000..11999, päivä 12000..14999)
    // Etsitään hetki sumussa ja tarkistetaan kertoimet
    const fogTick = SEASON_TICKS + span.start + 5;
    jumpTo(a, fogTick);
    const c = a.view().climate!;
    expect(c.weather).toBe('fog');
    const expectNight = c.isNight;
    expect(c.sightMul).toBeCloseTo((expectNight ? NIGHT_SIGHT_MUL : 1) * FOG_SIGHT_MUL, 5);
    expect(c.lightMul).toBeCloseTo((expectNight ? NIGHT_LIGHT_MUL : 1) * FOG_SIGHT_MUL, 5);
    // Sade/sumu EI vaikuta komentajan käskyalueeseen
    expect(c.commandMul).toBeCloseTo(expectNight ? NIGHT_LIGHT_MUL : 1, 5);
  });

  it('seasons ja dayNight voidaan kytkeä erikseen pois päältä', () => {
    const m1 = createMatch({
      seed: 'off1', seasons: false, dayNight: true,
      players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }],
    });
    for (let i = 0; i < 10; i++) m1.step();
    const v1 = m1.seat(0).view();
    expect(v1.climate?.seasons).toBe(false);
    expect(v1.climate?.dayNight).toBe(true);
    expect(v1.climate?.season).toBe('summer');

    const m2 = createMatch({
      seed: 'off2', seasons: true, dayNight: false,
      players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }],
    });
    for (let i = 0; i < 10; i++) m2.step();
    const v2 = m2.seat(0).view();
    expect(v2.climate?.seasons).toBe(true);
    expect(v2.climate?.dayNight).toBe(false);
    expect(v2.climate?.isNight).toBe(false);
  });
});

describe('talven jää, reitinhaku ja sulaminen', () => {
  it('talvella joki jäätyy globaalisti (pyörteet eivät jäädy) ja jää on tavallista maata', () => {
    const a = arena('true', river);
    // Lisätään pyörre joelle kohtaan (41.5, 25.5)
    a.w.whirlpools.push({ x: 41.5, y: 25.5, r: 2.2, spin: 1 });

    jumpTo(a, SEASON_TICKS * 2); // Talven alku
    const iceTile = idx(41, 10);
    const whirlTile = idx(41, 25);
    const bridgeTile = idx(41, 40);

    expect(a.w.ground[0][iceTile]).toBe(T.ICE);
    expect(a.w.ground[0][whirlTile]).toBe(T.WATER); // pyörre ei jäädy
    expect(a.w.ground[0][bridgeTile]).toBe(T.BRIDGE);
    expect(iceCostOf(a.w)).toBe(1);

    // Globaali tieto: pelaajan kartta päivittyi heti jääksi
    expect(a.view().chart.terrain[iceTile]).toBe(T.ICE);
    expect(a.view().chart.terrain[whirlTile]).toBe(T.WATER);

    // Talvella jää on tavallista maata: suora reitti jään yli voittaa läheisenkin sillan
    const winter = findPath(a.w.ground[0], { x: 39.5, y: 38.5 }, { x: 44.5, y: 38.5 }, 'walk', null, iceCostOf(a.w));
    expect(winter.some((t) => a.w.ground[0][t] === T.ICE)).toBe(true);
    expect(winter.some((t) => a.w.ground[0][t] === T.BRIDGE)).toBe(false);

    // Sulavan jään kustannus on 3× -> läheinen silta voittaa jään, mutta kaukainen silta häviää jäälle
    const nearBridge = findPath(a.w.ground[0], { x: 39.5, y: 38.5 }, { x: 44.5, y: 38.5 }, 'walk', null, ICE_PATH_COST);
    expect(nearBridge.some((t) => a.w.ground[0][t] === T.BRIDGE)).toBe(true);
    const farFromBridge = findPath(a.w.ground[0], { x: 39.5, y: 10.5 }, { x: 44.5, y: 10.5 }, 'walk', null, ICE_PATH_COST);
    expect(farFromBridge.some((t) => a.w.ground[0][t] === T.ICE)).toBe(true);
  });

  it('jää ei murru: kuinka monta maajoukkoa tahansa voi seistä samalla jääruudulla', () => {
    const a = arena('true', river);
    jumpTo(a, SEASON_TICKS * 2);

    const tile = idx(41, 60);
    const crowd = [
      ...Array.from({ length: 8 }, () => a.put(1, 'swordsman', 41.5, 60.5)),
      a.put(1, 'giant', 41.5, 60.5),
      a.put(1, 'catapult', 41.5, 60.5),
    ];
    let breaks = 0;
    a.run(20, () => { breaks += a.w.climate.iceBreaks.length; });
    expect(a.w.ground[0][tile]).toBe(T.ICE);
    expect(crowd.every((u) => !u.dead)).toBe(true);
    expect(breaks).toBe(0);
  });

  it('suuri joukko marssii talvella joen yli jäätä pitkin ilman tappioita', () => {
    const a = arena('true', river);
    jumpTo(a, SEASON_TICKS * 2);

    // Kuninkaan käskyalueella, jotta käsky menee perille heti
    const army = Array.from({ length: 16 }, (_, i) => a.put(0, 'swordsman', 21.5 + (i % 4) * 0.6, 14.5 + Math.floor(i / 4) * 0.6));
    const broke: number[] = [];
    a.command({ unitIds: army.map((u) => u.id), points: [{ x: 48.5, y: 15.5 }] });
    a.until(() => { broke.push(...a.w.climate.iceBreaks.map((b) => b.tile)); return army.every((u) => u.x > 45); }, 3000);
    expect(broke).toHaveLength(0);
    expect(army.every((u) => !u.dead)).toBe(true);
    for (let y = 0; y < 30; y++) for (let x = 40; x < 44; x++) expect(a.w.ground[0][idx(x, y)]).toBe(T.ICE);
  });

  it('M.O.L.E ei voi kaivautua jään alla eikä jään päällä', () => {
    const a = arena('true', river);
    jumpTo(a, SEASON_TICKS * 2);

    // Maan alla ei löydy reittiä jään läpi (vain silta/maa kelpaa)
    const digPath = findPath(a.w.ground[0], { x: 39.5, y: 10.5 }, { x: 44.5, y: 10.5 }, 'dig');
    expect(digPath.some((t) => a.w.ground[0][t] === T.ICE)).toBe(false);

    const mole = a.put(0, 'mole', 41.5, 10.5);
    mole.wantBurrow = true;
    a.run(5);
    expect(mole.burrowed).toBe(false);
    expect(mole.wantBurrow).toBe(false);
  });

  it('kevään alussa tulee ~20 s sulamisvaroitus ja sen lopuksi jää sulaa hukuttaen jäälle jääneet', () => {
    const a = arena('true', river);
    jumpTo(a, SEASON_TICKS * 2); // Talvi
    const tile = idx(41, 15);
    expect(a.w.ground[0][tile]).toBe(T.ICE);

    const doomed = a.put(0, 'swordsman', 41.5, 15.5);

    // Kevään alku -> sulamisvaroitus päällä, jää vielä olemassa
    jumpTo(a, SEASON_TICKS * 3);
    expect(a.view().climate?.season).toBe('spring');
    expect(a.view().climate?.thawWarning).toBe(true);
    expect(a.view().climate?.thawLeft).toBe(THAW_WARNING_TICKS);
    expect(a.w.ground[0][tile]).toBe(T.ICE);
    expect(doomed.dead).toBe(false);
    expect(iceCostOf(a.w)).toBe(ICE_PATH_COST); // sulavaa jäätä kierretään

    // 20 s myöhemmin jää sulaa globaalisti ja jäälle jäänyt hukkuu
    a.run(THAW_WARNING_TICKS);
    expect(a.view().climate?.thawWarning).toBe(false);
    expect(a.w.ground[0][tile]).toBe(T.WATER);
    expect(a.view().chart.terrain[tile]).toBe(T.WATER);
    expect(doomed.dead).toBe(true);
  });
});

describe('talven lumijäljet, näkymättömien harvat jäljet ja kevään mutapaakut', () => {
  it('maajoukot jättävät lumijälkiä, näkymättömät jättävät 2 jälkeä / 4 s, ja jäljet näkyvät vain valossa sekä sulavat keväällä', () => {
    const a = arena('true', undefined, undefined, { main: false });
    jumpTo(a, SEASON_TICKS * 2 + 10); // Talvi

    // Tavallinen sotilas liikkuu kuninkaan valossa
    const walker = a.put(0, 'swordsman', 18.5, 15.5);
    a.command({ unitIds: [walker.id], kind: 'move', points: [{ x: 22.5, y: 15.5 }], strength: 3 });
    a.run(45);
    expect(a.view().snowMarks!.length).toBeGreaterThan(0);

    // Näkymätön vihollisyksikkö (cloak) liikkuu kaukana pimeässä -> ei näy valossa, mutta jättää täsmälleen 2 jälkeä per 80 askelta
    a.w.climate.snowMarks = [];
    a.w.climate.trackers.clear();
    const sneaky = a.put(1, 'swordsman', 60.5, 60.5);
    sneaky.cloakUntil = a.w.tick + 500;
    // Liikutetaan käsin 100 askelta (pitää syntyä 2 jälkeä heti alussa + 2 jälkeä 80 askeleen päästä = 4 jälkeä)
    for (let i = 0; i < HIDDEN_TRACK_INTERVAL + 10; i++) {
      sneaky.active = {
        seq: 99, kind: 'move', points: [{ x: 75.5, y: 60.5 }], leg: 0, strength: 3,
        center: { x: 75.5, y: 60.5 }, dest: { x: 75.5, y: 60.5 }, home: false, from: { x: 60.5, y: 60.5 },
        onsite: false, arrivedAt: 0, targetId: 0,
      };
      a.run(1);
    }
    const sneakyMarks = a.w.climate.snowMarks.filter((m) => m.x > 58);
    expect(sneakyMarks.length).toBe(4);
    // Pimeässä olevat jäljet eivät näy pelaajalle 0
    expect(a.view(0).snowMarks!.some((m) => m.x > 58)).toBe(false);

    // Kun kuningas kävelee paikalle, vihollisen lumijäljet tulevat näkyviin elävässä valossa
    a.me.king.x = a.me.king.px = sneakyMarks[0]!.x;
    a.me.king.y = a.me.king.py = sneakyMarks[0]!.y;
    a.run(1);
    expect(a.view(0).snowMarks!.some((m) => m.x > 58)).toBe(true);

    // Jäljet vanhenevat 2,5 min (3000 askeleen) jälkeen
    const oldTick = sneakyMarks[0]!.tick;
    a.w.tick = oldTick + SNOW_MARK_TICKS + 1;
    a.run(1);
    expect(a.w.climate.snowMarks.some((m) => m.tick === oldTick)).toBe(false);

    // Keväällä kaikki lumijäljet sulavat pois
    a.w.climate.snowMarks.push({ id: 99999, x: 18, y: 15, angle: 0, kind: 'foot', tick: a.w.tick });
    jumpTo(a, SEASON_TICKS * 3);
    expect(a.w.climate.snowMarks).toHaveLength(0);
  });

  it('kevään muta-alueet ovat laajoja, satunnaisen muotoisia, hidastavat maajoukkoja 35 % ja kuivuvat kesällä', () => {
    const a = arena('true', river);
    jumpTo(a, SEASON_TICKS * 3); // Kevät
    expect(a.w.climate.mudActive).toBe(true);
    const mudTile = a.w.climate.mudMask.findIndex((v) => v !== 0);
    expect(mudTile).toBeGreaterThanOrEqual(0);
    const N = a.w.mapSize;
    const mx = (mudTile % N) + 0.5, my = Math.floor(mudTile / N) + 0.5;

    const foot = a.put(0, 'swordsman', mx, my);
    const wagon = a.put(0, 'flyingWagon', mx, my);
    expect(inMud(a.w, foot)).toBe(true);
    expect(inMud(a.w, wagon)).toBe(false);
    expect(effectiveSpeed(a.w, foot)).toBeCloseTo(STATS.swordsman.speed * MUD_SPEED_MUL, 6);
    expect(effectiveSpeed(a.w, wagon)).toBeCloseTo(STATS.flyingWagon.speed, 6);

    // Kaikki mutaruudut ovat ruoholla eivätkä päällekkäin tukikohtien tai rakennusten kanssa
    let mudCount = 0;
    for (let i = 0; i < a.w.climate.mudMask.length; i++) {
      if (a.w.climate.mudMask[i] === 0) continue;
      mudCount++;
      expect(a.w.ground[0]![i]).toBe(T.GRASS);
      expect(a.w.occupied[i]).toBe(0);
    }
    expect(mudCount).toBeGreaterThan(200);

    // Kesällä muta-alueet kuivuvat pois
    jumpTo(a, SEASON_TICKS * 4);
    expect(a.w.climate.mudActive).toBe(false);
    expect(a.w.climate.mudMask.some((v) => v !== 0)).toBe(false);
    expect(a.view().mudMask).toBeUndefined();
    expect(inMud(a.w, foot)).toBe(false);
    expect(effectiveSpeed(a.w, foot)).toBeCloseTo(STATS.swordsman.speed, 6);
  });

  it('oikealla 96×96-kartalla kevään muta muodostaa 5–9 isoa orgaanista aluetta (~15–20 % ruohosta)', () => {
    const m = createMatch({
      seed: 'muta-alueet-96',
      players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }],
      startSeason: 'spring',
    });
    const v = m.seat(0).view();
    expect(v.mudMask).toBeInstanceOf(Uint8Array);
    const mask = v.mudMask!;
    const N = v.mapSize ?? 96;
    // Lasketaan yhtenäiset muta-alueet (4-naapurusto) ja niiden koko/leveys
    const seen = new Uint8Array(N * N);
    const areas: { tiles: number; w: number; h: number }[] = [];
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] === 0 || seen[i] !== 0) continue;
      const q = [i];
      seen[i] = 1;
      let minX = N, maxX = -1, minY = N, maxY = -1;
      for (let h = 0; h < q.length; h++) {
        const cur = q[h]!;
        const x = cur % N, y = (cur - x) / N;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
          const ni = ny * N + nx;
          if (mask[ni] !== 0 && seen[ni] === 0) { seen[ni] = 1; q.push(ni); }
        }
      }
      areas.push({ tiles: q.length, w: maxX - minX + 1, h: maxY - minY + 1 });
    }
    expect(areas.length).toBeGreaterThanOrEqual(4);
    expect(areas.length).toBeLessThanOrEqual(9);
    const totalMud = areas.reduce((s, a) => s + a.tiles, 0);
    expect(totalMud).toBeGreaterThan(300);
    // Suurimmat alueet ovat selvästi isoja (leveys tai korkeus >= 10 ruutua)
    expect(Math.max(...areas.map((a) => Math.max(a.w, a.h)))).toBeGreaterThanOrEqual(10);

    // Eri siemen tuottaa erilaiset muta-alueet
    const m2 = createMatch({
      seed: 'muta-alueet-toinen',
      players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }],
      startSeason: 'spring',
    });
    expect(same(mask, m2.seat(0).view().mudMask)).toBe(false);
  });
});

describe('ääniseuraaja, verkkoprotokolla ja koodekki', () => {
  it('WorldAudioTracker soittaa dusk, dawn, iceThaw, iceBreak ja underAttack (jäähdytyksellä)', () => {
    const a = arena('true', river);
    const sink = new SpySink();
    const tracker = new WorldAudioTracker(sink);

    tracker.update(a.view(), CAM); // alustus äänettömästi
    expect(sink.names()).toHaveLength(0);

    // Yö laskeutuu -> dusk
    jumpTo(a, DAY_TICKS);
    tracker.update(a.view(), CAM);
    expect(sink.names()).toContain('dusk');

    // Aamu koittaa -> dawn
    sink.clear();
    jumpTo(a, DAY_CYCLE_TICKS);
    tracker.update(a.view(), CAM);
    expect(sink.names()).toContain('dawn');

    // Talvi: jää ei murru, vaikka samalla ruudulla on monta joukkoa
    sink.clear();
    jumpTo(a, SEASON_TICKS * 2);
    tracker.update(a.view(), CAM);
    sink.clear();
    a.me.king.x = a.me.king.px = 38.5;
    a.me.king.y = a.me.king.py = 15.5;
    a.me.king.rooted = true; // kuningas pysyy rannalla ja pitää paikan valossa
    a.put(0, 'swordsman', 41.5, 15.5);
    a.put(0, 'swordsman', 41.5, 15.5);
    a.run(1);
    tracker.update(a.view(), { ...CAM, x: 40, y: 15 });
    expect(sink.names()).not.toContain('iceBreak');

    // Kevään sulamisvaroitus -> iceThaw
    sink.clear();
    jumpTo(a, SEASON_TICKS * 3);
    tracker.update(a.view(), CAM);
    expect(sink.names()).toContain('iceThaw');

    // Jää sulaa valossa ja hukuttaa jäälle jääneet -> iceBreak
    sink.clear();
    a.run(THAW_WARNING_TICKS);
    tracker.update(a.view(), { ...CAM, x: 40, y: 15 });
    expect(sink.names()).toContain('iceBreak');

    // Vihollinen hyökkää oman joukon kimppuun -> underAttack kerran, ei spämmää jäähdytyksen aikana
    sink.clear();
    const hero = a.put(0, 'swordsman', 39.5, 15.5);
    a.run(1);
    tracker.update(a.view(), { ...CAM, x: 39.5, y: 15.5 });
    sink.clear();
    hero.hp -= 15;
    a.run(1);
    tracker.update(a.view(), { ...CAM, x: 39.5, y: 15.5 });
    expect(sink.names()).toContain('underAttack');

    sink.clear();
    hero.hp -= 15;
    a.run(1);
    tracker.update(a.view(), { ...CAM, x: 39.5, y: 15.5 });
    expect(sink.names()).not.toContain('underAttack'); // 11 s jäähdytys estää toiston
  });

  it('ViewEncoder/ViewDecoder pakkaa ja purkaa ilmasto-, lumijälki-, muta- ja jäämurtumakentät täsmälleen', () => {
    const a = arena('true', river);
    const enc = new ViewEncoder(), dec = new ViewDecoder();

    const check = (v: GameView): void => {
      const round = dec.decode(enc.encode(v));
      expect(same(round, v)).toBe(true);
    };

    check(a.view());
    jumpTo(a, SEASON_TICKS * 2 + 10);
    const u = a.put(0, 'cavalry', 18.5, 15.5);
    a.command({ unitIds: [u.id], kind: 'move', points: [{ x: 24.5, y: 15.5 }], strength: 3 });
    for (let i = 0; i < 20; i++) { a.run(1); check(a.view()); }
    jumpTo(a, SEASON_TICKS * 3);
    check(a.view());
    expect(a.view().mudMask?.some((v) => v !== 0)).toBe(true);
  });

  it('protokolla ja Hub välittävät kaikki ilmastoasetukset (seasons, dayNight, startSeason, startNight, climatePace)', () => {
    expect(parseClientMessage('{"t":"seasons","seasons":false}')).toEqual({ t: 'seasons', seasons: false });
    expect(parseClientMessage('{"t":"dayNight","dayNight":false}')).toEqual({ t: 'dayNight', dayNight: false });
    expect(parseClientMessage('{"t":"startSeason","startSeason":"winter"}')).toEqual({ t: 'startSeason', startSeason: 'winter' });
    expect(parseClientMessage('{"t":"startNight","startNight":true}')).toEqual({ t: 'startNight', startNight: true });
    expect(parseClientMessage('{"t":"climatePace","climatePace":"short"}')).toEqual({ t: 'climatePace', climatePace: 'short' });
    expect(parseClientMessage('{"t":"seasons","seasons":"yes"}')).toBeNull();
    expect(parseClientMessage('{"t":"startSeason","startSeason":"monsoon"}')).toBeNull();
    expect(parseClientMessage('{"t":"climatePace","climatePace":"turbo"}')).toBeNull();

    const seenSetups: { seasons?: boolean; dayNight?: boolean; startSeason?: string; startNight?: boolean; climatePace?: string }[] = [];
    const hub = new Hub({
      createMatch: (setup) => {
        seenSetups.push({
          seasons: setup.seasons, dayNight: setup.dayNight,
          startSeason: setup.startSeason, startNight: setup.startNight, climatePace: setup.climatePace,
        });
        return createMatch(setup);
      },
    });
    const inbox: string[][] = [[], []];
    const mkConn = (i: number): Conn => ({
      send: (d) => { if (typeof d === 'string') inbox[i]!.push(d); },
      close: () => {},
      buffered: 0,
    });
    const c0 = hub.connect(mkConn(0));
    c0.message(JSON.stringify({ t: 'create', name: 'Host', faction: 'brute', seasons: false, dayNight: true, startSeason: 'winter', startNight: true, climatePace: 'short' }));
    const roomMsg = inbox[0]!.map((s) => JSON.parse(s)).find((m) => m.t === 'room');
    expect(roomMsg.room.seasons).toBe(false);
    expect(roomMsg.room.dayNight).toBe(true);
    expect(roomMsg.room.startSeason).toBe('winter');
    expect(roomMsg.room.startNight).toBe(true);
    expect(roomMsg.room.climatePace).toBe('short');

    c0.message(JSON.stringify({ t: 'dayNight', dayNight: false }));
    c0.message(JSON.stringify({ t: 'startSeason', startSeason: 'autumn' }));
    c0.message(JSON.stringify({ t: 'climatePace', climatePace: 'long' }));
    const c1 = hub.connect(mkConn(1));
    c1.message(JSON.stringify({ t: 'join', code: roomMsg.room.code, name: 'Guest', faction: 'noble' }));
    c1.message(JSON.stringify({ t: 'ready', ready: true }));
    c0.message(JSON.stringify({ t: 'begin' })); // luoja aloittaa, kun vieras on valmis

    expect(seenSetups).toEqual([{ seasons: false, dayNight: false, startSeason: 'autumn', startNight: true, climatePace: 'long' }]);
    hub.dispose();
  });

  it('aloitusvuodenaika, aloitusaika ja syklin kesto toimivat heti ottelun alusta', () => {
    // Talvesta ja yöstä aloitus: joki on jäässä ja yö päällä heti askel 0:ssa
    const winterNight = createMatch({
      seed: 'talvi-yo',
      players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }],
      seasons: true,
      dayNight: true,
      startSeason: 'winter',
      startNight: true,
      climatePace: 'short',
    });
    const v0 = winterNight.seat(0).view();
    expect(v0.climate?.season).toBe('winter');
    expect(v0.climate?.weather).toBe('snow');
    expect(v0.climate?.isNight).toBe(true);
    expect(v0.climate?.nightFactor).toBe(1);
    expect(v0.climate?.seasonLeft).toBe(SEASON_TICKS / 2);
    expect(v0.climate?.dayCycleTicks).toBe(DAY_CYCLE_TICKS / 2);

    // Pysyvä talvi ja pysyvä yö (kierrot pois päältä)
    const fixed = createMatch({
      seed: 'pysyva-talvi',
      players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }],
      seasons: false,
      dayNight: false,
      startSeason: 'winter',
      startNight: true,
    });
    for (let i = 0; i < 40; i++) fixed.step();
    const vf = fixed.seat(0).view();
    expect(vf.climate?.season).toBe('winter');
    expect(vf.climate?.isNight).toBe(true);
    expect(vf.climate?.nightFactor).toBe(1);

    // Keväästä aloitus: muta-alueet ovat heti kartalla
    const springStart = createMatch({
      seed: 'kevat-alku',
      players: [{ faction: 'brute', team: 0, control: 'seat' }, { faction: 'noble', team: 1, control: 'seat' }],
      startSeason: 'spring',
    });
    expect(springStart.seat(0).view().climate?.season).toBe('spring');
    expect(springStart.seat(0).view().mudMask?.some((v) => v !== 0)).toBe(true);
  });

  it('alkuvalikon taustapelin kausipussi kierrättää kaikki 4 vuodenaikaa ilman peräkkäisiä toistoja', () => {
    let s = 1337;
    const rng = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    const next = createSeasonBag(rng);
    const seen: string[] = [];
    for (let i = 0; i < 16; i++) seen.push(next());
    for (let b = 0; b < 4; b++) {
      expect(new Set(seen.slice(b * 4, (b + 1) * 4))).toEqual(new Set(['summer', 'autumn', 'winter', 'spring']));
    }
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]).not.toBe(seen[i - 1]);
    }
  });
});
