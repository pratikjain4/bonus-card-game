import { useCallback, useEffect, useRef, useState } from 'react';
import { roomSocketUrl } from './config';
import { CLOSE, type ClientMsg, type HelloMsg, type RoomView, type ServerMsg } from './protocol';

const tokenKey = (code: string) => `bonus-room-${code}`;
export const hasSeatToken = (code: string) => !!localStorage.getItem(tokenKey(code));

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
 * It reconnects by itself after a dropped connection, and takes the same seat back using the token the server gave.
 */
export function useRoom(code: string, name: string | null): RoomClient {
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

      ws.onopen = () => {
        lastHeard = Date.now();
        const hello: HelloMsg = { t: 'hello', name, token: localStorage.getItem(tokenKey(code)) ?? '' };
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
          localStorage.setItem(tokenKey(code), msg.token);
        } else if (msg.t === 'view') {
          attempt = 0;
          setView(msg.view);
          setStatus('open');
        } else if (msg.t === 'error') {
          setNotice(msg.msg);
          window.clearTimeout(noticeTimer.current);
          noticeTimer.current = window.setTimeout(() => setNotice(null), 4000);
        }
      };

      ws.onclose = (e) => {
        if (wsRef.current === ws) wsRef.current = null;
        if (stopped) return;
        const fatal = Object.values(CLOSE).includes(e.code as never);
        if (fatal) {
          // the room is gone, or this browser's seat is: the saved token is no use any more
          localStorage.removeItem(tokenKey(code));
          stopped = true;
          window.clearInterval(watchdog);
          setEnded({ code: e.code, reason: e.reason });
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

    // every 20 s: ping (answered without waking the room up) and drop a connection that has gone silent
    watchdog = window.setInterval(() => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - lastHeard > 55_000) ws.close();
      else ws.send('ping');
    }, 20_000);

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
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      window.clearInterval(watchdog);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [code, name]);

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
    leavingRef.current = true;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'leave' } satisfies ClientMsg));
    localStorage.removeItem(tokenKey(code));
  }, [code]);

  return { status, view, notice, ended, send, leave };
}
