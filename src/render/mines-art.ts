// Merimiinan ja kartan miinamerkin kuvat. Vain art.ts käyttää näitä.
import { Pen, type Ctx } from './pen';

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
