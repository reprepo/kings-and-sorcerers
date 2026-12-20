// Merimiinan, kartan miinamerkin ja heinäkuorman kuvat. Vain art.ts käyttää näitä.
import { Pen, rand, type Ctx, type Pt } from './pen';

export type MineLook = 'own' | 'foe' | 'ink';
const CASE: Record<MineLook, readonly [string, string, string]> = { // runko, kiilto, viiva
  own: ['#4a5d6b', '#8fa6b5', '#172028'], foe: ['#6b3a33', '#b5776b', '#25100d'], ink: ['rgba(0,0,0,0)', 'rgba(0,0,0,0)', '#4d2317'],
};

/** Piikikäs pallo, joka kelluu puoliksi vedessä. Keskikohta 48, 46. */
export function drawSeaMine(c: Ctx, look: MineLook): void { // 96 x 88
  const [body, shine, ink] = CASE[look], p = new Pen(c, 960, ink, look === 'ink' ? 1.1 : 0.5), bare = look === 'ink';
  if (!bare) p.oval(48, 60, 34, 10, 'rgba(22,50,66,.35)', 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2, x = Math.cos(a), y = Math.sin(a);
    p.line([[48 + x * 19, 44 + y * 19], [48 + x * 29, 44 + y * 29]], 6, ink);
    p.oval(48 + x * 30, 44 + y * 30, 3.6, 3.6, bare ? null : shine, 2.2);
  }
  p.oval(48, 44, 21, 21, bare ? null : body, bare ? 4.4 : 3.4);
  if (bare) { p.line([[40, 36], [56, 52]], 4); p.line([[56, 36], [40, 52]], 4); return; }
  p.oval(41, 36, 7, 5, shine, 0);
  // Vesiraja
  p.line([[20, 60], [34, 65], [48, 62], [62, 65], [77, 60]], 3.6, 'rgba(255,255,255,.8)');
}

/** Heinäkuorma: kupolimainen keko ja sen päällä seiväs. Maan raja kohdassa 64, 100. */
export function drawHay(c: Ctx): void { // 128 x 116
  const r = rand(970), p = new Pen(c, 970, '#5a3f16', 0.9);
  p.oval(64, 100, 50, 11, 'rgba(40,30,12,.35)', 0);
  p.line([[66, 30], [70, 6]], 5, '#5a3f16');
  p.shape([[16, 98], [20, 70], [36, 42], [62, 22], [90, 40], [108, 70], [112, 98], [64, 106]], '#dcb551', 3.4, '#5a3f16', 0.8);
  p.shape([[70, 102], [84, 70], [78, 34], [90, 42], [107, 70], [111, 97]], 'rgba(150,104,30,.4)', 0, '#5a3f16', 0.8);
  const straw = (x0: number, y0: number, x1: number, y1: number, col: string): void => p.line([[x0, y0], [(x0 + x1) / 2 + 2, (y0 + y1) / 2], [x1, y1]] as Pt[], 2, col);
  for (let i = 0; i < 26; i++) {
    const t = r(), side = (r() - 0.5) * 2, y = 40 + t * 54, w = 10 + t * 34, x = 64 + side * w;
    straw(x, y, x + side * 7, y + 9 + r() * 5, i % 3 ? '#a57c28' : '#f4dc92');
  }
  for (const x of [14, 30, 96, 112]) straw(x, 94, x + (x < 64 ? -7 : 7), 102, '#b98d33');
}
