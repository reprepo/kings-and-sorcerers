// §-näppäimen eleet: kaksi nopeaa painallusta pingaa, pohjassa vetäminen piirtää ja pohjassa tuplaklikkaus avaa tekstipingin.
// Pelkkä tilakone ilman DOMia: tapahtumat tulevat input.ts:stä.

const TAP_MS = 350;     // kahden painalluksen väli enintään
const CLICK_MS = 350;   // tuplaklikkauksen väli enintään
const CLICK_PX = 8;     // ja klikkausten etäisyys
const DRAG_PX = 5;      // tätä lyhyempi veto on klikkaus

/** § on 1-näppäimen vasemmalla puolella (US-näppäimistössä `). Saksalainen Shift+3 tuottaa myös §-merkin, mutta se on ryhmän 3 näppäin. */
export const isMarkKey = (e: { key: string; code: string }): boolean =>
  e.code === 'Backquote' || ((e.key === '§' || e.key === '½') && !e.code.startsWith('Digit'));

export class MarkGesture {
  private down = false;
  private tap = -Infinity;                 // edellisen painalluksen hetki
  private click = { t: -Infinity, x: 0, y: 0 };
  private press: { x: number; y: number; stroke: 'none' | 'on' | 'over' } | null = null;

  /** Onko § pohjassa: vasen nappi kuuluu silloin merkeille eikä valinnalle tai käskyille. */
  get held(): boolean { return this.down; }
  /** Onko vasen nappi painettu § pohjassa, eikä sitä ole vielä nostettu. */
  get pressed(): boolean { return this.press !== null; }

  /** true = toinen nopea painallus: pingaa. Näppäimen toisto ei ole uusi painallus. */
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
    this.click.t = -Infinity;
    return this.stop();
  }
  /** Vasen nappi alas. null = § ei ole pohjassa, joten painallus kuuluu pelille. */
  mouseDown(x: number, y: number, now: number): 'press' | 'text' | null {
    if (!this.down) return null;
    this.tap = -Infinity; // § oli tällä kertaa piirtämistä varten
    const twice = now - this.click.t <= CLICK_MS && Math.hypot(x - this.click.x, y - this.click.y) <= CLICK_PX;
    this.click = { t: twice ? -Infinity : now, x, y };
    this.press = { x, y, stroke: twice ? 'over' : 'none' };
    return twice ? 'text' : 'press';
  }
  /** Palauttaa viivan alkupisteen, kun veto muuttuu viivaksi, ja true, kun viiva jatkuu. */
  mouseMove(x: number, y: number): { x: number; y: number } | boolean {
    const p = this.press;
    if (!p || p.stroke === 'over') return false;
    if (p.stroke === 'on') return true;
    if (Math.hypot(x - p.x, y - p.y) <= DRAG_PX) return false;
    p.stroke = 'on';
    this.click.t = -Infinity;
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
    this.tap = this.click.t = -Infinity;
    return drew;
  }
}
