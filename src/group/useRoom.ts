import { useCallback, useEffect, useRef, useState } from 'react';
import { roomSocketUrl } from './config';
import { CLOSE, type ClientMsg, type HelloMsg, type RoomView, type ServerMsg } from './protocol';

/** The colour this browser last chose for itself in Group Play. */
export const COLOR_KEY = 'bonus-group-color';
const tokenKey = (code: string) => `bonus-room-${code}`;
export const hasSeatToken = (code: string) => !!localStorage.getItem(tokenKey(code));

/** An unknown room code is looked for this many more times, this far apart, before it is called missing. */
const MISS_RETRIES = 3;
const MISS_RETRY_MS = 1200;

/** `ended.code` when the server could not be reached at all (never connected, several tries). */
export const UNREACHABLE = 0;
const UNREACHABLE_TRIES = 4;
const CONNECT_TIMEOUT_MS = 8000;

export type RoomStatus = 'connecting' | 'open' | 'reconnecting' | 'ended';

export interface RoomClient {
  status: RoomStatus;
  /** The latest state of the room (kept while reconnecting, so the table does not blink away). */
  view: RoomView | null;
  /** A refused move, shown briefly (e.g. "It is not your turn."). */
  notice: string | null;
  /** Set when the room cannot be used any more: it does not exist, the game has started, you were removed, ... */
  ended: { code: number; reason: string } | null;
  send: (msg: ClientMsg) => void;
  /** Leaves the room for good (your seat goes to a bot, or is freed in the lobby). */
  leave: () => void;
}

/**
 * Keeps a WebSocket to a room open. Pass `name = null` to wait (e.g. while the person is still typing their name).
 * With `spectator` the connection only watches (a big screen): it takes no seat and never touches this browser's seat token.
 * It reconnects by itself after a dropped connection, and takes the same seat back using the token the server gave.
 */
export function useRoom(code: string, name: string | null, spectator = false): RoomClient {
  const [status, setStatus] = useState<RoomStatus>('connecting');
  const [view, setView] = useState<RoomView | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ended, setEnded] = useState<RoomClient['ended']>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const leavingRef = useRef(false);
  const noticeTimer = useRef(0);

  useEffect(() => {
    if (name === null) return;
    let stopped = false;
    let attempt = 0;
    let missTries = 0; // times in a row the server said "no such room" before we ever got in
    let seenView = false;
    let failedTries = 0; // connections in a row that never even opened, before we ever got in
    let retryTimer = 0;
    let watchdog = 0;
    let lastHeard = Date.now();
    leavingRef.current = false;
    setStatus('connecting');
    setEnded(null);

    const connect = () => {
      if (stopped) return;
      window.clearTimeout(retryTimer);
      const ws = new WebSocket(roomSocketUrl(code));
      wsRef.current = ws;
      let opened = false;
      // a connection that hangs without ever opening counts as a failed try
      const hang = window.setTimeout(() => { if (!opened) ws.close(); }, CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        opened = true;
        window.clearTimeout(hang);
        lastHeard = Date.now();
        const hello: HelloMsg = { t: 'hello', name, token: spectator ? '' : (localStorage.getItem(tokenKey(code)) ?? ''), ...(spectator ? { spectator: true } : { color: localStorage.getItem(COLOR_KEY) ?? undefined }) };
        ws.send(JSON.stringify(hello));
      };

      ws.onmessage = (e) => {
        lastHeard = Date.now();
        if (typeof e.data !== 'string' || e.data === 'pong') return;
        let msg: ServerMsg;
        try {
          msg = JSON.parse(e.data) as ServerMsg;
        } catch {
          return;
        }
        if (msg.t === 'welcome') {
          if (!spectator) localStorage.setItem(tokenKey(code), msg.token);
        } else if (msg.t === 'view') {
          attempt = 0;
          seenView = true;
          setView(msg.view);
          setStatus('open');
        } else if (msg.t === 'error') {
          setNotice(msg.msg);
          window.clearTimeout(noticeTimer.current);
          noticeTimer.current = window.setTimeout(() => setNotice(null), 4000);
        }
      };

      ws.onclose = (e) => {
        window.clearTimeout(hang);
        if (wsRef.current === ws) wsRef.current = null;
        if (stopped) return;
        if (e.code === CLOSE.notFound && !seenView && missTries < MISS_RETRIES) {
          // maybe the room is only just being made (or the network hiccuped): look again a few times before giving up
          missTries++;
          setStatus('connecting');
          retryTimer = window.setTimeout(connect, MISS_RETRY_MS);
          return;
        }
        const fatal = Object.values(CLOSE).includes(e.code as never);
        if (fatal) {
          // the room is gone, or this browser's seat is: the saved token is no use any more
          if (!spectator) localStorage.removeItem(tokenKey(code));
          stopped = true;
          window.clearInterval(watchdog);
          setEnded({ code: e.code, reason: e.reason });
          setStatus('ended');
          return;
        }
        if (!opened && !seenView && ++failedTries >= UNREACHABLE_TRIES) {
          stopped = true;
          window.clearInterval(watchdog);
          setEnded({ code: UNREACHABLE, reason: 'Could not reach the game server.' });
          setStatus('ended');
          return;
        }
        // a dropped connection: try again, quickly at first
        setStatus('reconnecting');
        retryTimer = window.setTimeout(connect, Math.min(8000, 700 * 2 ** attempt++));
      };
      ws.onerror = () => {
        /* onclose follows and handles it */
      };
    };

    // every 10 s: ping (answered without waking the room up) and drop a connection that has gone silent
    watchdog = window.setInterval(() => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - lastHeard > 25_000) ws.close(); // a phone that lost signal often never sees the close
      else ws.send('ping');
    }, 10_000);

    // coming back to the tab (or the network) should not wait for the next retry
    const wake = () => {
      if (document.visibilityState === 'hidden' || stopped) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        attempt = 0;
        connect();
      } else if (ws.readyState === WebSocket.OPEN && Date.now() - lastHeard > 30_000) {
        ws.send('ping');
      }
    };
    // the phone says it has no network: show "Reconnecting…" at once, and retry the moment it is back
    const lost = () => {
      if (stopped || !seenView) return;
      setStatus('reconnecting');
      wsRef.current?.close();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    window.addEventListener('offline', lost);

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      window.clearInterval(watchdog);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', lost);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [code, name, spectator]);

  const send = useCallback((msg: ClientMsg) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    else {
      setNotice('You are offline right now. Trying to reconnect…');
      window.clearTimeout(noticeTimer.current);
      noticeTimer.current = window.setTimeout(() => setNotice(null), 3000);
    }
  }, []);

  const leave = useCallback(() => {
    if (spectator) return; // a spectator has no seat to give up (and must not touch this browser's own seat token)
    leavingRef.current = true;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'leave' } satisfies ClientMsg));
    localStorage.removeItem(tokenKey(code));
  }, [code, spectator]);

  return { status, view, notice, ended, send, leave };
}
