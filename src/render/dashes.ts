// Pyöreäpäisten viivanpätkien piirto isoille määrille. Graphics laskisi jokaisen pään kolmiot uudelleen joka kuvassa: sadan laivan
// seurantaviivoissa se vei suurimman osan kuvan ajasta. Tässä kolmiot ovat aina samat ja kuvassa vaihtuvat vain pisteiden paikat.
import { Mesh, MeshGeometry, Texture } from 'pixi.js';

const ARC = 8;                       // kolmioita pyöreässä päässä
const POINTS = 2 * (ARC + 1);        // pisteitä pätkässä: kaksi puoliympyrää
const COS = Array.from({ length: ARC + 1 }, (_, i) => Math.cos(Math.PI / 2 + (i * Math.PI) / ARC));
const SIN = Array.from({ length: ARC + 1 }, (_, i) => Math.sin(Math.PI / 2 + (i * Math.PI) / ARC));

export class Dashes {
  readonly view: Mesh;
  private room = 0;                  // montako pätkää mahtuu
  private used = 0;
  private shown = 0;                 // montako pätkää edellisessä kuvassa
  private at = new Float32Array(0);

  constructor() {
    this.view = new Mesh({ geometry: new MeshGeometry({ positions: this.at, uvs: new Float32Array(0), indices: new Uint32Array(0) }), texture: Texture.WHITE });
    this.view.geometry.batchMode = 'no-batch';
    this.view.visible = false;
  }

  begin(): void { this.used = 0; }

  add(x0: number, y0: number, x1: number, y1: number, width: number): void {
    if (this.used === this.room) this.grow();
    const len = Math.hypot(x1 - x0, y1 - y0) || 1, r = width / 2, ux = ((x1 - x0) / len) * r, uy = ((y1 - y0) / len) * r, at = this.at;
    let o = this.used++ * POINTS * 2;
    for (let i = 0; i <= ARC; i++) { at[o++] = x0 + ux * COS[i]! - uy * SIN[i]!; at[o++] = y0 + uy * COS[i]! + ux * SIN[i]!; }
    for (let i = 0; i <= ARC; i++) { at[o++] = x1 - ux * COS[i]! + uy * SIN[i]!; at[o++] = y1 - uy * COS[i]! - ux * SIN[i]!; }
  }

  end(color: number, alpha: number): void {
    this.view.visible = this.used > 0;
    if (!this.used && !this.shown) return;
    // Käyttämättömät pätkät litistetään yhteen pisteeseen, jolloin niistä ei piirry mitään.
    if (this.used < this.shown) this.at.fill(0, this.used * POINTS * 2, this.shown * POINTS * 2);
    this.shown = this.used;
    this.view.tint = color; this.view.alpha = alpha;
    this.view.geometry.getBuffer('aPosition').update();
  }

  private grow(): void {
    this.room = Math.max(64, this.room * 2);
    const at = new Float32Array(this.room * POINTS * 2), indices = new Uint32Array(this.room * (POINTS - 2) * 3);
    at.set(this.at);
    for (let d = 0, o = 0; d < this.room; d++) for (let i = 1; i < POINTS - 1; i++) { indices[o++] = d * POINTS; indices[o++] = d * POINTS + i; indices[o++] = d * POINTS + i + 1; }
    this.at = at;
    const g = this.view.geometry;
    g.positions = at; g.uvs = new Float32Array(at.length); g.indices = indices;
  }
}
