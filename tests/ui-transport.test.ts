// Kuljetusten käyttöliittymä: kyytiin nousu klikkaamalla, purkukäsky, kuorman teksti ja kyydissä olevien valinta.
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import type { OwnView, UnitKind } from '../src/sim/types';
import { CARRIER_KEYS, COMBAT_KEYS, GLOBAL_KEYS, SPELL_KEYS, STANCE_KEYS, STRENGTH_KEYS, UNIT_KEYS } from '../src/ui/hotkeys';
import { boardingRoom, boardsOnClick, isCommandable, loadOf, recipients, selectableIds } from '../src/ui/logic';
import { BUILDING_HELP, UNIT_HELP } from '../src/ui/names';
import { cargoText } from '../src/ui/panel-text';
import { buildSpecs, stepLabel, type Step } from '../src/ui/queue';

afterEach(() => setLang(DEFAULT_LANG));

let id = 0;
const unit = (kind: UnitKind, o: Partial<OwnView> = {}): OwnView => ({
  id: ++id, kind, x: 10, y: 10, px: 10, py: 10, hp: 50, maxHp: 100, state: 'idle', stance: 'whenAttacked', hold: false, fight: false, returnHome: false, repeat: false,
  job: null, carrying: null, followId: null, queue: [], live: true, seenAt: 0, missing: false, awaiting: false, burrowed: false, mana: null, hidden: null, looks: null, thrall: null, ...o,
});
const p = { x: 5.5, y: 6.5 };

describe('kyytiin nousu', () => {
  const sword = unit('swordsman'), giant = unit('giant'), fighter = unit('fighter'), mess = unit('messenger');
  const plane = unit('airTransport'), other = unit('airTransport');

  it('tavallinen klikkaus omaan kuljetukseen on kyytiin nousu, kun valituissa on nousijoita', () => {
    expect(boardsOnClick([sword], plane)).toBe(true);
    expect(boardsOnClick([sword, fighter], plane)).toBe(true);
    // Pelkät lentävät, lähetit tai kuljetus itse eivät nouse: klikkaus on silloin seuraaminen.
    expect(boardsOnClick([fighter, mess], plane)).toBe(false);
    expect(boardsOnClick([plane], plane)).toBe(false);
    expect(boardsOnClick([other], plane)).toBe(false);
    // Muu kuin kuljetus, liittolaisen kuljetus tai hallittu kuljetus ei kelpaa.
    expect(boardsOnClick([sword], fighter)).toBe(false);
    expect(boardsOnClick([sword], { ...plane, ally: true })).toBe(false);
    expect(boardsOnClick([sword], { ...plane, thrall: { owner: 1, until: 99 } as unknown as OwnView['thrall'] })).toBe(false);
  });

  it('nousukäskyn saavat vain nousijat, ei kohde itse, ja purkukäskyn vain kuljetukset', () => {
    const steps: Step[] = [{ intent: { type: 'board', targetId: plane.id, targetKind: 'airTransport', at: p }, strength: 1, othersMove: false }];
    expect(buildSpecs([sword, giant, fighter, plane, mess], steps, false))
      .toEqual([{ unitIds: [sword.id, giant.id], kind: 'board', points: [], strength: 1, targetId: plane.id }]);
    expect(recipients([sword, plane, other], 'unload').map((u) => u.id)).toEqual([plane.id, other.id]);
    const unload: Step[] = [{ intent: { type: 'unload', at: p }, strength: 1, othersMove: true }];
    const specs = buildSpecs([sword, plane], unload, false);
    expect(specs).toContainEqual({ unitIds: [plane.id], kind: 'unload', points: [p], strength: 1 });
    // Saattajat (muut valitut) liikkuvat purkupaikalle.
    expect(specs.some((s) => s.kind === 'move' && s.unitIds.includes(sword.id))).toBe(true);
  });

  it('vapaat paikat: jätti vie kaksi paikkaa', () => {
    const riders = Array.from({ length: 7 }, () => unit('swordsman'));
    const full = unit('airTransport', { cargo: riders.map((u) => u.id) });
    const own = [...riders, full];
    expect(loadOf(full, own)).toEqual({ used: 7, slots: 10, kinds: [{ kind: 'swordsman', count: 7 }] });
    expect(boardingRoom([giant, sword], full, own)).toEqual({ need: 3, free: 3 });
    expect(boardingRoom([giant, giant, sword], full, own).need).toBeGreaterThan(3);
  });
});

describe('kyydissä olevat', () => {
  it('eivät ole valittavissa eivätkä ota käskyjä; ryhmästä valitaan niiden kuljetus', () => {
    const plane = unit('airTransport');
    const a = unit('archer', { aboard: plane.id }), b = unit('archer', { aboard: plane.id }), c = unit('spearman');
    expect(isCommandable(a)).toBe(false);
    expect(isCommandable(c)).toBe(true);
    expect(selectableIds([plane, a, b, c], [a.id, c.id, b.id])).toEqual([plane.id, c.id]);
    // Kuljetus ei näy (esim. kaukana tai tieto vanha): kyydissä olevaa ei valita.
    expect(selectableIds([a, c], [a.id, c.id])).toEqual([c.id]);
  });
});

describe('tekstit', () => {
  it('kuorma suomeksi ja englanniksi', () => {
    setLang('fi');
    const load = { used: 7, slots: 10, kinds: [{ kind: 'swordsman' as const, count: 5 }, { kind: 'giant' as const, count: 1 }] };
    expect(cargoText([load])).toBe('Kyydissä 7/10: 5 miekkamiestä, 1 jätti');
    expect(cargoText([{ used: 0, slots: 10, kinds: [] }])).toBe('Kyydissä 0/10, tyhjä');
    expect(cargoText([load, { used: 0, slots: 10, kinds: [] }])).toMatch(/^Kyydissä 7\/20 \(2 kuljetusta\): /);
    setLang('en');
    expect(cargoText([load])).toBe('Aboard 7/10: 5 swordsmen, 1 giant');
  });

  it('käskyjonon nimet', () => {
    setLang('fi');
    expect(stepLabel({ type: 'board', targetId: 1, targetKind: 'airTransport', at: p })).toMatch(/^Nouse kyytiin/);
    expect(stepLabel({ type: 'unload', at: p })).toBe('Pura kuljetus');
    setLang('en');
    expect(stepLabel({ type: 'unload', at: p })).toBe('Unload');
  });

  it('ohjeet kertovat, mihin ilmajoukot ja ilotulitustorni osuvat', () => {
    for (const lang of ['fi', 'en'] as const) {
      setLang(lang);
      for (const k of ['fighter', 'bomber', 'airTransport', 'flyingWagon'] as const) expect(UNIT_HELP[k].length).toBeGreaterThan(20);
      expect(BUILDING_HELP.rocketTower).toMatch(lang === 'fi' ? /vain lentäviin/ : /only flying/);
      expect(BUILDING_HELP.airComplex).toMatch(lang === 'fi' ? /sahan ja sepän/ : /lumber mill and blacksmith/);
    }
  });
});

describe('purkunäppäin', () => {
  it('ei törmää taistelu- ja sekatilan näppäimiin', () => {
    const keys = [
      GLOBAL_KEYS.pause, ...Object.values(UNIT_KEYS), ...Object.values(COMBAT_KEYS), ...Object.values(STANCE_KEYS),
      ...Object.values(STRENGTH_KEYS), ...Object.values(SPELL_KEYS),
    ];
    expect(keys).not.toContain(CARRIER_KEYS.unload);
  });
});
