import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Bot, Eye, LogOut, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { Confetti } from '../components/Confetti';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  createEmptyRounds,
  getDealerIndexForRound,
  getMedalTier,
  getPlayerStats,
  calculateRoundScore,
  isExactEstimateHit,
  recolorPlayers,
  type Player,
  type RoundData,
} from '../game/bonusRules';
import { VERSION_LABEL } from '../version';
import { pickDemoNames } from '../game/demoNames';
import { isSoundEnabled, playChime, playSuccess, playTick, setSoundEnabled, subscribeSound } from '../game/sound';
import { SuitIcon } from './SuitIcon';
import { cardId, cardName, isRedSuit, sameCard, SUIT_NAME, SUITS, type Card, type Suit } from './cards';
import {
  blockedBid,
  BOT_LEVELS,
  botBid,
  botCard,
  botWildcard,
  type BotLevel,
  chooseWildcard,
  wildcardChooser,
  dealHand,
  isTrickComplete,
  legalBids,
  legalCards,
  placeBid,
  playCard,
  resolveTrick,
  roundCardCounts,
  trickWinner,
  tricksInRound,
  type HandState,
} from './engine';
import { PlayingCard } from './PlayingCard';
import { Scorecard } from './Scorecard';
import './play.css';

interface Seat {
  id: string;
  name: string;
  color: string;
  isHuman: boolean;
}
interface HistoryEntry {
  bids: number[];
  won: number[];
}
type Stage = 'setup' | 'playing' | 'summary' | 'over';

const HUMAN = 0;
const LEVEL_LABEL: Record<BotLevel, string> = { basic: 'Basic', intermediate: 'Intermediate', expert: 'Expert' };
// ?fast shortens the bot / animation pauses (used for automated testing)
const SPEED = typeof location !== 'undefined' && location.search.includes('fast') ? 0.08 : 1;
const ordinal = (n: number) => ['1st', '2nd', '3rd'][n] ?? `${n + 1}th`;

export type PlayRoute = 'select' | 'play';

export function PlayGame({
  route,
  onRoute,
  onExit,
}: {
  route: PlayRoute;
  onRoute: (route: PlayRoute, replace?: boolean) => void;
  onExit: () => void;
}) {
  const [setup, setSetup] = useState(() => ({
    name: localStorage.getItem('bonus-play-name') ?? '',
    count: 4,
    level: 'basic' as BotLevel,
  }));
  const [stage, setStage] = useState<Stage>('setup');
  const [seats, setSeats] = useState<Seat[]>([]);
  const soundOn = useSyncExternalStore(subscribeSound, isSoundEnabled);
  const [soundJustToggled, setSoundJustToggled] = useState(false);
  // the address bar follows the screen: /game-options for the setup screen, /play-vs-bots once a game is on
  // the options screen always starts at 4 players, Basic bots
  useEffect(() => {
    if (stage === 'setup') setSetup((x) => ({ ...x, count: 4, level: 'basic' }));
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
    if (route === 'select' && stage !== 'setup') {
      setCelebrate(false);
      setStage('setup');
    } else if (route === 'play' && stage === 'setup') onRoute('select', true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  // sound is on by default in play mode (until you mute it here)
  useEffect(() => {
    setSoundEnabled(localStorage.getItem('bonus-play-sound') !== 'off');
  }, []);
  const [botLevel, setBotLevel] = useState<BotLevel>('basic');
  const [startDealer, setStartDealer] = useState(0);
  const [dealNo, setDealNo] = useState(0); // bumps on every new game so the hand is re-dealt from scratch
  const [hand, setHand] = useState<HandState | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [selected, setSelected] = useState<Card | null>(null);
  const [sweeping, setSweeping] = useState<number | null>(null);
  const [gatherTo, setGatherTo] = useState<number | null>(null); // seat whose card the other cards slide under
  const [showScore, setShowScore] = useState(false);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const [wildAnnounce, setWildAnnounce] = useState<{ suit: Suit; by: number } | null>(null);
  const [confirmHome, setConfirmHome] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const [overOpen, setOverOpen] = useState(true);
  const [bursts, setBursts] = useState<{ x: number; y: number }[]>([]);

  const n = seats.length;
  const counts = useMemo(() => (n ? roundCardCounts(n) : []), [n]);
  const dealerOf = (r: number) => getDealerIndexForRound(r, startDealer, n);

  const players: Player[] = useMemo(
    () => seats.map((s) => ({ id: s.id, name: s.name, color: s.color })),
    [seats],
  );

  // ---- the tracking data (same shape the scorecard app uses) ----
  const rounds: RoundData[] = useMemo(() => {
    if (!n) return [];
    const base = createEmptyRounds(players);
    return base.map((r, i) => {
      const entries = { ...r.entries };
      const h = history[i];
      if (h) {
        players.forEach((p, pi) => (entries[p.id] = { estimate: h.bids[pi], actual: h.won[pi] }));
        return { ...r, started: true, completed: true, entries };
      }
      if (hand && hand.roundIndex === i) {
        const playing = hand.phase === 'playing' || hand.phase === 'done';
        players.forEach((p, pi) => {
          entries[p.id] = { estimate: hand.bids[pi], actual: playing ? hand.tricksWon[pi] : null };
        });
        return { ...r, started: playing, completed: false, entries };
      }
      return r;
    });
  }, [n, players, history, hand]);

  const stats = useMemo(() => getPlayerStats(rounds, players, true), [rounds, players]);

  // ---- starting / dealing ----
  const startGame = () => {
    const count = setup.count;
    const humanName = setup.name.trim() || 'You';
    localStorage.setItem('bonus-play-name', setup.name.trim());
    setBotLevel(setup.level);
    const names = pickDemoNames(count + 2).filter((x) => x !== humanName).slice(0, count - 1);
    const colored = recolorPlayers(Array.from({ length: count }, (_, i) => ({ id: `s${i}`, name: '' })));
    const next: Seat[] = colored.map((p, i) => ({
      id: p.id,
      name: i === HUMAN ? humanName : names[i - 1],
      color: p.color!,
      isHuman: i === HUMAN,
    }));
    const sd = HUMAN; // the human (first in the list) deals the first round
    const cs = roundCardCounts(count);
    setSeats(next);
    setStartDealer(sd);
    setDealNo((d) => d + 1);
    setHistory([]);
    setSelected(null);
    setSweeping(null);
    setCelebrate(false);
    setHand(dealHand(count, 0, cs[0], getDealerIndexForRound(0, sd, count)));
    setStage('playing');
  };

  const nextRound = () => {
    if (!hand) return;
    const r = hand.roundIndex + 1;
    if (r >= counts.length) {
      setStage('over');
      setOverOpen(true);
      setCelebrate(true);
      playSuccess();
      return;
    }
    setSelected(null);
    setHand(dealHand(n, r, counts[r], dealerOf(r)));
    setStage('playing');
  };

  // ---- the game loop: bots act, tricks resolve, rounds end ----
  useEffect(() => {
    if (!hand || stage !== 'playing' || wildAnnounce) return; // play waits while the wildcard is being announced
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms * SPEED));

    if (hand.phase === 'bidding') {
      const who = hand.turn;
      if (!seats[who]?.isHuman) {
        later(1500, () => setHand((h) => (h && h.phase === 'bidding' && h.turn === who ? placeBid(h, who, botBid(h, who, botLevel)) : h)));
      }
    } else if (hand.phase === 'wildcard') {
      const who = hand.turn;
      if (!seats[who]?.isHuman) {
        later(2200, () =>
          setHand((h) => (h && h.phase === 'wildcard' && h.turn === who ? chooseWildcard(h, who, botWildcard(h, who, botLevel)) : h)),
        );
      }
    } else if (hand.phase === 'playing') {
      if (isTrickComplete(hand)) {
        const winner = trickWinner(hand.trick, hand.trump);
        // show all the cards, slide them under the winner's card, wait a second, then fly the stack up to the winner's name
        later(900, () => setGatherTo(winner));
        later(2600, () => {
          setSweeping(winner); // fly the stack up to the winner's name
          later(750, () => {
            setSweeping(null);
            setGatherTo(null);
            setHand((h) => (h && isTrickComplete(h) ? resolveTrick(h) : h));
            if (winner === HUMAN) playChime();
          });
        });
      } else if (!seats[hand.turn]?.isHuman) {
        const who = hand.turn;
        // a bot "thinks" for a random 1 – 4 s with a full hand, like a real person; the fewer cards it holds the quicker it decides
        // (down to roughly half a second at the end of the round). No thinking needed with only one legal card.
        const frac = hand.hands[who].length / Math.max(1, tricksInRound(hand.cards));
        const lo = 500 + 500 * frac;
        const think = legalCards(hand, who).length > 1 ? lo + Math.random() * (500 + 2500 * frac) : Math.min(1000, lo);
        later(think, () =>
          setHand((h) =>
            h && h.phase === 'playing' && h.turn === who && !isTrickComplete(h) ? playCard(h, who, botCard(h, who, botLevel)) : h,
          ),
        );
      }
    } else if (hand.phase === 'done') {
      later(700, () => {
        setHistory((hs) => (hs.length === hand.roundIndex ? [...hs, { bids: hand.bids as number[], won: hand.tricksWon }] : hs));
        if (hand.bids[HUMAN] === hand.tricksWon[HUMAN]) playChime();
        setStage('summary');
      });
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [hand, stage, seats, wildAnnounce]); // eslint-disable-line react-hooks/exhaustive-deps

  // celebrate the winner(s) with bursts from the top of the screen
  useEffect(() => {
    if (stage !== 'over') return;
    setBursts([
      { x: window.innerWidth * 0.3, y: window.innerHeight * 0.35 },
      { x: window.innerWidth * 0.7, y: window.innerHeight * 0.35 },
    ]);
  }, [stage]);

  // ---- human actions ----
  const humanBids = stage === 'playing' && hand?.phase === 'bidding' && hand.turn === HUMAN;
  // a short pause after the last estimate before the wildcard popup appears
  const inWildPhase = stage === 'playing' && hand?.phase === 'wildcard';
  const [wildReady, setWildReady] = useState(false);
  useEffect(() => {
    if (!inWildPhase) { setWildReady(false); return; }
    const t = window.setTimeout(() => setWildReady(true), 2000 * SPEED);
    return () => window.clearTimeout(t);
  }, [inWildPhase]);
  const humanPicksWild = inWildPhase && wildReady && hand?.turn === HUMAN;
  const pickWild = (suit: Suit) => setHand((h) => (h && h.phase === 'wildcard' && h.turn === HUMAN ? chooseWildcard(h, HUMAN, suit) : h));
  const humanPlays =
    stage === 'playing' && hand?.phase === 'playing' && hand.turn === HUMAN && !isTrickComplete(hand) && !wildAnnounce;
  const legal = humanPlays && hand ? legalCards(hand, HUMAN) : [];

  const doBid = (b: number) => {
    if (!hand || !humanBids) return;
    setHand(placeBid(hand, HUMAN, b));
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

  const doPlay = (card: Card) => {
    if (!hand || !humanPlays) return;
    const src = document.querySelector('.pg-hand .pc-btn.is-selected .pc');
    launchRef.current = src ? src.getBoundingClientRect() : null;
    setSelected(null);
    setHand(playCard(hand, HUMAN, card));
  };

  const clickCard = (card: Card) => {
    if (!humanPlays) return;
    if (!legal.some((c) => sameCard(c, card))) return; // cards you may not play do nothing
    if (selected && sameCard(selected, card)) doPlay(card);
    else setSelected(card);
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

  // a card that is picked but not confirmed within 5 seconds drops back down
  useEffect(() => {
    if (!selected) return;
    const t = window.setTimeout(() => setSelected(null), 5000);
    return () => window.clearTimeout(t);
  }, [selected]);

  // Enter plays the selected card
  const selRef = useRef({ selected, doPlay });
  selRef.current = { selected, doPlay };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && selRef.current.selected) selRef.current.doPlay(selRef.current.selected);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const header = (
    <header className="topbar">
      <div className="topbar-inner">
        <a
          className="brand brand-link"
          href="/"
          title="Back to the scorecard"
          onClick={(e) => {
            e.preventDefault();
            if (stage === 'setup') onExit();
            else setConfirmHome(true);
          }}
        >
          <div className="brand-badge" aria-hidden="true">
            <span>♠</span>
            <span>♥</span>
            <span>♦</span>
            <span>♣</span>
          </div>
          <div>
            <h1 className="brand-title">Bonus Card Game</h1>
            <p className="brand-subtitle">
              {stage === 'setup' ? 'Play against the computer' : `${n} players • ${LEVEL_LABEL[botLevel]} bots`}
            </p>
          </div>
        </a>
        <div className="controls-bar">
          {stage !== 'setup' && (
            <button type="button" className="btn btn-danger-outline" onClick={() => setConfirmNew(true)}>
              <RotateCcw size={15} className="new-game-icon" />
              New Game
            </button>
          )}
          {stage !== 'setup' && (
            <>
              <button type="button" className="btn pg-nav-extra" onClick={() => setShowScore((v) => !v)}>
                <Eye size={15} className={`pg-eye-icon ${showScore ? '' : 'is-dim'}`} />
                Scorecard
              </button>
              <button type="button" className="btn pg-nav-extra" onClick={() => setConfirmQuit(true)}>
                <LogOut size={15} className="pg-quit-icon" />
                Quit
              </button>
            </>
          )}
          <button
            type="button"
            className={`btn btn-icon sound-btn ${soundJustToggled ? 'just-toggled' : ''}`}
            onMouseLeave={() => setSoundJustToggled(false)}
            onBlur={() => setSoundJustToggled(false)}
            onClick={() => {
              setSoundJustToggled(true);
              const next = !soundOn;
              setSoundEnabled(next); // inside the click, so the browser allows audio
              localStorage.setItem('bonus-play-sound', next ? 'on' : 'off');
              if (next) playChime();
            }}
            aria-label={soundOn ? 'Mute sounds' : 'Turn sound on'}
            aria-pressed={soundOn}
            title={soundOn ? 'Sound on (click to mute)' : 'Sound off (click to turn on)'}
          >
            <span className={`theme-icon-wrap sound-icon-wrap ${soundOn ? 'is-on' : 'is-off'}`} aria-hidden="true">
              <Volume2 size={16} className={`theme-icon sound-on-icon ${soundOn ? 'is-visible' : ''}`} />
              <VolumeX size={16} className={`theme-icon sound-off-icon ${soundOn ? '' : 'is-visible'}`} />
            </span>
          </button>
        </div>
      </div>
    </header>
  );

  // reminder: if you have not acted 8 s into your turn, three quiet ticks 1 s apart, then (after a 5 s pause) three more
  const myTurnKey =
    stage === 'playing' && hand && hand.turn === HUMAN && (hand.phase === 'bidding' || (hand.phase === 'playing' && !isTrickComplete(hand)))
      ? `${dealNo}-${hand.roundIndex}-${hand.phase}-${hand.tricks.length}-${hand.trick.length}`
      : null;
  useEffect(() => {
    if (!myTurnKey) return;
    const ids = [8000, 9000, 10000, 15000, 16000, 17000].map((ms) => window.setTimeout(playTick, ms));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [myTurnKey]);

  // announce the wildcard to everyone for 3 s when it has been chosen
  const announced = useRef('');
  useEffect(() => {
    if (!hand || !hand.trump || stage !== 'playing') return;
    const key = `${dealNo}-${hand.roundIndex}`;
    if (announced.current === key) return;
    announced.current = key;
    setWildAnnounce({ suit: hand.trump, by: wildcardChooser({ ...hand, phase: 'wildcard' }) });
    const id = window.setTimeout(() => setWildAnnounce(null), 3000 * SPEED);
    return () => window.clearTimeout(id);
  }, [hand?.trump, hand?.roundIndex, stage, dealNo]); // eslint-disable-line react-hooks/exhaustive-deps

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
    const n = btns.length;
    const room = width - cw;
    const even = Math.min(cw + 6, room / (n - 1)); // the spacing the hand always had
    const strips: number[] = Array(n - 1).fill(even);
    const pCount = playable.slice(0, -1).filter(Boolean).length;
    const dCount = n - 1 - pCount;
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
  const handRef = useRef<HTMLDivElement>(null);
  const prevPos = useRef<{ round: number; pos: Map<string, number> }>({ round: -1, pos: new Map() });
  useLayoutEffect(() => {
    const el = handRef.current;
    const round = hand ? dealNo * 100 + hand.roundIndex : -1;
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

  const footer = (
    <footer className="app-footer pg-footer">
      <span>&copy; {new Date().getFullYear()} Bonus Card Game by PJ4</span>
      <span className="app-footer-sep" aria-hidden="true">&middot;</span>
      <span>Your game is saved only in this browser</span>
      <span className="app-footer-sep" aria-hidden="true">&middot;</span>
      <span className="app-footer-version" title="Version running">{VERSION_LABEL}</span>
    </footer>
  );

  // ---------------------------------------------------------------- setup screen
  if (stage === 'setup') {
    return (
      <div className="pg-root">
        {header}
        <div className="pg-setup">
          <div className="pg-setup-suits" aria-hidden="true">
            <span><SuitIcon suit="S" /></span><span className="r"><SuitIcon suit="H" /></span><span><SuitIcon suit="C" /></span><span className="r"><SuitIcon suit="D" /></span>
          </div>
          <h1>Bonus Card Game</h1>
          <p className="pg-lead">
            Estimate how many tricks you will win, then play your cards. Match your estimate and get <b>10 bonus points</b>.
          </p>
          <label className="pg-field">
            <span>Your name</span>
            <input
              value={setup.name}
              maxLength={14}
              placeholder="You"
              onFocus={(e) => { const el = e.currentTarget; requestAnimationFrame(() => el.select()); }}
              onChange={(e) => setSetup({ ...setup, name: e.target.value })}
            />
          </label>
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
          <p className="pg-hint">
            {roundCardCounts(setup.count)[0]} cards in the first round, down to 1, then a blind round with one face-down card.
          </p>
          <div className="pg-actions">
            <button className="pg-btn primary" onClick={startGame}>Play vs Bots</button>
            <button className="pg-btn" onClick={onExit}>Back to scorecard</button>
          </div>
          <details className="pg-rules">
            <summary>How to play</summary>
            <ul>
              <li>Each round everyone is dealt the same number of cards.</li>
              <li>Starting left of the dealer, each player gives an estimate of how many tricks they expect to win. The dealer goes last and may not make the estimates add up to the number of tricks.</li>
              <li>The player with the highest estimate (who names the wildcard) leads the first trick. You must follow the led suit if you can; otherwise play anything. The highest card of the led suit wins the trick (Ace is high). The highest estimate in each round picks a <b>wildcard suit</b>: if you have none of the led suit you may play any card (a pass) or a wildcard, which beats every other suit; the higher wildcard wins.</li>
              <li>Score: win exactly your estimate = <b>10 + tricks</b>; miss = just the tricks you won.</li>
              <li>The last round is blind: one card each, you cannot see your own but you can see everyone else’s.</li>
            </ul>
          </details>
        </div>
        {footer}
      </div>
    );
  }

  if (!hand) return null;

  // ---------------------------------------------------------------- derived display values
  const target = tricksInRound(hand.cards);
  const blind = hand.cards === 0;
  const trickDone = isTrickComplete(hand);
  const winnerNow = trickDone ? trickWinner(hand.trick, hand.trump) : null;
  const myHand = hand.hands[HUMAN];
  const bidBlocked = humanBids ? blockedBid(hand, HUMAN) : null;

  let status = '';
  if (stage === 'playing') {
    if (hand.phase === 'bidding') {
      status = humanBids ? 'Your Estimate ?' : `${seats[hand.turn].name} is estimating…`;
    } else if (hand.phase === 'wildcard') {
      status = humanPicksWild ? 'Choose the wildcard suit' : `${seats[hand.turn].name} is choosing the wildcard…`;
    } else if (hand.phase === 'playing') {
      if (trickDone) status = `${seats[winnerNow!].name} wins the trick`;
      else if (humanPlays)
        status = selected ? `Tap ${cardName(selected)} again (or press Enter) to play it` : blind ? 'Your turn — play your blind card' : 'Your turn — pick a card';
      else status = `${seats[hand.turn].name} is playing…`;
    } else status = 'Round complete';
  }

  // the next step, shown in the top bar
  let nextStep: string | null = null;
  if (stage === 'playing') {
    if (hand.phase === 'bidding') nextStep = `${seats[hand.turn].name} to estimate`;
    else if (hand.phase === 'wildcard') nextStep = `${seats[hand.turn].name} to pick the wildcard`;
    else if (hand.phase === 'playing')
      nextStep = trickDone ? `${seats[winnerNow!].name} wins the trick` : `${seats[hand.turn].name} to play`;
    else nextStep = 'Round complete';
  } else if (stage === 'summary') nextStep = 'Round complete';
  else if (stage === 'over') nextStep = 'Game over';

  const standings = seats
    .map((s, i) => ({ s, i, total: stats[s.id]?.total ?? 0, hits: stats[s.id]?.hits ?? 0 }))
    .sort((a, b) => b.total - a.total);
  const totals = standings.map((x) => x.total);

  const slotFor = (i: number): { card?: Card; held?: boolean } => {
    const played = hand.trick.find((p) => p.player === i);
    if (played) return { card: played.card };
    if (blind && !seats[i].isHuman && hand.hands[i].length) return { card: hand.hands[i][0], held: true };
    return {};
  };

  const lastRound = hand.roundIndex >= counts.length - 1;

  return (
    <div className="pg-root">
      {header}
      <Confetti active={celebrate} bursts={bursts} />

      {/* top bar */}
      <div className="pg-bar">
        <div className="pg-bar-info">
          <span className="pg-badge">{blind ? 0 : hand.cards}</span>
          <div>
            <div className="pg-bar-title">
              Round {hand.roundIndex + 1}
            </div>
            <div className="pg-bar-sub">
              {blind ? 'Blind round' : `${hand.cards} cards each`}
              {' · '}Dealer {seats[hand.dealer].name}
              {nextStep && ` · ${nextStep}`}
            </div>
          </div>
        </div>
        {hand.trump && (
          <div className={`pg-wild ${isRedSuit(hand.trump) ? 'is-red' : ''}`} title={`Wildcard suit: ${SUIT_NAME[hand.trump]} — beats every other suit when you cannot follow the led suit`}>
            <span>Wildcard</span>
            <b aria-label={SUIT_NAME[hand.trump]}><SuitIcon suit={hand.trump} /></b>
          </div>
        )}
        <div className="pg-bar-actions pg-bar-extra">
          <button className="pg-btn small pg-icon-btn" onClick={() => setShowScore((v) => !v)}>
            <Eye size={14} className={`pg-eye-icon ${showScore ? '' : 'is-dim'}`} />
            Scorecard
          </button>
          <button className="pg-btn small pg-icon-btn" onClick={() => setConfirmQuit(true)}>
            <LogOut size={14} className="pg-quit-icon" />
            Quit
          </button>
        </div>
      </div>

      {/* table */}
      <div className={`pg-table ${n > 4 ? 'is-crowded' : ''} ${n > 5 ? 'is-packed' : ''}`} style={{ ['--n' as string]: n }}>
        {wildAnnounce && (
          <div className="pg-wild-announce" role="status" aria-live="polite">
            <small>{seats[wildAnnounce.by].isHuman ? 'You chose the wildcard' : `${seats[wildAnnounce.by].name} chose the wildcard`}</small>
            <span className={isRedSuit(wildAnnounce.suit) ? 'is-red' : ''} aria-label={SUIT_NAME[wildAnnounce.suit]}><SuitIcon suit={wildAnnounce.suit} /></span>
          </div>
        )}
        {seats.map((s, i) => {
          const active = stage === 'playing' && !trickDone && hand.phase !== 'done' && hand.turn === i;
          const slot = slotFor(i);
          const isWin = winnerNow === i || (sweeping === i);
          return (
            <div key={s.id} className={`pg-seat ${active ? 'is-active' : ''} ${s.isHuman ? 'is-me' : ''}`} style={{ gridColumn: i + 1 }}>
              <div className="pg-seat-card" style={{ ['--c' as string]: s.color }}>
                <div className="pg-seat-head">
                  <div className="pg-seat-name">
                    <span className="pg-dot" style={{ background: s.color }} />
                    <span>{s.isHuman ? (s.name.toLowerCase() === 'you' ? 'You' : `${s.name} ( You )`) : s.name}</span>
                    {hand.dealer === i && <em className="pg-d" title="Dealer">D</em>}
                    {!s.isHuman && <Bot size={16} className={`pg-bot-icon ${active ? 'is-thinking' : ''}`} aria-label="computer player" />}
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
                {slot.card && (
                  <PlayingCard
                    key={cardId(slot.card) + (slot.held ? 'h' : 'p')}
                    card={slot.card}
                    ref={s.isHuman && !slot.held ? glide : undefined}
                    className={`${hand.trump === slot.card.suit && !slot.held ? 'wild-badge' : ''} ${slot.held ? 'held' : s.isHuman ? 'is-mine' : 'thrown from-above'} ${isWin && !slot.held && winnerNow === i ? 'is-winner' : ''}`}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* bidding */}
      {humanBids && (
        <div className="pg-bidbox">
          <div className="pg-status is-you">{status}</div>
          <div className="pg-bid-row">
            {Array.from({ length: target + 1 }, (_, b) => {
              const ok = legalBids(hand, HUMAN).includes(b);
              return (
                <button
                  key={b}
                  className="pg-bid-btn"
                  style={{ ['--k' as string]: target > 0 ? b / target : 0 }}
                  disabled={!ok}
                  title={!ok ? `As dealer you can't estimate ${b}: the estimates would add up to ${target}` : `Estimate ${b}`}
                  onClick={() => doBid(b)}
                >
                  {b}
                </button>
              );
            })}
          </div>
          {bidBlocked !== null && (
            <div className="pg-bid-note">You are last to estimate, so you can’t choose {bidBlocked}.</div>
          )}
          {blind && <div className="pg-bid-note">Blind round: you can see everyone else’s card, but not yours.</div>}
        </div>
      )}

      {/* your hand */}
      <div className={`pg-hand ${humanPlays ? "" : "is-wait"}`} ref={handRef} key={`${dealNo}-${hand.roundIndex}`} style={{ ['--n' as string]: Math.max(myHand.length, 2) }}>
        {blind ? (
          myHand.length > 0 && (
            <button
              className={`pc-btn blind ${hand.phase !== 'playing' ? 'is-locked' : ''} ${humanPlays ? 'playable' : ''} ${selected ? 'is-selected' : ''}`}
              style={{ ['--i' as string]: 0 }}
              onClick={() => (humanPlays ? (selected ? doPlay(myHand[0]) : setSelected(myHand[0])) : undefined)}
              aria-label="Your blind card"
            >
              <PlayingCard faceDown />
              <span className="pg-blind-label">Your blind card</span>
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
                aria-label={`${cardName(c)}${isLegal ? ', playable' : ''}`}
              >
                <PlayingCard card={c} />
              </button>
            );
          })
        )}
      </div>
      {!humanBids && <div className={`pg-status ${humanPlays ? 'is-you' : ''}`}>{status}</div>}


      {/* trick log */}
      {hand.tricks.length > 0 && (
        <div className="pg-panel">
          <h3>Current Round</h3>
          <ol className="pg-tricks">
            {hand.tricks.map((t, k) => (
              <li key={k}>
                <span className="pg-tn">#{k + 1}</span>
                {t.plays.map((p) => (
                  <span
                    key={p.player}
                    className={`pg-tc ${isRedSuit(p.card.suit) ? 'is-red' : ''} ${p.player === t.winner ? 'won' : ''}`}
                    title={seats[p.player].name}
                    style={{ ['--c' as string]: seats[p.player].color }}
                  >
                    {cardName(p.card)}
                    {!seats[p.player].isHuman && <Bot size={11} className="pg-bot-icon pg-bot-mini" aria-label="computer player" />}
                  </span>
                ))}
                <span className="pg-tw">
                  → {seats[t.winner].name}
                  {!seats[t.winner].isHuman && <Bot size={14} className="pg-bot-icon" aria-label="computer player" />}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {showScore && (
        <div className="pg-panel">
          <h3>Scorecard</h3>
          <Scorecard botIds={seats.filter((x) => !x.isHuman).map((x) => x.id)} players={players} rounds={rounds} dealerOf={dealerOf} currentRound={stage === 'over' ? -1 : hand.roundIndex} />
        </div>
      )}

      {/* the highest estimate names the wildcard suit */}
      {humanPicksWild && (
        <div className="pg-modal" role="dialog" aria-modal="true" aria-label="Choose the wildcard suit">
          <div className="pg-modal-card pg-wild-card">
            <h2>You have the highest bid.<br />Choose your Wildcard</h2>
            <div className="pg-wild-suits">
              {SUITS.map((su) => (
                <button key={su} className={`pg-wild-suit ${isRedSuit(su) ? 'is-red' : ''}`} onClick={() => pickWild(su)} aria-label={SUIT_NAME[su]} title={SUIT_NAME[su]}>
                  <SuitIcon suit={su} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* round summary */}
      {stage === 'summary' && (
        <div className="pg-modal" role="dialog" aria-modal="true">
          <div className="pg-modal-card pg-sum-card">
            <h2>Round {hand.roundIndex + 1} complete</h2>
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
                      <td><span className="pg-dot" style={{ background: s.color }} /> {s.isHuman ? 'You' : s.name}</td>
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
            <button className="pg-btn primary" autoFocus onClick={nextRound}>
              {lastRound ? 'See final results' : 'Next Round'}
            </button>
          </div>
        </div>
      )}

      {/* game over */}
      {stage === 'over' && overOpen && (
        <div className="pg-modal" role="dialog" aria-modal="true">
          <div className="pg-modal-card pg-over">
            <h2>{standings[0].s.isHuman && totals.filter((t) => t === totals[0]).length === 1 ? 'You win! 🏆' : `${standings[0].s.name} wins!`}</h2>
            <ol className="pg-standings">
              {standings.map((x, k) => {
                const tier = getMedalTier(x.total, totals);
                return (
                  <li key={x.s.id} className={`${tier ?? ''}`} style={{ ['--d' as string]: `${k * 110}ms` }}>
                    <span className="pg-place">{tier ? ['🥇', '🥈', '🥉'][['gold', 'silver', 'bronze'].indexOf(tier)] : ordinal(k)}</span>
                    <span className="pg-dot" style={{ background: x.s.color }} />
                    <span className="pg-pname">{x.s.isHuman ? (x.s.name.toLowerCase() === 'you' ? 'You' : `${x.s.name} ( You )`) : x.s.name}</span>
                    <small>{x.hits} exact</small>
                    <b>{x.total}</b>
                  </li>
                );
              })}
            </ol>
            <div className="pg-actions">
              <button className="pg-btn primary" autoFocus onClick={startGame}>Play again</button>
              <button className="pg-btn" onClick={() => { setStage('setup'); setCelebrate(false); }}>Change setup</button>
              <button className="pg-btn" onClick={() => { setShowScore(true); setOverOpen(false); }}>View full tables</button>
              <button className="pg-btn" onClick={onExit}>Back to scorecard</button>
            </div>
          </div>
        </div>
      )}

      {stage === 'over' && !overOpen && (
        <div className="pg-playrow">
          <button className="pg-btn primary" onClick={() => setOverOpen(true)}>Show results</button>
          <button className="pg-btn" onClick={startGame}>Play again</button>
        </div>
      )}

      <ConfirmModal
        open={confirmHome}
        title="Leave the game?"
        message="Your current game will be lost and you will go back to the scorecard."
        confirmLabel="Leave"
        cancelLabel="Keep playing"
        onConfirm={() => { setConfirmHome(false); onExit(); }}
        onCancel={() => setConfirmHome(false)}
      />

      <ConfirmModal
        open={confirmNew}
        title="Start a new game?"
        message="Your current game will be lost. You can pick the number of players and the bot skill level next."
        confirmLabel="Continue"
        cancelLabel="Keep playing"
        onConfirm={() => { setConfirmNew(false); setCelebrate(false); setStage('setup'); }}
        onCancel={() => setConfirmNew(false)}
      />

      <ConfirmModal
        open={confirmQuit}
        title="Quit this game?"
        message="Your current game will be lost."
        confirmLabel="Quit"
        cancelLabel="Keep playing"
        onConfirm={() => { setConfirmQuit(false); setCelebrate(false); setStage('setup'); }}
        onCancel={() => setConfirmQuit(false)}
      />
      {footer}
    </div>
  );
}
