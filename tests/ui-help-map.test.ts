// Ohjetekstit karttatyypin mukaan: Mantereella ei puhuta laivoista, ja pitkät suomenkieliset nimet rivittyvät napeissa.
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { helpKeyPages, helpKeys, helpMapChoice, helpSteps, rememberHelpMap } from '../src/ui/menus';
import { TRAINING } from '../src/sim/data';
import type { TrainableKind } from '../src/sim/types';
import { isChief } from '../src/sim/units';
import { SPELL_HELP, spellFail } from '../src/ui/magic';
import { BUILDING_HELP, FACTION_HELP, setHelpMap, UNIT_HELP } from '../src/ui/names';
import { cannotHitReason } from '../src/ui/sea';
import { breakable } from '../src/ui/shop';

afterEach(() => { setLang(DEFAULT_LANG); setHelpMap('classic'); });

describe('ohjeet karttatyypin mukaan', () => {
  for (const lang of ['en', 'fi'] as const) {
    it(`linnoituksen ohje mainitsee telakan vain Saaristossa (${lang})`, () => {
      setLang(lang);
      setHelpMap('classic');
      expect(BUILDING_HELP.fortress).not.toMatch(lang === 'fi' ? /telak/ : /shipyard/);
      setHelpMap('archipelago');
      expect(BUILDING_HELP.fortress).toMatch(lang === 'fi' ? /telak/ : /shipyard/);
    });

    it(`pelin ohjeessa meriosiot vain Saaristossa (${lang})`, () => {
      setLang(lang);
      const sea = lang === 'fi' ? ['Merille', 'Merisota'] : ['Go to sea', 'Naval war'];
      const titles = (m?: 'classic' | 'archipelago'): string[] => helpSteps(m).map(([t]) => t);
      for (const t of sea) {
        expect(titles('classic')).not.toContain(t);
        expect(titles('archipelago')).toContain(t);
      }
      expect(titles('classic')).toContain(lang === 'fi' ? 'Lennä' : 'Take to the air');
      for (const [, how] of helpSteps('classic')) expect(how).not.toMatch(lang === 'fi' ? /laiva|saari|telak/i : /\bship|island/i);
      // Saaret-osio on vain Saaristossa.
      expect(titles('archipelago')).toContain(lang === 'fi' ? 'Saaret' : 'Islands');
      expect(titles('classic')).not.toContain(lang === 'fi' ? 'Saaret' : 'Islands');
      // Saariston ohjeessa on myös ilmasota, ja oletus on Manner.
      expect(titles('archipelago')).toContain(lang === 'fi' ? 'Lennä' : 'Take to the air');
      expect(titles()).toEqual(titles('classic'));
    });

    it(`pikanäppäinten sivuilla on jokainen rivi täsmälleen kerran (${lang})`, () => {
      setLang(lang);
      for (const map of ['classic', 'archipelago'] as const) {
        const pages = helpKeyPages(map);
        expect(pages.flatMap((p) => p.rows)).toEqual(helpKeys(map));
        expect(helpKeyPages(map, true).map((p) => p.rows.length)).toEqual(pages.map((p) => p.rows.length)); // verkko-ottelussa vain osa teksteistä on omia
        for (const p of pages) expect(p.rows.length, p.name).toBeGreaterThan(3);
      }
    });

    it(`telakan ohje on lyhyt (${lang})`, () => {
      setLang(lang);
      expect(BUILDING_HELP.shipyard).toBe(lang === 'fi' ? 'Rakentaa laivoja.' : 'Builds ships.');
    });

    it(`jokaisella koulutettavalla joukolla on lyhyt kuvaus (${lang})`, () => {
      setLang(lang);
      for (const k of Object.keys(TRAINING) as TrainableKind[]) {
        expect(UNIT_HELP[k], k).toMatch(/\.$/);
        expect(UNIT_HELP[k].length, k).toBeLessThanOrEqual(70);
      }
    });

    it(`ohjeen kohdat ovat lyhyitä: enintään kaksi virkettä (${lang})`, () => {
      setLang(lang);
      for (const map of ['classic', 'archipelago'] as const) {
        for (const [what, how] of helpSteps(map)) {
          expect(how.match(/[.!?](?=\s|$)/g)!.length, what).toBeLessThanOrEqual(2);
          expect(how.length, what).toBeLessThanOrEqual(190);
        }
      }
    });

    it(`pikanäppäimissä laivat vain Saaristossa (${lang})`, () => {
      setLang(lang);
      const ship = lang === 'fi' ? /laiv|telak/i : /\bship|shipyard/i;
      for (const [, what] of helpKeys('classic')) expect(what).not.toMatch(ship);
      expect(helpKeys('archipelago').some(([, what]) => ship.test(what))).toBe(true);
      // Kuljetuksen purku (T) on kummassakin, mutta omalla tekstillään.
      expect(helpKeys('classic').filter(([k]) => k === 'T')).toHaveLength(1);
      expect(helpKeys('archipelago').filter(([k]) => k === 'T')).toHaveLength(1);
      expect(helpKeys('classic').length).toBeLessThan(helpKeys('archipelago').length);
    });
  }
});

describe('alkuvalikon ohjeen karttatyyppi', () => {
  it('oletus on ottelun asetusten karttatyyppi, ja oma valinta muistetaan istunnon ajan', () => {
    rememberHelpMap(null);
    expect(helpMapChoice('classic')).toBe('classic');
    expect(helpMapChoice('archipelago')).toBe('archipelago');
    rememberHelpMap('archipelago');
    expect(helpMapChoice('classic')).toBe('archipelago');
    rememberHelpMap('classic');
    expect(helpMapChoice('archipelago')).toBe('classic');
    rememberHelpMap(null);
  });
});

describe('pitkät nimet napeissa', () => {
  it('suomen yhdyssanat saavat tavutuskohdan, englanti ei muutu', () => {
    expect(breakable('Ilmatorjuntalaiva')).toBe('Ilma\u00adtorjunta\u00adlaiva');
    expect(breakable('Kuljetuslaiva')).toBe('Kuljetus\u00adlaiva');
    expect(breakable('Ilmakuljetus')).toBe('Ilma\u00adkuljetus');
    expect(breakable('Griippiratsastaja')).toBe('Griippi\u00adratsastaja');
    expect(breakable('Ilotulitustorni')).toBe('Ilotulitus\u00adtorni');
    expect(breakable('Sukellustekniikka')).toBe('Sukellus\u00adtekniikka');
    expect(breakable('Tiedustelukone')).toBe('Tiedustelu\u00adkone');
    expect(breakable('Laiva')).toBe('Laiva');
    expect(breakable('Anti-air ship')).toBe('Anti-air ship');
    expect(breakable('Transport ship')).toBe('Transport ship');
  });
});

describe('tekstit vastaavat simulaatiota', () => {
  for (const lang of ['en', 'fi'] as const) {
    it(`laivoja koskevat lisäykset näkyvät vain Saaristossa (${lang})`, () => {
      setLang(lang);
      const ship = lang === 'fi' ? /laiv|sukellusvene/ : /ship|submarine/;
      setHelpMap('classic');
      expect(SPELL_HELP.fireball).not.toMatch(ship);
      for (const f of ['brute', 'noble'] as const) expect(FACTION_HELP[f]).not.toMatch(ship);
      expect(cannotHitReason(['swordsman'], { unit: 'fighter' })).not.toMatch(ship);
      setHelpMap('archipelago');
      expect(SPELL_HELP.fireball).toMatch(ship);
      expect(cannotHitReason(['swordsman'], { unit: 'fighter' })).toMatch(ship);
    });
    it(`jousitornin ohje kertoo molemmat päivitykset (${lang})`, () => {
      setLang(lang);
      expect(BUILDING_HELP.archerTower).toMatch(lang === 'fi' ? /tykki- tai ilotulitustorniksi/ : /cannon tower or rocket tower/);
    });
  }
  it('lippulaivaa ei tarjota hallintaan, kuten simulaatio (isChief)', () => {
    expect(isChief('flagship')).toBe(true);
    expect(spellFail('mindControl', { id: 1, kind: 'flagship', at: { x: 0, y: 0 }, side: 'foe' })).not.toBeNull();
    expect(spellFail('mindControl', { id: 1, kind: 'fighterShip', at: { x: 0, y: 0 }, side: 'foe' })).toBeNull();
  });
});
