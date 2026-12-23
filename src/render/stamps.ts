import { Sprite, type Container } from 'pixi.js';
import type { Art, ArtName } from './art';
import { U } from './ground';

/** Kuvia sarjana: käytetään uudelleen kuvasta toiseen. */
export class Stamps {
  private pool: Sprite[] = [];
  private used = 0;
  constructor(private art: Art, private layer: Container) {}
  pale = false; // vaalennettuina, kuten liittolaisen rakennus
  begin(): void { this.used = 0; }
  put(name: ArtName, x: number, y: number, scale = 1, alpha = 1, rotation = 0, tint = 0xffffff, blend: 'normal' | 'add' = 'normal', mirror = false): void {
    let s = this.pool[this.used];
    if (!s) { s = new Sprite(); this.pool.push(s); this.layer.addChild(s); }
    this.used++;
    const p = this.pale ? this.art.pale(name) : this.art.get(name);
    s.texture = p.texture; s.anchor.set(p.ax, p.ay);
    const k = (p.w * U * scale) / p.texture.width;
    s.position.set(x * U, y * U); s.scale.set(mirror ? -k : k, k);
    s.alpha = alpha; s.tint = tint; s.rotation = rotation; s.blendMode = blend; s.visible = true;
  }
  end(): void { for (let i = this.used; i < this.pool.length; i++) this.pool[i].visible = false; }
}
