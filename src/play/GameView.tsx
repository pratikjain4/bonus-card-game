// The card table: seats, the cards on the felt, your hand, the estimate buttons, the round summary and the final results,
// with all their animations. It does not decide anything about the game: it shows the HandState it is given and reports what the
// person clicks. Play vs Bots (PlayGame.tsx) and Group Play (group/GroupGame.tsx) both put it on screen.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Bot, Eye, LogOut, RotateCcw, User, WifiOff } from 'lucide-react';
import { Confetti } from '../components/Confetti';
import { ConfirmModal } from '../components/ConfirmModal';
import { setBackGuard } from '../backGuard';
import { useWakeLock } from '../wakeLock';
import {
  calculateRoundScore,
  createEmptyRounds,
  getDealerIndexForRound,
  getMedalTier,
  getPlayerStats,
  isExactEstimateHit,
  type Player,
  type RoundData,
} from '../game/bonusRules';
import { buzz, playCardFlip, playChime, playSuccess, playTick, playWildWin, playYourTurn } from '../game/sound';
import { SuitIcon } from './SuitIcon';
import { cardId, cardName, isRedSuit, sameCard, SUIT_NAME, SUITS, type Card, type Suit } from './cards';
import {
  blockedBid,
  isTrickComplete,
  legalBids,
  legalCards,
  roundCardCounts,
  trickWinner,
  tricksInRound,
  wildcardChooser,
  type HandState,
} from './engine';
import { PlayingCard } from './PlayingCard';
import { Scorecard } from './Scorecard';
import { SPEED } from './speed';
import { PlayFooter, Topbar, toggleSound } from './Topbar';
import type { GameStage, HistoryEntry, Seat } from './types';
import './play.css';

const ordinal = (n: number) => ['1st', '2nd', '3rd'][n] ?? `${n + 1}th`;

export interface ConfirmText {
  title: string;
  message: string;
  confirm: string;
}

export interface GameViewProps {
  /** Group games: when (ms since the epoch, on this device's clock) a random legal card is played for the person whose turn it is; the last 10 s are counted down. */
  turnDeadline?: number | null;
  seats: Seat[];
  /** Index of the person looking at the screen. */
  me: number;
  stage: GameStage;
  hand: HandState;
  history: HistoryEntry[];
  startDealer: number;
  /** The short game (5 cards down to the blind round) instead of the full one. */
  short?: boolean | 'blind';
  /** Changes with every new game, so the animations start from scratch. */
  gameNo: number;
  subtitle: string;
  footerNote: string;

  onBid: (n: number) => void;
  onWildcard: (suit: Suit) => void;
  onPlay: (card: Card) => void;
  /** Moving on from the round summary; undefined when this person may not do it (group games: only the host). */
  onNextRound?: () => void;
  /** Shown instead of the Next Round button when onNextRound is undefined. */
  nextWaitingText?: string;

  /** The brand link (back to the scorecard). */
  onHome: () => void;
  homeConfirm: ConfirmText;
  /** The Quit button. */
  onQuit: () => void;
  quitConfirm: ConfirmText;
  quitLabel?: string;
  /** The New Game button; leave undefined to hide it. */
  onNewGame?: () => void;
  newGameConfirm?: ConfirmText;

  /** Game over: the main button (Play again), and further buttons before / after "View full tables". */
  onPlayAgain?: () => void;
  overBefore?: { label: string; onClick: () => void }[];
  overAfter?: { label: string; onClick: () => void }[];
  /** Asks first when the game-over "Back" button would do something big (the host deleting the room). */
  overBackConfirm?: ConfirmText;
  overNote?: string;

  /** Group games: lets the host hand a dropped player's seat to a bot. */
  onReplaceWithBot?: (seatIndex: number) => void;

  /** A big-screen viewer: `me` is -1, there is no hand or estimate panel, and the table is drawn larger. */
  spectator?: boolean;
}

/** A small fan of three playing cards, the front one showing a spade. */
function CardsIcon() {
  return (
    <svg width="24" height="18" viewBox="0 0 24 18" aria-hidden="true" strokeLinejoin="round">
      <g fill="#fff" stroke="currentColor" strokeWidth="1.3">
        <rect x="4.2" y="3.2" width="8" height="11.4" rx="1.6" transform="rotate(-22 8.2 9)" />
        <rect x="11.8" y="3.2" width="8" height="11.4" rx="1.6" transform="rotate(22 15.8 9)" />
        <rect x="8" y="1.6" width="8" height="12.6" rx="1.6" />
      </g>
      <path d="M12 5.2c-1.7 1.5-2.4 2.3-2.4 3.2a1.2 1.2 0 0 0 2.2.6c-.1.7-.3 1.2-.7 1.6h1.8c-.4-.4-.6-.9-.7-1.6a1.2 1.2 0 0 0 2.2-.6c0-.9-.7-1.7-2.4-3.2z" fill="currentColor" />
    </svg>
  );
}

export function GameView(p: GameViewProps) {
  const { seats, me, stage, hand, history, startDealer, gameNo } = p;

  const [selected, setSelected] = useState<Card | null>(null);
  const [sweeping, setSweeping] = useState<number | null>(null);
  const [gatherTo, setGatherTo] = useState<number | null>(null); // seat whose card the other cards slide under
  const [showScore, setShowScore] = useState(false);
  const [confirm, setConfirm] = useState<'home' | 'new' | 'quit' | 'back' | null>(null);
  // Back (browser button or phone gesture) during a game asks "leave the game?" like the Home / Quit buttons do
  const backGuarded = stage === 'playing' || stage === 'summary';
  useWakeLock(backGuarded); // the phone's screen stays on while the game is on screen
  useEffect(() => {
    if (!backGuarded) return;
    setBackGuard(() => setConfirm('home'));
    return () => setBackGuard(null);
  }, [backGuarded]);
  const [wildAnnounce, setWildAnnounce] = useState<{ suit: Suit; by: number } | null>(null);
  const [overOpen, setOverOpen] = useState(true);
  const [bursts, setBursts] = useState<{ x: number; y: number }[]>([]);

  const n = seats.length;
  const counts = useMemo(() => roundCardCounts(n, p.short ?? false), [n, p.short]);
  const dealerOf = (r: number) => getDealerIndexForRound(r, startDealer, n);

  const players: Player[] = useMemo(() => seats.map((s) => ({ id: s.id, name: s.name, color: s.color })), [seats]);

  // ---- the tracking data (same shape the scorecard app uses) ----
  const rounds: RoundData[] = useMemo(() => {
    const base = createEmptyRounds(players);
    return base.map((r) => {
      const entries = { ...r.entries };
      // the scorecard always lists the full game's rows: find which round of THIS game (if any) has this card count
      const i = counts.indexOf(r.cards);
      if (i < 0) return { ...r, skipped: true };
      const h = history[i];
      if (h) {
        players.forEach((pl, pi) => (entries[pl.id] = { estimate: h.bids[pi], actual: h.won[pi] }));
        return { ...r, started: true, completed: true, entries };
      }
      if (hand.roundIndex === i) {
        const playing = hand.phase === 'playing' || hand.phase === 'done';
        players.forEach((pl, pi) => {
          entries[pl.id] = { estimate: hand.bids[pi], actual: playing ? hand.tricksWon[pi] : null };
        });
        return { ...r, started: playing, completed: false, entries };
      }
      return r;
    });
  }, [players, history, hand, counts]);

  const stats = useMemo(() => getPlayerStats(rounds, players, true), [rounds, players]);

  // ---- the end of a trick: show all the cards, slide them under the winner's card, then fly the stack up to the winner's name.
  // (The game itself awards the trick a moment later, which clears these again.)
  const trickDone = isTrickComplete(hand);
  const winnerNow = trickDone ? trickWinner(hand.trick, hand.trump) : null;
  const trickKey = trickDone && stage === 'playing' ? `${gameNo}-${hand.roundIndex}-${hand.tricks.length}` : null;
  useEffect(() => {
    if (!trickKey || winnerNow === null) {
      setGatherTo(null);
      setSweeping(null);
      return;
    }
    const ids = [
      window.setTimeout(() => setGatherTo(winnerNow), 900 * SPEED),
      window.setTimeout(() => setSweeping(winnerNow), 2600 * SPEED),
    ];
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [trickKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // a soft flip sound whenever a card is turned over on the table (anyone's), and a special sound when a wildcard wins the trick
  const playsSoFar = hand.tricks.length * seats.length + hand.trick.length;
  const seenPlays = useRef({ round: hand.roundIndex, n: playsSoFar });
  useEffect(() => {
    const prev = seenPlays.current;
    if (prev.round === hand.roundIndex && playsSoFar > prev.n && stage === 'playing') playCardFlip();
    seenPlays.current = { round: hand.roundIndex, n: playsSoFar };
  }, [hand.roundIndex, playsSoFar]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!trickKey || !hand.trump || winnerNow === null) return;
    const led = hand.trick[0].card.suit;
    const winCard = hand.trick.find((t) => t.player === winnerNow)?.card;
    if (winCard && winCard.suit === hand.trump && led !== hand.trump) playWildWin();
  }, [trickKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // a chime when you win a trick, and when you hit your estimate at the end of a round
  const seenTricks = useRef({ round: hand.roundIndex, n: hand.tricks.length });
  useEffect(() => {
    const prev = seenTricks.current;
    if (prev.round === hand.roundIndex && hand.tricks.length > prev.n && hand.tricks[hand.tricks.length - 1].winner === me && me >= 0) playChime();
    seenTricks.current = { round: hand.roundIndex, n: hand.tricks.length };
  }, [hand.roundIndex, hand.tricks.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const prevStage = useRef(stage);
  useEffect(() => {
    if (prevStage.current === 'playing' && stage === 'summary' && me >= 0 && hand.bids[me] === hand.tricksWon[me]) playChime();
    if (prevStage.current !== 'over' && stage === 'over') playSuccess();
    prevStage.current = stage;
  }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps

  // celebrate the winner(s) with bursts from the top of the screen
  useEffect(() => {
    if (stage !== 'over') return;
    setOverOpen(true);
    setBursts([
      { x: window.innerWidth * 0.3, y: window.innerHeight * 0.35 },
      { x: window.innerWidth * 0.7, y: window.innerHeight * 0.35 },
    ]);
  }, [stage]);

  // ---- human actions ----
  const humanBids = stage === 'playing' && hand.phase === 'bidding' && hand.turn === me;
  // a short pause after the last estimate before the wildcard popup appears
  const inWildPhase = stage === 'playing' && hand.phase === 'wildcard';
  const [wildReady, setWildReady] = useState(false);
  useEffect(() => {
    if (!inWildPhase) {
      setWildReady(false);
      return;
    }
    const t = window.setTimeout(() => setWildReady(true), 2000 * SPEED);
    return () => window.clearTimeout(t);
  }, [inWildPhase]);
  const humanPicksWild = inWildPhase && wildReady && hand.turn === me;
  const humanPlays = stage === 'playing' && hand.phase === 'playing' && hand.turn === me && !trickDone && !wildAnnounce;
  const legal = humanPlays ? legalCards(hand, me) : [];

  const doBid = (b: number) => {
    if (humanBids) p.onBid(b);
  };
  const pickWild = (suit: Suit) => {
    if (humanPicksWild) p.onWildcard(suit);
  };

  // where the card you just played was in your hand, so it can glide from there onto the table
  const launchRef = useRef<DOMRect | null>(null);
  const glide = (el: HTMLElement | null) => {
    const from = launchRef.current;
    if (!el || !from) return;
    launchRef.current = null;
    const to = el.getBoundingClientRect();
    if (!to.width) return;
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const sc = from.width / to.width;
    el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${sc})`, offset: 0 },
        { transform: 'translate(0, 0) scale(1)', offset: 1 },
      ],
      { duration: Math.max(80, 520 * SPEED), easing: 'cubic-bezier(.25,.8,.3,1)' },
    );
  };

  const doPlay = (card: Card, from?: Element | null) => {
    if (!humanPlays) return;
    const src = from ?? document.querySelector('.pg-hand .pc-btn.is-selected .pc');
    launchRef.current = src ? src.getBoundingClientRect() : null;
    setSelected(null);
    p.onPlay(card);
  };

  // Throwing a card: press on it and flick it upwards (mouse or finger) to play it in one move.
  const flickRef = useRef<{ x: number; y: number; t: number; moved: boolean } | null>(null);
  const noClickUntil = useRef(0);
  // a second tap only counts once the card has finished rising, so a quick double-tap cannot play it by accident
  const selectedAt = useRef(0);
  const RISE_MS = 380;
  const select = (card: Card) => {
    selectedAt.current = performance.now();
    setSelected(card);
  };
  const flickHandlers = (card: Card) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!humanPlays || e.button !== 0) return;
      flickRef.current = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
      const f = flickRef.current;
      if (!f) return;
      const dx = e.clientX - f.x;
      const dy = e.clientY - f.y;
      if (!f.moved && Math.hypot(dx, dy) < 8) return;
      f.moved = true;
      const el = e.currentTarget;
      el.style.transition = 'none';
      el.style.zIndex = '20';
      el.style.transform = `translate(${dx * 0.5}px, ${Math.min(dy, 0)}px) rotate(${dx * 0.06}deg) scale(1.06)`;
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      const f = flickRef.current;
      flickRef.current = null;
      if (!f) return;
      const el = e.currentTarget;
      if (!f.moved) return; // a plain tap: the normal click handles it
      noClickUntil.current = performance.now() + 400; // the click that follows a drag is not a tap
      const dy = e.clientY - f.y;
      const speed = -dy / Math.max(1, performance.now() - f.t); // px per ms, upwards
      const thrown = dy <= -70 || (dy <= -30 && speed > 0.5);
      if (thrown && legal.some((c) => sameCard(c, card))) {
        doPlay(card, el.querySelector('.pc'));
      } else {
        el.style.transition = '';
        el.style.transform = '';
        el.style.zIndex = '';
      }
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      flickRef.current = null;
      e.currentTarget.style.transition = '';
      e.currentTarget.style.transform = '';
      e.currentTarget.style.zIndex = '';
    },
  });

  const clickCard = (card: Card) => {
    if (performance.now() < noClickUntil.current) return;
    if (!humanPlays) return;
    if (!legal.some((c) => sameCard(c, card))) return; // cards you may not play do nothing
    if (selected && sameCard(selected, card)) {
      if (performance.now() - selectedAt.current >= RISE_MS) doPlay(card);
    } else select(card);
  };

  // the game is always shown in the light theme; the scorecard app's own theme comes back on exit
  useEffect(() => {
    const root = document.documentElement;
    const before = root.getAttribute('data-theme');
    root.setAttribute('data-theme', 'light');
    return () => {
      if (before) root.setAttribute('data-theme', before);
    };
  }, []);

  // a card that is picked but not played within 3 seconds drops back down
  useEffect(() => {
    if (!selected) return;
    const t = window.setTimeout(() => setSelected(null), 3000);
    return () => window.clearTimeout(t);
  }, [selected]);

  const nameOf = (i: number) => seats[i].name + (seats[i].offline ? ' (offline)' : '');

  // your turn: a soft two-note ping right away, then a reminder, on every player's own screen (bots mode and Group Play): to estimate, pick the wildcard or play a card; if you have not acted 8 s into your turn, three quiet ticks 1 s apart, then (after a 5 s pause) three more
  const myTurnKey =
    stage === 'playing' && hand.turn === me && (hand.phase === 'bidding' || hand.phase === 'wildcard' || (hand.phase === 'playing' && !trickDone))
      ? `${gameNo}-${hand.roundIndex}-${hand.phase}-${hand.tricks.length}-${hand.trick.length}`
      : null;
  useEffect(() => {
    if (!myTurnKey) return;
    const first = window.setTimeout(() => { playYourTurn(); buzz(); }, 350); // a short beat after the screen settles: it is your turn now
    // (a card-play turn with the auto-play countdown has its own ticks, below, so these reminders are only for estimating and the wildcard)
    const hasCountdown = p.turnDeadline !== undefined && hand.phase === 'playing';
    const ids = hasCountdown ? [] : [8000, 9000, 10000, 15000, 16000, 17000].map((ms) => window.setTimeout(playTick, ms));
    return () => {
      window.clearTimeout(first);
      ids.forEach((id) => window.clearTimeout(id));
    };
  }, [myTurnKey]);

  // on your turn, while this tab is in the background, the tab title says so ("● Your turn"); it goes back when you return
  useEffect(() => {
    if (!myTurnKey) return;
    const base = document.title;
    const apply = () => { document.title = document.hidden ? '● Your turn' : base; };
    apply();
    document.addEventListener('visibilitychange', apply);
    return () => { document.removeEventListener('visibilitychange', apply); document.title = base; };
  }, [myTurnKey]);

  // announce the wildcard to everyone for 3 s when it has been chosen (not again when you just reconnected to a round in progress)
  const announced = useRef(hand.trump ? `${gameNo}-${hand.roundIndex}` : '');
  useEffect(() => {
    if (!hand.trump || stage !== 'playing') return;
    const key = `${gameNo}-${hand.roundIndex}`;
    if (announced.current === key) return;
    announced.current = key;
    setWildAnnounce({ suit: hand.trump, by: wildcardChooser({ ...hand, phase: 'wildcard' }) });
    const id = window.setTimeout(() => setWildAnnounce(null), 3000 * SPEED);
    return () => window.clearTimeout(id);
  }, [hand.trump, hand.roundIndex, stage, gameNo]); // eslint-disable-line react-hooks/exhaustive-deps

  // a face-down card flips over at the start of every round to announce it (not when you just reconnected to a round in progress)
  const freshStart = hand.phase === 'bidding' && (hand.bids as (number | null)[]).every((b) => b === null);
  const bannered = useRef(freshStart ? '' : `${gameNo}-${hand.roundIndex}`);
  const [banner, setBanner] = useState<string | null>(null);
  useEffect(() => {
    if (stage !== 'playing' || hand.phase !== 'bidding') return;
    const key = `${gameNo}-${hand.roundIndex}`;
    if (bannered.current === key) return;
    bannered.current = key;
    setBanner(key);
  }, [hand.roundIndex, hand.phase, stage, gameNo]); // eslint-disable-line react-hooks/exhaustive-deps
  // nobody can estimate until the banner has finished
  const intro = banner !== null || (stage === 'playing' && freshStart && bannered.current !== `${gameNo}-${hand.roundIndex}`);

  // keyboard (desktop): the arrow keys move through the estimates you may choose, Enter confirms the highlighted one
  const [kbBid, setKbBid] = useState<number | null>(null);
  const kbOpen = humanBids && !intro && confirm === null;
  useEffect(() => { if (!kbOpen) setKbBid(null); }, [kbOpen]);
  useEffect(() => {
    if (!kbOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const legalNow = legalBids(hand, me);
      if (e.key === 'Enter') {
        if (kbBid !== null && legalNow.includes(kbBid)) { e.preventDefault(); setKbBid(null); doBid(kbBid); }
        return;
      }
      const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0; // right / up: higher, left / down: lower
      if (!dir) return;
      e.preventDefault();
      setKbBid((cur) => {
        if (cur === null) return dir > 0 ? legalNow[0] : legalNow[legalNow.length - 1]; // first press: an end of the row
        const i = legalNow.indexOf(cur);
        const next = legalNow[Math.min(legalNow.length - 1, Math.max(0, (i < 0 ? 0 : i) + dir))]; // numbers you cannot choose are skipped
        return next;
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kbOpen, kbBid, hand, me]); // eslint-disable-line react-hooks/exhaustive-deps

  // keyboard (desktop), your turn to play a card. The cards you may play are numbered 1-9 (0 for the tenth) from the left: that key picks
  // the card, the same key again plays it. The arrow keys also walk through them, and Enter plays the picked one.
  const kbPlay = humanPlays && !intro && confirm === null;
  const playableCards = humanPlays ? (hand.hands[me] ?? []).filter((c) => legal.some((l) => sameCard(l, c))) : [];
  useEffect(() => {
    if (!kbPlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (/^[0-9]$/.test(e.key)) {
        const card = playableCards[e.key === '0' ? 9 : Number(e.key) - 1];
        if (!card) return;
        e.preventDefault();
        clickCard(card); // the same rules as a tap: a second press on the picked card plays it
        return;
      }
      if (e.key === 'Enter') {
        if (selected && performance.now() - selectedAt.current >= RISE_MS) { e.preventDefault(); doPlay(selected); }
        return;
      }
      const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0; // right / up: higher, left / down: lower
      if (!dir || playableCards.length === 0) return;
      e.preventDefault();
      const i = selected ? playableCards.findIndex((c) => sameCard(c, selected)) : -1;
      const next = i < 0 ? (dir > 0 ? 0 : playableCards.length - 1) : Math.min(playableCards.length - 1, Math.max(0, i + dir));
      select(playableCards[next]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kbPlay, hand, me, selected, legal]); // eslint-disable-line react-hooks/exhaustive-deps

  // keyboard (desktop), choosing the wildcard: the arrow keys move over the four suits (or press S, H, D or C), Enter confirms
  const [kbWild, setKbWild] = useState<Suit | null>(null);
  const kbWildOpen = humanPicksWild && confirm === null;
  useEffect(() => { if (!kbWildOpen) setKbWild(null); }, [kbWildOpen]);
  useEffect(() => {
    if (!kbWildOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      const letter = ({ s: 'S', h: 'H', d: 'D', c: 'C' } as Record<string, Suit>)[e.key.toLowerCase()];
      if (letter) {
        e.preventDefault();
        if (kbWild === letter) pickWild(letter); // the same key again confirms
        else setKbWild(letter);
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        if (kbWild) { e.preventDefault(); pickWild(kbWild); }
        return;
      }
      const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0; // right / up: higher, left / down: lower
      if (!dir) return;
      e.preventDefault();
      const i = kbWild ? SUITS.indexOf(kbWild) : -1;
      setKbWild(i < 0 ? (dir > 0 ? SUITS[0] : SUITS[SUITS.length - 1]) : SUITS[Math.min(SUITS.length - 1, Math.max(0, i + dir))]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kbWildOpen, kbWild]); // eslint-disable-line react-hooks/exhaustive-deps

  // keyboard (desktop), the round summary: Enter or Space starts the next round (a moment after it appears, so a key still held down does not skip it)
  const summaryShownAt = useRef(0);
  useEffect(() => { if (stage === 'summary') summaryShownAt.current = performance.now(); }, [stage]);
  const kbNext = stage === 'summary' && !!p.onNextRound && confirm === null;
  useEffect(() => {
    if (!kbNext) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'Enter' && e.key !== ' ')) return;
      if (performance.now() - summaryShownAt.current < 600) return;
      e.preventDefault();
      p.onNextRound?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kbNext, p.onNextRound]); // eslint-disable-line react-hooks/exhaustive-deps
  // keyboard (desktop): hold Alt to see the shortcuts, Alt + a letter does it (New game, Scorecard, Sound, Quit, Home)
  const [altHeld, setAltHeld] = useState(false);
  const altActions = useRef({ newGame: p.onNewGame ? () => setConfirm('new') : undefined });
  altActions.current = { newGame: p.onNewGame ? () => setConfirm('new') : undefined };
  const altBlocked = confirm !== null;
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') { if (!altBlocked) setAltHeld(true); return; }
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || altBlocked) return;
      const run = (fn?: () => void) => { if (fn) { e.preventDefault(); fn(); } };
      if (e.code === 'KeyN') run(altActions.current.newGame);
      else if (e.code === 'KeyS') run(() => setShowScore((v) => !v));
      else if (e.code === 'KeyM') run(toggleSound);
      else if (e.code === 'KeyQ') run(() => setConfirm('quit'));
      else if (e.code === 'KeyH') run(() => setConfirm('home'));
    };
    const onUp = (e: KeyboardEvent) => { if (e.key === 'Alt') { e.preventDefault(); setAltHeld(false); } }; // no browser menu when Alt is let go
    const off = () => setAltHeld(false);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', off);
    return () => { window.removeEventListener('keydown', onDown); window.removeEventListener('keyup', onUp); window.removeEventListener('blur', off); };
  }, [altBlocked]);
  useEffect(() => {
    if (!banner) return;
    const id = window.setTimeout(() => setBanner(null), 2800 * SPEED);
    return () => window.clearTimeout(id);
  }, [banner]);

  // while the table waits for a person (you, or another player in a group game) to estimate or play, a soft flashing line says so
  const waiter = stage === 'playing' && !intro && !wildAnnounce && (hand.phase === 'bidding' || (hand.phase === 'playing' && !trickDone)) ? seats[hand.turn] : undefined;
  const waitFor = !waiter || waiter.isBot ? '' : `Waiting for ${waiter.name} to ${hand.phase === 'bidding' ? 'Estimate' : 'play a Card'}`;
  // ...but only once the person has taken more than 4 s (the timer restarts on every new turn)
  const waitTurnKey = waitFor ? `${gameNo}-${hand.roundIndex}-${hand.phase}-${hand.turn}-${hand.tricks.length}-${hand.trick.length}` : '';
  const [waitShown, setWaitShown] = useState('');
  useEffect(() => {
    setWaitShown('');
    if (!waitTurnKey) return;
    const id = window.setTimeout(() => setWaitShown(waitTurnKey), 4000 * SPEED);
    return () => window.clearTimeout(id);
  }, [waitTurnKey]);
  const waitText = waitFor && waitShown === waitTurnKey ? waitFor : '';

  // the auto-play countdown: only the last 10 s are shown, the last 3 flash
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!p.turnDeadline) return;
    setClock(Date.now());
    const id = window.setInterval(() => setClock(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [p.turnDeadline]);
  const msLeft = p.turnDeadline ? p.turnDeadline - clock : null;
  const countdown =
    stage === 'playing' && !intro && msLeft !== null && msLeft > 0 && msLeft <= 10_000 && seats[hand.turn]
      ? { secs: Math.ceil(msLeft / 1000), urgent: msLeft <= 3_000, who: seats[hand.turn] }
      : null;

  // your own turn to play a card: a thin line under the hand starts shrinking 14 s before auto-play (amber, red once the pill shows)
  const earlyLeft = stage === 'playing' && !intro && msLeft !== null && msLeft > 0 && msLeft <= 14_000 && hand.turn === me ? msLeft : null;

  // the round summary: the next round starts by itself, with the same countdown in its last 10 s
  const summaryLeft = stage === 'summary' && msLeft !== null && msLeft > 0 && msLeft <= 10_000 ? Math.ceil(msLeft / 1000) : null;

  // on your own turn, five soft ticks with a short buzz while the auto-play countdown runs: at 9, 7, 5, 3 and 1 seconds left
  const tickSecs = countdown?.who.isMe ? countdown.secs : null;
  useEffect(() => {
    if (tickSecs !== null && [9, 7, 5, 3, 1].includes(tickSecs)) {
      playTick();
      buzz(40);
    }
  }, [tickSecs]);

  const gatherDelta = useRef(new Map<HTMLElement, { dx: number; dy: number }>());
  // the other cards of a finished trick slide under the winner's card, then the stack flies up to the winner's name
  useLayoutEffect(() => {
    const slots = Array.from(document.querySelectorAll<HTMLElement>('.pg-slot[data-seat]'));
    const win = gatherTo === null ? undefined : slots.find((el) => Number(el.dataset.seat) === gatherTo);
    const target = win?.getBoundingClientRect();
    const nameBox = win?.closest('.pg-seat')?.querySelector('.pg-seat-card')?.getBoundingClientRect();
    // the stack's own centre is the winner's slot; lift it to the name row (the slot itself is not moved by this)
    const lift = sweeping !== null && target && nameBox ? nameBox.top + nameBox.height / 2 - (target.top + target.height / 2) : 0;
    const fly = sweeping !== null ? ` translate(0px, ${lift}px) scale(.3)` : '';
    slots.forEach((el) => {
      const seat = el.closest<HTMLElement>('.pg-seat');
      if (!win || !target) {
        el.style.transform = '';
        if (seat) seat.style.zIndex = '';
        return;
      }
      if (el === win) {
        el.style.transform = fly.trim();
        if (seat) seat.style.zIndex = '5';
        return;
      }
      let d = gatherDelta.current.get(el);
      if (!d || sweeping === null) {
        const r = el.getBoundingClientRect(); // (not yet moved)
        d = { dx: target.left + target.width / 2 - (r.left + r.width / 2), dy: target.top - r.top };
        gatherDelta.current.set(el, d);
      }
      el.style.transform = `translate(${d.dx}px, ${d.dy}px)${fly}`;
      if (seat) seat.style.zIndex = '4';
    });
  }, [gatherTo, sweeping]);

  // phones: the hand overlaps. Cards you can play get more room; the greyed-out ones squeeze together to make it
  const [viewW, setViewW] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setViewW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const handRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = handRef.current;
    if (!el) return;
    const btns = Array.from(el.querySelectorAll<HTMLElement>('.pc-btn'));
    btns.forEach((b) => (b.style.marginLeft = ''));
    if (viewW > 640 || btns.length < 2 || btns.some((b) => b.classList.contains('blind'))) return;
    const cs = getComputedStyle(el);
    const width = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const cw = btns[0].offsetWidth;
    if (!cw) return;
    const playable = btns.map((b) => b.classList.contains('playable'));
    const count = btns.length;
    const room = width - cw;
    const even = Math.min(cw + 6, room / (count - 1)); // the spacing the hand always had
    const strips: number[] = Array(count - 1).fill(even);
    const pCount = playable.slice(0, -1).filter(Boolean).length;
    const dCount = count - 1 - pCount;
    if (pCount > 0 && dCount > 0) {
      // a playable card sits on top of the card after it; if that one is greyed out, the playable card gets its full width so the
      // greyed-out card starts right after it and stays visible. The greyed-out cards squeeze together to pay for it.
      const dMin = 15;
      const wanted = playable.slice(0, -1).map((isP, i) => (isP ? (playable[i + 1] ? even : cw) : 0));
      const wantedSum = wanted.reduce((x, y) => x + y, 0);
      const avail = room - dCount * dMin;
      const f = wantedSum > avail ? Math.max(0.35, avail / wantedSum) : 1;
      const used = wantedSum * f;
      const sd = Math.min(even, dMin + Math.max(0, avail - used) / dCount);
      playable.slice(0, -1).forEach((isP, i) => (strips[i] = isP ? wanted[i] * f : sd));
    }
    btns.forEach((b, i) => {
      if (i > 0) b.style.marginLeft = `${strips[i - 1] - cw}px`;
    });
  });

  // when a card leaves your hand, the others slide over to close the gap (FLIP on layout position)
  const prevPos = useRef<{ round: number; pos: Map<string, number> }>({ round: -1, pos: new Map() });
  useLayoutEffect(() => {
    const el = handRef.current;
    const round = gameNo * 100 + hand.roundIndex;
    const pos = new Map<string, number>();
    el?.querySelectorAll<HTMLElement>('.pc-btn[data-cid]').forEach((b) => pos.set(b.dataset.cid!, b.offsetLeft));
    const prev = prevPos.current;
    if (el && prev.round === round && pos.size <= prev.pos.size) {
      el.querySelectorAll<HTMLElement>('.pc-btn[data-cid]').forEach((b) => {
        const was = prev.pos.get(b.dataset.cid!);
        const dx = was === undefined ? 0 : was - b.offsetLeft;
        if (Math.abs(dx) > 1)
          b.animate([{ translate: `${dx}px 0` }, { translate: '0 0' }], {
            duration: Math.max(80, 650 * SPEED),
            easing: 'cubic-bezier(.22,.8,.25,1)',
          });
      });
    }
    prevPos.current = { round, pos };
  });

  // ---------------------------------------------------------------- derived display values
  const target = tricksInRound(hand.cards);
  const blind = hand.cards === 0;
  const myHand = hand.hands[me] ?? []; // a spectator holds nothing
  const bidBlocked = humanBids ? blockedBid(hand, me) : null;

  let status = '';
  if (stage === 'playing') {
    if (hand.phase === 'bidding') {
      status = humanBids ? 'Your Estimate ?' : `${nameOf(hand.turn)} is estimating…`;
    } else if (hand.phase === 'wildcard') {
      status = humanPicksWild ? 'Choose the wildcard suit' : `${nameOf(hand.turn)} is choosing the wildcard…`;
    } else if (hand.phase === 'playing') {
      if (trickDone) status = `${seats[winnerNow!].name} wins the trick`;
      else if (humanPlays)
        status = selected ? `Tap ${cardName(selected)} again, or swipe it up, to play it` : blind ? 'Your turn : Tap or swipe up your blind card' : 'Your turn : Tap a card, or swipe one up to throw it';
      else if (hand.turn === me) status = 'Your turn';
      else status = `${nameOf(hand.turn)} is playing…`;
    } else status = 'Round Completed';
  }

  // someone the table is waiting on has dropped out: the host may hand their seat to a bot
  const stuckOn =
    stage === 'playing' && !trickDone && hand.phase !== 'done' && seats[hand.turn]?.offline && !seats[hand.turn].isBot ? hand.turn : null;

  const standings = seats
    .map((s, i) => ({ s, i, total: stats[s.id]?.total ?? 0, hits: stats[s.id]?.hits ?? 0 }))
    .sort((a, b) => b.total - a.total);
  const totals = standings.map((x) => x.total);

  const slotFor = (i: number): { card?: Card; held?: boolean } => {
    const played = hand.trick.find((pl) => pl.player === i);
    if (played) return { card: played.card };
    return {};
  };

  const lastRound = hand.roundIndex >= counts.length - 1;
  const confirmText = confirm === 'home' ? p.homeConfirm : confirm === 'new' ? p.newGameConfirm : confirm === 'quit' ? p.quitConfirm : confirm === 'back' ? p.overBackConfirm : undefined;
  const runConfirmed = () => {
    const which = confirm;
    setConfirm(null);
    if (which === 'home') p.onHome();
    else if (which === 'new') p.onNewGame?.();
    else if (which === 'quit') p.onQuit();
    else if (which === 'back') p.overAfter?.[0]?.onClick();
  };

  const myName = (s: Seat) => (s.isMe ? (s.name.toLowerCase() === 'you' ? 'You' : `${s.name} ( You )`) : s.name);

  return (
    // the table is played with the mouse or by touch only: Enter, Space, Tab and the arrow keys do nothing here
    <div
      className={`pg-root ${p.spectator ? 'is-spectator' : ''} ${altHeld && !altBlocked ? 'alt-held' : ''}`}
      onKeyDownCapture={(e) => {
        if ((e.target as HTMLElement).closest?.('.modal-card')) return; // a pop-up on top of the table keeps its normal keys
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab' || e.key.startsWith('Arrow')) e.preventDefault();
      }}
    >
      <Topbar subtitle={p.subtitle} onBrand={() => setConfirm('home')}>
        {p.onNewGame && (
          <button type="button" className="btn btn-danger-outline" data-key="Alt+N" onClick={() => setConfirm('new')}>
            <RotateCcw size={15} className="new-game-icon" />
            New Game
          </button>
        )}
        <button type="button" className="btn pg-nav-extra" data-key="Alt+S" onClick={() => setShowScore((v) => !v)}>
          <Eye size={15} className={`pg-eye-icon ${showScore ? '' : 'is-dim'}`} />
          Scorecard
        </button>
        <button type="button" className="btn pg-nav-extra" data-key="Alt+Q" onClick={() => setConfirm('quit')}>
          <LogOut size={15} className="pg-quit-icon" />
          {p.quitLabel ?? 'Quit'}
        </button>
      </Topbar>
      <Confetti active={stage === 'over'} bursts={bursts} />

      {/* top bar */}
      <div className="pg-bar">
        <div className="pg-bar-info">
          <span className="pg-badge pg-badge-cards" title="Cards each">{blind ? 0 : hand.cards}<CardsIcon /></span>
          <div className="pg-bar-title">Round {hand.roundIndex + 1}</div>
          {/* phones: the wildcard sits on the same line, right after the round name */}
          {hand.trump && (
            <span className={`pg-bar-wild ${isRedSuit(hand.trump) ? 'is-red' : ''}`} title={`Wildcard suit: ${SUIT_NAME[hand.trump]}`}>
              Wildcard <b aria-label={SUIT_NAME[hand.trump]}><SuitIcon suit={hand.trump} /></b>
            </span>
          )}
        </div>
        {hand.trump && (
          <div className={`pg-wild ${isRedSuit(hand.trump) ? 'is-red' : ''}`} title={`Wildcard suit: ${SUIT_NAME[hand.trump]} — beats every other suit when you cannot follow the led suit`}>
            <span>Wildcard</span>
            <b aria-label={SUIT_NAME[hand.trump]}><SuitIcon suit={hand.trump} /></b>
          </div>
        )}
        <div className="pg-bar-actions pg-bar-extra">
          <button className="pg-btn small pg-icon-btn" data-key="Alt+S" onClick={() => setShowScore((v) => !v)} aria-label="Scorecard">
            <Eye size={14} className={`pg-eye-icon ${showScore ? '' : 'is-dim'}`} />
            <span className="pg-bar-label">Scorecard</span>
          </button>
          <button className="pg-btn small pg-icon-btn" data-key="Alt+Q" onClick={() => setConfirm('quit')} aria-label={p.quitLabel ?? 'Quit'}>
            <LogOut size={14} className="pg-quit-icon" />
            <span className="pg-bar-label">{p.quitLabel ?? 'Quit'}</span>
          </button>
        </div>
      </div>

      {/* table */}
      <div className={`pg-table ${n > 4 ? 'is-crowded' : ''} ${n > 5 ? 'is-packed' : ''}`} style={{ ['--n' as string]: n }}>
        {banner && (
          <div className="pg-rb" key={`rb-${banner}`} aria-hidden="true" style={{ ['--sp' as string]: SPEED }}>
            <div className="pg-rb-card">
              <div className="pg-rb-back" />
              <div className="pg-rb-face">
                <span className="pg-rb-s tl"><SuitIcon suit="S" /></span>
                <span className="pg-rb-s tr r"><SuitIcon suit="H" /></span>
                <span className="pg-rb-s bl"><SuitIcon suit="C" /></span>
                <span className="pg-rb-s br r"><SuitIcon suit="D" /></span>
                <b>ROUND {hand.roundIndex + 1}</b>
                <span>{blind ? 'Blind round' : `${hand.cards} ${hand.cards === 1 ? 'card' : 'cards'} each`}</span>
              </div>
            </div>
          </div>
        )}
        {humanPicksWild && (
          <div className="pg-modal pg-wild-modal" role="dialog" aria-modal="true" aria-label="Choose the wildcard suit">
            <div className="pg-modal-card pg-wild-card">
              <h2>You have the highest bid.<br />Choose your Wildcard</h2>
              <div className="pg-wild-suits">
                {SUITS.map((su) => (
                  <button key={su} className={`pg-wild-suit ${isRedSuit(su) ? 'is-red' : ''} ${kbWild === su ? 'is-kb' : ''}`} onClick={() => pickWild(su)} aria-label={SUIT_NAME[su]} title={SUIT_NAME[su]}>
                    <SuitIcon suit={su} />
                  </button>
                ))}
              </div>
              <p className="pg-kbtip">{kbWild ? `Press Enter to choose ${SUIT_NAME[kbWild]}` : 'Tip: ← → then Enter, or press S, H, D or C'}</p>
            </div>
          </div>
        )}
        {waitText && <div className="pg-waiting" key={waitText} role="status" aria-live="polite">{waitText}</div>}
        {wildAnnounce && (
          <div className="pg-wild-announce" role="status" aria-live="polite">
            <small>{seats[wildAnnounce.by].isMe ? 'You chose the wildcard' : `${seats[wildAnnounce.by].name} chose the wildcard`}</small>
            <span className={isRedSuit(wildAnnounce.suit) ? 'is-red' : ''} aria-label={SUIT_NAME[wildAnnounce.suit]}><SuitIcon suit={wildAnnounce.suit} /></span>
          </div>
        )}
        {seats.map((s, i) => {
          const active = stage === 'playing' && !trickDone && hand.phase !== 'done' && hand.turn === i;
          const slot = slotFor(i);
          const isWin = winnerNow === i || sweeping === i;
          return (
            <div key={s.id} className={`pg-seat ${active ? 'is-active' : ''} ${s.isMe ? 'is-me' : ''} ${s.offline ? 'is-offline' : ''}`} style={{ gridColumn: i + 1 }}>
              <div className="pg-seat-card" style={{ ['--c' as string]: s.color }}>
                {/* who is who, on the top edge: a robot for the computer, a person for the others, and "You" for yourself */}
                {s.isBot ? (
                  <span className={`pg-seat-kind ${active ? 'is-thinking' : ''}`} title="Computer player"><Bot size={14} aria-label="computer player" /></span>
                ) : s.isMe ? (
                  <span className="pg-seat-kind is-you">You</span>
                ) : (
                  <span className="pg-seat-kind" title="Player"><User size={14} aria-label="player" /></span>
                )}
                <div className="pg-seat-head">
                  <div className="pg-seat-name">
                    {/* (a player who kept the default name "You" is already tagged, so the name is not written twice) */}
                    <span>{s.isMe && s.name.toLowerCase() === 'you' ? ' ' : s.name}</span>
                    {hand.dealer === i && <em className="pg-d" title="Dealer">D</em>}
                    {s.offline && <WifiOff size={14} className="pg-offline-icon" aria-label="disconnected" />}
                  </div>
                  <div className="pg-seat-total">{stats[s.id]?.total ?? 0} pts</div>
                </div>
                <div className="pg-seat-stats">
                  <span key={`b${hand.bids[i]}`} className={`pg-chip ${hand.bids[i] !== null ? 'pop' : ''}`}>
                    Estimate <b>{hand.bids[i] ?? '–'}</b>
                  </span>
                  <span key={`w${hand.tricksWon[i]}`} className={`pg-chip ${hand.tricksWon[i] ? 'pop' : ''} ${hand.tricks.length > 0 && hand.bids[i] !== null && hand.tricksWon[i] === hand.bids[i] ? 'ok' : ''}`}>
                    Actual <b>{hand.bids[i] === null ? '–' : hand.tricksWon[i]}</b>
                  </span>
                </div>
              </div>
              <div
                data-seat={i}
                className={`pg-slot ${sweeping !== null ? 'sweep' : ''}`}
                style={{ ['--dx' as string]: sweeping !== null ? sweeping - i : 0 }}
              >
                {slot.card && (() => {
                  const face = (
                    <PlayingCard
                      key={cardId(slot.card!) + (slot.held ? 'h' : 'p')}
                      card={slot.card}
                      faceDown={p.spectator && slot.held}
                      ref={s.isMe && !slot.held ? glide : undefined}
                      className={`${hand.trump === slot.card!.suit && !slot.held ? 'wild-badge' : ''} ${slot.held ? 'held' : s.isMe ? 'is-mine' : 'thrown from-above'} ${isWin && !slot.held && winnerNow === i ? 'is-winner' : ''}`}
                    />
                  );
                  // the blind round: a card is turned over as it is played
                  return blind ? (
                    <span className="pc-flip"><span className="pc-flip-in">
                      <span className="pc-flip-front">{face}</span>
                      <span className="pc-flip-back"><PlayingCard faceDown /></span>
                    </span></span>
                  ) : face;
                })()}
                {/* once the other cards have slid under the winner's, it says so for a moment before everything is cleared away */}
                {gatherTo === i && slot.card && <span className="pg-wins">Wins</span>}
              </div>
            </div>
          );
        })}
      </div>

      {/* bidding */}
      {humanBids && !intro && (
        <div className="pg-bidbox">
          <div className="pg-status is-you">{status}</div>
          <div className="pg-bid-row">
            {Array.from({ length: target + 1 }, (_, b) => {
              const ok = legalBids(hand, me).includes(b);
              return (
                <button
                  key={b}
                  className={`pg-bid-btn ${kbBid === b ? 'is-kb' : ''}`}
                  style={{ ['--k' as string]: Math.min(1, b / 13) }} /* a number is always drawn at the same size, whatever the round */
                  disabled={!ok}
                  title={!ok ? `As dealer you can't estimate ${b}: the estimates would add up to ${target}` : `Estimate ${b}`}
                  onClick={() => doBid(b)}
                >
                  {b}
                </button>
              );
            })}
          </div>
          <div className={`pg-bid-note pg-bid-kb ${kbBid === null ? 'is-tip' : ''}`}>
            {kbBid !== null ? `Press Enter to estimate ${kbBid}` : 'Choose your option using arrow keys, and press Enter to confirm'}
          </div>
          {bidBlocked !== null && <div className="pg-bid-note">You are last to estimate, so you can’t choose {bidBlocked}.</div>}
        </div>
      )}

      {/* your hand (a spectator has none) */}
      {!p.spectator && (
      <div className={`pg-hand ${humanPlays ? '' : 'is-wait'}`} ref={handRef} key={`${gameNo}-${hand.roundIndex}`} style={{ ['--n' as string]: Math.max(myHand.length, 2) }}>
        {blind ? (
          myHand.length > 0 && (
            <button
              className={`pc-btn blind ${hand.phase !== 'playing' ? 'is-locked' : ''} ${humanPlays ? 'playable' : ''} ${selected ? 'is-selected' : ''}`}
              style={{ ['--i' as string]: 0 }}
              onClick={() => (humanPlays && performance.now() >= noClickUntil.current ? (selected ? (performance.now() - selectedAt.current >= RISE_MS ? doPlay(myHand[0]) : undefined) : select(myHand[0])) : undefined)}
              {...flickHandlers(myHand[0])}
              aria-label="Your blind card"
            >
              <PlayingCard faceDown />
              <span className="pg-blind-label">Your blind card</span>
              {humanPlays && <span className="pg-kn" aria-hidden="true">1</span>}
            </button>
          )
        ) : (
          myHand.map((c, i) => {
            const isLegal = humanPlays && legal.some((l) => sameCard(l, c));
            const isSel = selected !== null && sameCard(selected, c);
            return (
              <button
                key={cardId(c)}
                data-cid={cardId(c)}
                className={`pc-btn ${hand.trump === c.suit ? 'is-wild' : ''} ${isLegal ? 'playable' : ''} ${humanPlays && !isLegal ? 'is-illegal' : ''} ${hand.phase !== 'playing' ? 'is-locked' : ''} ${isSel ? 'is-selected' : ''}`}
                style={{ ['--i' as string]: i }}
                disabled={hand.phase !== 'playing' || (humanPlays && !isLegal)}
                onClick={() => clickCard(c)}
                {...flickHandlers(c)}
                // with a mouse, moving onto a different card puts the selected one back down, as if it was never selected
                onPointerEnter={(e) => { if (e.pointerType === 'mouse' && isLegal && selected && !sameCard(selected, c)) setSelected(null); }}
                aria-label={`${cardName(c)}${isLegal ? ', playable' : ''}`}
              >
                <PlayingCard card={c} />
                {isLegal && playableCards.indexOf(c) < 10 && <span className="pg-kn" aria-hidden="true">{(playableCards.indexOf(c) + 1) % 10}</span>}
              </button>
            );
          })
        )}
      </div>
      )}
      {!humanBids && <div className={`pg-status ${humanPlays ? 'is-you' : ''}`}>{status}</div>}
      {(countdown || earlyLeft !== null) && (
        // on your own turn the pill starts as a thin line 14 s before auto-play and grows into the pill at 10 s
        <div className="pg-autoplay-slot">
          <div
            className={`pg-autoplay ${countdown ? '' : 'is-thin'} ${msLeft! <= 8_000 ? 'is-hot' : ''} ${countdown?.urgent ? 'is-urgent' : ''}`}
            style={{ ['--h' as string]: Math.round(Math.max(0, Math.min(10_000, msLeft!)) * 0.0038), ['--u' as string]: (1 - Math.max(0, Math.min(10_000, msLeft!)) / 10_000).toFixed(3) }} /* --h: hue from amber (38) to red (0); --u: urgency 0 → 1 */
            role="timer"
            aria-live="off"
          >
            <span className="pg-autoplay-bar" style={{ width: `${Math.max(0, Math.min(100, (msLeft! / (earlyLeft !== null ? 14_000 : 10_000)) * 100))}%` }} />
            <b>{countdown && !countdown.who.isMe ? `Auto-play for ${countdown.who.name}` : 'Auto-play'} in {Math.ceil(msLeft! / 1000)}</b>
          </div>
        </div>
      )}
      {stuckOn !== null && p.onReplaceWithBot && (
        <div className="pg-stuck">
          <span>{seats[stuckOn].name} has lost their connection.</span>
          <button className="pg-btn small" onClick={() => p.onReplaceWithBot!(stuckOn)}>
            <Bot size={14} /> Let a bot take over
          </button>
        </div>
      )}

      {/* trick log */}
      {hand.tricks.length > 0 && (
        <div className="pg-panel">
          <h3>Current Round</h3>
          <ol className="pg-tricks">
            {hand.tricks.map((t, k) => {
              // a trick the wildcard won: the winning card is a wildcard and the suit that was led is not
              const ledSuit = (t.plays.find((x) => x.player === t.leader) ?? t.plays[0]).card.suit;
              const trumped = hand.trump !== null && t.plays.some((x) => x.player === t.winner && x.card.suit === hand.trump) && ledSuit !== hand.trump;
              return (
              <li key={k} className={trumped ? 'is-trumped' : ''} title={trumped ? 'Won with the wildcard' : undefined}>
                <span className="pg-tn">#{k + 1}</span>
                {t.plays.map((pl) => (
                  <span
                    key={pl.player}
                    className={`pg-tc ${isRedSuit(pl.card.suit) ? 'is-red' : ''} ${pl.player === t.winner ? 'won' : ''}`}
                    title={seats[pl.player].name}
                    style={{ ['--c' as string]: seats[pl.player].color }}
                  >
                    {cardName(pl.card)}
                  </span>
                ))}
                <span className="pg-tw">
                  → {seats[t.winner].name}
                </span>
              </li>
              );
            })}
          </ol>
        </div>
      )}

      {showScore && (
        <div className="pg-panel">
          <h3>Scorecard</h3>
          <Scorecard botIds={seats.filter((x) => x.isBot).map((x) => x.id)} players={players} rounds={rounds} dealerOf={(row) => { const k = counts.indexOf(rounds[row].cards); return k < 0 ? -1 : dealerOf(k); }} currentRound={stage === 'over' ? -1 : rounds.findIndex((r) => r.cards === counts[hand.roundIndex])} />
        </div>
      )}

      {/* the highest estimate names the wildcard suit */}

      {/* round summary */}
      {stage === 'summary' && (
        <div className="pg-modal" role="dialog" aria-modal="true">
          <div className="pg-modal-card pg-sum-card">
            <h2>Round Completed</h2>
            <table className="pg-sum">
              <thead>
                <tr><th>Player</th><th>Estimate</th><th>Actual</th><th>BONUS</th><th>Round Total</th><th>Grand Total</th></tr>
              </thead>
              <tbody>
                {seats.map((s, i) => {
                  const exact = isExactEstimateHit(hand.bids[i], hand.tricksWon[i]);
                  const roundTotal = calculateRoundScore(hand.bids[i], hand.tricksWon[i]) ?? 0;
                  return (
                    <tr key={s.id} className={exact ? 'hit' : ''} style={{ ['--d' as string]: `${i * 90}ms` }}>
                      <td><span className="pg-dot" style={{ background: s.color }} /> {s.isMe ? 'You' : s.name}</td>
                      <td>{hand.bids[i]}</td>
                      <td>{hand.tricksWon[i]}</td>
                      <td className="pts">{exact ? '+10' : '0'}</td>
                      <td>{roundTotal}</td>
                      <td><b>{stats[s.id]?.total ?? 0}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {p.onNextRound ? (
              <button className={`pg-btn primary ${msLeft !== null ? 'has-fill' : ''}`} onClick={p.onNextRound}>
                {msLeft !== null && <span className="pg-next-fill" style={{ width: `${Math.max(0, Math.min(100, (1 - msLeft / 10_000) * 100))}%` }} />}
                <span className="pg-next-label">{lastRound ? 'See final results' : 'Next Round'}</span>
              </button>
            ) : (
              <p className="pg-wait">{p.nextWaitingText ?? 'Waiting…'}</p>
            )}
            {p.onNextRound && <p className="pg-kbtip">Press Enter or Space to continue</p>}
            {summaryLeft !== null && (
              <p className={`pg-summary-count ${summaryLeft <= 3 ? 'is-urgent' : ''}`} role="timer" aria-live="off">
                {lastRound ? 'Final results' : 'Next round'} in {summaryLeft}
              </p>
            )}
          </div>
        </div>
      )}

      {/* game over */}
      {stage === 'over' && overOpen && (
        <div className="pg-modal" role="dialog" aria-modal="true">
          <div className="pg-modal-card pg-over">
            <h2>{standings[0].s.isMe && totals.filter((t) => t === totals[0]).length === 1 ? 'You win! 🏆' : `${standings[0].s.name} wins!`}</h2>
            <ol className="pg-standings">
              {standings.map((x, k) => {
                const tier = getMedalTier(x.total, totals);
                return (
                  <li key={x.s.id} className={`${tier ?? ''}`} style={{ ['--d' as string]: `${k * 110}ms` }}>
                    <span className="pg-place">{tier ? ['🥇', '🥈', '🥉'][['gold', 'silver', 'bronze'].indexOf(tier)] : ordinal(k)}</span>
                    <span className="pg-dot" style={{ background: x.s.color }} />
                    <span className="pg-pname">{myName(x.s)}</span>
                    <small>{x.hits} bonus</small>
                    <b>{x.total}</b>
                  </li>
                );
              })}
            </ol>
            {p.overNote && <p className="pg-wait">{p.overNote}</p>}
            <div className="pg-actions">
              {p.onPlayAgain && (
                <button className="pg-btn primary" onClick={p.onPlayAgain}>Play Again</button>
              )}
              <button className="pg-btn" onClick={() => { setShowScore(true); setOverOpen(false); }}>Show Full Results</button>
              {p.overAfter?.[0] && (
                <button className="pg-btn" onClick={() => (p.overBackConfirm ? setConfirm('back') : p.overAfter![0].onClick())}>Back</button>
              )}
            </div>
          </div>
        </div>
      )}

      {stage === 'over' && !overOpen && (
        <div className="pg-playrow">
          <button className="pg-btn primary" onClick={() => setOverOpen(true)}>Show results</button>
          {p.onPlayAgain && <button className="pg-btn" onClick={p.onPlayAgain}>Play Again</button>}
        </div>
      )}

      <ConfirmModal
        open={confirm !== null && !!confirmText}
        title={confirmText?.title ?? ''}
        message={confirmText?.message ?? ''}
        confirmLabel={confirmText?.confirm ?? 'OK'}
        cancelLabel="Keep playing"
        initialFocus="cancel"
        onConfirm={runConfirmed}
        onCancel={() => setConfirm(null)}
      />
      <PlayFooter note={p.footerNote} />
    </div>
  );
}
