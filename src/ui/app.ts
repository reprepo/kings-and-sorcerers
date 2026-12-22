// Sovelluksen runko: alkuvalikko, verkkopelin huone ja ottelun vaihto.
import { setLang, tr, mapKindErrorText, type Lang } from '../i18n';
import { createAi } from '../ai/index';
import { LocalSession, type LocalBot } from './local';
import type { Carry } from './local-controls';
import { AudioEngine, type AudioSettings } from '../audio/engine';
import { LobbyClient, type LobbyState, type RemoteGame } from '../net/client';
import { findResumable, type SaveMeta } from '../net/host-save';
import { pickResumable } from './resume';
import { createOnline } from '../net/transport';
import { Renderer } from '../render/renderer';
import { createLocalMatch, createTutorial, practice as practiceSetup } from '../sim/game';
import { MAP_SIZES, type Faction, type PlayerId, type TutorialPart } from '../sim/types';
import { autoFullscreen, cancelAutoFullscreen } from './fullscreen';
import { ensureInkFilters } from './ink';
import { OnlineMenu } from './lobby';
import { randomSeed } from './logic';
import { Match } from './match';
import { StartMenu } from './menus';
import { codeFromHash } from './online';
import { botTitle, pickBotNames } from '../sim/bot-names';
import { fixLineup, lineupOf, loadSettings, saveSettings, type Settings } from './settings';
import { MenuShowcase } from './showcase';

declare global {
  interface Window { __peli?: { game: Match['game']; renderer: Renderer } }
}
const noWebGl = (): string => tr(
  'Could not start the match. The game requires a browser with WebGL enabled.',
  'Ottelua ei voitu aloittaa. Peli tarvitsee selaimen, jossa WebGL on käytössä.',
);

export class App {
  private settings = loadSettings();
  private audio = new AudioEngine(this.settings);
  private renderer: Promise<Renderer>;
  private showcase: MenuShowcase;
  private match: Match | null = null;
  private menu: StartMenu;
  private servers = createOnline({
    relayUrl: import.meta.env.VITE_RELAY_URL as string | undefined,
    supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
    supabaseKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  }, () => this.settings.onlineServer);
  private lobby = new LobbyClient(this.servers.connect ? { connect: this.servers.connect } : {});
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
        void this.start(seed, this.settings);
      },
      ontutorial: (f, part) => { this.maybeFullscreen(); void this.startTutorial(f, part); },
      ononline: () => this.openOnline(''),
      onNextScene: () => this.showcase.next(),
      onViewChange: (open) => this.showcase.setFraming(open ? 'center' : 'menu'),
    });
    this.showcase = new MenuShowcase(host, this.renderer, {
      onScene: (info) => this.menu.setShowcase(info),
    });
    this.online = new OnlineMenu(this.lobby, this.servers.servers, this.settings, save, () => { this.lobby.clearError(); this.quit(); });
    ui.append(this.menu.el, this.online.el);
    // Kevyt napsahdus käyttöliittymän napeista (poislukien estetyt napit).
    ui.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('button') : null;
      if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;
      this.audio.play('uiClick', { gain: 0.9 });
    });
    this.lobby.subscribe((s) => this.onLobby(s));
    void this.begin();
    // Osoite, joka liitetään jo avoinna olevaan peliin, ei lataa sivua uudestaan.
    addEventListener('hashchange', () => { const c = codeFromHash(location.hash); if (c && !this.match && !this.lobby.state.room) this.openOnline(c); });
  }

  /** Kesken jäänyt ottelu, huone tai kaverilta saatu osoite vie suoraan verkkopeliin. Muuten alkuvalikko. */
  private async begin(): Promise<void> {
    const code = codeFromHash(location.hash);
    // Huoneen luoja sulki sivun kesken ottelun: hän palaa samaan otteluun, ja muut odottavat. Toisen pelaajan välilehti
    // samassa selaimessa (oma paikka tallessa) ei ota luojan ottelua, eikä kaverin kutsu toiseen huoneeseen jää sen alle.
    // Paikka luetaan ennen hakua: epäonnistunut paluu vieraana tyhjentää sen, eikä vieraan välilehti saa silloinkaan ottaa ottelua.
    const seat = this.lobby.seatToken, mine = (s: SaveMeta): boolean => seat === null || seat === s.token;
    const saved = this.servers.restore ? await pickResumable(() => findResumable(), code, {
      // Tallennus löytyi vasta, kun alkuvalikko oli jo auki (hidas tallennuspaikka): otteluun palataan silti, ellei pelaaja
      // ehtinyt jo aloittaa toista peliä tai mennä toiseen huoneeseen. Muut pelaajat odottavat luojaa.
      late: (s) => { if (mine(s) && !this.match && !this.lobby.state.room && !this.lobby.state.game) this.returnTo(s); },
    }) : null;
    if (saved && mine(saved) && this.returnTo(saved)) return;
    if (this.lobby.resume()) this.openOnline('');
    else if (code) this.openOnline(code);
    else {
      this.showcase.setFraming('menu');
      this.showcase.start(true);
      this.menu.focus();
    }
  }

  /** Huoneen luoja palaa tallennettuun otteluunsa. false = tällä palvelimella ei voi palata. */
  private returnTo(saved: SaveMeta): boolean {
    let link = this.servers.restore?.(saved) ?? null;
    if (!link) return false;
    this.openOnline('');
    // Jos yhteys katkeaa kesken palautuksen, uusi yritys avaa luojan palvelimen uudestaan samasta tallennuksesta.
    this.lobby.restoreHost(saved.token, () => { const s = link ?? this.servers.restore!(saved)!; link = null; return s; });
    return true;
  }

  /** Yksinpeli asetusten kokoonpanolla. Uusinta ja uusi peli käyttävät samaa kokoonpanoa. */
  private async start(seed: string, chosen: Settings): Promise<void> {
    // Asetukset pitävät koon ja tasot jo sallittuina, mutta simulaatio ei saa mahdotonta yhdistelmää.
    const cfg = fixLineup(chosen).settings;
    const { faction, mapKind, seasons, dayNight, startSeason, startNight, climatePace, teamSpawn } = cfg;
    const lineup = lineupOf(cfg), ffa = cfg.playMode === 'ffa';
    const practice = lineup.length === 2 && lineup[1]!.bot === 'practice';
    this.menu.busy(true);
    try {
      const renderer = await this.renderer;
      await new Promise((r) => setTimeout(r, 20)); // napin teksti ehtii näkyviin ennen kartan luontia
      this.showcase.stop();
      this.close();
      const mapSize = MAP_SIZES[cfg.mapSize];
      const climate = { startSeason, startNight, climatePace };
      const code = seed || randomSeed();
      // Botit saavat joka ottelussa uudet hauskat nimet ottelun siemenestä.
      const funNames = pickBotNames(code, lineup.length - 1, cfg.name ? [cfg.name] : []);
      const botName = lineup.map((p, i) => (p.bot ? (p.bot === 'practice' ? funNames[i - 1]! : botTitle(funNames[i - 1]!, p.bot)) : null));
      const nameOf = (i: number): string => botName[i] ?? (cfg.name || tr('You', 'Sinä'));
      const drill = practiceSetup(code, faction, mapSize, seasons, dayNight, climate);
      const { match, dev } = createLocalMatch(practice ? { ...drill, players: drill.players.map((p, i) => ({ ...p, name: nameOf(i) })) } : {
        seed: code, mapSize, ...(mapKind === 'classic' ? {} : { mapKind }), forgedStart: false, seasons, dayNight, ...climate,
        ...(ffa ? { ffa: true } : lineup.length > 2 ? { teamSpawn } : {}),
        players: lineup.map((p, i) => ({
          faction: i === 0 ? faction : p.faction, team: p.team, control: 'seat' as const, name: nameOf(i), // nimi näkyy myös liittolaisille
          ...(ffa ? { color: i } : {}),
        })),
      });
      // Ensimmäisen botin siemen on sama kuin ennen, jotta 1 vs. 1 -ottelu pysyy samana.
      const bots: LocalBot[] = lineup.flatMap((p, i) => (p.bot && p.bot !== 'practice'
        ? [{ ai: createAi({ seed: i === 1 ? `${code}/ai` : `${code}/ai${i}`, level: p.bot, shift: i - 1 }), level: p.bot, seat: i as PlayerId, name: ffa ? botName[i] ?? undefined : undefined }]
        : []));
      const session = new LocalSession(match, dev, bots, 0, cfg.name);
      const open = (carry: Carry | null): void => {
        this.close();
        this.show(new Match(code, session.player(session.seat).faction, this.settings.speed, renderer, this.host, {
          speed: (v) => this.setSpeed(v),
          audio: this.settings,
          setAudio: (p) => this.setAudio(p),
          language: this.settings.language,
          setLanguage: (l) => this.setLanguage(l),
          kingNames: this.settings.kingNames, setKingNames: (on) => this.setKingNames(on),
          restart: (s) => void this.start(s, cfg),
          fresh: () => void this.start('', cfg),
          quit: () => this.quit(),
          reopen: open,
        }, this.audio, () => session.game(), null, session, carry), renderer);
      };
      open(null);
      this.menu.busy(false);
    } catch (e) {
      console.error(e);
      this.quit();
      // Saariston rajoista kertova simulaation virhe näytetään sellaisenaan, muuten syy on yleensä WebGL.
      this.menu.fail((e instanceof Error ? mapKindErrorText(e.message) : null) ?? noWebGl());
    }
  }

  /** Valittu tutoriaali valitulla puolella; uusinta ja uusi peli aloittavat saman tutoriaalin alusta samalla puolella. */
  private async startTutorial(faction: Faction, part: TutorialPart, startStep = 0): Promise<void> {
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
        kingNames: this.settings.kingNames, setKingNames: (on) => this.setKingNames(on),
        restart: () => void this.startTutorial(faction, part),
        fresh: () => void this.startTutorial(faction, part),
        retryStep: (step) => void this.startTutorial(faction, part, step),
        quit: () => this.quit(),
      }, this.audio, () => createTutorial(faction, part, startStep)), renderer);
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
        kingNames: this.settings.kingNames, setKingNames: (on) => this.setKingNames(on),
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

  private setKingNames(kingNames: boolean): void {
    this.settings = { ...this.settings, kingNames };
    saveSettings(this.settings);
    this.menu.sync(this.settings);
    this.match?.setKingNames(kingNames);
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
