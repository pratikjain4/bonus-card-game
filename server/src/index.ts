// The front door of the Group Play server. It only does three things:
//   POST /api/rooms            makes a new room and returns its 8-character code
//   GET  /api/rooms/CODE/ws    upgrades to a WebSocket that is handed to that room's Durable Object
//   GET  /api/health           a plain "is it running" check
// Everything about a game itself lives in the Room Durable Object (room.ts).
import { CODE_ALPHABET, CODE_LENGTH, isRoomCode, normalizeRoomCode } from '../../src/group/protocol';
import { Room } from './room';

export { Room };

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  /** Comma separated list of websites allowed to use this server; "*" allows all. */
  ALLOWED_ORIGINS?: string;
}

/** A random room code, drawn uniformly (values that would make some letters likelier are thrown away). */
function newRoomCode(): string {
  const limit = 256 - (256 % CODE_ALPHABET.length);
  let code = '';
  while (code.length < CODE_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(CODE_LENGTH * 2))) {
      if (b < limit && code.length < CODE_LENGTH) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
    }
  }
  return code;
}

function originAllowed(origin: string | null, env: Env): boolean {
  const list = (env.ALLOWED_ORIGINS ?? '*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.includes('*')) return true;
  if (!origin) return false;
  return list.some((pattern) => {
    if (!pattern.includes('*')) return pattern === origin;
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-z0-9-]+');
    return new RegExp(`^${escaped}$`, 'i').test(origin);
  });
}

function corsHeaders(origin: string | null, env: Env): HeadersInit {
  if (!origin || !originAllowed(origin, env)) return { Vary: 'Origin' };
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

const json = (body: unknown, status: number, extra: HeadersInit = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...extra } });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const cors = corsHeaders(origin, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (url.pathname === '/api/health') return json({ ok: true }, 200, cors);

    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      if (!originAllowed(origin, env)) return json({ error: 'This website may not create rooms.' }, 403, cors);
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = newRoomCode();
        const room = env.ROOMS.get(env.ROOMS.idFromName(code));
        const made = await room.fetch('https://room/init', { method: 'POST', body: JSON.stringify({ code }) });
        if (made.ok) return json({ code }, 200, cors);
        if (made.status !== 409) break; // 409 = that code is taken (astronomically unlikely): draw another
      }
      return json({ error: 'Could not create a room. Please try again.' }, 500, cors);
    }

    const ws = url.pathname.match(/^\/api\/rooms\/([^/]+)\/ws$/);
    if (ws) {
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'Expected a WebSocket connection.' }, 426, cors);
      if (!originAllowed(origin, env)) return json({ error: 'This website may not join rooms.' }, 403, cors);
      const code = normalizeRoomCode(decodeURIComponent(ws[1]));
      // a malformed code never reaches (or creates) a Durable Object
      if (!isRoomCode(code)) return json({ error: 'Room not found.' }, 404, cors);
      return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
    }

    return json({ error: 'Not found.' }, 404, cors);
  },
} satisfies ExportedHandler<Env>;
