// Merisodan tehosteiden kuvat: vesipatsas, vaahtorengas, palava hylky, ilmatorjunnan savutuprahdus,
// kuninkaan viiri laivan mastossa ja lippulaivan vahvistuksen merkki. Vain art.ts käyttää näitä.
import { INK } from './drawings';
import { Pen, rand, type Ctx, type Pt } from './pen';

/** Vesipatsaiden kehyksiä (eri muotoisia). */
export const SPLASHES = 2;

/** Tykinkuulan tai räjähdyksen nostama vesipatsas: vaahtoinen pylväs, sivuille roiskuvat pisarat ja tumma pohja. Pohja kohdassa 64, 116. */
export function drawSplash(c: Ctx, v: number): void { // 128 x 128
  const r = rand(900 + v * 13), p = new Pen(c, 900 + v, '#2e5a70', 0.7);
  // Tumma vesi pylvään juurella ja rengas
  p.oval(64, 114, 44, 11, 'rgba(30,70,92,.35)', 0);
  p.oval(64, 113, 40, 9, null, 3.2, 'rgba(255,255,255,.85)');
  // Pylväs: kolme kieltä, keskimmäinen korkein
  const tongue = (x: number, top: number, w: number, lean: number): Pt[] => [
    [x - w, 114], [x - w * 0.8 + lean * 0.3, 80], [x - w * 0.45 + lean * 0.7, top + 14], [x + lean, top], [x + w * 0.5 + lean * 0.7, top + 16], [x + w * 0.8 + lean * 0.3, 82], [x + w, 114],
  ];
  const tall = v ? 18 : 10;
  p.shape(tongue(46, 52 + r() * 8, 12, -10), 'rgba(222,242,250,.92)', 2.6, '#4d7f98', 0.8);
  p.shape(tongue(84, 56 + r() * 8, 12, 10), 'rgba(222,242,250,.92)', 2.6, '#4d7f98', 0.8);
  p.shape(tongue(64, tall, 16, 0), 'rgba(246,252,255,.97)', 3, '#4d7f98', 0.8);
  // Varjo pylvään oikealla puolella
  p.shape([[68, 108], [72, 60], [70, tall + 18], [76, 62], [78, 110]], 'rgba(120,170,196,.45)', 0, INK, 0.7);
  // Sinkoilevat pisarat
  for (let i = 0; i < 11; i++) {
    const a = -Math.PI * (0.12 + 0.76 * r()), d = 30 + r() * 30, x = 64 + Math.cos(a) * d * 1.2, y = 70 + Math.sin(a) * d * 0.9, s = 2.4 + r() * 3.2;
    p.oval(x, y, s, s * 1.25, '#f4fbff', 1.6, '#4d7f98');
  }
}

/** Vaahtorengas veden pinnalla (iskun jälkeen leviävä). 128 x 64, keskellä. */
export function drawFoam(c: Ctx): void {
  const p = new Pen(c, 912, '#ffffff', 1.2);
  p.oval(64, 32, 58, 24, null, 4.4, 'rgba(255,255,255,.85)');
  p.oval(64, 33, 48, 18, null, 2, 'rgba(255,255,255,.5)');
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2, x = 64 + Math.cos(a) * 56, y = 32 + Math.sin(a) * 23; p.oval(x, y, 3.4, 2.2, 'rgba(255,255,255,.8)', 0); }
}

/** Palava hylynkappale kelluu: lankku, savuava pää ja liekki. 96 x 64, vesiraja kohdassa 48, 44. */
export function drawWreck(c: Ctx, v: number): void {
  const r = rand(920 + v), p = new Pen(c, 920 + v, INK, 0.6);
  p.oval(48, 46, 40, 8, 'rgba(30,60,80,.3)', 0);
  const tilt = v ? -6 : 5;
  p.shape([[10, 40 + tilt], [80, 36 - tilt], [84, 44 - tilt], [12, 48 + tilt]], '#6b4a2c', 3, INK, 0.1);
  p.line([[20, 44 + tilt * 0.7], [72, 40 - tilt * 0.7]], 1.6, 'rgba(40,22,10,.6)');
  if (v) p.shape([[52, 36], [58, 14], [64, 36]], '#7a5733', 2.6, INK, 0.1);
  // Liekki
  const fx = v ? 30 : 64;
  p.shape([[fx - 10, 40], [fx - 12, 26], [fx - 4, 30], [fx - 2, 12 + r() * 4], [fx + 5, 26], [fx + 11, 18], [fx + 10, 40]], '#f28a24', 2.2, '#7a2a0e', 0.6);
  p.shape([[fx - 5, 40], [fx - 4, 30], [fx + 1, 24], [fx + 5, 32], [fx + 6, 40]], '#ffe08a', 0, INK, 0.6);
  p.oval(48, 46, 34, 4, null, 2.4, 'rgba(255,255,255,.75)');
}

/** Kuninkaan viiri: pieni kultainen kruunu punaisella viirillä tangon päässä. Tangon tyvi kohdassa 20, 92. 80 x 96. */
export function drawKingBanner(c: Ctx): void {
  const p = new Pen(c, 930, '#33200f', 0.5);
  p.line([[20, 92], [20, 8]], 6.4, '#33200f', 0); p.line([[20, 92], [20, 8]], 3, '#9a6a3a', 0);
  p.oval(20, 8, 5, 5, '#e8b93a', 2.4);
  // Hulmuava viiri
  p.shape([[22, 14], [74, 22], [60, 34], [76, 46], [22, 50]], '#c4302a', 3.4, '#33200f', 0.35);
  // Kruunu viirissä
  p.shape([[30, 44], [29, 26], [37, 34], [44, 22], [51, 34], [59, 26], [58, 44]], '#f2c94a', 2.6, '#33200f', 0.05);
  for (const x of [29, 44, 59]) p.oval(x, x === 44 ? 21 : 25, 2.6, 2.6, '#fff3c0', 1.4);
}

/** Lippulaivan vahvistus: kultainen kolmoisnuoli (chevron), jonka kärki osoittaa ylös. 64 x 48, keskellä. */
export function drawAuraMark(c: Ctx): void {
  const p = new Pen(c, 940, '#5b3a10', 0.4);
  for (const [y, w] of [[34, 5.4], [22, 4.4]] as const) {
    p.line([[14, y + 8], [32, y - 6], [50, y + 8]], w + 3.4, '#5b3a10', 0);
    p.line([[14, y + 8], [32, y - 6], [50, y + 8]], w, '#f4c443', 0);
  }
}
