// HTTP- ja WebSocket-palvelin yhdessä portissa.
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import { LIMITS, WS_PATH } from '../net/protocol';
import { serveFiles } from './files';
import { Hub, type HubOptions } from './hub';

export interface HostOptions extends HubOptions {
  port: number;
  address?: string;        // oletus: kaikki verkkoliitännät
  dist: string | null;     // valmis peli, null = vain pelipalvelin
  maxConnections?: number;
  pingMs?: number;         // yhteyden tarkistusväli; kolme vastaamatonta katkaisee
}
export interface Host { port: number; hub: Hub; close(): Promise<void> }

/** Vieras sivusto ei saa avata yhteyttä pelaajan selaimesta. Portti saa erota, jotta kehityspalvelin toimii. */
function sameSite(req: IncomingMessage): boolean {
  const { origin, host } = req.headers;
  if (!origin) return true; // ei selain
  try { return new URL(origin).hostname === new URL(`http://${host}`).hostname; } catch { return false; }
}

export async function startHost(o: HostOptions): Promise<Host> {
  const hub = new Hub(o), server = createServer(serveFiles(o.dist));
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.message, perMessageDeflate: false }); // näkymä on jo pakattu
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    if (req.url?.split('?', 1)[0] !== WS_PATH || !sameSite(req) || wss.clients.size >= (o.maxConnections ?? 200)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => accept(ws));
  });

  const accept = (ws: WebSocket): void => {
    let silent = 0;
    const link = hub.connect({
      send: (data) => { if (ws.readyState === WebSocket.OPEN) ws.send(data); },
      close: (code, reason) => ws.close(code, reason),
      get buffered() { return ws.bufferedAmount; },
    });
    const beat = setInterval(() => {
      if (++silent > 3) ws.terminate();
      else if (ws.readyState === WebSocket.OPEN) ws.send('{"t":"ping"}');
    }, o.pingMs ?? 5000);
    ws.on('message', (data, binary) => { silent = 0; link.message(binary ? '' : data.toString()); });
    ws.on('error', () => ws.terminate()); // esimerkiksi liian suuri viesti
    ws.on('close', () => { clearInterval(beat); link.closed(); });
  };

  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(o.port, o.address, ok); });
  return {
    port: (server.address() as AddressInfo).port, hub,
    close: () => new Promise((ok) => {
      hub.dispose();
      for (const c of wss.clients) c.terminate();
      server.close(() => ok());
      server.closeAllConnections();
    }),
  };
}
