// Huoneen luojan palvelin omassa säikeessään: simulaatio, tekoälyt, näkymien pakkaus ja liikenne muille pelaajille.
// Raskaskaan askel ei pysäytä luojan kuvaa, eikä taustalle jäänyt välilehti hidasta muiden peliä.
import { createHost, type HostConfig, type HostIn, type HostOut } from './host-link';
import type { HostSocket } from './host-socket';

const scope = self as unknown as {
  postMessage(m: HostOut, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<HostIn>) => void) | null;
};
let socket: HostSocket | null = null;

function start(config: HostConfig): void {
  const s = createHost(config, (will) => scope.postMessage({ t: 'will', will }));
  socket = s;
  s.onmessage = ({ data }) => { if (typeof data === 'string') scope.postMessage({ t: 'data', data }); else scope.postMessage({ t: 'data', data }, [data]); };
  s.onclose = ({ code }) => scope.postMessage({ t: 'close', code });
}
scope.onmessage = ({ data: m }) => {
  switch (m.t) {
    case 'start': start(m.config); break;
    case 'send': socket?.send(m.raw); break;
    // Lopullisesti sulkeutuvan sivun palvelin ei saa jäädä vastaamaan vieraille: close kertoo heille, ja ottelu jää talteen.
    case 'unload': if (m.final) socket?.close(); else socket?.unload(); break;
    case 'flush': socket?.flush(); break;
    case 'close': socket?.close(); scope.postMessage({ t: 'done' }); break;
  }
};
