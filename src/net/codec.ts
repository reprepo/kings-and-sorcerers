// Näkymän pakkaaminen: lähetetään vain se, mikä muuttui edellisestä. Purettu näkymä on täsmälleen alkuperäinen,
// ja muuttumaton osa (esimerkiksi reitti) on vastaanottajalla sama olio kuin edellisessä näkymässä.
// Koodekki ei tunne GameView'n kenttiä nimeltä, joten uusi kenttä kulkee mukana ilman muutoksia tänne. Nimeltä
// tunnetaan vain ne, joiden arvon voi ennustaa: px, py (edellinen x, y), x, y (sama vauhti) ja seenAt (nykyinen askel).
import { ByteReader, ByteWriter, addUlps, ulpsBetween, unzigzag, zigzag } from './bytes';
import type { GameView } from '../sim/types';

type Obj = Record<string, unknown>;
type Bytes = Uint8Array | Int32Array;

// Arvon ensimmäinen luku: kaksi alinta bittiä kertovat lajin, loput ovat sisältöä.
const INT = 0, ULPS = 1, SEEN = 2, OTHER = 3; // SEEN = sama liukuluku on jo tässä viestissä
const NULL = 0, UNDEF = 1, TRUE = 2, FALSE = 3, RAW = 4, TEXT_NEW = 5, OBJ_NEW = 6, OBJ_DIFF = 7, ARR = 8, MAP = 9, TYPED = 10, TYPED_DIFF = 11, TEXT_ONCE = 12, FIRST_TEXT = 16;
// Taulukon vaiheet. MAKE: 0 = uusi arvo, 1 = muutos uusilla kentillä, 2+ = muutos tutuilla kentillä.
const COPY = 0, DRIFT = 1, SEEK = 2, MAKE = 3; // DRIFT = vain ennustetut muutokset
const LOOK_AHEAD = 12;    // näin kauas etsitään samaa alkiota, kun sillä ei ole tunnistetta
const TEXT_KEPT = 24;     // tätä pidemmät tekstit (loki) eivät jää sanastoon
const MAX_KEYS = 53;

interface Shape { id: number; keys: string[]; masks: Map<number, number>; list: number[] }

const isBytes = (v: unknown): v is Bytes => v instanceof Uint8Array || v instanceof Int32Array;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Map) && !isBytes(v);

/** Ensimmäinen eroava kohta alkaen kohdasta i, tai pituus. Kartan taulukot ovat isoja ja lähes aina samat, joten ne
 *  verrataan omissa silmukoissaan: yhteinen silmukka molemmille lajeille ja muille arvoille on monta kertaa hitaampi. */
function differs8(a: Uint8Array, b: Uint8Array, i: number): number {
  const n = a.length;
  if (n - i >= 64 && (a.byteOffset & 3) === 0 && (b.byteOffset & 3) === 0) {
    while ((i & 3) !== 0) { if (a[i] !== b[i]) return i; i++; }
    const words = n >> 2, p = new Int32Array(a.buffer, a.byteOffset, words), q = new Int32Array(b.buffer, b.byteOffset, words);
    let w = i >> 2;
    while (w < words && p[w] === q[w]) w++;
    i = w << 2;
  }
  while (i < n && a[i] === b[i]) i++;
  return i;
}
function differs32(a: Int32Array, b: Int32Array, i: number): number {
  const n = a.length;
  while (i < n && a[i] === b[i]) i++;
  return i;
}
/** Kumpikin samaa lajia ja yhtä pitkä. */
const differsAt = (a: Bytes, b: Bytes, i: number): number => (a instanceof Uint8Array ? differs8(a, b as Uint8Array, i) : differs32(a, b as Int32Array, i));

/** Ovatko arvot täsmälleen samat. */
export function same(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return Object.is(a, b);
  if (a === b) return true;
  if (isBytes(a)) {
    if (!isBytes(b) || a.constructor !== b.constructor || a.length !== b.length) return false;
    return differsAt(a, b, 0) === a.length;
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
    return true;
  }
  if (a instanceof Map) {
    if (!(b instanceof Map) || a.size !== b.size) return false;
    const other = b.entries();
    for (const [k, v] of a) { const [k2, v2] = other.next().value!; if (k !== k2 || !same(v, v2)) return false; }
    return true;
  }
  if (!isObj(b)) return false;
  let n = 0;
  for (const k in a) { if (!(k in b) || !same((a as Obj)[k], b[k])) return false; n++; }
  for (const _ in b) n--;
  return n === 0;
}

/** Alkion tunniste taulukossa, jos sillä on sellainen. */
const keyOf = (v: unknown): unknown => {
  if (!isObj(v)) return undefined;
  return v.key ?? v.id ?? v.seq ?? (Array.isArray(v.unitIds) ? v.unitIds[0] : undefined);
};

const pairs = (m: Map<unknown, unknown>): Obj[] => Array.from(m, ([key, value]) => ({ key, value }));

/** Se, mitä kumpikin pää muistaa viestistä toiseen. Pysyy samana molemmissa, koska viestit tulevat järjestyksessä. */
class Memory {
  protected shapes: Shape[] = [];
  protected byKeys = new Map<string, Shape>();
  protected byObject = new WeakMap<object, Shape>();
  protected tick = 0;
  protected lastTick = 0;

  protected shapeOf(o: Obj): Shape | undefined {
    return this.byObject.get(o) ?? this.byKeys.get(Object.keys(o).join());
  }
  protected addShape(keys: string[]): Shape {
    const s: Shape = { id: this.shapes.length, keys, masks: new Map(), list: [] };
    this.shapes.push(s);
    this.byKeys.set(keys.join(), s);
    return s;
  }
  protected addMask(s: Shape, mask: number): void { s.masks.set(mask, s.list.length); s.list.push(mask); }

  /** Arvo, joka kentällä on, jos mitään yllättävää ei tapahtunut. */
  protected expected(o: Obj, k: string): unknown {
    if (k === 'px' && 'x' in o) return o.x;
    if (k === 'py' && 'y' in o) return o.y;
    return k === 'seenAt' && o.seenAt === this.lastTick ? this.tick : o[k];
  }
  /** Luku, jonka lähellä kentän uusi arvo on, kun liike jatkuu samaan suuntaan. */
  protected guess(o: Obj, k: string): unknown {
    if (k === 'x' && typeof o.px === 'number') return (o.x as number) + ((o.x as number) - o.px);
    if (k === 'y' && typeof o.py === 'number') return (o.y as number) + ((o.y as number) - o.py);
    return this.expected(o, k);
  }
}

/** Lähettäjän kopion muoto kopiossa itsessään: WeakMap-kirjaus jokaiselle kopiolle joka askeleella oli pakkauksen
 *  raskaimpia osia. Symboli ei näy for-in-silmukoissa eikä Object.keysissä, joten vertailu ja muoto pysyvät samoina. */
const SHAPE = Symbol('muoto');

class Encoder extends Memory {
  private out = new ByteWriter();
  private texts = new Map<string, number>();
  private floats = new Map<number, number>();
  private floatCount = 0;

  /** Kirjoittaa arvon ja palauttaa siitä kopion, jota lähettäjä ei muuta. */
  encode(next: unknown, prev: unknown, tick: number): { bytes: Uint8Array<ArrayBuffer>; kept: unknown } {
    this.lastTick = this.tick;
    this.tick = tick;
    this.floats.clear();
    this.floatCount = 0;
    this.out.varint(tick);
    const kept = this.put(next, prev);
    return { bytes: this.out.take(), kept };
  }

  private code(c: number): void { this.out.varint(c * 4 + OTHER); }

  private put(v: unknown, prev: unknown): unknown {
    switch (typeof v) {
      case 'number': this.number(v, typeof prev === 'number' ? prev : 0); return v;
      case 'string': this.string(v); return v;
      case 'boolean': this.code(v ? TRUE : FALSE); return v;
      case 'undefined': this.code(UNDEF); return v;
      case 'object': break;
      default: throw new Error(`Tällaista arvoa ei voi lähettää: ${typeof v}`);
    }
    if (v === null) { this.code(NULL); return v; }
    if (isBytes(v)) return this.bytes(v, prev);
    if (Array.isArray(v)) { this.code(ARR); return this.array(v, Array.isArray(prev) ? prev : []); }
    if (v instanceof Map) {
      this.code(MAP);
      const list = this.array(pairs(v), prev instanceof Map ? pairs(prev) : []);
      return new Map(list.map((p) => [(p as Obj).key, (p as Obj).value]));
    }
    return this.object(v as Obj, prev);
  }

  private number(v: number, near: number): void {
    if (Number.isInteger(v) && Math.abs(v) <= 2 ** 40 && !Object.is(v, -0)) {
      this.out.varint(zigzag(v - (Number.isInteger(near) && Math.abs(near) <= 2 ** 40 ? near : 0)) * 4 + INT);
      return;
    }
    const seen = this.floats.get(v), ulps = Number.isFinite(v) && Number.isFinite(near) ? ulpsBetween(near, v) : null;
    const steps = ulps === null || Math.abs(ulps) >= 2 ** 49 ? Infinity : zigzag(ulps);
    if (seen !== undefined && this.floatCount - seen <= steps) { this.out.varint((this.floatCount - seen) * 4 + SEEN); return; }
    if (steps < Infinity) this.out.varint(steps * 4 + ULPS);
    else { this.code(RAW); this.out.f64(v); }
    if (!Object.is(v, -0)) this.floats.set(v, this.floatCount); // Map pitää nollia samoina
    this.floatCount++;
  }

  private string(s: string): void {
    const id = this.texts.get(s);
    if (id !== undefined) { this.code(FIRST_TEXT + id); return; }
    const keep = s.length <= TEXT_KEPT;
    this.code(keep ? TEXT_NEW : TEXT_ONCE);
    this.out.text(s);
    if (keep) this.texts.set(s, this.texts.size);
  }

  private object(v: Obj, prev: unknown): Obj {
    const old = isObj(prev) ? this.diffShape(v, prev) : null;
    if (old) {
      const mask = this.maskOf(v, prev as Obj, old), id = old.masks.get(mask);
      this.code(OBJ_DIFF);
      this.out.varint(id === undefined ? 0 : id + 1);
      if (id === undefined) this.newMask(old, mask);
      return this.fields(v, prev as Obj, old, mask);
    }
    const keys = Object.keys(v);
    let shape = this.byKeys.get(keys.join());
    this.code(OBJ_NEW);
    this.out.varint(shape ? shape.id + 1 : 0);
    if (!shape) {
      shape = this.addShape(keys);
      this.out.varint(keys.length);
      for (const k of keys) this.out.text(k);
    }
    const copy: Obj = {};
    for (const k of shape.keys) copy[k] = this.put(v[k], undefined);
    return this.keep(v, copy, shape);
  }
  /** Jäädytetty olio, jossa on vain yksinkertaisia arvoja, ei voi muuttua: kopion sijaan muistetaan se itse, ja
   *  seuraavalla kerralla se on samaa oliota vertaamalla heti ennallaan (esimerkiksi lumijäljet, joita on satoja). */
  private keep(v: Obj, copy: Obj, s: Shape): Obj {
    let kept = copy;
    if (Object.isFrozen(v)) {
      kept = v;
      for (const k of s.keys) if (typeof v[k] === 'object' && v[k] !== null) { kept = copy; break; }
    }
    if (kept === copy) (copy as Record<symbol, unknown>)[SHAPE] = s;
    else this.byObject.set(kept, s);
    return kept;
  }
  protected override shapeOf(o: Obj): Shape | undefined {
    return ((o as Record<symbol, unknown>)[SHAPE] as Shape | undefined) ?? super.shapeOf(o);
  }

  /** Muoto, jos uudessa on samat kentät kuin vanhassa. */
  private diffShape(v: Obj, prev: Obj): Shape | null {
    const s = this.shapeOf(prev);
    if (!s || s.keys.length > MAX_KEYS) return null;
    let n = 0;
    for (const k in v) { if (!(k in prev)) return null; n++; }
    return n === s.keys.length ? s : null;
  }
  private maskOf(v: Obj, prev: Obj, s: Shape): number {
    let mask = 0, bit = 1;
    for (const k of s.keys) { if (!same(this.expected(prev, k), v[k])) mask += bit; bit *= 2; }
    return mask;
  }
  private newMask(s: Shape, mask: number): void { this.out.varint(mask); this.addMask(s, mask); }
  /** Kopio edellisestä kuten purussa: sama muoto ja järjestys syntyvät kerralla, ja vain muuttuneet ja ennustetut kentät kirjoitetaan. */
  private fields(v: Obj, prev: Obj, s: Shape, mask: number): Obj {
    const copy: Obj = { ...prev };
    for (const k of s.keys) {
      if (mask % 2 === 1) copy[k] = this.put(v[k], this.guess(prev, k));
      else if (k === 'px' || k === 'py' || k === 'seenAt') copy[k] = this.expected(prev, k);
      mask = Math.floor(mask / 2);
    }
    return this.keep(v, copy, s);
  }

  private array(next: unknown[], prev: unknown[]): unknown[] {
    const copy: unknown[] = [];
    let at = 0, run = 0, runOp = COPY;
    let index: Map<unknown, number> | null = null;
    const flush = (): void => { if (run > 0) this.out.varint(run * 4 + runOp); run = 0; };
    const count = (op: number): void => { if (runOp !== op) flush(); runOp = op; run++; };
    this.out.varint(next.length);
    for (const v of next) {
      if (at < prev.length && prev[at] === v && typeof v === 'object') { count(COPY); copy.push(v); at++; continue; }
      const key = keyOf(v);
      let j = at < prev.length ? at : -1, equal = j >= 0 && same(prev[j], v);
      if (!equal && key !== undefined && (j < 0 || keyOf(prev[j]) !== key)) {
        index ??= new Map(prev.map((p, i) => [keyOf(p), i]));
        j = index.get(key) ?? -1;
        equal = j >= 0 && same(prev[j], v);
      } else if (!equal && key === undefined) {
        for (let i = at + 1; i < prev.length && i <= at + LOOK_AHEAD; i++) if (same(prev[i], v)) { j = i; equal = true; break; }
      }
      const old = j >= 0 ? prev[j] : undefined, shape = !equal && isObj(v) && isObj(old) ? this.diffShape(v, old) : null;
      if (!equal && !shape) {
        flush();
        this.out.varint(MAKE);
        copy.push(this.put(v, isObj(v) ? undefined : copy.at(-1)));
        continue;
      }
      if (j !== at) { flush(); this.out.varint(j * 4 + SEEK); }
      at = j + 1;
      if (equal) { count(COPY); copy.push(old); continue; }
      const mask = this.maskOf(v as Obj, old as Obj, shape!);
      if (mask === 0) count(DRIFT);
      else {
        flush();
        const id = shape!.masks.get(mask);
        this.out.varint((id === undefined ? 1 : id + 2) * 4 + MAKE);
        if (id === undefined) this.newMask(shape!, mask);
      }
      copy.push(this.fields(v as Obj, old as Obj, shape!, mask));
    }
    flush();
    return copy;
  }

  /** Vain muuttuneet kohdat: (ohita, pituus ja toisto, arvot). */
  private bytes(v: Bytes, prev: unknown): Bytes {
    const base = isBytes(prev) && prev.constructor === v.constructor && prev.length === v.length ? prev : null;
    this.code(base ? TYPED_DIFF : TYPED);
    this.out.u8(v instanceof Uint8Array ? 0 : 1);
    this.out.varint(v.length);
    const differs = (i: number): boolean => v[i] !== (base ? base[i] : 0);
    let done = 0, last = 0;
    for (let i = 0; i < v.length;) {
      if (!differs(i)) { i = base ? differsAt(v, base, i + 1) : i + 1; continue; }
      let end = i + 1, flat = true;
      while (end < v.length && v[end] === v[i]) end++;
      if (end - i < 4) { // ei kannata kirjoittaa toistona: otetaan mukaan seuraavat muuttuneet
        flat = false;
        for (end = i + 1; end < v.length && differs(end) && !(v[end] === v[end + 1] && v[end] === v[end + 2] && v[end] === v[end + 3]); end++);
      }
      this.out.varint(i - done + 1);
      this.out.varint((end - i) * 2 + (flat ? 1 : 0));
      for (let k = i; k < (flat ? i + 1 : end); k++) { this.out.signed(v[k] - last); last = v[k]; }
      done = i = end;
    }
    this.out.varint(0);
    return v.slice();
  }
}

class Decoder extends Memory {
  // Taulukon alkioiden muodot sen rinnalla: yksi muistettava taulukkoa kohti eikä jokaista yksikköä kohti erikseen.
  // Muodoton (undefined) löytyy tavalliseen tapaan (shapeOf), koska samat kentät ovat aina samaa muotoa.
  private arrayShapes = new WeakMap<unknown[], (Shape | undefined)[]>();
  private texts: string[] = [];
  private floats: number[] = [];
  private in = new ByteReader(new Uint8Array());

  decode(bytes: Uint8Array, prev: unknown): unknown {
    this.in = new ByteReader(bytes);
    this.lastTick = this.tick;
    this.tick = this.in.varint();
    this.floats.length = 0;
    const v = this.get(prev);
    if (!this.in.done) throw new Error('Viestissä on ylimääräistä.');
    return v;
  }

  private get(prev: unknown): unknown {
    const t = this.in.varint(), body = Math.floor(t / 4);
    const near = typeof prev === 'number' ? prev : 0;
    switch (t % 4) {
      case INT: return unzigzag(body) + (Number.isInteger(near) && Math.abs(near) <= 2 ** 40 ? near : 0);
      case ULPS: return this.float(addUlps(near, unzigzag(body)));
      case SEEN: return this.floats[this.floats.length - body];
    }
    if (body >= FIRST_TEXT) return this.texts[body - FIRST_TEXT];
    switch (body) {
      case NULL: return null;
      case UNDEF: return undefined;
      case TRUE: return true;
      case FALSE: return false;
      case RAW: return this.float(this.in.f64());
      case TEXT_ONCE: return this.in.text();
      case TEXT_NEW: { const s = this.in.text(); this.texts.push(s); return s; }
      case OBJ_NEW: return this.newObject();
      case OBJ_DIFF: { const s = this.shapeOf(prev as Obj)!, m = this.in.varint(); return this.fields(prev as Obj, s, m === 0 ? this.newMask(s) : s.list[m - 1]); }
      case ARR: return this.array(Array.isArray(prev) ? prev : []);
      case MAP: return new Map(this.array(prev instanceof Map ? pairs(prev) : []).map((p) => [(p as Obj).key, (p as Obj).value]));
      case TYPED: case TYPED_DIFF: return this.bytes(body === TYPED_DIFF ? prev as Bytes : null);
    }
    throw new Error('Viestiä ei voi lukea.');
  }
  private float(v: number): number { this.floats.push(v); return v; }

  private newObject(): Obj {
    const id = this.in.varint();
    let s = this.shapes[id - 1];
    if (id === 0) s = this.addShape(Array.from({ length: this.in.varint() }, () => this.in.text()));
    const o: Obj = {};
    for (const k of s.keys) o[k] = this.get(undefined);
    this.byObject.set(o, s);
    return o;
  }
  private newMask(s: Shape): number { const m = this.in.varint(); this.addMask(s, m); return m; }
  /** Kopio edellisestä, johon kirjoitetaan vain muuttuneet ja ennustetut kentät. Kopio syntyy samassa järjestyksessä ja
   *  samalla muodolla kuin edellinen, mikä on selvästi nopeampaa kuin olion kokoaminen kenttä kerrallaan. */
  private fields(prev: Obj, s: Shape, mask: number, remember = true): Obj { // remember = false: taulukko muistaa muodon
    const o: Obj = { ...prev };
    for (const k of s.keys) {
      if (mask % 2 === 1) o[k] = this.get(this.guess(prev, k));
      else if (k === 'px' || k === 'py' || k === 'seenAt') o[k] = this.expected(prev, k);
      mask = Math.floor(mask / 2);
    }
    if (remember) this.byObject.set(o, s);
    return o;
  }

  private array(prev: unknown[]): unknown[] {
    const n = this.in.varint(), out: unknown[] = [], shapes: (Shape | undefined)[] = [], before = this.arrayShapes.get(prev);
    const shapeAt = (i: number): Shape => before?.[i] ?? this.shapeOf(prev[i] as Obj)!;
    let at = 0;
    while (out.length < n) {
      const t = this.in.varint(), body = Math.floor(t / 4), op = t % 4;
      if (op === SEEK) at = body;
      else if (op === COPY) for (let i = 0; i < body; i++) { shapes.push(before?.[at]); out.push(prev[at++]); }
      else if (op === DRIFT) for (let i = 0; i < body; i++) { const s = shapeAt(at); shapes.push(s); out.push(this.fields(prev[at++] as Obj, s, 0, false)); }
      else if (body === 0) { shapes.push(undefined); out.push(this.get(out.at(-1))); }
      else { const s = shapeAt(at); shapes.push(s); out.push(this.fields(prev[at++] as Obj, s, body === 1 ? this.newMask(s) : s.list[body - 2], false)); }
    }
    this.arrayShapes.set(out, shapes);
    return out;
  }

  private bytes(base: Bytes | null): Bytes {
    const small = this.in.u8() === 0, n = this.in.varint();
    const out = base ? base.slice() : small ? new Uint8Array(n) : new Int32Array(n);
    let at = 0, last = 0;
    for (let skip = this.in.varint(); skip > 0; skip = this.in.varint()) {
      at += skip - 1;
      const head = this.in.varint(), len = Math.floor(head / 2);
      if (head % 2 === 1) { last += this.in.signed(); out.fill(last, at, at + len); at += len; }
      else for (let i = 0; i < len; i++) { last += this.in.signed(); out[at++] = last; }
    }
    return out;
  }
}

/** Lähettäjän pää. Jokaisella yhteydellä on oma, ja uusi yhteys alkaa tyhjästä. */
export class ViewEncoder {
  private encoder = new Encoder();
  private last: unknown = undefined;
  encode(view: GameView): Uint8Array<ArrayBuffer> {
    const { bytes, kept } = this.encoder.encode(view, this.last, view.tick);
    this.last = kept;
    return bytes;
  }
}

/** Vastaanottajan pää. Palautettuja näkymiä ei koskaan muuteta jälkikäteen. */
export class ViewDecoder {
  private decoder = new Decoder();
  private last: unknown = undefined;
  decode(bytes: Uint8Array): GameView { return (this.last = this.decoder.decode(bytes, this.last)) as GameView; }
}

/** Yksittäinen arvo, kuten piirros tai lopun paljastus, ilman edellistä. */
export const pack = (value: unknown): Uint8Array<ArrayBuffer> => new Encoder().encode(value, undefined, 0).bytes;
export const unpack = (bytes: Uint8Array): unknown => new Decoder().decode(bytes, undefined);
