// Sovelluksen runko: alkuvalikko, verkkopelin huone ja ottelun vaihto.
import { setLang, tr, mapKindErrorText, type Lang } from '../i18n';
import { createAi } from '../ai/index';
import { AudioEngine, type AudioSettings } from '../audio/engine';
import { LobbyClient, type LobbyState, type RemoteGame } from '../net/client';
import { createSupabaseChannels, createSupabaseTransport } from '../net/supabase';
import { Renderer } from '../render/renderer';
import { createGame, createMatch, createTutorial } from '../sim/game';
import { MAP_SIZES, type ClimatePace, type Faction, type Game, type MapKind, type MapSizeKey, type Season } from '../sim/types';
import { autoFullscreen, cancelAutoFullscreen } from './fullscreen';
import { ensureInkFilters } from './ink';
import { OnlineMenu } from './lobby';
import { randomSeed } from './logic';
import { Match } from './match';
import { StartMenu } from './menus';
import { codeFromHash } from './online';
import { DEFAULT_AI_OPPONENT, loadSettings, opponentAllowed, saveSettings, sizeAllowed, type Opponent, type Settings } from './settings';
import { MenuShowcase } from './showcase';

declare global {
  interface Window { __peli?: { game: Match['game']; renderer: Renderer } }
}
const noWebGl = (): string => tr(
  'Could not start the match. The game requires a browser with WebGL enabled.',
  'Ottelua ei voitu aloittaa. Peli tarvitsee selaimen, jossa WebGL on käytössä.',
);

function createLobby(): LobbyClient {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  if (url && key) return new LobbyClient({ connect: createSupabaseTransport({ channels: createSupabaseChannels(url, key) }) });
  return new LobbyClient();
}

export class App {
  private settings = loadSettings();
  private audio = new AudioEngine(this.settings);
  private renderer: Promise<Renderer>;
  private showcase: MenuShowcase;
  private match: Match | null = null;
  private menu: StartMenu;
  private lobby = createLobby();
  private online: OnlineMenu;
  private shown: RemoteGame | null = null; // verkko-ottelu, joka on avattu tai avautumassa

  constructor(private host: HTMLElement, private ui: HTMLElement) {
    setLang(this.settings.language);
    ensureInkFilters(); // pergamenttien ja mustevetojen suotimet ottelun ja verkkoaulan laatikoille
    this.renderer = Renderer.create(host);
    this.renderer.catch(() => { /* kerrotaan, kun ottelua yritetään aloittaa */ });
    const save = (s: Settings): void => {
      const langChanged = s.language !== this.settings.language;
      this.settings = s;
      saveSettings(s);
      this.audio.applySettings(s);
      this.match?.setAudio(s);
      if (langChanged) {
        setLang(s.language);
        this.menu.sync(s);
        this.menu.retranslate();
        this.online.retranslate(s);
        this.match?.setLanguage(s.language);
      }
    };
    this.menu = new StartMenu(this.settings, {
      onchange: save,
      onstart: (seed) => {
        this.maybeFullscreen();
        void this.start(
          seed, this.settings.faction, this.settings.opponent, this.settings.mapSize,
          this.settings.seasons, this.settings.dayNight,
          this.settings.startSeason, this.settings.startNight, this.settings.climatePace, this.settings.mapKind,
        );
      },
      ontutorial: (f) => { this.maybeFullscreen(); void this.startTutorial(f); },
      ononline: () => this.openOnline(''),
      onNextScene: () => this.showcase.next(),
      onViewChange: (open) => this.showcase.setFraming(open ? 'center' : 'menu'),
    });
    this.showcase = new MenuShowcase(host, this.renderer, {
      onScene: (info) => this.menu.setShowcase(info),
    });
    this.online = new OnlineMenu(this.lobby, this.settings, save, () => { this.lobby.clearError(); this.quit(); });
    ui.append(this.menu.el, this.online.el);
    // Kevyt napsahdus käyttöliittymän napeista (poislukien estetyt napit).
    ui.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('button') : null;
      if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;
      this.audio.play('uiClick', { gain: 0.9 });
    });
    this.lobby.subscribe((s) => this.onLobby(s));
    // Kesken jäänyt huone tai kaverilta saatu osoite vie suoraan verkkopeliin.
    const code = codeFromHash(location.hash);
    if (this.lobby.resume()) this.openOnline('');
    else if (code) this.openOnline(code);
    else {
      this.showcase.setFraming('menu');
      this.showcase.start();
      this.menu.focus();
    }
    // Osoite, joka liitetään jo avoinna olevaan peliin, ei lataa sivua uudestaan.
    addEventListener('hashchange', () => { const c = codeFromHash(location.hash); if (c && !this.match && !this.lobby.state.room) this.openOnline(c); });
  }

  private async start(
    seed: string,
    faction: Faction,
    opponent: Opponent,
    mapSizeKey: MapSizeKey = this.settings.mapSize,
    seasons: boolean = this.settings.seasons,
    dayNight: boolean = this.settings.dayNight,
    startSeason: Season = this.settings.startSeason,
    startNight: boolean = this.settings.startNight,
    climatePace: ClimatePace = this.settings.climatePace,
    mapKind: MapKind = this.settings.mapKind,
  ): Promise<void> {
    // Saaristo: vähintään suuri kartta ja tekoäly vastustajana. Asetukset pitävät tämän jo, mutta simulaatio ei saa mahdotonta yhdistelmää.
    if (!sizeAllowed(mapKind, mapSizeKey)) mapSizeKey = 'large';
    if (!opponentAllowed(mapKind, opponent)) opponent = DEFAULT_AI_OPPONENT;
    this.menu.busy(true);
    try {
      const renderer = await this.renderer;
      await new Promise((r) => setTimeout(r, 20)); // napin teksti ehtii näkyviin ennen kartan luontia
      this.showcase.stop();
      this.close();
      const mapSize = MAP_SIZES[mapSizeKey];
      const climate = { startSeason, startNight, climatePace };
      const make = opponent === 'practice'
        ? (s: string, f: Faction): Game => createGame(s, f, mapSize, seasons, dayNight, climate)
        : (s: string, f: Faction): Game => {
          const enemy: Faction = f === 'brute' ? 'noble' : 'brute';
          const m = createMatch({
            seed: s, mapSize, ...(mapKind === 'classic' ? {} : { mapKind }), forgedStart: false, seasons, dayNight, ...climate,
            players: [{ faction: f, team: 0, control: 'seat' }, { faction: enemy, team: 1, control: 'seat' }],
          });
          const ai = createAi({ seed: `${s}/ai`, level: opponent }), seat = m.seat(0), foe = m.seat(1);
          return { ...seat, step() { ai.step(foe); m.step(); } };
        };
      this.show(new Match(seed || randomSeed(), faction, this.settings.speed, renderer, this.host, {
        speed: (v) => this.setSpeed(v),
        audio: this.settings,
        setAudio: (p) => this.setAudio(p),
        language: this.settings.language,
        setLanguage: (l) => this.setLanguage(l),
        restart: (s) => void this.start(s, faction, opponent, mapSizeKey, seasons, dayNight, startSeason, startNight, climatePace, mapKind),
        fresh: () => void this.start('', faction, opponent, mapSizeKey, seasons, dayNight, startSeason, startNight, climatePace, mapKind),
        quit: () => this.quit(),
      }, this.audio, make), renderer);
      this.menu.busy(false);
    } catch (e) {
      console.error(e);
      this.quit();
      // Saariston rajoista kertova simulaation virhe näytetään sellaisenaan, muuten syy on yleensä WebGL.
      this.menu.fail((e instanceof Error ? mapKindErrorText(e.message) : null) ?? noWebGl());
    }
  }

  /** Tutoriaali valitulla puolella; uusinta ja uusi peli pitävät saman puolen. */
  private async startTutorial(faction: Faction): Promise<void> {
    this.menu.busy(true);
    try {
      const renderer = await this.renderer;
      await new Promise((r) => setTimeout(r, 20));
      this.showcase.stop();
      this.close();
      this.show(new Match('TUTORIAL', faction, this.settings.speed, renderer, this.host, {
        speed: (v) => this.setSpeed(v),
        audio: this.settings,
        setAudio: (p) => this.setAudio(p),
        language: this.settings.language,
        setLanguage: (l) => this.setLanguage(l),
        restart: () => void this.startTutorial(faction),
        fresh: () => void this.startTutorial(faction),
        quit: () => this.quit(),
      }, this.audio, () => createTutorial(faction)), renderer);
      this.menu.busy(false);
    } catch (e) {
      console.error(e);
      this.quit();
      this.menu.fail(noWebGl());
    }
  }
  private show(match: Match, renderer: Renderer): void {
    this.match = match;
    this.ui.append(match.el);
    this.menu.el.hidden = true;
    this.online.el.hidden = true;
    if (import.meta.env.DEV) window.__peli = { game: match.game, renderer };
  }
  private close(): void { this.match?.destroy(); this.match = null; }

  /** Ottelun alkaessa koko näyttöön, ellei sitä ole asetuksista otettu pois. */
  private maybeFullscreen(): void {
    if (this.settings.autoFullscreen) autoFullscreen();
  }

  // ---- Verkkopeli ----
  private openOnline(code: string): void {
    cancelAutoFullscreen();
    this.close();
    this.menu.showMain();
    this.menu.el.hidden = true;
    this.online.open(this.settings, code);
    this.showcase.setFraming('center');
    this.showcase.start();
  }
  private onLobby(s: LobbyState): void {
    this.online.update(s);
    if (s.room && location.hash) history.replaceState(null, '', location.pathname + location.search);
    if (s.game && s.game !== this.shown) { this.shown = s.game; void this.startOnline(s.game); return; }
    if (!s.room && !s.game) {
      this.shown = null;
      // Huone katosi kesken ottelun: syy lukee verkkopelin valikossa. Loppuruutu saa jäädä.
      if (this.match?.isOnline && !this.match.isOver) { this.openOnline(''); return; }
    }
    this.match?.setNet(s);
  }
  private async startOnline(game: RemoteGame): Promise<void> {
    try {
      const renderer = await this.renderer;
      if (this.shown !== game) return; // huoneesta ehdittiin poistua
      this.maybeFullscreen();
      this.showcase.stop();
      this.close();
      this.show(new Match('', game.view().faction, game.speed, renderer, this.host, {
        speed: () => { /* nopeus on sovittu huoneessa */ }, restart: () => { /* uusinta alkaa huoneesta */ }, fresh: () => { /* samoin */ },
        audio: this.settings,
        setAudio: (p) => this.setAudio(p),
        language: this.settings.language,
        setLanguage: (l) => this.setLanguage(l),
        quit: () => { this.lobby.leave(); this.quit(); },
      }, this.audio, undefined, { lobby: this.lobby, game, toRoom: () => this.openOnline('') }), renderer);
    } catch (e) {
      console.error(e);
      this.lobby.leave();
      this.quit();
      this.menu.fail(noWebGl());
    }
  }

  private setSpeed(speed: number): void {
    this.settings = { ...this.settings, speed };
    saveSettings(this.settings);
    this.menu.sync(this.settings);
    this.match?.setSpeed(speed);
  }

  private setAudio(patch: Partial<AudioSettings>): void {
    this.settings = { ...this.settings, ...patch };
    saveSettings(this.settings);
    this.audio.applySettings(this.settings);
    this.menu.sync(this.settings);
    this.match?.setAudio(this.settings);
  }

  private setLanguage(language: Lang): void {
    if (language === this.settings.language) return;
    this.settings = { ...this.settings, language };
    saveSettings(this.settings);
    setLang(language);
    this.menu.sync(this.settings);
    this.menu.retranslate();
    this.online.retranslate(this.settings);
    this.match?.setLanguage(language);
  }

  private quit(): void {
    cancelAutoFullscreen();
    this.close();
    this.audio.setPaused(false);
    this.online.el.hidden = true;
    this.menu.showMain();
    this.menu.el.hidden = false;
    this.menu.sync(this.settings);
    this.menu.busy(false);
    this.showcase.setFraming('menu');
    this.showcase.start();
    this.menu.focus();
  }
}
