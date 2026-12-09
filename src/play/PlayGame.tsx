// Play vs Bots: you and 3 – 6 computer players at one table. The setup screen, the dealing and the bots' turns live here;
// the table itself is GameView (shared with Group Play).
import { useEffect, useMemo, useRef, useState } from 'react';
import { getDealerIndexForRound, PLAYER_COLORS, recolorPlayers } from '../game/bonusRules';
import { ColorPicker } from './ColorPicker';
import { pickBotNames } from '../game/demoNames';
import { setSoundEnabled } from '../game/sound';
import { SuitIcon } from './SuitIcon';
import type { Card, Suit } from './cards';
import {
  BOT_LEVELS,
  botBid,
  botCard,
  botWildcard,
  type BotLevel,
  chooseWildcard,
  dealHand,
  isTrickComplete,
  legalCards,
  placeBid,
  playCard,
  resolveTrick,
  roundCardCounts,
  tricksInRound,
  type HandState,
} from './engine';
import { clearBotsGame, loadBotsGame, saveBotsGame } from './botsSave';
import { GameView } from './GameView';
import { HowToPlay } from './HowToPlay';
import { HowItWorks, hasSeenHowItWorks } from './HowItWorks';
import { SPEED } from './speed';
import { useAllowPullToRefresh } from './usePullToRefresh';
import { MAX_NAME_LENGTH } from '../group/protocol';
import { PlayFooter, Topbar } from './Topbar';
import type { HistoryEntry, Seat } from './types';
import './play.css';

type Stage = 'setup' | 'playing' | 'summary' | 'over';

const HUMAN = 0;
const randomCard = <T,>(items: T[]): T => items[Math.floor(Math.random() * items.length)];
// the "Blind Round Only" test option is for developing on this computer; it is not shown on the live site
const IS_LOCAL = typeof location !== 'undefined' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const LEVEL_LABEL: Record<BotLevel, string> = { basic: 'Basic', intermediate: 'Intermediate', expert: 'Expert' };

export type PlayRoute = 'select' | 'play';

export function PlayGame({
  route,
  onRoute,
  onBack,
}: {
  route: PlayRoute;
  onRoute: (route: PlayRoute, replace?: boolean) => void;
  /** Back to the choice between Play vs Bots and Group Play. */
  onBack: () => void;
}) {
  const [setup, setSetup] = useState(() => ({
    name: (localStorage.getItem('bonus-play-name') ?? '').slice(0, MAX_NAME_LENGTH),
    count: 4,
    level: 'basic' as BotLevel,
    short: false as boolean | 'blind',
    color: PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)],
  }));
  useAllowPullToRefresh();
  // a game that was on screen when the page was refreshed carries on (only when the address is the game's)
  const [resumed] = useState(() => (route === 'play' ? loadBotsGame() : null));
  const [stage, setStage] = useState<Stage>(resumed?.stage ?? 'setup');
  const [seats, setSeats] = useState<Seat[]>(resumed?.seats ?? []);
  // the address bar follows the screen: /play-vs-bots for the setup screen, /play-vs-bots/game once a game is on
  // the options screen always starts at 4 players, Basic bots
  useEffect(() => {
    if (stage === 'setup') setSetup((x) => ({ ...x, count: 4, level: 'basic', short: false }));
  }, [stage]);
  const routeMounted = useRef(false);
  useEffect(() => {
    const want: PlayRoute = stage === 'setup' ? 'select' : 'play';
    if (want !== route) onRoute(want, !routeMounted.current);
    routeMounted.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);
  // browser back / forward: leaving the game goes back to the options, a forward step with no game redirects to them
  useEffect(() => {
    if (route === 'select' && stage !== 'setup') setStage('setup');
    else if (route === 'play' && stage === 'setup') onRoute('select', true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  // sound is on by default in play mode (until you mute it there)
  useEffect(() => {
    setSoundEnabled(localStorage.getItem('bonus-play-sound') !== 'off');
  }, []);
  const [botLevel, setBotLevel] = useState<BotLevel>(resumed?.botLevel ?? 'basic');
  const [short, setShort] = useState<boolean | 'blind'>(resumed?.short ?? false);
  const [startDealer, setStartDealer] = useState(resumed?.startDealer ?? 0);
  const [dealNo, setDealNo] = useState(resumed?.dealNo ?? 0); // bumps on every new game so the hand is re-dealt from scratch
  const [hand, setHand] = useState<HandState | null>(resumed?.hand ?? null);
  const [history, setHistory] = useState<HistoryEntry[]>(resumed?.history ?? []);

  // keep the game in the browser's storage while it is on screen; leaving it (Quit, New Game, back to setup) forgets it
  useEffect(() => {
    if (stage === 'setup' || !hand) clearBotsGame();
    else saveBotsGame({ stage, seats, botLevel, short, startDealer, dealNo, hand, history });
  }, [stage, seats, botLevel, short, startDealer, dealNo, hand, history]);

  const n = seats.length;
  const counts = useMemo(() => (n ? roundCardCounts(n, short) : []), [n, short]);
  const dealerOf = (r: number) => getDealerIndexForRound(r, startDealer, n);

  // a new player sees the one-screen "how it works" once, right before their first game
  const [intro, setIntro] = useState(false);

  // ---- starting / dealing ----
  const startGame = (cfg = setup) => {
    const count = cfg.count;
    const humanName = cfg.name.trim() || 'You';
    localStorage.setItem('bonus-play-name', cfg.name.trim());
    setBotLevel(cfg.level);
    setShort(cfg.short);
    const names = pickBotNames(count + 2).filter((x) => x.toLowerCase() !== humanName.toLowerCase()).slice(0, count - 1);
    // everyone gets a spread-out colour; you get the one you picked, and a bot that had it takes your auto colour instead
    const colored = recolorPlayers(Array.from({ length: count }, (_, i) => ({ id: `s${i}`, name: '' })));
    const clash = colored.findIndex((p, i) => i !== HUMAN && p.color === cfg.color);
    if (clash >= 0) colored[clash].color = colored[HUMAN].color;
    colored[HUMAN].color = cfg.color;
    const next: Seat[] = colored.map((p, i) => ({
      id: p.id,
      name: i === HUMAN ? humanName : names[i - 1],
      color: p.color!,
      isMe: i === HUMAN,
      isBot: i !== HUMAN,
    }));
    const sd = HUMAN; // the human (first in the list) deals the first round
    const cs = roundCardCounts(count, cfg.short);
    setSeats(next);
    setStartDealer(sd);
    setDealNo((d) => d + 1);
    setHistory([]);
    setHand(dealHand(count, 0, cs[0], getDealerIndexForRound(0, sd, count)));
    setStage('playing');
  };

  // "Play again" repeats the game that just finished (same players, bot level and length), not whatever the options screen says
  const playAgain = () =>
    startGame({ ...setup, count: seats.length || setup.count, level: botLevel, short, color: seats[HUMAN]?.color ?? setup.color });

  const nextRound = () => {
    if (!hand) return;
    const r = hand.roundIndex + 1;
    if (r >= counts.length) {
      setStage('over');
      return;
    }
    setHand(dealHand(n, r, counts[r], dealerOf(r)));
    setStage('playing');
  };

  // when your card will be played for you if you have not played it (null when it is not your turn to play)
  const [turnDeadline, setTurnDeadline] = useState<number | null>(null);

  // the round summary waits for you to press Next Round, but only so long (the same 20 s as a card)
  useEffect(() => {
    if (stage !== 'summary' || !hand) return;
    setTurnDeadline(Date.now() + 20_000);
    const t = window.setTimeout(nextRound, 20_000);
    return () => { window.clearTimeout(t); setTurnDeadline(null); };
  }, [stage, hand]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the game loop: bots act, tricks resolve, rounds end ----
  useEffect(() => {
    if (!hand || stage !== 'playing') return;
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms * SPEED));

    if (hand.phase === 'bidding') {
      const who = hand.turn;
      if (seats[who]?.isBot) {
        // the round banner plays first (GameView), so the first estimate of a round waits for it
        const intro = (hand.bids as (number | null)[]).every((b) => b === null) ? 2800 : 0;
        later(intro + 1500, () => setHand((h) => (h && h.phase === 'bidding' && h.turn === who ? placeBid(h, who, botBid(h, who, botLevel)) : h)));
      }
    } else if (hand.phase === 'wildcard') {
      const who = hand.turn;
      if (seats[who]?.isBot) {
        later(2200, () =>
          setHand((h) => (h && h.phase === 'wildcard' && h.turn === who ? chooseWildcard(h, who, botWildcard(h, who, botLevel)) : h)),
        );
      }
    } else if (hand.phase === 'playing') {
      if (isTrickComplete(hand)) {
        // the table shows the cards, slides them under the winner's card, then flies the stack up to the winner's name (GameView)
        later(3350, () => setHand((h) => (h && isTrickComplete(h) ? resolveTrick(h) : h)));
      } else if (!seats[hand.turn]?.isBot) {
        // you: if you have not played a card 20 s into your turn, a random legal one is played for you (the bots never take longer than that)
        const who = hand.turn;
        const announce = hand.tricks.length === 0 && hand.trick.length === 0 ? 3000 : 0;
        const wait = (announce + 20_000) * SPEED;
        setTurnDeadline(Date.now() + wait);
        later(announce + 20_000, () =>
          setHand((h) => (h && h.phase === 'playing' && h.turn === who && !isTrickComplete(h) ? playCard(h, who, randomCard(legalCards(h, who))) : h)),
        );
      } else if (seats[hand.turn]?.isBot) {
        const who = hand.turn;
        // a bot "thinks" for a random 1 – 4 s with a full hand, like a real person; the fewer cards it holds the quicker it decides
        // (down to roughly half a second at the end of the round). No thinking needed with only one legal card.
        const frac = hand.hands[who].length / Math.max(1, tricksInRound(hand.cards));
        const lo = 500 + 500 * frac;
        const think = legalCards(hand, who).length > 1 ? lo + Math.random() * (500 + 2500 * frac) : Math.min(1000, lo);
        // the table announces the wildcard for 3 s before the first card
        const announce = hand.tricks.length === 0 && hand.trick.length === 0 ? 3000 : 0;
        later(announce + think, () =>
          setHand((h) =>
            h && h.phase === 'playing' && h.turn === who && !isTrickComplete(h) ? playCard(h, who, botCard(h, who, botLevel)) : h,
          ),
        );
      }
    } else if (hand.phase === 'done') {
      later(700, () => {
        setHistory((hs) => (hs.length === hand.roundIndex ? [...hs, { bids: hand.bids as number[], won: hand.tricksWon }] : hs));
        setStage('summary');
      });
    }
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      setTurnDeadline(null);
    };
  }, [hand, stage, seats]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- setup screen
  if (stage === 'setup' || !hand) {
    return (
      <div className="pg-root">
        <Topbar subtitle="Play against the computer" onBrand={onBack} />
        <div className="pg-setup">
          <div className="pg-setup-suits" aria-hidden="true">
            <span><SuitIcon suit="S" /></span><span className="r"><SuitIcon suit="H" /></span><span><SuitIcon suit="C" /></span><span className="r"><SuitIcon suit="D" /></span>
          </div>
          <h1>Play vs Bots</h1>
          <p className="pg-lead">
            Estimate how many tricks you will win, then play your cards. Match your estimate and get <b>10 bonus points</b>.
          </p>
          <div className="pg-field">
            <span>Your name</span>
            <div className="pg-name-row">
              <input
                value={setup.name}
                maxLength={MAX_NAME_LENGTH}
                placeholder="You"
                onFocus={(e) => { const el = e.currentTarget; requestAnimationFrame(() => el.select()); }}
                onChange={(e) => setSetup({ ...setup, name: e.target.value.replace(/^\s+/, '') })} // no leading spaces
                onBlur={() => setSetup((s) => ({ ...s, name: s.name.trim() }))} // and none left at the end
              />
              <ColorPicker value={setup.color} onPick={(color) => setSetup({ ...setup, color })} />
            </div>
          </div>
          <div className="pg-field">
            <span>Players (you + bots)</span>
            <div className="pg-seg">
              {[4, 5, 6, 7].map((c) => (
                <button key={c} className={setup.count === c ? 'active' : ''} onClick={() => setSetup({ ...setup, count: c })}>
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div className="pg-field">
            <span>Bot Skill Level</span>
            <div className="pg-seg">
              {BOT_LEVELS.map((l) => (
                <button key={l} className={setup.level === l ? 'active' : ''} onClick={() => setSetup({ ...setup, level: l })}>
                  {LEVEL_LABEL[l]}
                </button>
              ))}
            </div>
          </div>
          <div className="pg-field">
            <span>Game length</span>
            <div className="pg-seg">
              <button className={!setup.short ? 'active' : ''} onClick={() => setSetup({ ...setup, short: false })}>Full game</button>
              <button className={setup.short === true ? 'active' : ''} onClick={() => setSetup({ ...setup, short: true })}>Short game</button>
              {IS_LOCAL && <button className={setup.short === 'blind' ? 'active' : ''} onClick={() => setSetup({ ...setup, short: 'blind' })}>Blind Only</button>}
            </div>
          </div>
          <p className="pg-hint">
            {setup.short === 'blind'
              ? 'Testing: just the blind round, one face-down card each.'
              : `${roundCardCounts(setup.count, setup.short)[0]} cards in the first round, down to 1, then a blind round with one face-down card.`}
          </p>
          <div className="pg-actions pg-actions-full">
            <button className="pg-btn primary" onClick={() => (hasSeenHowItWorks() ? startGame() : setIntro(true))}>Play vs Bots</button>
            <button className="pg-btn" onClick={onBack}>Back</button>
          </div>
          <HowToPlay />
        </div>
        <PlayFooter note="Your game is saved only in this browser" />
        {intro && <HowItWorks onDone={() => { setIntro(false); startGame(); }} />}
      </div>
    );
  }

  const me = seats.findIndex((s) => s.isMe);
  return (
    <GameView
      key={dealNo}
      seats={seats}
      me={me}
      stage={stage}
      hand={hand}
      history={history}
      startDealer={startDealer}
      short={short}
      turnDeadline={turnDeadline}
      gameNo={dealNo}
      subtitle={`${n} players • ${LEVEL_LABEL[botLevel]} bots`}
      footerNote="Your game is saved only in this browser"
      onBid={(b) => setHand((h) => (h && h.phase === 'bidding' && h.turn === me ? placeBid(h, me, b) : h))}
      onWildcard={(suit: Suit) => setHand((h) => (h && h.phase === 'wildcard' && h.turn === me ? chooseWildcard(h, me, suit) : h))}
      onPlay={(card: Card) => setHand((h) => (h && h.phase === 'playing' && h.turn === me ? playCard(h, me, card) : h))}
      onNextRound={nextRound}
      onHome={onBack}
      homeConfirm={{ title: 'Leave the game?', message: 'Your current game will be lost and you will go back to the home page.', confirm: 'Leave' }}
      onQuit={onBack}
      quitConfirm={{ title: 'Quit this game?', message: 'Your current game will be lost and you will go back to the home page.', confirm: 'Quit' }}
      onNewGame={() => setStage('setup')}
      newGameConfirm={{
        title: 'Start a new game?',
        message: 'Your current game will be lost. You can pick the number of players and the bot skill level next.',
        confirm: 'Continue',
      }}
      onPlayAgain={playAgain}
      overBefore={[{ label: 'Change setup', onClick: () => setStage('setup') }]}
      overAfter={[{ label: 'Back to home', onClick: onBack }]}
    />
  );
}
