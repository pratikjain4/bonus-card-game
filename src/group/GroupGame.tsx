// Group Play: friends on their own phones or laptops in one room. The server (server/) deals the cards and checks every move;
// this file is the lobby, the "create / join a room" screens, and the adapter that feeds the shared table (GameView).
import { useEffect, useMemo, useState } from 'react';
import { Bot, Check, Copy, Crown, LogOut, Share2, UserMinus, WifiOff } from 'lucide-react';
import { useAllowPullToRefresh } from '../play/usePullToRefresh';
import { useWakeLock } from '../game/useWakeLock';
import { setSoundEnabled } from '../game/sound';
import { HowToPlay } from '../play/HowToPlay';
import { GameView } from '../play/GameView';
import { SuitIcon } from '../play/SuitIcon';
import { PlayFooter, Topbar } from '../play/Topbar';
import type { Seat } from '../play/types';
import { createRoomOnServer, inviteLink, SERVER_URL } from './config';
import { hydrateHand } from './hydrate';
import {
  CLOSE,
  GROUP_BOT_LEVELS,
  MAX_NAME_LENGTH,
  MAX_ROOM_PLAYERS,
  MIN_ROOM_PLAYERS,
  isRoomCode,
  normalizeRoomCode,
  type RoomView,
} from './protocol';
import { hasSeatToken, useRoom, type RoomClient } from './useRoom';
import './group.css';

const NAME_KEY = 'bonus-play-name';
const readyKey = (code: string) => `bonus-room-ready-${code}`;
const BOT_LABEL = { basic: 'Basic', intermediate: 'Intermediate', expert: 'Expert' } as const;
const spaced = (code: string) => `${code.slice(0, 4)} ${code.slice(4)}`;

// ---------------------------------------------------------------- create / join

export function GroupHome({ onRoom, onBack }: { onRoom: (code: string) => void; onBack: () => void }) {
  useAllowPullToRefresh();
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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
      setError('Room codes have 8 letters and numbers, like k7x2p9qa.');
      return;
    }
    enter(c);
  };

  return (
    <div className="pg-root">
      <Topbar subtitle="Group Play" onBrand={onBack} />
      <div className="pg-setup">
        <div className="pg-setup-suits" aria-hidden="true">
          <span><SuitIcon suit="S" /></span><span className="r"><SuitIcon suit="H" /></span><span><SuitIcon suit="C" /></span><span className="r"><SuitIcon suit="D" /></span>
        </div>
        <h1>Group Play</h1>
        <p className="pg-lead">Play with friends on their own phones or laptops. Make a room, then share its link.</p>
        {!SERVER_URL ? (
          <p className="gp-error">Group Play is not set up on this site yet.</p>
        ) : (
          <>
            <label className="pg-field">
              <span>Your name</span>
              <input
                value={name}
                maxLength={MAX_NAME_LENGTH}
                placeholder="Your name"
                onFocus={(e) => { const el = e.currentTarget; requestAnimationFrame(() => el.select()); }}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <div className="pg-actions gp-stack">
              <button className="pg-btn primary" disabled={busy || !name.trim()} onClick={create}>
                {busy ? 'Creating…' : 'Create room'}
              </button>
            </div>
            <div className="gp-or"><span>or join a friend’s room</span></div>
            <div className="gp-join">
              <input
                className="gp-code-input"
                value={code}
                maxLength={12}
                placeholder="Room code"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-label="Room code"
                onChange={(e) => { setCode(e.target.value.toLowerCase()); setError(''); }}
                onKeyDown={(e) => e.key === 'Enter' && name.trim() && join()}
              />
              <button className="pg-btn" disabled={!name.trim() || !code.trim()} onClick={join}>Join room</button>
            </div>
            {error && <p className="gp-error" role="alert">{error}</p>}
            <p className="pg-hint">Tip: if a friend sent you a link, just open it.</p>
          </>
        )}
        <div className="pg-actions">
          <button className="pg-btn" onClick={onBack}>Back</button>
        </div>
        <HowToPlay />
      </div>
      <PlayFooter note="Group games need an internet connection" />
    </div>
  );
}

// ---------------------------------------------------------------- inside a room

export function GroupRoom({ code, onHome, onBack }: { code: string; onHome: () => void; onBack: () => void }) {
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

  const leave = (to: 'group' | 'home' = 'group') => {
    room.leave();
    sessionStorage.removeItem(readyKey(code));
    if (to === 'home') onHome();
    else onBack();
  };

  if (!SERVER_URL) return <Message title="Group Play is not set up" text="This site has no game server configured yet." onBack={onBack} />;
  if (!isRoomCode(code)) return <Message title="That link does not look right" text="Room codes have 8 letters and numbers." onBack={onBack} />;

  if (name === null) return <NameGate code={code} onName={(n) => { localStorage.setItem(NAME_KEY, n); setName(n); }} onBack={onBack} />;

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
    return <Message title="Can’t join this room" text={text} onBack={onBack} />;
  }

  if (!room.view) {
    return (
      <div className="pg-root">
        <Topbar subtitle={`Room ${spaced(code)}`} onBrand={onHome} />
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
      {room.status === 'reconnecting' && (
        <div className="gp-banner" role="status"><WifiOff size={16} /> Connection lost — reconnecting…</div>
      )}
      {room.notice && <div className="gp-toast" role="alert">{room.notice}</div>}
    </>
  );
}

function Message({ title, text, onBack }: { title: string; text: string; onBack: () => void }) {
  return (
    <div className="pg-root">
      <Topbar subtitle="Group Play" onBrand={onBack} />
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
function NameGate({ code, onName, onBack }: { code: string; onName: (name: string) => void; onBack: () => void }) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  return (
    <div className="pg-root">
      <Topbar subtitle="Group Play" onBrand={onBack} />
      <div className="pg-setup">
        <div className="pg-setup-suits" aria-hidden="true">
          <span><SuitIcon suit="S" /></span><span className="r"><SuitIcon suit="H" /></span><span><SuitIcon suit="C" /></span><span className="r"><SuitIcon suit="D" /></span>
        </div>
        <h1>You’re invited!</h1>
        <p className="pg-lead">Join the game in room <b className="gp-code-inline">{spaced(code)}</b>.</p>
        <label className="pg-field">
          <span>Your name</span>
          <input
            autoFocus
            value={name}
            maxLength={MAX_NAME_LENGTH}
            placeholder="Your name"
            onFocus={(e) => { const el = e.currentTarget; requestAnimationFrame(() => el.select()); }}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && name.trim() && onName(name.trim())}
          />
        </label>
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
      <Topbar subtitle={`Room ${spaced(view.code)}`} onBrand={() => onLeave('home')}>
        <button type="button" className="btn pg-nav-extra" onClick={() => onLeave('group')}>
          <LogOut size={15} className="pg-quit-icon" />
          Leave
        </button>
      </Topbar>
      <div className="pg-setup gp-lobby">
        <h1>Waiting room</h1>
        <p className="pg-lead">Share this link with your friends. They open it, type a name, and they’re in.</p>

        <div className="gp-invite">
          <div className="gp-code" aria-label={`Room code ${view.code}`}>{spaced(view.code)}</div>
          <div className="gp-link-row">
            <input className="gp-link-input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
            <button className="pg-btn primary gp-copy" onClick={() => copy('link')}>
              {copied === 'link' ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy link</>}
            </button>
          </div>
          <div className="gp-invite-actions">
            {canShare && (
              <button className="pg-btn small" onClick={() => navigator.share({ title: 'Bonus Card Game', text: 'Join my Bonus card game!', url: link }).catch(() => {})}>
                <Share2 size={14} /> Share…
              </button>
            )}
            <button className="pg-btn small" onClick={() => copy('code')}>
              {copied === 'code' ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy code</>}
            </button>
          </div>
        </div>

        <h2 className="gp-h2">Players <small>{count} of {MAX_ROOM_PLAYERS}</small></h2>
        <ul className="gp-players">
          {view.seats.map((s, i) => (
            <li key={s.id} className={s.connected ? '' : 'is-offline'}>
              <span className="pg-dot" style={{ background: s.color }} />
              <span className="gp-pname">{s.name}{i === view.you && <em> (you)</em>}</span>
              {s.isHost && <span className="gp-tag host"><Crown size={12} /> Host</span>}
              {s.bot && <span className="gp-tag"><Bot size={12} /> {BOT_LABEL[s.bot]} bot</span>}
              {!s.connected && <span className="gp-tag off"><WifiOff size={12} /> offline</span>}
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
              <div className="gp-addbot">
                <span>Not enough friends?</span>
                <div className="pg-seg">
                  {GROUP_BOT_LEVELS.map((l) => (
                    <button key={l} className={botLevel === l ? 'active' : ''} onClick={() => setBotLevel(l)}>{BOT_LABEL[l]}</button>
                  ))}
                </div>
                <button className="pg-btn small" onClick={() => room.send({ t: 'addBot', level: botLevel })}><Bot size={14} /> Add a bot</button>
              </div>
            )}
            <div className="pg-actions gp-stack">
              <button className="pg-btn primary" disabled={!enough} onClick={() => room.send({ t: 'start' })}>
                Start game
              </button>
            </div>
            <p className="pg-hint">
              {enough ? `${count} players: the first round has ${Math.floor(52 / count)} cards each.` : `You need at least ${MIN_ROOM_PLAYERS} players to start: ${MIN_ROOM_PLAYERS - count} more (friends or bots).`}
            </p>
          </>
        ) : (
          <p className="gp-waiting"><span className="gp-dots" aria-hidden="true" />Waiting for {host?.name ?? 'the host'} to start the game…</p>
        )}
        <HowToPlay />
      </div>
      <PlayFooter note="Group games need an internet connection" />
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
      gameNo={view.gameNo}
      subtitle={`Room ${spaced(view.code)} • ${seats.length} players`}
      footerNote="Group game · you only ever see your own cards"
      onBid={(n) => room.send({ t: 'bid', n })}
      onWildcard={(suit) => room.send({ t: 'wild', suit })}
      onPlay={(card) => room.send({ t: 'play', card: blind ? null : card })}
      onNextRound={isHost ? () => room.send({ t: 'next' }) : undefined}
      nextWaitingText={`Waiting for ${host?.name ?? 'the host'} to continue… (the next round starts by itself after a minute)`}
      onHome={() => onLeave('home')}
      homeConfirm={LEAVE_CONFIRM}
      onQuit={() => onLeave('group')}
      quitLabel="Leave"
      quitConfirm={LEAVE_CONFIRM}
      onNewGame={isHost ? () => room.send({ t: 'toLobby' }) : undefined}
      newGameConfirm={{
        title: 'Back to the waiting room?',
        message: 'The current game ends for everybody. You can add players and start a fresh game from there.',
        confirm: 'End game',
      }}
      onPlayAgain={isHost ? () => room.send({ t: 'again' }) : undefined}
      overBefore={isHost ? [{ label: 'Waiting room', onClick: () => room.send({ t: 'toLobby' }) }] : []}
      overAfter={[{ label: 'Leave room', onClick: () => onLeave('group') }]}
      overNote={isHost ? undefined : `Waiting for ${host?.name ?? 'the host'} to start another game…`}
      onReplaceWithBot={isHost ? (i) => room.send({ t: 'kick', id: view.seats[i].id }) : undefined}
    />
  );
}

const LEAVE_CONFIRM = {
  title: 'Leave this room?',
  message: 'A bot will take your seat so the others can carry on. You can’t come back to this game afterwards.',
  confirm: 'Leave',
};
