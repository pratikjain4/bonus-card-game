// One Durable Object = one Group Play room. It owns the room's state (see src/group/roomLogic.ts for the rules),
// keeps it in storage so it survives restarts, talks to the players' WebSockets and runs the room's timers.
//
// WebSockets use Cloudflare's "hibernation" API: the object can be swapped out of memory while everybody is idle
// and is woken by the next message, so a quiet room costs nothing.
import { DurableObject } from 'cloudflare:workers';
import { CLOSE, MAX_SPECTATORS, type ClientMsg, type HelloMsg, type ServerMsg } from '../../src/group/protocol';
import {
  IDLE_EXPIRY,
  addPerson,
  applyAction,
  createRoom,
  findSeatByToken,
  isAbandoned,
  schedule,
  step,
  viewFor,
  viewForSpectator,
  type RoomState,
} from '../../src/group/roomLogic';
import type { Env } from './index';

interface Attachment {
  seatId: string;
  /** A spectator (big screen): watches only, holds no seat. */
  spectator?: boolean;
}

const MAX_MESSAGE_BYTES = 2000;

/** A hard-to-guess secret that proves a browser owns a seat (so a refresh brings you back to your own seat). */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
}

export class Room extends DurableObject<Env> {
  private room: RoomState | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<RoomState>('room')) ?? null;
    });
    // "ping" from a browser is answered without waking the object up
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // ------------------------------------------------------------ entry points

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/init') {
      if (this.room) return new Response('exists', { status: 409 });
      const { code } = (await request.json()) as { code: string };
      this.room = createRoom(code, Date.now());
      await this.ctx.storage.put('room', this.room);
      await this.armAlarm();
      return new Response('ok');
    }

    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    // who the player is arrives in their first message (see webSocketMessage)
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string' || message.length > MAX_MESSAGE_BYTES) return;
    let msg: ClientMsg | HelloMsg;
    try {
      msg = JSON.parse(message) as ClientMsg | HelloMsg;
    } catch {
      return;
    }
    if (!msg || typeof msg.t !== 'string') return;

    const att = ws.deserializeAttachment() as Attachment | null;
    if (!att) {
      // not seated yet: the only thing a new connection may do is introduce itself
      if (msg.t === 'hello') await this.join(ws, String(msg.name ?? ''), String(msg.token ?? ''), (msg as HelloMsg).spectator === true, typeof (msg as HelloMsg).color === 'string' ? (msg as HelloMsg).color : undefined);
      return;
    }
    if (att.spectator) return; // a spectator may only watch
    if (!this.room || msg.t === 'hello') return;

    const result = applyAction(this.room, att.seatId, msg, { now: Date.now(), rng: Math.random, online: this.onlineSeats() });
    if (!result.ok) {
      this.send(ws, { t: 'error', msg: result.error });
      return;
    }
    await this.commit(result.room, msg.t === 'leave' ? att.seatId : null);
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code);
    } catch {
      /* already closed */
    }
    await this.afterDisconnect();
  }

  async webSocketError(): Promise<void> {
    await this.afterDisconnect();
  }

  /** Runs when the room's next automatic step is due (a bot's move, the end of a trick, ...) or when it has sat unused for too long. */
  async alarm(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    const connected = this.onlineSeats().size > 0;
    if (now - room.lastActive >= IDLE_EXPIRY) {
      await this.destroy(CLOSE.closed);
      return;
    }
    if (connected && room.due !== null && room.due <= now) {
      await this.commit(step(room, { now, rng: Math.random }), null);
      return;
    }
    await this.armAlarm();
  }

  // ------------------------------------------------------------ joining

  private async join(ws: WebSocket, name: string, token: string, spectator = false, color?: string): Promise<void> {
    const room = this.room;
    if (!room) {
      ws.close(CLOSE.notFound, 'Room not found');
      return;
    }
    if (spectator) {
      // watching changes nothing in the game: no seat, no effect on the timers or on when the room expires
      if (this.spectatorSockets().length >= MAX_SPECTATORS) {
        ws.close(CLOSE.unavailable, 'Too many screens are already watching this room');
        return;
      }
      ws.serializeAttachment({ seatId: '', spectator: true } satisfies Attachment);
      this.send(ws, { t: 'welcome', token: '', seatId: '' });
      this.broadcast();
      return;
    }
    const now = Date.now();
    const existing = findSeatByToken(room, token);
    if (existing) {
      ws.serializeAttachment({ seatId: existing.id } satisfies Attachment);
      this.send(ws, { t: 'welcome', token, seatId: existing.id });
      // a room that was paused with nobody connected restarts its timer, so a returning player is not rushed
      const resumed = room.due !== null && room.due <= now ? schedule(room, { now, rng: Math.random }) : room;
      await this.commit({ ...resumed, lastActive: now }, null);
      return;
    }
    const fresh = newToken();
    const added = addPerson(room, name, fresh, now, color);
    if (!added.ok) {
      ws.close(CLOSE.unavailable, added.error.slice(0, 100));
      return;
    }
    ws.serializeAttachment({ seatId: added.seatId } satisfies Attachment);
    this.send(ws, { t: 'welcome', token: fresh, seatId: added.seatId });
    await this.commit(added.room, null);
  }

  // ------------------------------------------------------------ state changes

  /** Stores the new state, tells the affected players, and sets the next timer. `leaverId` is a seat that chose to leave. */
  private async commit(next: RoomState, leaverId: string | null): Promise<void> {
    const prev = this.room;
    this.room = next;

    if (next.closed) {
      await this.destroy(CLOSE.hostLeft); // the host left: everybody is sent away
      return;
    }
    if (isAbandoned(next)) {
      await this.destroy(CLOSE.closed);
      return;
    }
    await this.ctx.storage.put('room', next);

    // a person whose seat was removed (they left, or the host removed them) is disconnected
    if (prev) {
      for (const seat of prev.seats) {
        if (seat.bot !== null) continue;
        const now = next.seats.find((s) => s.id === seat.id);
        if (now && now.bot === null) continue;
        for (const ws of this.sockets(seat.id)) {
          this.send(ws, { t: 'view', view: viewFor(next, seat.id, this.onlineSeats(), this.spectatorSockets().length) });
          ws.close(seat.id === leaverId ? CLOSE.left : CLOSE.kicked, seat.id === leaverId ? 'You left the room' : 'The host removed you');
        }
      }
    }
    await this.armAlarm();
    this.broadcast();
  }

  private async afterDisconnect(): Promise<void> {
    if (!this.room) return;
    await this.armAlarm();
    this.broadcast(); // so everybody sees who dropped out
  }

  private async destroy(code: number): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.close(code, code === CLOSE.hostLeft ? 'The host deleted the room' : 'Room closed');
      } catch {
        /* already closed */
      }
    }
    this.room = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  /**
   * One alarm serves two purposes: the room's next automatic step (only while somebody is connected, so an empty room pauses
   * instead of playing on by itself) and the clean-up of a room nobody has used for hours.
   */
  private async armAlarm(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const connected = this.onlineSeats().size > 0;
    const expiry = room.lastActive + IDLE_EXPIRY;
    const at = connected && room.due !== null ? Math.min(room.due, expiry) : expiry;
    await this.ctx.storage.setAlarm(Math.max(at, Date.now() + 1));
  }

  // ------------------------------------------------------------ sockets

  private sockets(seatId?: string): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => {
      if (ws.readyState !== WebSocket.READY_STATE_OPEN) return false;
      return seatId === undefined || (ws.deserializeAttachment() as Attachment | null)?.seatId === seatId;
    });
  }

  private onlineSeats(): Set<string> {
    const ids = new Set<string>();
    for (const ws of this.sockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (att && !att.spectator) ids.add(att.seatId);
    }
    return ids;
  }

  private spectatorSockets(): WebSocket[] {
    return this.sockets().filter((ws) => (ws.deserializeAttachment() as Attachment | null)?.spectator === true);
  }

  private send(ws: WebSocket, msg: ServerMsg): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* the connection is gone */
    }
  }

  /** Every player gets their own view of the room: other players' cards are never included. */
  private broadcast(): void {
    const room = this.room;
    if (!room) return;
    const online = this.onlineSeats();
    const watching = this.spectatorSockets().length;
    for (const ws of this.sockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (!att) continue;
      this.send(ws, { t: 'view', view: att.spectator ? viewForSpectator(room, online, watching) : viewFor(room, att.seatId, online, watching) });
    }
  }
}
