import { MAP_SIZE, T, idx, inMap, mapSizeOf, type Chart } from './types';

export function emptyChart(size = MAP_SIZE): Chart {
  const area = size * size;
  return {
    terrain: new Uint8Array(area).fill(T.UNKNOWN),
    seenAt: new Int32Array(area).fill(-1),
    marks: new Map(),
    buildings: new Map(),
    mines: [],
  };
}

/** Piirtää oikean maaston ympyrään (ruudun keskipiste ratkaisee). Palauttaa, muuttuiko maasto. */
export function drawDisc(chart: Chart, truth: Uint8Array, x: number, y: number, r: number, tick: number): boolean {
  let changed = false;
  const N = mapSizeOf(chart.terrain);
  const y1 = Math.min(N - 1, Math.floor(y + r));
  const x1 = Math.min(N - 1, Math.floor(x + r));
  for (let ty = Math.max(0, Math.floor(y - r)); ty <= y1; ty++) {
    const dy = ty + 0.5 - y;
    for (let tx = Math.max(0, Math.floor(x - r)); tx <= x1; tx++) {
      const dx = tx + 0.5 - x;
      if (dx * dx + dy * dy > r * r) continue;
      const i = idx(tx, ty, N);
      if (chart.terrain[i] !== truth[i]) { chart.terrain[i] = truth[i]; changed = true; }
      chart.seenAt[i] = tick;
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

  for (let i = 0; i < into.terrain.length; i++) {
    if (sketch.seenAt[i] <= into.seenAt[i]) continue;
    into.seenAt[i] = sketch.seenAt[i];
    if (into.terrain[i] === sketch.terrain[i]) continue;
    if (into.terrain[i] === T.UNKNOWN) newTiles++;
    into.terrain[i] = sketch.terrain[i];
    changed = true;
  }
  return { newTiles, newMarks, changed };
}
