// Group Play: friends on their own phones or laptops in one room. The server (server/) deals the cards and checks every move;
// this file is the lobby, the "create / join a room" screens, and the adapter that feeds the shared table (GameView).
import { useEffect, useMemo, useRef, useState } from 'react';
import { QrCode } from './QrCode';
import { QrScanner, cameraAvailable } from './QrScanner';
import { Bot, Camera, Check, Copy, Crown, LogOut, Share2, Tv, UserMinus, WifiOff } from 'lucide-react';
import { useAllowPullToRefresh } from '../play/usePullToRefresh';
import { useWakeLock } from '../game/useWakeLock';
import { setSoundEnabled } from '../game/sound';
import { ConfirmModal } from '../components/ConfirmModal';
import { ColorPicker } from '../play/ColorPicker';
import { HowToPlay } from '../play/HowToPlay';
import { HowItWorks, hasSeenHowItWorks } from '../play/HowItWorks';
import { GameView } from '../play/GameView';
import { SuitIcon } from '../play/SuitIcon';
import { PlayFooter, Topbar } from '../play/Topbar';
import type { Seat } from '../play/types';
import { createRoomOnServer, inviteLink, SERVER_URL, watchLink } from './config';
import { hydrateHand } from './hydrate';
import {
  CLOSE,
  CODE_LENGTH,
  GROUP_BOT_LEVELS,
  MAX_NAME_LENGTH,
  MAX_ROOM_PLAYERS,
  MIN_ROOM_PLAYERS,
  isRoomCode,
  normalizeRoomCode,
  type RoomView,
} from './protocol';
import { PLAYER_COLORS } from '../game/bonusRules';
import { COLOR_KEY, hasSeatToken, UNREACHABLE, useRoom, type RoomClient } from './useRoom';
import './group.css';

const NAME_KEY = 'bonus-play-name';
const readyKey = (code: string) => `bonus-room-ready-${code}`;
const BOT_LABEL = { basic: 'Basic', intermediate: 'Intermediate', expert: 'Expert' } as const;
/** Set when a room could not be found, so the Group Play screen can say so after sending the person back. */
const GONE_KEY = 'bonus-group-notice';
const GONE_COUNTDOWN_S = 5; // seconds shown counting down
const GONE_HOLD_MS = 1000; // then it stays this long at 0 before going back

// ---------------------------------------------------------------- create / join

/** Your colour for Group Play: remembered in this browser, a random one the first time. */
function useColorPref(): [string, (c: string) => void] {
  const [color, setColor] = useState(() => {
    const saved = localStorage.getItem(COLOR_KEY);
    const c = saved && PLAYER_COLORS.includes(saved) ? saved : PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)];
    localStorage.setItem(COLOR_KEY, c);
    return c;
  });
  return [color, (c) => { localStorage.setItem(COLOR_KEY, c); setColor(c); }];
}

export function GroupHome({ onRoom, onWatch, onBack }: { onRoom: (code: string) => void; onWatch: (code: string) => void; onBack: () => void }) {
  useAllowPullToRefresh();
  const [name, setName] = useState(() => (localStorage.getItem(NAME_KEY) ?? '').slice(0, MAX_NAME_LENGTH));
  const [color, setColor] = useColorPref();
  const [code, setCode] = useState('');
  const [mode, setMode] = useState<'join' | 'create' | 'watch'>('join');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [found, setFound] = useState(''); // a room code that was scanned while no name was typed yet
  const [error, setError] = useState(() => {
    const gone = sessionStorage.getItem(GONE_KEY) ?? '';
    sessionStorage.removeItem(GONE_KEY);
    return gone;
  });

  const enter = (roomCode: string) => {
    localStorage.setItem(NAME_KEY, name.trim());
    sessionStorage.setItem(readyKey(roomCode), '1'); // the name has been given: go straight in
    onRoom(roomCode);
  };

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      enter(await createRoomOnServer());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
      setBusy(false);
    }
  };

  const join = () => {
    const c = normalizeRoomCode(code);
    if (!isRoomCode(c)) {
      setError('Room codes are 5 letters, like abcde.');
      return;
    }
    enter(c);
  };

  // a big screen: no name and no seat, it only watches
  const watch = () => {
    const c = normalizeRoomCode(code);
    if (!isRoomCode(c)) {
      setError('Room codes are 5 letters, like abcde.');
      return;
    }
    onWatch(c);
  };

  const codeField = (
    <label className="pg-field">
      <span>Room code</span>
      <input
        className="gp-code-input"
        value={code}
        maxLength={CODE_LENGTH}
        placeholder="Enter 5-letter room code, like abcde"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => { setCode(e.target.value.toLowerCase().replace(/[^a-z]/g, '').slice(0, CODE_LENGTH)); setError(''); }}
        onKeyDown={(e) => e.key === 'Enter' && code.trim() && (mode === 'watch' ? watch() : name.trim() && join())}
      />
    </label>
  );

  const nameField = (
    <div className="pg-field">
      <span>Your name</span>
      <div className="pg-name-row">
        <input
          value={name}
          maxLength={MAX_NAME_LENGTH}
          placeholder="e.g. Asha"
          onFocus={(e) => { const el = e.currentTarget; requestAnimationFrame(() => el.select()); }}
          onChange={(e) => setName(e.target.value.replace(/^\s+/, ''))} // no leading spaces
          onBlur={() => setName((n) => n.trim())} // and none left at the end
        />
        <ColorPicker value={color} onPick={setColor} />
      </div>
    </div>
  );

  return (
    <div className="pg-root">
      <Topbar subtitle="Group Play" onBrand={onBack} />
      {scanning && (
        <QrScanner
          onClose={() => setScanning(false)}
          onCode={(c) => {
            setScanning(false);
            setCode(c);
            if (name.trim()) enter(c); // a name is already typed: straight into the room
            else setFound(c);
          }}
        />
      )}
      <div className="pg-setup gp-home">
        <h1>Group Play</h1>
        {!SERVER_URL ? (
          <p className="gp-error">Group Play is not set up on this site yet.</p>
        ) : (
          <>
            <div className="gp-tabs" data-mode={mode} role="tablist" aria-label="Join, create or watch a room">
              <button role="tab" aria-selected={mode === 'join'} className={mode === 'join' ? 'on' : ''} onClick={() => { setMode('join'); setError(''); }}>Join Room</button>
              <button role="tab" aria-selected={mode === 'create'} className={mode === 'create' ? 'on' : ''} onClick={() => { setMode('create'); setError(''); }}>Create Room</button>
              <button role="tab" aria-selected={mode === 'watch'} className={mode === 'watch' ? 'on' : ''} onClick={() => { setMode('watch'); setError(''); }}>Spectate</button>
            </div>
            {/* the three panels share one grid cell, so the card is always as tall as the tallest one and never jumps between tabs */}
            <div className="gp-panels">
              <div className={`gp-panel ${mode === 'join' ? 'on' : ''}`} inert={mode !== 'join'}>
                {nameField}
                {codeField}
                <p className="pg-hint">{found ? `Room ${found} found: type your name, then press Join room.` : 'Got a link? Just open it, no code needed.'}</p>
                <div className="pg-actions gp-stack">
                  <button className="pg-btn primary" disabled={!name.trim() || !code.trim()} onClick={join}>Join room</button>
                </div>
                {cameraAvailable() && (
                  <>
                    <div className="gp-or">or</div>
                    <div className="pg-actions gp-stack">
                      <button className="pg-btn" onClick={() => { setError(''); setFound(''); setScanning(true); }}><Camera size={16} /> Scan QR code</button>
                    </div>
                  </>
                )}
              </div>
              <div className={`gp-panel ${mode === 'create' ? 'on' : ''}`} inert={mode !== 'create'}>
                {nameField}
                <p className="pg-hint">This makes a brand-new room with its own code. Then share the link with your friends.</p>
                <div className="pg-actions gp-stack">
                  <button className="pg-btn primary" disabled={busy || !name.trim()} onClick={create}>
                    {busy ? 'Creating…' : 'Create room'}
                  </button>
                </div>
              </div>
              <div className={`gp-panel ${mode === 'watch' ? 'on' : ''}`} inert={mode !== 'watch'}>
                {codeField}
                <div className="pg-actions gp-stack">
                  <button className="pg-btn primary" disabled={!code.trim()} onClick={watch}>Spectate room</button>
                </div>
              </div>
            </div>
            {error && <p className="gp-error" role="alert">{error}</p>}
          </>
        )}
        <div className="pg-actions gp-back"><button className="pg-btn" onClick={onBack}>Back</button></div>
      </div>
      <PlayFooter note="Group games need an internet connection" />
    </div>
  );
}

// ---------------------------------------------------------------- inside a room

export function GroupRoom({
  code,
  onHome,
  onBack,
  onRoomDeleted,
}: {
  code: string;
  onHome: () => void;
  onBack: () => void;
  /** The host left, which deletes the room: the app goes back to the game menu and says so. */
  onRoomDeleted: () => void;
}) {
  useAllowPullToRefresh();
  // a person who opened an invite link has not given their name yet; one who came from the "Group Play" screen, or is
  // coming back to a seat they already hold, goes straight in
  const [name, setName] = useState<string | null>(() => {
    if (hasSeatToken(code) || sessionStorage.getItem(readyKey(code))) return localStorage.getItem(NAME_KEY) ?? 'Player';
    return null;
  });
  const room = useRoom(code, name);

  useEffect(() => {
    setSoundEnabled(localStorage.getItem('bonus-play-sound') !== 'off');
  }, []);
  useWakeLock(!!room.view && room.view.stage !== 'lobby'); // the screen stays on during a game

  // the host chose Leave: the room is gone for everybody
  const deleted = room.ended?.code === CLOSE.hostLeft;
  useEffect(() => {
    if (!deleted) return;
    sessionStorage.removeItem(readyKey(code));
    onRoomDeleted();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleted]);

  const missing = !room.view && (room.ended?.code === CLOSE.notFound || room.ended?.code === UNREACHABLE);
  const unreachable = room.ended?.code === UNREACHABLE;

  const leave = (to: 'group' | 'home' = 'group') => {
    room.leave();
    sessionStorage.removeItem(readyKey(code));
    if (to === 'home') onHome();
    else onBack();
  };

  if (!SERVER_URL) return <Message title="Group Play is not set up" text="This site has no game server configured yet." onBack={onBack} onHome={onHome} />;
  if (!isRoomCode(code)) return <Message title="That link does not look right" text="Room codes are 5 letters, like abcde." onBack={onBack} onHome={onHome} />;

  if (name === null) return <NameGate code={code} onName={(n) => { localStorage.setItem(NAME_KEY, n); setName(n); }} onBack={onBack} onHome={onHome} />;

  if (deleted) return null; // (already on its way to the game menu)

  if (missing) {
    return (
      <MissingRoom
        code={code}
        unreachable={unreachable}
        onHome={onHome}
        onBack={() => {
          sessionStorage.setItem(GONE_KEY, unreachable ? 'We could not reach the game server. Check your internet connection and try again.' : `We could not find a room with the code ${code}. Check the code and try again.`);
          sessionStorage.removeItem(readyKey(code));
          onBack();
        }}
      />
    );
  }

  if (room.ended) {
    const text =
      room.ended.code === CLOSE.notFound
        ? 'This room does not exist, or it has expired. Ask your friend for a new link.'
        : room.ended.code === CLOSE.unavailable
          ? room.ended.reason || 'This game has already started or the room is full.'
          : room.ended.code === CLOSE.kicked
            ? 'The host removed you from this room.'
            : room.ended.code === CLOSE.left
              ? 'You left this room.'
              : 'This room has been closed.';
    return <Message title="Can’t join this room" text={text} onBack={onBack} onHome={onHome} />;
  }

  if (!room.view) {
    return (
      <div className="pg-root">
        <Topbar subtitle={`Room ${code}`} onBrand={onHome} />
        <div className="pg-setup"><p className="pg-lead gp-connecting">Connecting to the room…</p></div>
        <PlayFooter note="Group games need an internet connection" />
      </div>
    );
  }

  return (
    <>
      {room.view.stage === 'lobby' ? (
        <Lobby view={room.view} room={room} onLeave={leave} />
      ) : (
        <GroupTable view={room.view} room={room} onLeave={leave} />
      )}
      <ReconnectStrip show={room.status === 'reconnecting'} />
      {room.notice && <div className="gp-toast" role="alert">{room.notice}</div>}
    </>
  );
}

/** A small "Reconnecting…" strip. It waits 1.5 s before appearing, so a quick blip is not even noticed. */
function ReconnectStrip({ show }: { show: boolean }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!show) { setLate(false); return; }
    const t = window.setTimeout(() => setLate(true), 1500);
    return () => window.clearTimeout(t);
  }, [show]);
  if (!show || !late) return null;
  return <div className="gp-banner" role="status"><WifiOff size={16} /> Reconnecting…</div>;
}

/** "No such room": counts down from a few seconds, stays a moment at 0, then goes back to the Group Play screen. */
// ---------------------------------------------------------------- the big-screen (spectator) view

const STOP_WATCHING = {
  title: 'Stop watching?',
  message: 'The game carries on without this screen. You can open Spectator Mode again at any time.',
  confirm: 'Stop watching',
};

/** A read-only view of a room for a TV or a big screen: no seat, no name, and nobody's cards in hand are ever shown. */
export function SpectatorRoom({
  code,
  onHome,
  onBack,
  onRoomDeleted,
}: {
  code: string;
  onHome: () => void;
  onBack: () => void;
  onRoomDeleted: () => void;
}) {
  useAllowPullToRefresh();
  const room = useRoom(code, 'Screen', true);
  useWakeLock(true); // a screen on the wall should not go to sleep
  useEffect(() => {
    setSoundEnabled(localStorage.getItem('bonus-play-sound') !== 'off');
  }, []);

  const deleted = room.ended?.code === CLOSE.hostLeft;
  useEffect(() => {
    if (deleted) onRoomDeleted();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleted]);

  const unreachable = room.ended?.code === UNREACHABLE;
  const missing = !room.view && (room.ended?.code === CLOSE.notFound || unreachable);

  if (!SERVER_URL) return <Message title="Group Play is not set up" text="This site has no game server configured yet." onBack={onBack} onHome={onHome} />;
  if (!isRoomCode(code)) return <Message title="That link does not look right" text="Room codes are 5 letters, like abcde." onBack={onBack} onHome={onHome} />;
  if (deleted) return null;
  if (missing) {
    return (
      <MissingRoom
        code={code}
        unreachable={unreachable}
        onHome={onHome}
        onBack={() => {
          sessionStorage.setItem(GONE_KEY, unreachable ? 'We could not reach the game server. Check your internet connection and try again.' : `We could not find a room with the code ${code}. Check the code and try again.`);
          onBack();
        }}
      />
    );
  }
  if (room.ended) {
    const text =
      room.ended.code === CLOSE.unavailable
        ? room.ended.reason || 'Too many screens are already watching this room.'
        : 'This room has been closed.';
    return <Message title="Can’t watch this room" text={text} onBack={onBack} onHome={onHome} />;
  }
  if (!room.view) {
    return (
      <div className="pg-root">
        <Topbar subtitle={`Room ${code}`} onBrand={onHome} />
        <div className="pg-setup"><p className="pg-lead gp-connecting">Connecting to the room…</p></div>
        <PlayFooter note="Spectator Mode" />
      </div>
    );
  }
  return (
    <>
      {room.view.stage === 'lobby' ? (
        <SpectatorLobby view={room.view} onLeave={onBack} onHome={onHome} />
      ) : (
        <SpectatorTable view={room.view} onLeave={onBack} onHome={onHome} />
      )}
      <ReconnectStrip show={room.status === 'reconnecting'} />
    </>
  );
}

function SpectatorLobby({ view, onLeave, onHome }: { view: RoomView; onLeave: () => void; onHome: () => void }) {
  const host = view.seats.find((s) => s.isHost);
  const link = inviteLink(view.code);
  return (
    <div className="pg-root is-spectator">
      <Topbar subtitle={`Room ${view.code} • Spectator Mode`} onBrand={onHome}>
        <button type="button" className="btn pg-nav-extra" onClick={onLeave}>
          <LogOut size={15} className="pg-quit-icon" />
          Stop watching
        </button>
      </Topbar>
      <div className="pg-setup gp-lobby">
        <h1>Waiting room</h1>
        <p className="pg-lead">Join on your phone: open this address, or type the code on the Group Play screen.</p>
        <div className="gp-invite">
          <div className="gp-code" aria-label={`Room code ${view.code}`}>{view.code}</div>
          <p className="gp-bigurl">{link.replace(/^https?:\/\//, '')}</p>
        </div>
        <h2 className="gp-h2">Players <small>{view.seats.length} of {MAX_ROOM_PLAYERS}</small></h2>
        <ul className="gp-players">
          {view.seats.map((s) => (
            <li key={s.id} className={s.connected ? '' : 'is-offline'}>
              <span className="pg-dot" style={{ background: s.color }} />
              <span className="gp-pname">{s.name}</span>
              {s.isHost && <span className="gp-tag host"><Crown size={12} /> Host</span>}
              {s.bot && <span className="gp-tag"><Bot size={12} /> {BOT_LABEL[s.bot]} bot</span>}
              {!s.connected && <span className="gp-tag off"><WifiOff size={12} /> offline</span>}
            </li>
          ))}
        </ul>
        <p className="gp-waiting"><span className="gp-dots" aria-hidden="true" />Waiting for {host?.name ?? 'the host'} to start the game…</p>
      </div>
      <PlayFooter note="Spectator Mode" />
    </div>
  );
}

function SpectatorTable({ view, onLeave, onHome }: { view: RoomView; onLeave: () => void; onHome: () => void }) {
  const hand = useMemo(() => (view.hand ? hydrateHand(view.hand, -1) : null), [view.hand]);
  const seats: Seat[] = useMemo(
    () => view.seats.map((s) => ({ id: s.id, name: s.name, color: s.color, isMe: false, isBot: s.bot !== null, offline: s.bot === null && !s.connected })),
    [view.seats],
  );
  const turnDeadline = useMemo(() => (view.turnLeftMs === null ? null : Date.now() + view.turnLeftMs), [view]);
  if (!hand || view.stage === 'lobby') return null;
  const noop = () => {};
  return (
    <GameView
      key={view.gameNo}
      turnDeadline={turnDeadline}
      spectator
      seats={seats}
      me={-1}
      stage={view.stage}
      hand={hand}
      history={view.history}
      startDealer={view.startDealer}
      short={view.short}
      gameNo={view.gameNo}
      subtitle={`Room ${view.code} • ${seats.length} players • Spectator Mode`}
      footerNote="Spectator Mode · cards in hand are never shown"
      onBid={noop}
      onWildcard={noop}
      onPlay={noop}
      nextWaitingText="Waiting for the host to continue… (the next round starts by itself after 10 seconds)"
      onHome={onHome}
      homeConfirm={STOP_WATCHING}
      onQuit={onLeave}
      quitLabel="Stop watching"
      quitConfirm={STOP_WATCHING}
      overAfter={[{ label: 'Stop watching', onClick: onLeave }]}
      overNote="Waiting for the host to start another game…"
    />
  );
}

function MissingRoom({ code, unreachable, onBack, onHome }: { code: string; unreachable: boolean; onBack: () => void; onHome: () => void }) {
  const [left, setLeft] = useState(GONE_COUNTDOWN_S);
  useEffect(() => {
    const t = window.setTimeout(left > 0 ? () => setLeft(left - 1) : onBack, left > 0 ? 1000 : GONE_HOLD_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);
  return (
    <div className="pg-root">
      <Topbar subtitle="Group Play" onBrand={onHome} />
      <div className="pg-setup">
        <h1>{unreachable ? 'Can’t reach the game server' : 'Room not found'}</h1>
        <p className="pg-lead">
          {unreachable ? (
            'We could not connect. Check your internet connection, then try again.'
          ) : (
            <>There is no room with the code <b className="gp-code-inline">{code}</b>, or it has expired.</>
          )}
        </p>
        <p className="gp-countdown" role="timer" aria-live="polite">
          Going back in <b>{left}</b>
        </p>
        <div className="pg-actions"><button className="pg-btn primary" onClick={onBack}>Back to Group Play now</button></div>
      </div>
      <PlayFooter note="Group games need an internet connection" />
    </div>
  );
}

function Message({ title, text, onBack, onHome }: { title: string; text: string; onBack: () => void; onHome: () => void }) {
  return (
    <div className="pg-root">
      <Topbar subtitle="Group Play" onBrand={onHome} />
      <div className="pg-setup">
        <h1>{title}</h1>
        <p className="pg-lead">{text}</p>
        <div className="pg-actions"><button className="pg-btn primary" onClick={onBack}>Back to Group Play</button></div>
      </div>
      <PlayFooter note="Group games need an internet connection" />
    </div>
  );
}

/** Shown to someone who opened an invite link: they pick a name, then join. */
function NameGate({ code, onName, onBack, onHome }: { code: string; onName: (name: string) => void; onBack: () => void; onHome: () => void }) {
  const [name, setName] = useState(() => (localStorage.getItem(NAME_KEY) ?? '').slice(0, MAX_NAME_LENGTH));
  const [color, setColor] = useColorPref();
  return (
    <div className="pg-root">
      <Topbar subtitle="Group Play" onBrand={onHome} />
      <div className="pg-setup">
        <div className="pg-setup-suits" aria-hidden="true">
          <span><SuitIcon suit="S" /></span><span className="r"><SuitIcon suit="H" /></span><span><SuitIcon suit="C" /></span><span className="r"><SuitIcon suit="D" /></span>
        </div>
        <h1>You’re invited!</h1>
        <p className="pg-lead">Join the game in room <b className="gp-code-inline">{code}</b>.</p>
        <div className="pg-field">
          <span>Your name</span>
          <div className="pg-name-row">
            <input
              autoFocus
              value={name}
              maxLength={MAX_NAME_LENGTH}
              placeholder="Your name"
              onFocus={(e) => { const el = e.currentTarget; requestAnimationFrame(() => el.select()); }}
              onChange={(e) => setName(e.target.value.replace(/^\s+/, ''))}
              onBlur={() => setName((n) => n.trim())}
              onKeyDown={(e) => e.key === 'Enter' && name.trim() && onName(name.trim())}
            />
            <ColorPicker value={color} onPick={setColor} />
          </div>
        </div>
        <div className="pg-actions">
          <button className="pg-btn primary" disabled={!name.trim()} onClick={() => onName(name.trim())}>Join game</button>
          <button className="pg-btn" onClick={onBack}>Not now</button>
        </div>
      </div>
      <PlayFooter note="Group games need an internet connection" />
    </div>
  );
}

// ---------------------------------------------------------------- the lobby

function Lobby({ view, room, onLeave }: { view: RoomView; room: RoomClient; onLeave: (to?: 'group' | 'home') => void }) {
  const me = view.seats[view.you];
  const isHost = !!me?.isHost;
  const link = inviteLink(view.code);
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);
  const [botLevel, setBotLevel] = useState<(typeof GROUP_BOT_LEVELS)[number]>('basic');
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const host = view.seats.find((s) => s.isHost);
  const count = view.seats.length;
  const enough = count >= MIN_ROOM_PLAYERS;
  // a new player sees the one-screen "how it works" once, over the waiting room
  const [intro, setIntro] = useState(() => !hasSeenHowItWorks());
  // a small notice at the top for 2 s whenever another person joins the waiting room
  const knownSeats = useRef(new Set(view.seats.map((x) => x.id)));
  const [joined, setJoined] = useState<{ key: number; text: string }[]>([]);
  useEffect(() => {
    const fresh = view.seats.filter((x) => !knownSeats.current.has(x.id));
    fresh.forEach((x) => knownSeats.current.add(x.id));
    const people = fresh.filter((x) => !x.bot && x.id !== me?.id);
    if (!people.length) return;
    const items = people.map((x) => ({ key: Date.now() + Math.random(), text: `${x.name} joined the room` }));
    setJoined((j) => [...j, ...items]);
    const id = window.setTimeout(() => setJoined((j) => j.filter((x) => !items.some((it) => it.key === x.key))), 2000);
    return () => window.clearTimeout(id);
  }, [view.seats]); // eslint-disable-line react-hooks/exhaustive-deps
  const [confirmLeave, setConfirmLeave] = useState<'group' | 'home' | null>(null);
  // the host leaving deletes the room for everybody, so ask first; a guest just leaves
  const tryLeave = (to: 'group' | 'home') => (isHost ? setConfirmLeave(to) : onLeave(to));

  const copy = async (what: 'link' | 'code') => {
    const text = what === 'link' ? link : view.code;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // clipboard blocked (e.g. plain http): select the field so it can be copied by hand
      document.querySelector<HTMLInputElement>('.gp-link-input')?.select();
      return;
    }
    setCopied(what);
    window.setTimeout(() => setCopied(null), 1800);
  };

  return (
    <div className="pg-root">
      <Topbar subtitle={`Room ${view.code}`} onBrand={() => tryLeave('home')}>
        <button type="button" className="btn pg-nav-extra" onClick={() => tryLeave('home')}>
          <LogOut size={15} className="pg-quit-icon" />
          Leave
        </button>
      </Topbar>
      {joined.length > 0 && (
        <div className="gp-joins" role="status" aria-live="polite">
          {joined.map((j) => <div key={j.key} className="gp-join">{j.text}</div>)}
        </div>
      )}
      <div className="pg-setup gp-lobby">
        <h1 className="gp-lobby-title">Waiting Room : <span className="gp-room-chip" aria-label={`Room code ${view.code}`}>{view.code}</span></h1>

        <div className="gp-invite">
         <div className="gp-invite-split">
          <QrCode value={link} label={`QR code for room ${view.code} (scan with a phone camera to join)`} />
          <div className="gp-invite-main">
          <div className="gp-invite-btns">
            <button className="pg-btn primary gp-copy" onClick={() => copy('link')}>
              {copied === 'link' ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy</>}
            </button>
            {canShare && (
              <button className="pg-btn" onClick={() => navigator.share({ title: 'Bonus Card Game', text: 'Join my Bonus card game!', url: link }).catch(() => {})}>
                <Share2 size={15} /> Share
              </button>
            )}
            <button className="pg-btn" onClick={() => window.open(watchLink(view.code), '_blank', 'noopener')} title="Opens a read-only view for a TV or big screen">
              <Tv size={15} /> Spectate
            </button>
          </div>
          </div>
         </div>
          {view.watching > 0 && <p className="gp-watching"><Tv size={13} /> {view.watching} {view.watching === 1 ? 'screen is' : 'screens are'} watching</p>}
        </div>

        <h2 className="gp-h2">Players</h2>
        <ul className="gp-players">
          {view.seats.map((s, i) => (
            <li key={s.id} className={s.connected ? '' : 'is-offline'}>
              {i === view.you ? (
                <ColorPicker
                  size={16}
                  align="left"
                  value={s.color}
                  taken={view.seats.filter((_, k) => k !== view.you).map((x) => x.color)}
                  onPick={(color) => room.send({ t: 'color', color })}
                />
              ) : (
                <span className="pg-dot" style={{ background: s.color }} />
              )}
              <span className="gp-pname">{s.name}{i === view.you && <em> (you)</em>}</span>
              {s.isHost && <Crown size={14} className="gp-ico host" aria-label="Host"><title>Host</title></Crown>}
              {s.bot && <Bot size={14} className="gp-ico" aria-label={`${BOT_LABEL[s.bot]} bot`}><title>{BOT_LABEL[s.bot]} bot</title></Bot>}
              {!s.connected && <WifiOff size={14} className="gp-ico off" aria-label="offline"><title>offline</title></WifiOff>}
              {isHost && i !== view.you && (
                <button className="gp-x" title={`Remove ${s.name}`} aria-label={`Remove ${s.name}`} onClick={() => room.send({ t: 'kick', id: s.id })}>
                  <UserMinus size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>

        {isHost ? (
          <>
            {count < MAX_ROOM_PLAYERS && (
              <div className="gp-addbot gp-addbot-bots">
                <span>Not enough friends who can join? Add bots :</span>
                <div className="pg-seg">
                  {GROUP_BOT_LEVELS.map((l) => (
                    <button key={l} className={botLevel === l ? 'active' : ''} onClick={() => setBotLevel(l)}>{BOT_LABEL[l]}</button>
                  ))}
                </div>
                <button className="pg-btn small" onClick={() => room.send({ t: 'addBot', level: botLevel })}><Bot size={14} /> Add</button>
              </div>
            )}
            <div className="gp-addbot">
              <span>Game Length</span>
              <div className="pg-seg">
                <button className={!view.short ? 'active' : ''} onClick={() => room.send({ t: 'length', short: false })}>Full</button>
                <button className={view.short ? 'active' : ''} onClick={() => room.send({ t: 'length', short: true })}>Short</button>
              </div>
            </div>
            <div className="pg-actions gp-stack">
              <button className="pg-btn primary" disabled={!enough} onClick={() => room.send({ t: 'start' })}>
                {enough ? `Start game · ${count} players` : 'Start game'}
              </button>
            </div>
            {!enough && (
              <p className="pg-hint">{`You need at least ${MIN_ROOM_PLAYERS} players to start: ${MIN_ROOM_PLAYERS - count} more (friends or bots).`}</p>
            )}
          </>
        ) : (
          <p className="gp-waiting"><span className="gp-dots" aria-hidden="true" />{view.short ? 'Short game. ' : ''}Waiting for {host?.name ?? 'the host'} to start the game…</p>
        )}
        <HowToPlay />
      </div>
      <PlayFooter note="Group games need an internet connection" />
      {intro && <HowItWorks onDone={() => setIntro(false)} />}
      <ConfirmModal
        open={confirmLeave !== null}
        title={HOST_LEAVE_CONFIRM.title}
        message={HOST_LEAVE_CONFIRM.message}
        confirmLabel={HOST_LEAVE_CONFIRM.confirm}
        cancelLabel="Stay"
        initialFocus="cancel"
        onConfirm={() => { const to = confirmLeave ?? 'home'; setConfirmLeave(null); onLeave(to); }}
        onCancel={() => setConfirmLeave(null)}
      />
    </div>
  );
}

// ---------------------------------------------------------------- the table

function GroupTable({ view, room, onLeave }: { view: RoomView; room: RoomClient; onLeave: (to?: 'group' | 'home') => void }) {
  const me = view.you;
  const self = view.seats[me];
  const isHost = !!self?.isHost;
  const host = view.seats.find((s) => s.isHost);
  const hand = useMemo(() => (view.hand ? hydrateHand(view.hand, me) : null), [view.hand, me]);
  const seats: Seat[] = useMemo(
    () => view.seats.map((s, i) => ({ id: s.id, name: s.name, color: s.color, isMe: i === me, isBot: s.bot !== null, offline: s.bot === null && !s.connected })),
    [view.seats, me],
  );
  // the server says how long is left; counting from the moment this view arrived keeps the two clocks from having to agree
  const turnDeadline = useMemo(() => (view.turnLeftMs === null ? null : Date.now() + view.turnLeftMs), [view]);
  if (!hand || view.stage === 'lobby' || !self) return null;
  const blind = hand.cards === 0;

  return (
    <GameView
      key={view.gameNo}
      seats={seats}
      me={me}
      stage={view.stage}
      hand={hand}
      history={view.history}
      startDealer={view.startDealer}
      short={view.short}
      gameNo={view.gameNo}
      subtitle={`Room ${view.code} • ${seats.length} players${view.watching > 0 ? ` • ${view.watching} spectating` : ''}`}
      footerNote="Group game · you only ever see your own cards"
      turnDeadline={turnDeadline}
      onBid={(n) => room.send({ t: 'bid', n })}
      onWildcard={(suit) => room.send({ t: 'wild', suit })}
      onPlay={(card) => room.send({ t: 'play', card: blind ? null : card })}
      onNextRound={isHost ? () => room.send({ t: 'next' }) : undefined}
      nextWaitingText={`Waiting for ${host?.name ?? 'the host'} to continue… (the next round starts by itself after 10 seconds)`}
      onHome={() => onLeave('home')}
      homeConfirm={isHost ? HOST_LEAVE_CONFIRM : LEAVE_CONFIRM}
      onQuit={() => onLeave('home')}
      quitLabel="Leave"
      quitConfirm={isHost ? HOST_LEAVE_CONFIRM : LEAVE_CONFIRM}
      onNewGame={isHost ? () => room.send({ t: 'toLobby' }) : undefined}
      newGameConfirm={{
        title: 'Back to the waiting room?',
        message: 'The current game ends for everybody. You can add players and start a fresh game from there.',
        confirm: 'End game',
      }}
      onPlayAgain={isHost ? () => room.send({ t: 'again' }) : undefined}
      overBefore={isHost ? [{ label: 'Waiting room', onClick: () => room.send({ t: 'toLobby' }) }] : []}
      overAfter={[{ label: isHost ? 'Delete room' : 'Leave room', onClick: () => onLeave('home') }]}
      overBackConfirm={isHost ? HOST_LEAVE_CONFIRM : undefined}
      overNote={isHost ? undefined : `Waiting for ${host?.name ?? 'the host'} to start another game…`}
      onReplaceWithBot={isHost ? (i) => room.send({ t: 'kick', id: view.seats[i].id }) : undefined}
    />
  );
}

const HOST_LEAVE_CONFIRM = {
  title: 'Leave and delete the room?',
  message: 'You are the host: if you leave, the room is deleted for everybody and they are sent back to the game menu.',
  confirm: 'Delete room',
};

const LEAVE_CONFIRM = {
  title: 'Leave this room?',
  message: 'A bot will take your seat so the others can carry on. You can’t come back to this game afterwards.',
  confirm: 'Leave',
};
