// Hiiri ja näppäimistö: muuttaa tapahtumat ottelun toiminnoiksi.
import { GLOBAL_KEYS, KING_NAMES_KEY } from './hotkeys';
import type { Box } from './logic';
import { isMarkKey, MarkGesture } from './mark-gesture';
import type { Match } from './match';
import { isMacPlatform, pressButton, ReleaseWatch } from './pointer';

const EDGE_PX = 6;      // reunavierityksen leveys
const DRAG_PX = 8;      // tätä pidempi veto on laatikko, ei klikkaus (kosketuslevyn painallus liikahtaa helposti muutaman pikselin)
const MAC = typeof navigator !== 'undefined' && isMacPlatform(navigator as Navigator & { userAgentData?: { platform?: string } });
const DOUBLE_MS = 320;
const SPACE_TAP_MS = 400; // tätä pidempi välilyönti on käskyn odotusta, ei tukikohtaan keskittämistä
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

const isRepeat = (prev: { t: number; x: number; y: number }, e: MouseEvent): boolean =>
  performance.now() - prev.t < DOUBLE_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 8;

export class Input {
  x = innerWidth / 2; y = innerHeight / 2;
  inside = false;  // hiiri on ikkunassa
  hover = false;   // hiiri on kartan päällä, ei paneelin
  shift = false;
  alt = false;
  ctrl = false;
  private space: { at: number; used: boolean } | null = null; // välilyönti on pohjassa: käsky menee jonon edelle
  private down = new Set<string>();
  private box: Box | null = null;
  private lineDrag: { button: 0 | 2; held: 1 | 2; mode: 'smart' | 'move' | 'attack' | 'fight'; x0: number; y0: number; active: boolean } | null = null;
  private areaDrag: { x0: number; y0: number; active: boolean; explicit: boolean } | null = null;
  private middle: { x: number; y: number } | null = null;
  private lastClick = { t: -Infinity, x: 0, y: 0 };
  private lastOrder = { t: -Infinity, x: 0, y: 0 }; // klikkaus, joka antoi käskyn
  private lastKey = { t: -Infinity, key: '' }; // kaksoispainallus keskittää kameran
  private mark = new MarkGesture(); // § : pingit ja piirtäminen liittolaiselle
  private off = new AbortController();
  /** Nappien kuulematta jääneet nostot e.buttons-bittien mukaan: vasen 1, oikea 2, keski 4. */
  private release: Record<1 | 2 | 4, ReleaseWatch> = { 1: new ReleaseWatch(), 2: new ReleaseWatch(), 4: new ReleaseWatch() };
  private ctrlClick = false; // Macin Ctrl+klikkaus painettiin oikeana nappina, joten nostokin on oikea
  private gestureScale = 1;
  private wheelPinch = false; // nipistys tulee Ctrl+rullana (uudet Safarit), joten Safarin ele ei enää suurenna

  constructor(private host: HTMLElement, private match: Match) {
    const o = { signal: this.off.signal };
    host.addEventListener('mousedown', this.onDown, o);
    addEventListener('mousedown', (e) => { this.alt = e.altKey; this.ctrl = this.ctrlOf(e); this.setShift(e.shiftKey); }, { ...o, capture: true });
    addEventListener('mousemove', this.onMove, o);
    addEventListener('mouseup', this.onUp, o);
    addEventListener('contextmenu', (e) => e.preventDefault(), o);
    host.addEventListener('wheel', this.onWheel, { ...o, passive: false });
    // Kosketuslevyn nipistys on Chromessa Ctrl+rulla ja Safarissa oma eleensä. Kumpikaan ei saa suurentaa koko sivua,
    // myöskään paneelin päällä: suurennettu sivu ei vastaa enää kartan koordinaatteja.
    addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); this.wheelPinch = true; } }, { ...o, passive: false });
    addEventListener('gesturestart', this.onGesture, { ...o, passive: false });
    addEventListener('gesturechange', this.onGesture, { ...o, passive: false });
    addEventListener('gestureend', (e) => e.preventDefault(), { ...o, passive: false });
    document.documentElement.addEventListener('mouseleave', () => { this.inside = false; this.hover = false; }, o);
    addEventListener('keydown', this.onKey, o);
    addEventListener('keyup', this.onKeyUp, o);
    addEventListener('blur', this.onBlur, o);
  }
  destroy(): void { this.off.abort(); }

  /** Välilyönti on pohjassa: annettu käsky tehdään heti, ja muu jono jatkuu sen jälkeen. */
  get front(): boolean { return this.space !== null; }
  /** Käsky annettiin välilyönti pohjassa: sen nosto ei enää keskitä karttaa. */
  useFront(): void { if (this.space) this.space.used = true; }

  /** Kameran suunta: nuolet, ja ikkunan reuna, kun hiiri on ikkunassa. */
  pan(): { x: number; y: number } {
    let x = 0, y = 0;
    for (const k of this.down) { const a = ARROWS[k]; if (a) { x += a[0]; y += a[1]; } }
    if (this.inside && !this.middle && !this.box && !this.mark.pressed && !this.lineDrag?.active && !this.areaDrag?.active && !this.match.isMinimapDragging) {
      if (this.x < EDGE_PX) x -= 1; else if (this.x >= innerWidth - EDGE_PX) x += 1;
      if (this.y < EDGE_PX) y -= 1; else if (this.y >= innerHeight - EDGE_PX) y += 1;
    }
    return { x: Math.sign(x), y: Math.sign(y) };
  }

  private onDown = (e: MouseEvent): void => {
    const m = this.match;
    if (m.isMenuOpen) return;
    this.track(e);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    e.preventDefault(); // ei tekstin maalausta eikä keskinapin vieritystilaa
    for (const w of Object.values(this.release)) w.reset();
    const button = pressButton(e, MAC, m.isPlacing);
    this.ctrlClick = button !== e.button;
    if (button === 1) { this.middle = { x: e.clientX, y: e.clientY }; return; }
    if (m.isOver) return;
    if (m.hasDevTool) { if (button === 0) { m.devClick(e.clientX, e.clientY); this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY }; } else if (button === 2) m.cancelDevTool(); return; }
    if (this.mark.pressed) return; // muut napit odottavat, kunnes viiva on valmis
    if (button === 0 && !this.box && !this.lineDrag && !this.areaDrag && this.mark.mouseDown(e.clientX, e.clientY)) return;
    if (m.editor) { // muokkaustila saa napit, vieritys ja zoomaus toimivat kuten aina
      if (button === 0) m.editor.down(e.clientX, e.clientY);
      else if (button === 2) m.editor.cancelStroke();
      return;
    }
    if (button === 0) {
      if (this.lineDrag?.button === 2) { this.cancelLineDrag(); return; }
      if (isRepeat(this.lastOrder, e)) return; // tuplaklikkauksen toinen puolikas ei saa poistaa valintaa eikä toistaa käskyä
      if (m.isPlacing || m.aim || m.isPicking || m.areaMode) {
        if (m.isPlacing) {
          m.placeDown(e.clientX, e.clientY, e.shiftKey);
          this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY };
        } else if (m.areaMode) {
          this.areaDrag = { x0: e.clientX, y0: e.clientY, active: false, explicit: true };
        } else if (m.isPicking) {
          if (m.canDirectAreaDrag()) {
            this.areaDrag = { x0: e.clientX, y0: e.clientY, active: false, explicit: false };
          } else {
            m.pickAt(e.clientX, e.clientY, e.shiftKey);
            this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY };
          }
        } else if (m.aim === 'rally') {
          m.rallyAt(e.clientX, e.clientY);
          this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY };
        } else if (m.aim === 'towerGround') {
          m.towerAimAt(e.clientX, e.clientY, e.shiftKey);
          this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY };
        } else if (m.aim === 'mine') {
          m.mineDown(e.clientX, e.clientY, e.shiftKey);
          this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY };
        } else if (m.aim === 'follow' || m.aim === 'unload' || m.aim === 'ground') { // maahan ampuminen on aina yksi piste
          m.commandAt(e.clientX, e.clientY, m.aim, e.shiftKey);
          this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY };
        } else if (m.aim !== 'patrol' && m.canLineDrag(m.aim!)) {
          this.lineDrag = { button: 0, held: 1, mode: m.aim!, x0: e.clientX, y0: e.clientY, active: false };
        } else if (m.canDirectAreaDrag()) {
          this.areaDrag = { x0: e.clientX, y0: e.clientY, active: false, explicit: false };
        } else {
          m.commandAt(e.clientX, e.clientY, m.aim!, e.shiftKey);
          this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY };
        }
      } else this.box = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY };
    } else if (button === 2) {
      if (this.areaDrag) { this.cancelAreaDrag(); return; }
      if (this.lineDrag?.button === 0) { this.cancelLineDrag(); return; }
      if (m.isDrawing) { m.stopDrawing(); return; } // ensin perutaan vain kesken oleva veto
      // Shiftin kanssa oikea klikkaus jatkaa jonoa, vaikka tähtäys olisi yhä päällä.
      if ((m.aim || m.isPlacing || m.isPicking || m.areaMode) && !e.shiftKey) m.cancelAim();
      else if (m.canSetRally()) m.rallyAt(e.clientX, e.clientY);
      else if (m.canLineDrag('smart')) this.lineDrag = { button: 2, held: this.ctrlClick ? 1 : 2, mode: 'smart', x0: e.clientX, y0: e.clientY, active: false };
      else m.commandAt(e.clientX, e.clientY, 'smart', e.shiftKey);
    }
  };

  private track(e: MouseEvent): void {
    this.x = e.clientX; this.y = e.clientY;
    this.inside = true;
    this.hover = e.target instanceof Node && this.host.contains(e.target);
    this.alt = e.altKey;
    this.ctrl = this.ctrlOf(e);
    this.setShift(e.shiftKey);
  }
  /** Ctrl, tai Macilla myös Cmd (rakennusten kehän veto Alt+Ctrl). */
  private ctrlOf(e: { ctrlKey: boolean; metaKey: boolean }): boolean { return e.ctrlKey || (MAC && e.metaKey); }
  /** Shiftin nosto voi jäädä kuulematta, joten sen tila luetaan myös hiiren tapahtumista. */
  private setShift(on: boolean): void {
    this.shift = on;
    if (!on && !this.match.isDrawing) this.match.sendQueue();
  }

  private onMove = (e: MouseEvent): void => {
    this.track(e);
    // Napin nosto voi jäädä kuulematta, jos se tapahtui ikkunan ulkopuolella (ks. ReleaseWatch).
    const t = e.timeStamp, lost = { 1: this.release[1].lost(!!(e.buttons & 1), t), 2: this.release[2].lost(!!(e.buttons & 2), t), 4: this.release[4].lost(!!(e.buttons & 4), t) };
    if (this.middle && lost[4]) this.middle = null;
    if (this.box && lost[1]) { this.box = null; this.match.setDragBox(null); }
    if (this.lineDrag && lost[this.lineDrag.held]) this.cancelLineDrag();
    if (this.areaDrag && lost[1]) this.cancelAreaDrag();
    if (this.mark.pressed) {
      if (lost[1]) this.endMark();
      else {
        const act = this.mark.mouseMove(e.clientX, e.clientY);
        if (typeof act === 'object') this.match.drawStart(act.x, act.y);
        if (act) this.match.drawMove(e.clientX, e.clientY);
      }
    } else if (lost[1]) { this.match.stopDrawing(); this.match.editor?.up(); }
    else this.match.editor?.move(e.clientX, e.clientY);
    if (this.areaDrag) {
      if (!this.areaDrag.active && Math.hypot(e.clientX - this.areaDrag.x0, e.clientY - this.areaDrag.y0) > DRAG_PX) {
        this.areaDrag.active = true;
        this.match.areaDragStart(this.areaDrag.x0, this.areaDrag.y0);
      }
      if (this.areaDrag.active) this.match.areaDragMove(e.clientX, e.clientY);
    }
    if (this.lineDrag) {
      if (!this.lineDrag.active && Math.hypot(e.clientX - this.lineDrag.x0, e.clientY - this.lineDrag.y0) > DRAG_PX) {
        this.lineDrag.active = true;
        this.match.lineDragStart(this.lineDrag.x0, this.lineDrag.y0, this.lineDrag.mode);
      }
      if (this.lineDrag.active) this.match.lineDragMove(e.clientX, e.clientY);
    }
    if (this.middle) {
      this.match.panBy(this.middle.x - e.clientX, this.middle.y - e.clientY);
      this.middle = { x: e.clientX, y: e.clientY };
    }
    if (this.box) {
      this.box.x1 = e.clientX; this.box.y1 = e.clientY;
      this.match.setDragBox(this.isDrag() ? { ...this.box } : null);
    }
  };
  private isDrag(): boolean {
    const b = this.box;
    return !!b && Math.hypot(b.x1 - b.x0, b.y1 - b.y0) > DRAG_PX;
  }

  private onUp = (e: MouseEvent): void => {
    this.alt = e.altKey;
    this.ctrl = this.ctrlOf(e);
    for (const w of Object.values(this.release)) w.reset();
    const button = this.ctrlClick && e.button === 0 ? 2 : e.button;
    if (e.button === 0) this.ctrlClick = false;
    if (button === 1) this.middle = null;
    if (button === 0 && this.endMark()) return;
    if (this.areaDrag && button === 0) {
      const d = this.areaDrag;
      this.areaDrag = null;
      if (this.match.isOver || this.match.isMenuOpen) { this.match.cancelAreaDrag(); return; }
      if (d.active) {
        this.match.areaDragEnd(e.shiftKey);
        this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY };
      } else if (d.explicit) {
        this.match.areaClickAt(e.clientX, e.clientY, e.shiftKey);
        this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY };
      } else if (this.match.isPicking) {
        this.match.pickAt(e.clientX, e.clientY, e.shiftKey);
        this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY };
      } else if (this.match.aim === 'attack' || this.match.aim === 'fight') {
        this.match.commandAt(e.clientX, e.clientY, this.match.aim, e.shiftKey);
        this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY };
      }
      return;
    }
    if (this.lineDrag && button === this.lineDrag.button) {
      const d = this.lineDrag;
      this.lineDrag = null;
      if (this.match.isOver || this.match.isMenuOpen) { this.match.cancelLineDrag(); return; }
      if (d.active) {
        this.match.lineDragEnd(e.shiftKey);
      } else {
        this.match.commandAt(e.clientX, e.clientY, d.mode, e.shiftKey);
        if (button === 0) this.lastOrder = { t: performance.now(), x: e.clientX, y: e.clientY };
      }
      return;
    }
    if (button === 0) this.match.editor?.up();
    if (button === 0 && this.match.isDrawing) { this.match.placeUp(e.clientX, e.clientY, e.shiftKey); return; }
    if (button !== 0 || !this.box) return;
    this.box.x1 = e.clientX; this.box.y1 = e.clientY;
    const box = this.box, drag = this.isDrag();
    this.box = null;
    this.match.setDragBox(null);
    if (this.match.isOver || this.match.isMenuOpen) return;
    if (drag) { this.match.boxSelect(box, e.shiftKey); return; }
    const double = isRepeat(this.lastClick, e);
    this.match.clickSelect(e.clientX, e.clientY, e.shiftKey, double);
    this.lastClick = { t: double ? -Infinity : performance.now(), x: e.clientX, y: e.clientY };
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (this.match.isMenuOpen) return;
    const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
    this.match.zoomAt(e.clientX, e.clientY, Math.exp(-px * 0.0015));
  };
  /** Vanhan Safarin nipistys (GestureEvent, scale alkaa ykkösestä) suurentaa karttaa eikä sivua. */
  private onGesture = (e: Event): void => {
    e.preventDefault();
    const g = e as Event & { scale?: number; clientX?: number; clientY?: number };
    if (e.type === 'gesturestart') this.gestureScale = 1;
    const scale = g.scale ?? 1, factor = scale / this.gestureScale;
    this.gestureScale = scale;
    if (this.wheelPinch || this.match.isMenuOpen || !(factor > 0) || factor === 1) return;
    this.match.zoomAt(g.clientX ?? this.x, g.clientY ?? this.y, factor);
  };

  private onKey = (e: KeyboardEvent): void => {
    const t = e.target;
    if (/^F([6-9]|10)$/.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey && this.match.devKey(e.key, e.repeat)) { e.preventDefault(); return; }
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
    const m = this.match;
    this.shift = e.shiftKey || e.key === 'Shift';
    this.alt = e.altKey || e.key === 'Alt';
    this.ctrl = this.ctrlOf(e) || e.key === 'Control' || (MAC && e.key === 'Meta');
    if (e.key === 'Escape') {
      if (!e.repeat) {
        if (this.mark.pressed) { if (this.mark.stop()) m.drawEnd(); }
        else if (this.areaDrag) this.cancelAreaDrag();
        else if (this.lineDrag) this.cancelLineDrag();
        else m.escape();
      }
      e.preventDefault();
      return;
    }
    // Eleiden aika on tapahtuman oma aika, jottei hidas kuva venytä kaksoispainallusta.
    if (isMarkKey(e) && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      if (!m.isMenuOpen && !m.isOver && this.mark.keyDown(e.timeStamp, e.repeat)) m.askPing(this.x, this.y, this.hover);
      return;
    }
    if (e.key === 'F1' || e.key === 'F2' || e.key === 'F3' || e.key === 'F4' || e.key === 'F5') {
      e.preventDefault();
      if (!m.isMenuOpen && !m.isOver && !m.editor && !e.altKey && !e.metaKey && !e.ctrlKey && !e.repeat) {
        if (e.key === 'F1') m.selectCommander();
        else if (e.key === 'F2') m.selectLeader();
        else if (e.key === 'F3') m.selectSoldiers();
        else if (e.key === 'F4') m.idleWorker();
        else m.idleScout();
      }
      return;
    }
    if (!m.isMenuOpen && !m.isOver && m.isPlacing) {
      if (e.key === 'Alt') { e.preventDefault(); return; }
      const k = e.key.toLowerCase();
      if (!e.metaKey && (k === 'z' || k === 'x')) {
        e.preventDefault();
        m.stepSpacing(k === 'z' ? 1 : -1);
        return;
      }
    }
    // Alt+N: pelaajien nimet kuninkaiden päällä. Muut Alt-yhdistelmät ohitetaan alempana. AltGr (Ctrl+Alt) ei käy.
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === KING_NAMES_KEY.code) {
      e.preventDefault();
      if (!e.repeat) m.toggleKingNames();
      return;
    }
    const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
    // Macilla Cmd käy Ctrl:n paikalle ryhmän tallennuksessa ja piirroksen kumoamisessa. Muut Cmd-yhdistelmät kuuluvat selaimelle.
    const cmd = MAC && e.metaKey && !e.ctrlKey && (!!digit || (!!m.editor && e.key.toLowerCase() === 'z'));
    const ctrl = e.ctrlKey || cmd;
    if (m.isMenuOpen || e.altKey || (e.metaKey && !cmd)) return;
    if (ARROWS[e.key]) { this.down.add(e.key); e.preventDefault(); return; }
    if (e.key === ' ') { // lyhyt painallus keskittää kartan, kun näppäin nousee. Pohjassa se vie käskyn jonon edelle
      if (t instanceof HTMLButtonElement) return; // näppäimistöllä kohdistettu nappi
      e.preventDefault();
      if (!e.repeat) this.space = { at: e.timeStamp, used: false };
      return;
    }
    if (e.key === 'Home') { e.preventDefault(); m.centerBase(); return; }
    if (e.key === 'Enter' && !(t instanceof HTMLButtonElement) && !e.repeat) { m.openChat(); e.preventDefault(); return; }
    if (m.isOver) return;
    if (m.editor) { // joukkoja ei käsketä vahingossa, kun piirretään
      const k = e.key.toLowerCase();
      if (k === 'z' && ctrl) m.editor.undo();
      else if (ctrl || e.repeat) return;
      else if (k === GLOBAL_KEYS.pause) m.togglePause();
      else if (k === '+' || k === '-') m.stepSpeed(k === '+' ? 1 : -1);
      else return;
      e.preventDefault();
      return;
    }

    if (digit) {
      e.preventDefault();
      if (e.repeat) return;
      const n = Number(digit);
      // Ctrl tallentaa (korvaa), Shift lisää valitut ryhmään, pelkkä numero valitsee (2x keskittää).
      if (ctrl) { m.saveGroup(n); return; }
      if (e.shiftKey) { m.addToGroup(n); return; }
      m.recallGroup(n, false, this.isDouble(digit));
      return;
    }
    if (e.ctrlKey || e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === GLOBAL_KEYS.pause) { m.togglePause(); e.preventDefault(); return; }
    if (k === '+') { m.stepSpeed(1); e.preventDefault(); return; }
    if (k === '-') { m.stepSpeed(-1); e.preventDefault(); return; }
    if (m.handleKey(k, e.shiftKey)) e.preventDefault();
  };

  private isDouble(key: string): boolean {
    const t = performance.now(), double = this.lastKey.key === key && t - this.lastKey.t < DOUBLE_MS;
    this.lastKey = { t, key };
    return double;
  }

  private onKeyUp = (e: KeyboardEvent): void => {
    this.down.delete(e.key);
    if (isMarkKey(e) && this.mark.keyUp()) this.match.drawEnd();
    this.alt = e.altKey && e.key !== 'Alt';
    this.ctrl = this.ctrlOf(e) && e.key !== 'Control' && e.key !== 'Meta';
    const m = this.match;
    if (e.key === 'Alt' && !m.isMenuOpen && !m.isOver && m.isPlacing) e.preventDefault();
    if (e.key === 'Shift') this.setShift(false);
    if (e.key === ' ' && this.space) {
      const { at, used } = this.space;
      this.space = null;
      if (!used && e.timeStamp - at < SPACE_TAP_MS && !m.isMenuOpen) m.centerBase();
    }
  };

  /** Ikkuna menetti kohdistuksen: näppäinten nostoja ei enää kuulla. Kesken jäänyttä jonoa ei lähetetä. */
  private onBlur = (): void => {
    this.down.clear();
    if (this.mark.reset()) this.match.drawEnd();
    this.middle = null;
    this.box = null;
    this.match.setDragBox(null);
    this.cancelLineDrag();
    this.cancelAreaDrag();
    this.match.stopDrawing();
    this.match.editor?.up();
    this.shift = false;
    this.alt = false;
    this.ctrl = false;
    this.space = null;
    this.match.clearQueue();
  };

  /** Vasen nappi nousi § pohjassa alkaneen painalluksen jälkeen. false = painallus kuului pelille. */
  private endMark(): boolean {
    const was = this.mark.mouseUp();
    if (was === 'stroke') this.match.drawEnd();
    return was !== null;
  }
  private cancelLineDrag(): void {
    this.lineDrag = null;
    this.match.cancelLineDrag();
  }
  private cancelAreaDrag(): void {
    this.areaDrag = null;
    this.match.cancelAreaDrag();
  }
}
