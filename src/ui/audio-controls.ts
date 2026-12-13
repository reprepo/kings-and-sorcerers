// Äänenvoimakkuuden ja mykistyksen säätimet alkuvalikkoon, taukovalikkoon ja yläpalkkiin.
import type { AudioSettings } from '../audio/engine';
import { h, setAttr, setText, show } from './dom';
import { icon } from './icons';

const pct = (v: number): string => `${Math.round(Math.max(0, Math.min(1, v)) * 100)} %`;

/** Musiikin ja ääniefektien liukusäätimet sekä mykistysnappi. */
export class AudioControls {
  readonly el: HTMLElement;
  private musicInput: HTMLInputElement;
  private musicOut = h('span', { class: 'prosentti' });
  private sfxInput: HTMLInputElement;
  private sfxOut = h('span', { class: 'prosentti' });
  private muteBtn: HTMLButtonElement;
  private muteIcon = h('span', { class: 'kuvakepaikka' });
  private muteLabel = h('span');
  private current: AudioSettings;

  constructor(initial: AudioSettings, private onchange: (patch: Partial<AudioSettings>) => void) {
    this.current = { ...initial };
    this.musicInput = h('input', { type: 'range', min: '0', max: '100', step: '5', 'aria-label': 'Musiikin voimakkuus' });
    this.sfxInput = h('input', { type: 'range', min: '0', max: '100', step: '5', 'aria-label': 'Ääniefektien voimakkuus' });

    this.musicInput.addEventListener('input', () => {
      const musicVolume = Number(this.musicInput.value) / 100;
      const patch: Partial<AudioSettings> = this.current.muted && musicVolume > 0 ? { musicVolume, muted: false } : { musicVolume };
      this.onchange(patch);
    });
    this.sfxInput.addEventListener('input', () => {
      const sfxVolume = Number(this.sfxInput.value) / 100;
      const patch: Partial<AudioSettings> = this.current.muted && sfxVolume > 0 ? { sfxVolume, muted: false } : { sfxVolume };
      this.onchange(patch);
    });

    this.muteBtn = h('button', {
      type: 'button',
      class: 'mykista',
      onclick: () => this.onchange({ muted: !this.current.muted }),
    }, this.muteIcon, this.muteLabel);

    this.el = h('div', { class: 'aanisaatimet', role: 'group', 'aria-label': 'Ääniasetukset' },
      h('label', { class: 'saadinrivi' }, h('span', { class: 'nimi' }, 'Musiikki'), this.musicInput, this.musicOut),
      h('label', { class: 'saadinrivi' }, h('span', { class: 'nimi' }, 'Ääniefektit'), this.sfxInput, this.sfxOut),
      this.muteBtn,
    );
    this.sync(initial);
  }

  sync(s: AudioSettings): void {
    this.current = { ...s };
    this.musicInput.value = String(Math.round(s.musicVolume * 100));
    this.sfxInput.value = String(Math.round(s.sfxVolume * 100));
    setText(this.musicOut, pct(s.musicVolume));
    setText(this.sfxOut, pct(s.sfxVolume));
    setAttr(this.muteBtn, 'aria-pressed', String(s.muted));
    this.muteIcon.replaceChildren(icon(s.muted ? 'soundOff' : 'soundOn'));
    setText(this.muteLabel, s.muted ? 'Äänet mykistetty' : 'Mykistä äänet');
    this.el.classList.toggle('mykistetty', s.muted);
  }
}

/** Tiivis yläpalkin äänisäädin: pikamykistys ja avattava säädinlaatikko. */
export class HudAudioControl {
  readonly el: HTMLElement;
  private muteBtn: HTMLButtonElement;
  private muteIcon = h('span', { class: 'kuvakepaikka' });
  private toggleBtn: HTMLButtonElement;
  private popover: HTMLElement;
  private controls: AudioControls;
  private open = false;
  private muted = false;
  private off = new AbortController();

  constructor(initial: AudioSettings, onchange: (patch: Partial<AudioSettings>) => void) {
    this.muted = initial.muted;
    this.controls = new AudioControls(initial, onchange);
    this.muteBtn = h('button', {
      type: 'button',
      class: 'aaninappi',
      onclick: () => onchange({ muted: !this.muted }),
    }, this.muteIcon);
    this.toggleBtn = h('button', {
      type: 'button',
      class: 'aanivalikko-nappi',
      'aria-haspopup': 'true',
      'aria-expanded': 'false',
      title: 'Säädä musiikin ja ääniefektien voimakkuutta',
      onclick: () => this.setOpen(!this.open),
    }, 'Äänet');
    this.popover = h('div', { class: 'pergamentti aanivalikko', hidden: true }, this.controls.el);
    this.el = h('div', { class: 'ryhma hud-aanet' }, this.muteBtn, this.toggleBtn, this.popover);

    const o = { signal: this.off.signal };
    addEventListener('pointerdown', (e) => {
      if (this.open && e.target instanceof Node && !this.el.contains(e.target)) this.setOpen(false);
    }, o);
    addEventListener('keydown', (e) => {
      if (this.open && e.key === 'Escape') this.setOpen(false);
    }, o);

    this.sync(initial);
  }

  private setOpen(on: boolean): void {
    this.open = on;
    show(this.popover, on);
    setAttr(this.toggleBtn, 'aria-expanded', String(on));
  }

  sync(s: AudioSettings): void {
    this.muted = s.muted;
    this.muteIcon.replaceChildren(icon(s.muted ? 'soundOff' : 'soundOn'));
    setAttr(this.muteBtn, 'aria-pressed', String(s.muted));
    setAttr(this.muteBtn, 'aria-label', s.muted ? 'Palauta äänet' : 'Mykistä äänet');
    setAttr(this.muteBtn, 'title', s.muted ? 'Palauta äänet' : 'Mykistä äänet');
    this.controls.sync(s);
  }

  destroy(): void {
    this.off.abort();
  }
}
