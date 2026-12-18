// Alkuvalikon taustaklippien moottori omassa säikeessään: ottelut lasketaan täydellä nopeudella
// hidastamatta valikon piirtoa. Pääsäie (showcase.ts) saa viesteinä piirrettävät näkymät.
import { ShowcaseEngine, type EngineIn, type EngineOut } from './showcase-engine';

const scope = self as unknown as {
  postMessage(msg: EngineOut): void;
  onmessage: ((e: MessageEvent<EngineIn>) => void) | null;
};

// MessageChannel ajaa seuraavan kierroksen heti, kun saapuneet viestit on käsitelty (setTimeout(0) viivästyisi).
const channel = new MessageChannel();
let queued: (() => void) | null = null;
channel.port1.onmessage = () => {
  const fn = queued;
  queued = null;
  fn?.();
};

const engine = new ShowcaseEngine({
  post: (msg) => scope.postMessage(msg),
  schedule: (fn, delayMs) => {
    if (delayMs > 0) {
      setTimeout(fn, delayMs);
    } else {
      queued = fn;
      channel.port2.postMessage(null);
    }
  },
  sliceMs: 12,
});

scope.onmessage = (e) => engine.handle(e.data);
