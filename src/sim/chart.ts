import { MAP_SIZE, T, idx, inMap, mapSizeOf, type Chart } from './types';

export function emptyChart(size = MAP_SIZE): Chart {
  const area = size * size;
  return {
    terrain: new Uint8Array(area).fill(T.UNKNOWN),
    seenAt: new Int32Array(area).fill(-1),
    marks: new Map(),
    buildings: new Map(),
    mines: [],
    seaMines: new Map(),
  };
}

// Seurataan selkeästi tyhjennettyjen piirrosten muuttunutta indeksiväliä, jotta mergeChart ei käy koko karttaa läpi turhaan.
const chartBounds = new WeakMap<Chart, { min: number; max: number }>();

/** Tyhjentää olemassa olevan piirroksen uudelleenkäyttöä varten (ei uutta taulukkovarausta). */
export function clearChart(c: Chart): void {
  const b = chartBounds.get(c);
  if (b && b.max >= b.min) {
    c.terrain.fill(T.UNKNOWN, b.min, b.max + 1);
    c.seenAt.fill(-1, b.min, b.max + 1);
  } else if (!b) {
    c.terrain.fill(T.UNKNOWN);
    c.seenAt.fill(-1);
  }
  chartBounds.set(c, { min: c.terrain.length, max: -1 });
  c.marks.clear();
  c.buildings.clear();
  c.mines.length = 0;
  c.seaMines.clear();
}

/** Merkitsee kartan kokonaan käsiteltäväksi (kun siihen kirjoitetaan drawDiscin ohi). */
export function unbindChartBounds(c: Chart): void { chartBounds.delete(c); }

/** Kertoo, että karttaan kirjoitettiin nämä ruudut drawDiscin ohi: muuten ne jäisivät siirtämättä ja tyhjentämättä. */
export function coverTiles(c: Chart, tiles: readonly number[]): void {
  const b = chartBounds.get(c);
  if (b) for (const t of tiles) { if (t < b.min) b.min = t; if (t > b.max) b.max = t; }
}

/** Piirtää oikean maaston ympyrään (ruudun keskipiste ratkaisee). Palauttaa, muuttuiko maasto. */
export function drawDisc(chart: Chart, truth: Uint8Array, x: number, y: number, r: number, tick: number): boolean {
  let changed = false;
  const N = mapSizeOf(chart.terrain), r2 = r * r;
  const terrain = chart.terrain, seenAt = chart.seenAt;
  const y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(N - 1, Math.floor(y + r));
  const bounds = chartBounds.get(chart);
  for (let ty = y0; ty <= y1; ty++) {
    const dy = ty + 0.5 - y;
    const rem = r2 - dy * dy;
    if (rem < 0) continue;
    const span = Math.sqrt(rem);
    const x0 = Math.max(0, Math.ceil(x - span - 0.5));
    const x1 = Math.min(N - 1, Math.floor(x + span - 0.5));
    if (x0 > x1) continue;
    const row = ty * N;
    if (bounds) {
      if (row + x0 < bounds.min) bounds.min = row + x0;
      if (row + x1 > bounds.max) bounds.max = row + x1;
    }
    for (let tx = x0; tx <= x1; tx++) {
      const i = row + tx;
      if (terrain[i] !== truth[i]) { terrain[i] = truth[i]; changed = true; }
      seenAt[i] = tick;
    }
  }
  return changed;
}

/** Milloin kartan tekijä näki paikan viimeksi. -1 = ei koskaan. */
const seenAtPoint = (chart: Chart, x: number, y: number): number => {
  const N = mapSizeOf(chart.terrain);
  const tx = Math.floor(x), ty = Math.floor(y);
  return inMap(tx, ty, N) ? chart.seenAt[idx(tx, ty, N)] : -1;
};

/**
 * Siirtää piirroksen kartalle. Uudempi tieto voittaa.
 * changed koskee maastoa ja merkintöjä, ei pelkkää seenAt-ajan päivittymistä.
 */
export function mergeChart(into: Chart, sketch: Chart): { newTiles: number; newMarks: number; changed: boolean } {
  let newTiles = 0, newMarks = 0, changed = false;

  // Merkinnät ensin, koska vertailu tarvitsee kartan vanhat seenAt-ajat.
  for (const [id, mark] of into.marks) {
    if (!sketch.marks.has(id) && seenAtPoint(sketch, mark.x, mark.y) > mark.tick) {
      into.marks.delete(id);
      changed = true;
    }
  }
  for (const [id, b] of into.buildings) {
    if (!sketch.buildings.has(id) && seenAtPoint(sketch, b.x + b.size / 2, b.y + b.size / 2) > b.tick) { into.buildings.delete(id); changed = true; }
  }
  for (const [id, b] of sketch.buildings) {
    const old = into.buildings.get(id);
    if (old ? b.tick <= old.tick : seenAtPoint(into, b.x + b.size / 2, b.y + b.size / 2) > b.tick) continue;
    if (!old || old.kind !== b.kind) changed = true;
    into.buildings.set(id, { ...b });
  }
  for (const m of sketch.mines) {
    const i = into.mines.findIndex((o) => o.tile === m.tile), old = i >= 0 ? into.mines[i] : undefined;
    if (old ? m.tick <= old.tick : seenAtPoint(into, m.x + 1, m.y + 1) > m.tick) continue;
    if (!old || old.gold !== m.gold || old.workers !== m.workers) changed = true;
    if (i >= 0) into.mines[i] = { ...m }; else into.mines.push({ ...m });
  }
  for (const [id, mark] of sketch.marks) {
    const old = into.marks.get(id);
    if (old) {
      if (mark.tick <= old.tick) continue;
    } else {
      // Kartta tietää jo, että paikka on sen jälkeen nähty tyhjänä.
      if (seenAtPoint(into, mark.x, mark.y) > mark.tick) continue;
      newMarks++;
    }
    into.marks.set(id, { ...mark });
    changed = true;
  }

  for (const [id, m] of sketch.seaMines) {
    if (into.seaMines.has(id)) continue;
    into.seaMines.set(id, { ...m });
    newMarks++;
    changed = true;
  }

  const intoTerrain = into.terrain, intoSeen = into.seenAt;
  const skTerrain = sketch.terrain, skSeen = sketch.seenAt;
  const bounds = chartBounds.get(sketch);
  const start = bounds ? bounds.min : 0;
  const end = bounds ? bounds.max : intoTerrain.length - 1;
  for (let i = start; i <= end; i++) {
    const st = skSeen[i];
    if (st <= intoSeen[i]) continue;
    intoSeen[i] = st;
    const cell = skTerrain[i];
    if (intoTerrain[i] === cell) continue;
    if (intoTerrain[i] === T.UNKNOWN) newTiles++;
    intoTerrain[i] = cell;
    changed = true;
  }
  return { newTiles, newMarks, changed };
}
