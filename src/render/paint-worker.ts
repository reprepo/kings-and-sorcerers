// Maalaa atlaksen sivut omassa säikeessään, jottei valikon tai ottelun piirto nyi. Isoin yksittäinen kuva vie yli 100 ms.
import { paintSlot, type Slot } from './art';
import { newCanvas } from './pen';

export interface PageJob { size: number; pages: { slots: Slot[]; h: number }[] }
export interface PaintedPage { page: number; image: ImageBitmap }

const scope = self as unknown as {
  postMessage(msg: PaintedPage, transfer: Transferable[]): void;
  onmessage: ((e: MessageEvent<PageJob>) => void) | null;
};

scope.onmessage = (e) => {
  for (const [page, { slots, h }] of e.data.pages.entries()) {
    const [el, c] = newCanvas(e.data.size, h);
    for (const s of slots) paintSlot(c, s);
    const image = (el as unknown as OffscreenCanvas).transferToImageBitmap();
    scope.postMessage({ page, image }, [image]);
  }
};
