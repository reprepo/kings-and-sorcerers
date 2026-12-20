// Kings and Sorcerers -pelin viestinvälittäjä: Cloudflare Worker ja yksi Durable Object huonetta kohti.
// Se ei laske peliä eikä tallenna sitä. Muistissa on vain huoneen luojan avain, jotta koodia ei voi kaapata.
import { DurableObject } from 'cloudflare:workers';
import { HOST_GRACE_MS, RELAY_CLOSE, RELAY_CODE, RELAY_PATH } from '../../src/net/relay-wire';
import { enterAsGuest, enterAsHost, fromGuest, fromHost, guestLeft, hostLost, type Line, type Owner, type RoomContext } from './room';

interface Env { ROOMS: DurableObjectNamespace<Room>; ORIGINS: string }

const plain = (text: string, status: number): Response => new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/') return plain('Kings and Sorcerers relay', 200);
    const code = url.pathname.startsWith(RELAY_PATH) ? url.pathname.slice(RELAY_PATH.length) : '';
    if (!RELAY_CODE.test(code)) return plain('Not found', 404);
    if (req.headers.get('upgrade') !== 'websocket') return plain('Expected a WebSocket', 426);
    // Vain oman pelin sivut saavat käyttää ilmaiskiintiötä.
    if (!env.ORIGINS.split(',').map((o) => o.trim()).includes(req.headers.get('origin') ?? '')) return plain('Forbidden', 403);
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
  },
} satisfies ExportedHandler<Env>;

const HOST = 'host', GUEST = 'guest';

export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  private open(tag: string): WebSocket[] { return this.ctx.getWebSockets(tag).filter((w) => w.readyState === WebSocket.OPEN); }
  private line(ws: WebSocket | undefined): Line | null {
    if (!ws) return null;
    // Yhteys voi sulkeutua juuri ennen lähetystä: siitä kerrotaan webSocketClose-kutsulla.
    return { send: (d) => { try { ws.send(d); } catch { /* suljettu */ } }, close: (c, r) => { try { ws.close(c, r); } catch { /* suljettu */ } } };
  }
  private readonly room: RoomContext = {
    host: () => this.line(this.open(HOST)[0]),
    guest: (id) => this.line(this.open(`g${id}`)[0]),
    guests: () => this.open(GUEST).map((w) => this.line(w)!),
    owner: () => this.ctx.storage.get<Owner>('owner'),
    setOwner: async (o) => {
      if (!o) { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); return; }
      await this.ctx.storage.put('owner', o);
      if (o.lostAt === null) await this.ctx.storage.deleteAlarm(); else await this.ctx.storage.setAlarm(o.lostAt + HOST_GRACE_MS + 1_000);
    },
    now: () => Date.now(),
  };

  override async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url), key = url.searchParams.get('host'), { 0: client, 1: server } = new WebSocketPair();
    const refuse = (close: number, say: string | null = null): Response => {
      server.accept();
      if (say) server.send(say);
      server.close(close, '');
      return new Response(null, { status: 101, webSocket: client });
    };
    if (key !== null) {
      if (await enterAsHost(this.room, key) !== 'ok') return refuse(RELAY_CLOSE.taken);
      this.ctx.acceptWebSocket(server, [HOST]);
      server.send('ready');
    } else {
      const entry = await enterAsGuest(this.room, url.searchParams.has('again'));
      if (!entry.ok) return refuse(entry.close, entry.say);
      const id = crypto.getRandomValues(new Uint32Array(1))[0]!;
      this.ctx.acceptWebSocket(server, [GUEST, `g${id}`]);
      this.room.host()?.send(`+${id}`);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  private guestId(ws: WebSocket): number { return Number(this.ctx.getTags(ws).find((t) => /^g\d+$/.test(t))?.slice(1)); }
  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    if (this.ctx.getTags(ws).includes(HOST)) await fromHost(this.room, data); else fromGuest(this.room, this.guestId(ws), data);
  }
  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, ''); } catch { /* jo suljettu */ }
    if (!this.ctx.getTags(ws).includes(HOST)) guestLeft(this.room, this.guestId(ws));
    else if (!this.room.host()) await hostLost(this.room); // uusi yhteys on voinut jo korvata tämän
  }
  override async webSocketError(ws: WebSocket): Promise<void> { await this.webSocketClose(ws, 1006); }
  /** Luoja ei palannut: huoneesta ei jää mitään. */
  override async alarm(): Promise<void> { if (!this.room.host()) await this.ctx.storage.deleteAll(); }
}
