// Testisivun näkymä navy: merisodan tehosteet. Hävittäjälaiva, ilmatorjuntalaiva ja lippulaiva ampuvat, taistelulaiva pommittaa
// rantaa, tulilaiva räjähtää, sukellusvene sukeltaa ja nousee, kuningas on kuljetuksen kyydissä ja valittu lippulaiva näyttää
// vahvistuksensa. Talvella (&winter) rannoilla on jääreunus, jonka läpi laiva rikkoo railoa.
import { ICE_RIM } from '../src/sim/data';
import { MAP_SIZE, T, type ClimateView, type HitView, type IceBreakView, type Vec } from '../src/sim/types';
import type { Extra, Kit } from './render-2b';

const N = MAP_SIZE;

/** Laivan tykin isku, joka osuu heti (render.ts ei lennätä sitä ammuksena). */
type Instant = HitView & { instant?: true };

export function navyScene(k: Kit, selected: Set<number>): Extra {
  const { view, truth, own, foe, build, movers, boss } = k;
  const winter = k.q.has('winter');
  view.mapKind = 'archipelago';
  // Pohjoisessa oma ranta, etelässä vihollisen saari; välissä salmi.
  for (let y = 50; y < 100; y++) for (let x = 40; x < N; x++) {
    const i = y * N + x;
    truth[i] = y < 58 || (y > 88 && x > 70) ? T.GRASS : T.WATER;
  }
  if (winter) { // jääreunus kummankin rannan edessä; laivan reitti on railo
    for (let y = 50; y < 100; y++) for (let x = 40; x < N; x++) {
      const i = y * N + x;
      if (truth[i] !== T.WATER) continue;
      const d = Math.min(y - 57, x > 70 ? 89 - y : 99);
      if (d <= ICE_RIM) truth[i] = T.ICE;
    }
  }
  for (let i = 0; i < N * N; i++) view.chart.terrain[i] = truth[i] ?? T.UNKNOWN;
  if (winter) view.climate = {
    seasons: true, dayNight: false, season: 'winter', seasonTick: 100, seasonLeft: 9999, weather: 'clear', isNight: false, dayTick: 0, dayPhase: 0.2,
    nightFactor: 0, thawWarning: false, thawLeft: 0, sightMul: 1, lightMul: 1, commandMul: 1,
  } as ClimateView;
  build('shipyard', 50, 55);
  boss.x = boss.px = 58; boss.y = boss.py = 54;

  // Omat laivat
  const fighter = own('fighterShip', 61, 72), aa = own('antiAirShip', 62, 67), flag = own('flagship', 66, 70), battle = own('battleship', 76, 66);
  const transport = own('transportShip', 46, 74, { cargo: [boss.id] });
  const sub = own('submarine', 84, 72);
  const breaker = own('fighterShip', 50, 60, { state: 'moving' });
  boss.aboard = transport.id; boss.x = boss.px = transport.x; boss.y = boss.py = transport.y;
  selected.add(flag.id);
  // Viholliset
  const foeShip = foe('transportShip', 56, 76), foeFlag = foe('fighterShip', 70, 78), bomber = foe('bomber', 62, 62);
  const fire = foe('fireShip', 79, 75);
  const shore = { x: 82, y: 92 };
  k.build('farm', 80, 91);
  movers.push({ u: bomber, path: (t) => ({ x: 60 + Math.cos(t * 0.5) * 3, y: 62 + Math.sin(t * 0.5) * 1.2 }) });
  movers.push({ u: breaker, path: (t) => ({ x: 48 + ((t * 1.4) % 22), y: 59.5 }) });
  const at = (u: { x: number; y: number }): Vec => ({ x: u.x, y: u.y });
  let lastBreak = -1;
  return {
    after: (t) => {
      // Sukellusvene sukeltaa ja nousee neljän sekunnin välein.
      sub.submerged = Math.floor(t / 4) % 2 === 1 ? true : undefined;
      boss.x = transport.x; boss.y = transport.y;
      view.commandAreas.push({ x: flag.x, y: flag.y, px: flag.px, py: flag.py, r: 8 });
      // Railo: rikottu jää muuttuu vedeksi laivan edellä.
      const breaks: IceBreakView[] = [];
      if (winter) {
        const tx = Math.floor(breaker.x + 0.8), ty = Math.floor(breaker.y);
        for (const yy of [ty]) {
          const i = yy * N + tx;
          if (truth[i] === T.ICE && i !== lastBreak) { truth[i] = T.WATER; view.chart.terrain[i] = T.WATER; view.liveTerrain[i] = T.WATER; breaks.push({ x: tx + 0.5, y: yy + 0.5, drowned: 0, lead: true }); }
        }
        if (breaks.length) { view.chartVersion++; view.liveTerrainVersion++; }
      }
      view.iceBreaks = breaks;
    },
    hits: (tick) => {
      const out: Instant[] = [], f = k.q.has('often') ? 4 : 1; // &often: tehosteet tiheämmin (hidas ohjelmistopiirto)
      const every = (n: number, at: number): boolean => tick % Math.ceil(n / f) === at % Math.ceil(n / f);
      if (every(28, 2)) out.push({ kind: 'cannon', from: at(fighter), to: at(foeShip), splash: 0, instant: true });
      if (every(36, 10)) out.push({ kind: 'cannon', from: at(flag), to: at(foeFlag), splash: 0, instant: true });
      if (every(10, 4)) out.push({ kind: 'cannon', from: at(flag), to: { x: 66, y: 57 }, splash: 0.75 }); // nopea maakanuuna
      if (every(22, 6)) out.push({ kind: 'cannon', from: at(aa), to: at(bomber), splash: 0, instant: true });
      if (every(31, 15)) out.push({ kind: 'cannon', from: at(foeFlag), to: { x: flag.x - 1.4, y: flag.y + 1.1 }, splash: 0, instant: true }); // ohi: vesipatsas
      if (every(70, 20)) out.push({ kind: 'cannon', from: at(battle), to: (tick / 70) % 2 < 1 ? shore : { x: 74, y: 80 }, splash: 1.2 });
      if (every(120, 60)) out.push({ kind: 'fireball', from: at(fire), to: at(fire), splash: 2, instant: true });
      return out;
    },
  };
}
