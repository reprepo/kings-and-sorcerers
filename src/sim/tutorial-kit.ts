// Tutoriaalien yhteiset apurit: luvat, kartan piirto, rakentamisen ja koulutuksen nopeutus, varojen ja ruoan täydennys,
// vapaan rakennuspaikan haku ja jäältä pelastaminen. Perusteet: tutorial.ts, Erikoisjoukot: tutorial-special.ts,
// Saaristo: tutorial-sea.ts.
import { observeOwn, syncHoldings } from './belief';
import { addBuilding, finishBuilding, foodCap, queuedFood } from './buildings';
import { BUILDINGS, TRAINING, autoUnlocked, canPromoteIn } from './data';
import {
  T, TPS, idx, inMap,
  type BuildingKind, type CommandSpec, type ProductKind, type SpellKind, type TutorialCommandKey, type TutorialPermissions, type UnitKind, type Vec,
} from './types';
import { offGround } from './units';
import { vec, type World } from './world';

export const ALL_COMMANDS: readonly TutorialCommandKey[] = [
  'move', 'attack', 'fight', 'stop',
  'gather', 'assist', 'repair',
  'stance', 'queue', 'formation', 'patrol',
  'returnHome', 'follow', 'query', 'burrow', 'land', 'pigeon',
  'forgeSketch', 'forgeLetter', 'release', 'looks',
  'trap', 'mine',
];
/** Toiminnot, jotka avautuvat vain Erikoisjoukoissa (tutorial-special.ts). */
const SPECIAL_COMMANDS: readonly TutorialCommandKey[] = ['shieldWall'];

/** Tavalliset sotilaat, jotka koulutetaan parakeissa. */
export const COMBAT_SOLDIERS: ReadonlySet<UnitKind> = new Set(['swordsman', 'spearman', 'archer', 'cavalry']);

export function makePermissions(
  buildings: BuildingKind[],
  products: ProductKind[],
  spells: SpellKind[],
  cmds: readonly TutorialCommandKey[],
): TutorialPermissions {
  const commands = {} as Record<TutorialCommandKey, boolean>;
  for (const k of [...ALL_COMMANDS, ...SPECIAL_COMMANDS]) commands[k] = false;
  for (const k of cmds) commands[k] = true;
  return { buildings, products, spells, commands };
}

/** Kuuluuko käsky vaiheen lupiin: rakennukset, loitsut, automaattitilat, ylennys ja joukkojen omat toiminnot. Koskee myös jonon vaiheita. */
export function orderAllowed(perms: TutorialPermissions, spec: CommandSpec): boolean {
  const { commands: c } = perms;
  const locked = (s: Pick<CommandSpec, 'kind' | 'building' | 'spell'>): boolean =>
    (s.kind === 'promote' && !canPromoteIn(perms))
    || (s.kind === 'mine' && !c.mine)
    || (s.kind === 'build' && s.building !== undefined && !perms.buildings.includes(s.building))
    || (s.kind === 'cast' && s.spell !== undefined && !perms.spells.includes(s.spell));
  if (locked(spec) || spec.then?.some(locked) || (spec.autocast && !autoUnlocked(perms, spec.autocast.spell))) return false;
  return !((spec.shieldWall !== undefined && !c.shieldWall) || (spec.burrow !== undefined && !c.burrow) || (spec.land !== undefined && !c.land)
    || (spec.pigeon && !c.pigeon) || ((spec.trap !== undefined || spec.trapAll !== undefined) && !c.trap));
}

/** Käsin tehdyn kartan piirtotyökalut. */
export interface MapBrush {
  set(x: number, y: number, tile: number): void;
  rect(x0: number, y0: number, x1: number, y1: number, tile: number): void;
  disc(cx: number, cy: number, r: number, tile: number): void;
}
export function mapBrush(terrain: Uint8Array, N: number): MapBrush {
  const set = (x: number, y: number, tile: number): void => {
    if (inMap(x, y, N)) terrain[idx(x, y, N)] = tile;
  };
  return {
    set,
    rect(x0, y0, x1, y1, tile) {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, tile);
    },
    disc(cx, cy, r, tile) {
      const r2 = r * r;
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
        for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
          if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r2) set(x, y, tile);
        }
      }
    },
  };
}

/** Nopeuttaa pelaajan rakentamista ja kouluttamista (~2,5×), jotta odottelu jää lyhyeksi. Kutsutaan joka askeleella. */
export function speedUpWork(w: World, owner = 0): void {
  for (const b of w.buildings) {
    if (b.owner !== owner || b.hp <= 0) continue;
    if (!b.done && b.builders > 0) {
      const extra = (1.5 * b.builders) / (BUILDINGS[b.kind].seconds * TPS);
      b.progress = Math.min(0.999, b.progress + extra);
      b.hp = Math.min(b.maxHp, b.hp + b.maxHp * extra);
    }
    if (b.done && b.queue.length > 0) {
      const q = b.queue[0]!;
      if (q.left > 2) q.left -= 2;
    }
  }
}

/** Nostaa pelaajan varat vähintään annettuun määrään. */
export function ensureFunds(w: World, gold: number, wood: number): void {
  const p0 = w.players[0]!;
  if (p0.gold < gold) p0.gold = gold;
  if (p0.wood < wood) p0.wood = wood;
  if (p0.belief) syncHoldings(w, p0.belief);
}

/** Pelaajan käyttämä ruoka, myös maksettu osa koulutusjonoista. */
export function foodUsed(w: World): number {
  let used = queuedFood(w, 0);
  for (const u of w.units) {
    if (u.owner !== 0 || u.dead || u.thrall) continue;
    used += (TRAINING as Partial<Record<UnitKind, { food: number }>>)[u.kind]?.food ?? 0;
  }
  return used;
}

/** Jos ruokatila ei riitä, pystyttää valmiita maatiloja pisteen near lähelle (enintään limit kerralla). */
export function ensureFoodRoom(w: World, need: number, near: Vec, limit = 4): void {
  for (let guard = 0; guard < limit; guard++) {
    if (foodCap(w, 0) - foodUsed(w) >= need) break;
    const spot = findFreeBuildSpot(w, 'farm', near);
    finishBuilding(w, addBuilding(w, 0, 'farm', spot.x, spot.y));
  }
  const p0 = w.players[0]!;
  if (p0.belief) { observeOwn(w, p0.belief); syncHoldings(w, p0.belief); }
}

/** Lähin vapaa ruohoalue, johon rakennus mahtuu. */
export function findFreeBuildSpot(w: World, kind: BuildingKind, near: Vec): Vec {
  const N = w.mapSize, size = BUILDINGS[kind].size;
  const gx = Math.floor(near.x), gy = Math.floor(near.y);
  for (let r = 0; r <= 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = gx + dx, y = gy + dy;
        if (!inMap(x, y, N) || !inMap(x + size - 1, y + size - 1, N)) continue;
        let ok = true;
        for (let oy = 0; oy < size && ok; oy++) {
          for (let ox = 0; ox < size && ok; ox++) {
            const t = idx(x + ox, y + oy, N);
            if (w.ground[0]![t] !== T.GRASS || w.occupied[t] !== 0) ok = false;
          }
        }
        if (ok) return { x, y };
      }
    }
  }
  return { x: gx, y: gy };
}

/** Siirtää jäälle jääneet maajoukot lähimmälle turvalliselle rantaruudulle ennen kesän sulatusta. */
export function rescueUnitsFromIce(w: World): void {
  const N = w.mapSize, ground = w.ground[0]!;
  for (const u of w.units) {
    if (u.dead || offGround(u) || u.burrowed) continue;
    const tx = Math.floor(u.x), ty = Math.floor(u.y);
    if (!inMap(tx, ty, N) || ground[idx(tx, ty, N)] !== T.ICE) continue;
    let best: Vec | null = null, bestD = Infinity;
    for (let r = 1; r <= 8 && !best; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = tx + dx, ny = ty + dy;
          if (!inMap(nx, ny, N)) continue;
          const tile = ground[idx(nx, ny, N)];
          if (tile !== T.GRASS && tile !== T.BRIDGE) continue;
          const d = (nx + 0.5 - u.x) ** 2 + (ny + 0.5 - u.y) ** 2;
          if (d < bestD) { bestD = d; best = { x: nx + 0.5, y: ny + 0.5 }; }
        }
      }
    }
    if (best) {
      u.x = u.px = best.x;
      u.y = u.py = best.y;
      if (!u.active) u.post = vec(u);
    }
  }
}
