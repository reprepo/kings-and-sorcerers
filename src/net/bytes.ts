// Tavujen kirjoittaminen ja lukeminen. Yhteistä koodia: ei Nodea eikä DOMia.

const TWO32 = 2 ** 32;
const scratch = new DataView(new ArrayBuffer(8));

export class ByteWriter {
  private buf = new Uint8Array(4096);
  private len = 0;

  private room(n: number): void {
    if (this.len + n <= this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.len + n));
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }
  u8(v: number): void { this.room(1); this.buf[this.len++] = v; }
  /** Luku 0..2^53, pienet yhteen tavuun. */
  varint(v: number): void {
    this.room(8);
    while (v >= 128) { this.buf[this.len++] = (v % 128) | 128; v = Math.floor(v / 128); }
    this.buf[this.len++] = v;
  }
  signed(v: number): void { this.varint(zigzag(v)); }
  f64(v: number): void {
    this.room(8);
    scratch.setFloat64(0, v);
    for (let i = 0; i < 8; i++) this.buf[this.len++] = scratch.getUint8(i);
  }
  text(s: string): void {
    this.varint(s.length);
    for (let i = 0; i < s.length; i++) this.varint(s.charCodeAt(i));
  }
  /** Kirjoitetut tavut. Kirjoittaja tyhjenee. */
  take(): Uint8Array<ArrayBuffer> {
    const out = this.buf.slice(0, this.len);
    this.len = 0;
    return out;
  }
}

export class ByteReader {
  private at = 0;
  constructor(private buf: Uint8Array) {}
  get done(): boolean { return this.at >= this.buf.length; }
  u8(): number {
    if (this.at >= this.buf.length) throw new Error('Viesti loppui kesken.');
    return this.buf[this.at++];
  }
  varint(): number {
    let v = 0, scale = 1;
    for (;;) {
      const b = this.u8();
      v += (b & 127) * scale;
      if (b < 128) return v;
      scale *= 128;
      if (scale > 2 ** 56) throw new Error('Liian pitkä luku.');
    }
  }
  signed(): number { return unzigzag(this.varint()); }
  f64(): number {
    for (let i = 0; i < 8; i++) scratch.setUint8(i, this.u8());
    return scratch.getFloat64(0);
  }
  text(): string {
    const n = this.varint();
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.varint());
    return s;
  }
}

export const zigzag = (v: number): number => (v < 0 ? -v * 2 - 1 : v * 2);
export const unzigzag = (v: number): number => (v % 2 === 1 ? -(v + 1) / 2 : v / 2);

/** Montako liukuluvun pykälää on a:sta b:hen, tai null, jos luvut ovat kaukana toisistaan. */
export function ulpsBetween(a: number, b: number): number | null {
  scratch.setFloat64(0, a);
  const ah = scratch.getInt32(0), al = scratch.getUint32(4);
  scratch.setFloat64(0, b);
  const high = scratch.getInt32(0) - ah;
  return Math.abs(high) > 2 ** 16 ? null : high * TWO32 + (scratch.getUint32(4) - al);
}

export function addUlps(a: number, ulps: number): number {
  scratch.setFloat64(0, a);
  const low = scratch.getUint32(4) + ulps, carry = Math.floor(low / TWO32);
  scratch.setInt32(0, scratch.getInt32(0) + carry);
  scratch.setUint32(4, low - carry * TWO32);
  return scratch.getFloat64(0);
}
