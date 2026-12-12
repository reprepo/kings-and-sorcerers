// Sovelluksen runko: alkuvalikko ja ottelun vaihto.
import { Renderer } from '../render/renderer';
import { randomSeed } from './logic';
import { Match } from './match';
import { StartMenu } from './menus';
import type { Faction } from '../sim/types';
import { loadSettings, saveSettings } from './settings';

declare global {
  interface Window { __peli?: { game: Match['game']; renderer: Renderer } }
}

export class App {
  private settings = loadSettings();
  private renderer: Promise<Renderer>;
  private match: Match | null = null;
  private menu: StartMenu;

  constructor(private host: HTMLElement, private ui: HTMLElement) {
    this.renderer = Renderer.create(host);
    this.renderer.catch(() => { /* kerrotaan, kun ottelua yritetään aloittaa */ });
    this.menu = new StartMenu(this.settings, (s) => { this.settings = s; saveSettings(s); }, (seed) => void this.start(seed, this.settings.faction));
    ui.append(this.menu.el);
    this.menu.focus();
  }

  private async start(seed: string, faction: Faction): Promise<void> {
    this.menu.busy(true);
    try {
      const renderer = await this.renderer;
      await new Promise((r) => setTimeout(r, 20)); // napin teksti ehtii näkyviin ennen kartan luontia
      this.match?.destroy();
      this.match = null;
      const match = new Match(seed || randomSeed(), faction, this.settings.speed, renderer, this.host, {
        speed: (v) => this.setSpeed(v),
        restart: (s) => void this.start(s, faction),
        fresh: () => void this.start('', faction),
        quit: () => this.quit(),
      });
      this.match = match;
      this.ui.append(match.el);
      this.menu.el.hidden = true;
      this.menu.busy(false);
      if (import.meta.env.DEV) window.__peli = { game: match.game, renderer };
    } catch (e) {
      console.error(e);
      this.quit();
      this.menu.fail('Ottelua ei voitu aloittaa. Peli tarvitsee selaimen, jossa WebGL on käytössä.');
    }
  }

  private setSpeed(speed: number): void {
    this.settings = { ...this.settings, speed };
    saveSettings(this.settings);
    this.menu.sync(this.settings);
    this.match?.setSpeed(speed);
  }

  private quit(): void {
    this.match?.destroy();
    this.match = null;
    this.menu.el.hidden = false;
    this.menu.busy(false);
    this.menu.focus();
  }
}
