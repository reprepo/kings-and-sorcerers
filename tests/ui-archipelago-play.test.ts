// Saariston selaintestauksessa löytyneet käyttöliittymän virheet: jokaiselle oma regressiotesti.
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LANG, formatLogMsg, setLang } from '../src/i18n';
import { seasonTooltip } from '../src/ui/climate-hud';
import type { ClimateView } from '../src/sim/types';

afterEach(() => setLang(DEFAULT_LANG));

describe('Saariston talvi ei puhu joesta', () => {
  const winter = { season: 'winter', seasons: true, seasonLeft: 600, weather: 'clear', dayNight: false, isNight: false, thawWarning: false, thawLeft: 0 } as unknown as ClimateView;

  it('lokin talviviestit kertovat jääreunuksesta ja merestä', () => {
    for (const lang of ['fi', 'en'] as const) {
      for (const m of [{ k: 'seasonWinter' }, { k: 'iceThawed' }, { k: 'unitDrowned', kind: 'swordsman' }] as const) {
        const sea = formatLogMsg(m, lang, true);
        expect(sea).not.toMatch(/river|joki|joen|jokeen/i);
        expect(formatLogMsg(m, lang)).toMatch(/river|joki|joen|jokeen/i); // Classic ennallaan
      }
    }
    expect(formatLogMsg({ k: 'seasonWinter' }, 'fi', true)).toContain('Saarten');
    expect(formatLogMsg({ k: 'unitDrowned', kind: 'archer' }, 'en', true)).toContain('sea');
  });

  it('vuodenajan selite kertoo jääreunuksesta ja laivojen hitaudesta', () => {
    for (const lang of ['fi', 'en'] as const) {
      setLang(lang);
      expect(seasonTooltip(winter, true)).not.toMatch(/river|joki/i);
      expect(seasonTooltip(winter)).toMatch(/river|joki/i);
    }
    setLang('en');
    expect(seasonTooltip(winter, true)).toContain('half speed');
  });
});
