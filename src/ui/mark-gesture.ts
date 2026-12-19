// §-näppäimen eleet: kaksi nopeaa painallusta avaa pingin tekstikentän ja pohjassa vetäminen piirtää.
// Pelkkä tilakone ilman DOMia: tapahtumat tulevat input.ts:stä.

const TAP_MS = 350;     // kahden painalluksen väli enintään
const DRAG_PX = 5;      // tätä lyhyempi veto on klikkaus

/** § on 1-näppäimen vasemmalla puolella (US-näppäimistössä `). Saksalainen Shift+3 tuottaa myös §-merkin, mutta se on ryhmän 3 näppäin. */
export const isMarkKey = (e: { key: string; code: string }): boolean =>
  e.code === 'Backquote' || ((e.key === '§' || e.key === '½') && !e.code.startsWith('Digit'));

export class MarkGesture {
  private down = false;
  private tap = -Infinity;                 // edellisen painalluksen hetki
  private press: { x: number; y: number; stroke: 'none' | 'on' | 'over' } | null = null;

  /** Onko § pohjassa: vasen nappi kuuluu silloin merkeille eikä valinnalle tai käskyille. */
  get held(): boolean { return this.down; }
  /** Onko vasen nappi painettu § pohjassa, eikä sitä ole vielä nostettu. */
  get pressed(): boolean { return this.press !== null; }

  /** true = toinen nopea painallus: pingi. Näppäimen toisto ei ole uusi painallus. */
  keyDown(now: number, repeat = false): boolean {
    if (repeat || this.down) return false;
    this.down = true;
    const twice = now - this.tap <= TAP_MS;
    this.tap = twice ? -Infinity : now;
    return twice;
  }
  /** true = kesken ollut viiva päättyy. Hiiren nappi jää silti merkeille, kunnes se nostetaan. */
  keyUp(): boolean {
    this.down = false;
    return this.stop();
  }
  /** Vasen nappi alas. false = § ei ole pohjassa, joten painallus kuuluu pelille. */
  mouseDown(x: number, y: number): boolean {
    if (!this.down) return false;
    this.tap = -Infinity; // § oli tällä kertaa piirtämistä varten
    this.press = { x, y, stroke: 'none' };
    return true;
  }
  /** Palauttaa viivan alkupisteen, kun veto muuttuu viivaksi, ja true, kun viiva jatkuu. */
  mouseMove(x: number, y: number): { x: number; y: number } | boolean {
    const p = this.press;
    if (!p || p.stroke === 'over') return false;
    if (p.stroke === 'on') return true;
    if (Math.hypot(x - p.x, y - p.y) <= DRAG_PX) return false;
    p.stroke = 'on';
    return { x: p.x, y: p.y };
  }
  /** Vasen nappi ylös. 'stroke' = viiva päättyi, 'click' = painallus kuului merkeille, null = pelille. */
  mouseUp(): 'stroke' | 'click' | null {
    if (!this.press) return null;
    const drew = this.stop();
    this.press = null;
    return drew ? 'stroke' : 'click';
  }
  /** Lopettaa viivan. true = viiva oli kesken. */
  stop(): boolean {
    if (this.press?.stroke === 'on') { this.press.stroke = 'over'; return true; }
    if (this.press) this.press.stroke = 'over';
    return false;
  }
  /** Ikkuna menetti kohdistuksen: nostoja ei enää kuulla. true = viiva oli kesken. */
  reset(): boolean {
    const drew = this.stop();
    this.down = false;
    this.press = null;
    this.tap = -Infinity;
    return drew;
  }
}
