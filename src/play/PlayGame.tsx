import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Eye, LogOut, RotateCcw } from 'lucide-react';
import { Confetti } from '../components/Confetti';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  calculateRoundScore,
  createEmptyRounds,
  getDealerIndexForRound,
  getMedalTier,
  getPlayerStats,
  isExactEstimateHit,
  recolorPlayers,
  type Player,
  type RoundData,
} from '../game/bonusRules';
import { pickDemoNames } from '../game/demoNames';
import { playChime, playSuccess } from '../game/sound';
import { cardId, cardName, isRedSuit, sameCard, type Card } from './cards';
import {
  blockedBid,
  botBid,
  botCard,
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
// ?fast shortens the bot / animation pauses (used for automated testing)
const SPEED = typeof location !== 'undefined' && location.search.includes('fast') ? 0.08 : 1;
const ordinal = (n: number) => ['1st', '2nd', '3rd'][n] ?? `${n + 1}th`;

export function PlayGame({ onExit }: { onExit: () => void }) {
  const [setup, setSetup] = useState(() => ({
    name: localStorage.getItem('bonus-play-name') ?? '',
    count: Number(localStorage.getItem('bonus-play-count')) || 4,
  }));
  const [stage, setStage] = useState<Stage>('setup');
  const [seats, setSeats] = useState<Seat[]>([]);
  const [startDealer, setStartDealer] = useState(0);
  const [hand, setHand] = useState<HandState | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [selected, setSelected] = useState<Card | null>(null);
  const [sweeping, setSweeping] = useState<number | null>(null);
  const [showScore, setShowScore] = useState(true);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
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
        const playing = hand.phase !== 'bidding';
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
    localStorage.setItem('bonus-play-count', String(count));
    const names = pickDemoNames(count + 2).filter((x) => x !== humanName).slice(0, count - 1);
    const colored = recolorPlayers(Array.from({ length: count }, (_, i) => ({ id: `s${i}`, name: '' })));
    const next: Seat[] = colored.map((p, i) => ({
      id: p.id,
      name: i === HUMAN ? humanName : names[i - 1],
      color: p.color!,
      isHuman: i === HUMAN,
    }));
    const sd = Math.floor(Math.random() * count);
    const cs = roundCardCounts(count);
    setSeats(next);
    setStartDealer(sd);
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
    if (!hand || stage !== 'playing') return;
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms * SPEED));

    if (hand.phase === 'bidding') {
      const who = hand.turn;
      if (!seats[who]?.isHuman) {
        later(1500, () => setHand((h) => (h && h.phase === 'bidding' && h.turn === who ? placeBid(h, who, botBid(h, who)) : h)));
      }
    } else if (hand.phase === 'playing') {
      if (isTrickComplete(hand)) {
        const winner = trickWinner(hand.trick, hand.trump);
        later(1500, () => {
          setSweeping(winner);
          later(520, () => {
            setSweeping(null);
            setHand((h) => (h && isTrickComplete(h) ? resolveTrick(h) : h));
            if (winner === HUMAN) playChime();
          });
        });
      } else if (!seats[hand.turn]?.isHuman) {
        const who = hand.turn;
        later(1500, () =>
          setHand((h) =>
            h && h.phase === 'playing' && h.turn === who && !isTrickComplete(h) ? playCard(h, who, botCard(h, who)) : h,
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
  }, [hand, stage, seats]);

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
  const humanPlays =
    stage === 'playing' && hand?.phase === 'playing' && hand.turn === HUMAN && !isTrickComplete(hand);
  const legal = humanPlays && hand ? legalCards(hand, HUMAN) : [];

  const doBid = (b: number) => {
    if (!hand || !humanBids) return;
    setHand(placeBid(hand, HUMAN, b));
  };

  const doPlay = (card: Card) => {
    if (!hand || !humanPlays) return;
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
              {stage === 'setup' ? 'Play against the computer' : `${n} players • 52-card deck`}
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
                <span className="pg-swap">
                  <span className={showScore ? 'on' : ''}>Hide</span>
                  <span className={showScore ? '' : 'on'}>Show</span>
                </span>
                {' '}scorecard
              </button>
              <button type="button" className="btn pg-nav-extra" onClick={() => setConfirmQuit(true)}>
                <LogOut size={15} className="pg-quit-icon" />
                Quit
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );

  // ---------------------------------------------------------------- setup screen
  if (stage === 'setup') {
    return (
      <div className="pg-root">
        {header}
        <div className="pg-setup">
          <div className="pg-setup-suits" aria-hidden="true">
            <span>♠</span><span className="r">♥</span><span>♣</span><span className="r">♦</span>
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
          <p className="pg-hint">
            {roundCardCounts(setup.count)[0]} cards in the first round, down to 1, then a blind round with one face-down card.
          </p>
          <div className="pg-actions">
            <button className="pg-btn primary" onClick={startGame}>Deal me in</button>
            <button className="pg-btn" onClick={onExit}>Back to scorecard</button>
          </div>
          <details className="pg-rules">
            <summary>How to play</summary>
            <ul>
              <li>Each round everyone is dealt the same number of cards.</li>
              <li>Starting left of the dealer, each player gives an estimate of how many tricks they expect to win. The dealer goes last and may not make the estimates add up to the number of tricks.</li>
              <li>The player left of the dealer leads. You must follow the led suit if you can; otherwise play anything. The highest card of the led suit wins the trick (Ace is high). There is no trump suit.</li>
              <li>Score: win exactly your estimate = <b>10 + tricks</b>; miss = just the tricks you won.</li>
              <li>The last round is blind: one card each, you cannot see your own but you can see everyone else’s.</li>
            </ul>
          </details>
        </div>
      </div>
    );
  }

  if (!hand) return null;

  // ---------------------------------------------------------------- derived display values
  const target = tricksInRound(hand.cards);
  const bidsPlaced = hand.bids.filter((b) => b !== null).length;
  const bidSum = hand.bids.reduce((s: number, b) => s + (b ?? 0), 0);
  const allBid = bidsPlaced === n;
  const blind = hand.cards === 0;
  const trickDone = isTrickComplete(hand);
  const winnerNow = trickDone ? trickWinner(hand.trick, hand.trump) : null;
  const myHand = hand.hands[HUMAN];
  const bidBlocked = humanBids ? blockedBid(hand, HUMAN) : null;

  let status = '';
  if (stage === 'playing') {
    if (hand.phase === 'bidding') {
      status = humanBids ? 'Your Estimate ?' : `${seats[hand.turn].name} is estimating…`;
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
              Round {hand.roundIndex + 1} <small>of {counts.length}</small>
            </div>
            <div className="pg-bar-sub">
              {blind ? 'Blind round' : `${hand.cards} cards each`}
              {' · '}Dealer {seats[hand.dealer].name}
              {nextStep && ` · ${nextStep}`}
            </div>
          </div>
        </div>
        <div className="pg-gauge" data-state={!allBid ? 'wait' : bidSum > target ? 'over' : 'under'}>
          <span>Estimates</span>
          <b>{bidSum}</b>
          <span>/ {target}</span>
          {allBid && <em>{bidSum > target ? `${bidSum - target} over` : `${target - bidSum} under`}</em>}
        </div>
        <div className="pg-bar-actions pg-bar-extra">
          <button className="pg-btn small pg-icon-btn" onClick={() => setShowScore((v) => !v)}>
            <Eye size={14} className={`pg-eye-icon ${showScore ? '' : 'is-dim'}`} />
            <span className="pg-swap">
                  <span className={showScore ? 'on' : ''}>Hide</span>
                  <span className={showScore ? '' : 'on'}>Show</span>
                </span>
                {' '}scorecard
          </button>
          <button className="pg-btn small pg-icon-btn" onClick={() => setConfirmQuit(true)}>
            <LogOut size={14} className="pg-quit-icon" />
            Quit
          </button>
        </div>
      </div>

      {/* table */}
      <div className="pg-table" style={{ ['--n' as string]: n }}>
        {seats.map((s, i) => {
          const active = stage === 'playing' && !trickDone && hand.phase !== 'done' && hand.turn === i;
          const slot = slotFor(i);
          const isWin = winnerNow === i || (sweeping === i);
          return (
            <div key={s.id} className={`pg-seat ${active ? 'is-active' : ''} ${s.isHuman ? 'is-me' : ''}`}>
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
                  <span key={`w${hand.tricksWon[i]}`} className={`pg-chip ${hand.tricksWon[i] ? 'pop' : ''} ${hand.bids[i] !== null && hand.tricksWon[i] === hand.bids[i] ? 'ok' : ''}`}>
                    Actual <b>{hand.bids[i] === null ? '–' : hand.tricksWon[i]}</b>
                  </span>
                </div>
              </div>
              <div
                className={`pg-slot ${sweeping !== null ? 'sweep' : ''}`}
                style={{ ['--dx' as string]: sweeping !== null ? sweeping - i : 0 }}
              >
                {slot.card && (
                  <PlayingCard
                    key={cardId(slot.card) + (slot.held ? 'h' : 'p')}
                    card={slot.card}
                    className={`${slot.held ? 'held' : `thrown ${s.isHuman ? 'from-below' : 'from-above'}`} ${isWin && !slot.held && winnerNow === i ? 'is-winner' : ''}`}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* your hand */}
      <div className="pg-hand" key={hand.roundIndex} style={{ ['--n' as string]: Math.max(myHand.length, 2) }}>
        {blind ? (
          myHand.length > 0 && (
            <button
              className={`pc-btn blind ${hand.phase === 'bidding' ? 'is-locked' : ''} ${humanPlays ? 'playable' : ''} ${selected ? 'is-selected' : ''}`}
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
                className={`pc-btn ${isLegal ? 'playable' : ''} ${humanPlays && !isLegal ? 'is-illegal' : ''} ${hand.phase === 'bidding' ? 'is-locked' : ''} ${isSel ? 'is-selected' : ''}`}
                style={{ ['--i' as string]: i }}
                disabled={hand.phase === 'bidding' || (humanPlays && !isLegal)}
                onClick={() => clickCard(c)}
                aria-label={`${cardName(c)}${isLegal ? ', playable' : ''}`}
              >
                <PlayingCard card={c} />
              </button>
            );
          })
        )}
      </div>
      <div className={`pg-status ${humanBids || humanPlays ? 'is-you' : ''}`}>{status}</div>


      {/* bidding */}
      {humanBids && (
        <div className="pg-bidbox">
          <div className="pg-bid-row">
            {Array.from({ length: target + 1 }, (_, b) => {
              const ok = legalBids(hand, HUMAN).includes(b);
              return (
                <button
                  key={b}
                  className="pg-bid-btn"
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
                  </span>
                ))}
                <span className="pg-tw">→ {seats[t.winner].name}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {showScore && (
        <div className="pg-panel">
          <h3>Scorecard</h3>
          <Scorecard players={players} rounds={rounds} dealerOf={dealerOf} currentRound={stage === 'over' ? -1 : hand.roundIndex} />
        </div>
      )}

      {/* round summary */}
      {stage === 'summary' && (
        <div className="pg-modal" role="dialog" aria-modal="true">
          <div className="pg-modal-card">
            <h2>Round {hand.roundIndex + 1} complete</h2>
            <table className="pg-sum">
              <thead>
                <tr><th>Player</th><th>Estimate</th><th>Actual</th><th>BONUS</th><th>Total</th></tr>
              </thead>
              <tbody>
                {seats.map((s, i) => {
                  const exact = isExactEstimateHit(hand.bids[i], hand.tricksWon[i]);
                  const pts = calculateRoundScore(hand.bids[i], hand.tricksWon[i]) ?? 0;
                  return (
                    <tr key={s.id} className={exact ? 'hit' : ''} style={{ ['--d' as string]: `${i * 90}ms` }}>
                      <td><span className="pg-dot" style={{ background: s.color }} /> {s.isHuman ? 'You' : s.name}</td>
                      <td>{hand.bids[i]}</td>
                      <td>{hand.tricksWon[i]}</td>
                      <td className="pts">{exact ? <>+{pts} <small>exact!</small></> : `+${pts}`}</td>
                      <td><b>{stats[s.id]?.total ?? 0}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <button className="pg-btn primary" autoFocus onClick={nextRound}>
              {lastRound ? 'See final results' : 'Next round'}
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
        message="Your current game will be lost and a new one will be dealt."
        confirmLabel="New game"
        cancelLabel="Keep playing"
        onConfirm={() => { setConfirmNew(false); startGame(); }}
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
    </div>
  );
}
