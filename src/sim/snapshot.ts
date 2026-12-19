// Tilan tallennus yksinpelin devmodeen. Simulaatio ja tekoälyt pitävät viittauksia samoihin olioihin sulkeumissaan,
// joten kopion sijaan jokaisen olion sisältö kirjataan ylös ja palautetaan samaan olioon: viittaukset pysyvät oikeina.
import { unbindChartBounds } from './chart';
import type { Chart } from './types';

type Typed = Uint8Array | Int32Array | Float64Array;
type Saved =
  | { kind: 'typed'; of: Typed; data: Typed }
  | { kind: 'array'; of: unknown[]; items: unknown[] }
  | { kind: 'map'; of: Map<unknown, unknown>; items: [unknown, unknown][] }
  | { kind: 'set'; of: Set<unknown>; items: unknown[] }
  | { kind: 'object'; of: Record<string, unknown>; keys: string[]; values: unknown[] };

const isObject = (v: unknown): v is object => typeof v === 'object' && v !== null;

/** Viimeisin kopio taulukosta. Muuttumaton taulukko (esim. yksikön kartta) ei vie uutta muistia joka tallennuksessa. */
const copies = new WeakMap<Typed, Typed>();
function copyOf(of: Typed): Typed {
  const old = copies.get(of);
  if (old && old.length === of.length) {
    let same = true;
    for (let i = 0; i < of.length; i++) if (old[i] !== of[i]) { same = false; break; }
    if (same) return old;
  }
  const copy = of.slice();
  copies.set(of, copy);
  return copy;
}

/** Kirjaa kaiken, mihin juurista pääsee. Palauttaa toiminnon, joka palauttaa sisällön samoihin olioihin. Sen voi kutsua monta kertaa. */
export function capture(roots: readonly object[]): () => void {
  const seen = new Set<object>(), todo: object[] = [], saved: Saved[] = [];
  const visit = (v: unknown): void => {
    if (!isObject(v) || seen.has(v)) return;
    seen.add(v);
    todo.push(v);
  };
  for (const r of roots) visit(r);
  while (todo.length > 0) {
    const o = todo.pop()!;
    if (ArrayBuffer.isView(o)) saved.push({ kind: 'typed', of: o as Typed, data: copyOf(o as Typed) });
    else if (o instanceof WeakMap || Object.isFrozen(o)) continue;
    else if (Array.isArray(o)) {
      saved.push({ kind: 'array', of: o, items: o.slice() });
      for (const v of o) visit(v);
    } else if (o instanceof Map) {
      saved.push({ kind: 'map', of: o, items: [...o] });
      for (const [k, v] of o) { visit(k); visit(v); }
    } else if (o instanceof Set) {
      saved.push({ kind: 'set', of: o, items: [...o] });
      for (const v of o) visit(v);
    } else {
      const keys: string[] = [], values: unknown[] = [];
      for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(o))) {
        if (!('value' in d) || !d.writable) continue; // laskettu kenttä ei ole tilaa
        keys.push(key);
        values.push(d.value);
        visit(d.value);
      }
      saved.push({ kind: 'object', of: o as Record<string, unknown>, keys, values });
    }
  }
  return () => { for (const s of saved) restore(s); };
}

function restore(s: Saved): void {
  switch (s.kind) {
    case 'typed': s.of.set(s.data); return;
    case 'array':
      s.of.length = 0;
      for (const v of s.items) s.of.push(v);
      return;
    case 'map':
      s.of.clear();
      for (const [k, v] of s.items) s.of.set(k, v);
      return;
    case 'set':
      s.of.clear();
      for (const v of s.items) s.of.add(v);
      return;
    case 'object': {
      const keep = new Set(s.keys);
      for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(s.of))) if ('value' in d && d.writable && !keep.has(key)) delete s.of[key];
      s.keys.forEach((k, i) => { s.of[k] = s.values[i]; });
      if (s.of.seenAt instanceof Int32Array && s.of.marks instanceof Map) unbindChartBounds(s.of as unknown as Chart); // chart.ts muistaa muuttuneen välin erikseen
    }
  }
}
