// Verkko-ottelun kyltti: taukoa jatketaan yläpalkin napista, joten kyltissä ei ole toista samanlaista nappia.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LANG, setLang } from '../src/i18n';
import { NetSign } from '../src/ui/net-hud';
import type { Notice } from '../src/ui/online';

/** Pieni DOM-korvike: vain se, mitä kyltti tarvitsee. */
class FakeEl {
  children: (FakeEl | string)[] = [];
  hidden = false;
  setAttribute(k: string): void { if (k === 'hidden') this.hidden = true; }
  getAttribute(): null { return null; }
  addEventListener(): void { /* klikkauksia ei testata */ }
  append(...c: (FakeEl | string)[]): void { this.children.push(...c); }
  get textContent(): string { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v: string) { this.children = [v]; }
}
beforeAll(() => { setLang('fi'); vi.stubGlobal('document', { createElement: () => new FakeEl(), documentElement: {} }); });
afterAll(() => { setLang(DEFAULT_LANG); vi.unstubAllGlobals(); });

/** Kyltin näkyvät napit. */
const buttons = (n: Notice, spectating: boolean): string[] => {
  const sign = new NetSign({ resume: () => {}, leave: () => {} });
  sign.update(n, spectating);
  return (sign.el as unknown as FakeEl).children.slice(1).filter((c): c is FakeEl => typeof c !== 'string' && !c.hidden).map((c) => c.textContent);
};
const paused: Notice = { title: 'Tauko', text: '', button: 'resume', enabled: true };

describe('verkko-ottelun kyltti', () => {
  it('pelaajalla ei ole kyltissä Jatka-nappia, koska se on yläpalkissa', () => { expect(buttons(paused, false)).toEqual([]); });
  it('katsojalla ei ole yläpalkin nappia, joten hän jatkaa peliä kyltistä', () => {
    expect(buttons(paused, true)).toEqual(['Jatka peliä']);
    expect(buttons({ ...paused, enabled: false }, true)).toEqual([]);
  });
  it('yhteyden katkettua pelistä voi poistua kyltistä', () => { expect(buttons({ ...paused, button: 'leave' }, false)).toEqual(['Poistu pelistä']); });
});
