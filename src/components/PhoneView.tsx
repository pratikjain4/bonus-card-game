import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  ClipboardList,
  Crown,
  Download,
  Menu,
  Minus,
  Moon,
  Play,
  Plus,
  RotateCcw,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  calculateRoundScore,
  canDealerBid,
  availableColorsFor,
  getActualMax,
  getActualsHint,
  getBidHint,
  getBlockedBid,
  getDealerIndexForRound,
  getNextBidderIndex,
  getRoundRobinPlayers,
  isExactEstimateHit,
  Player,
  PlayerStats,
  RoundData,
  RoundSummary,
} from '../game/bonusRules';
import { useWakeLock } from '../game/useWakeLock';
import { VERSION_LABEL } from '../version';
import { useInstall } from '../pwa';
import { ColorPicker } from './ColorPicker';
import { MAX_NAME_LENGTH } from '../group/protocol';
import '../phone.css';

interface RankedPlayer extends PlayerStats {
  player: Player;
  index: number;
}

export interface PhoneViewProps {
  players: Player[];
  rounds: RoundData[];
  roundSummaries: RoundSummary[];
  /** Players in seating order with their committed totals. */
  rankedLeaderboard: RankedPlayer[];
  activeRoundIndex: number;
  startingDealerIndex: number;
  isGameFinished: boolean;
  namesLocked: boolean;
  darkMode: boolean;
  soundOn: boolean;
  onPlayerNameChange: (playerId: string, name: string) => void;
  onPlayerColorChange: (playerId: string, color: string) => void;
  onPlayerNameBlur: (playerId: string, fallbackIndex: number) => void;
  onCellValueChange: (
    roundIndex: number,
    playerId: string,
    field: 'estimate' | 'actual',
    nextValue: number | null,
  ) => void;
  onStartRound: (roundIndex: number) => void;
  onCompleteRound: (roundIndex: number) => void;
  onUnlockBids: (roundIndex: number) => void;
  onPlayerCountChange: (count: number) => void;
  onNewGame: () => void;
  /** Leaves the scoreboard for the home page (the caller asks for confirmation first). */
  onExit?: () => void;
  onToggleSound: () => void;
  onToggleDark: () => void;
  onSaveResults: () => void;
}

type Tab = 'round' | 'scores';
type Sheet = 'none' | 'leaders' | 'menu';

interface PickerTarget {
  playerId: string;
  field: 'estimate' | 'actual';
}

function nameOf(player: Player, index: number): string {
  return player.name.trim() || `Player ${index + 1}`;
}

interface StepperProps {
  label: string;
  value: number | null;
  max: number;
  blocked: number | null;
  disabled: boolean;
  onChange: (next: number | null) => void;
  onOpenPicker: () => void;
}

function PhoneStepper({
  label,
  value,
  max,
  blocked,
  disabled,
  onChange,
  onOpenPicker,
}: StepperProps) {
  const down = () => {
    if (disabled || value === null) return;
    if (value <= 0) {
      onChange(null);
      return;
    }
    let prev = value - 1;
    if (prev === blocked) prev -= 1;
    onChange(prev < 0 ? null : prev);
  };

  const nextUp = (() => {
    if (value !== null && value >= max) return null;
    let n = value === null ? 0 : value + 1;
    if (n === blocked) n += 1;
    return n <= max ? n : null;
  })();

  return (
    <div className={`ph-stepper ${disabled ? 'is-disabled' : ''}`}>
      <button
        type="button"
        className="ph-step-btn"
        aria-label={`Decrease ${label}`}
        disabled={disabled || value === null}
        onClick={down}
      >
        <Minus size={20} />
      </button>
      <button
        type="button"
        className={`ph-step-val ${value === null ? 'is-empty' : ''}`}
        aria-label={`${label}, tap to pick a number`}
        disabled={disabled}
        onClick={onOpenPicker}
      >
        {value === null ? '—' : value}
      </button>
      <button
        type="button"
        className="ph-step-btn is-plus"
        aria-label={`Increase ${label}`}
        disabled={disabled || nextUp === null}
        onClick={() => nextUp !== null && onChange(nextUp)}
      >
        <Plus size={20} />
      </button>
    </div>
  );
}

export function PhoneView({
  players,
  rounds,
  roundSummaries,
  rankedLeaderboard,
  activeRoundIndex,
  startingDealerIndex,
  isGameFinished,
  namesLocked,
  darkMode,
  soundOn,
  onPlayerNameChange,
  onPlayerColorChange,
  onPlayerNameBlur,
  onCellValueChange,
  onStartRound,
  onCompleteRound,
  onUnlockBids,
  onPlayerCountChange,
  onNewGame,
  onExit,
  onToggleSound,
  onToggleDark,
  onSaveResults,
}: PhoneViewProps) {
  const [tab, setTab] = useState<Tab>('round');
  const [sheet, setSheet] = useState<Sheet>('none');
  const install = useInstall();
  const [iosHelp, setIosHelp] = useState(false);
  const [picker, setPicker] = useState<PickerTarget | null>(null);
  // each player's name as it was when its box got focus
  const nameBeforeEdit = useRef<Record<string, string>>({});

  const roundIndex = activeRoundIndex;
  const round = rounds[roundIndex];
  const summary = roundSummaries[roundIndex];

  // Standings: highest total first, ties share a rank.
  const standings = useMemo(() => {
    const sorted = [...rankedLeaderboard].sort(
      (a, b) => b.total - a.total || b.hits - a.hits,
    );
    return sorted.map((item) => ({
      ...item,
      rank: 1 + sorted.filter((o) => o.total > item.total).length,
    }));
  }, [rankedLeaderboard]);
  const topTotal = standings[0]?.total ?? 0;

  // Keep the screen awake from the first bid until the game is finished.
  const gameInProgress =
    !isGameFinished &&
    rounds.some(
      (r) =>
        r.started ||
        r.completed ||
        players.some((p) => {
          const e = r.entries[p.id];
          return e != null && (e.estimate !== null || e.actual !== null);
        }),
    );
  useWakeLock(gameInProgress);

  if (!round || !summary) return null;

  const dealerIdx = getDealerIndexForRound(
    roundIndex,
    startingDealerIndex,
    players.length,
  );
  const order = getRoundRobinPlayers(players, dealerIdx);
  const dealerAllowed = canDealerBid(round, players, dealerIdx);
  const nextIdx = isGameFinished
    ? null
    : getNextBidderIndex(round, players, dealerIdx);
  const bidding = !summary.isStarted;
  const danger = summary.hasForbiddenEstimateTotal || summary.isPartialForbiddenMatch;
  const actualsHint = getActualsHint(summary, players.length);
  const isLastRound = roundIndex === rounds.length - 1;

  const completedRounds = roundSummaries.filter((s) => s.isRoundComplete).length;
  const winners = standings.filter((s) => s.rank === 1 && s.total > 0);

  const pickerPlayer = picker
    ? players.find((p) => p.id === picker.playerId)
    : undefined;
  const pickerEntry = pickerPlayer
    ? round.entries[pickerPlayer.id] ?? { estimate: null, actual: null }
    : null;
  const pickerMax =
    picker && pickerEntry
      ? picker.field === 'estimate'
        ? summary.targetCount
        : getActualMax(summary, pickerEntry.actual)
      : 0;
  const pickerBlocked =
    picker && picker.field === 'estimate' && pickerPlayer
      ? getBlockedBid(round, players, pickerPlayer.id)
      : null;
  const pickerValue =
    picker && pickerEntry ? pickerEntry[picker.field] : null;

  const closeSheet = () => setSheet('none');

  return (
    <div className="ph-root">
      {/* Header */}
      <header className="ph-header">
        <a
          className="brand brand-link ph-brand"
          href="/"
          title="Go to the home page"
          onClick={onExit ? (e) => { e.preventDefault(); onExit(); } : undefined}
        >
          <div className="brand-badge" aria-hidden="true">
            <span>♠</span>
            <span>♥</span>
            <span>♦</span>
            <span>♣</span>
          </div>
          <span className="brand-title">Bonus Scoreboard</span>
        </a>
        <div className="ph-header-title">
          <span className="ph-eyebrow">
            {isGameFinished
              ? 'Game complete'
              : `Round of ${round.cards}`}
          </span>
          <h1 className="ph-title">
            {tab === 'scores'
              ? 'Scores'
              : isGameFinished
              ? 'Final standings'
              : bidding
              ? 'Enter your bids'
              : 'Enter actual wins'}
          </h1>
        </div>
        <button
          type="button"
          className="ph-icon-btn"
          aria-label="Menu"
          onClick={() => setSheet('menu')}
        >
          <Menu size={20} />
        </button>
      </header>

      {/* Game progress: finished rounds out of all rounds */}
      <div
        className="ph-progress"
        role="progressbar"
        aria-label="Game progress"
        aria-valuemin={0}
        aria-valuemax={rounds.length}
        aria-valuenow={completedRounds}
        aria-valuetext={`${completedRounds} of ${rounds.length} rounds finished`}
      >
        <div
          className="ph-progress-fill"
          style={{ width: `${(completedRounds / Math.max(1, rounds.length)) * 100}%` }}
        />
      </div>

      {/* Score strip */}
      {tab === 'round' && (
        <button
          type="button"
          className="ph-strip"
          aria-label="Open leaderboard"
          onClick={() => setSheet('leaders')}
        >
          {standings.map((s) => (
            <span
              key={s.player.id}
              className={`ph-chip ${s.rank === 1 && s.total > 0 ? 'is-lead' : ''}`}
            >
              {s.rank === 1 && s.total > 0 ? (
                <Crown size={13} className="ph-crown" aria-label="Leader" />
              ) : (
                topTotal > 0 && <span className="ph-chip-rank">{s.rank}</span>
              )}
              <span
                className="ph-dot"
                style={{ background: s.player.color }}
                aria-hidden="true"
              />
              <span className="ph-chip-name">{nameOf(s.player, s.index)}</span>
              <span className="ph-chip-total">{s.total}</span>
            </span>
          ))}
        </button>
      )}

      {/* Body */}
      <main className="ph-scroll">
        {tab === 'round' && isGameFinished && (
          <section className="ph-finish" aria-label="Game complete">
            <Crown size={28} className="ph-finish-crown" />
            <p className="ph-finish-text">
              {winners.length > 0
                ? `${winners
                    .map((w) => nameOf(w.player, w.index))
                    .join(' & ')} won with ${topTotal} points`
                : 'Game complete'}
            </p>
            <div className="ph-finish-actions">
              <button type="button" className="ph-btn" onClick={onSaveResults}>
                <Download size={16} />
                Save results
              </button>
              <button type="button" className="ph-btn is-primary" onClick={onNewGame}>
                <RotateCcw size={16} />
                Play again
              </button>
            </div>
          </section>
        )}

        {tab === 'round' && !isGameFinished && (
          <section className="ph-rows" aria-label="Players">
            {order.map(({ player, playerIndex, isDealer }) => {
              const entry = round.entries[player.id] ?? {
                estimate: null,
                actual: null,
              };
              const display = nameOf(player, playerIndex);
              const isTurn = bidding && playerIndex === nextIdx;
              const blocked = bidding
                ? getBlockedBid(round, players, player.id)
                : null;
              const dealerWaiting = bidding && isDealer && !dealerAllowed;
              const score = calculateRoundScore(entry.estimate, entry.actual);
              const hit = isExactEstimateHit(entry.estimate, entry.actual);

              let note = '';
              if (bidding) {
                if (isDealer && blocked !== null) {
                  note = `Dealer · cannot bid ${blocked}`;
                } else if (isDealer) {
                  note = dealerWaiting ? 'Dealer · bids last' : 'Dealer';
                } else if (isTurn) {
                  note = 'Bids next';
                }
              } else {
                note = `Bid ${entry.estimate ?? '—'}${isDealer ? ' · Dealer' : ''}`;
              }

              return (
                <div
                  key={player.id}
                  className={`ph-row ${isDealer ? 'is-dealer' : ''} ${
                    isTurn ? 'is-turn' : ''
                  }`}
                >
                  <ColorPicker
                    color={player.color}
                    options={availableColorsFor(players, player.id)}
                    onChange={(c) => onPlayerColorChange(player.id, c)}
                    disabled={namesLocked}
                    dotClassName="ph-dot is-big"
                    label={`Change color for ${display}`}
                  />
                  <div className="ph-row-main">
                    {namesLocked ? (
                      <span className="ph-row-name">{display}</span>
                    ) : (
                      <input
                        className="ph-name-input"
                        value={player.name}
                        aria-label={`Name of player ${playerIndex + 1}`}
                        maxLength={MAX_NAME_LENGTH}
                        onFocus={(e) => {
                          // remember the name so it can come back if the box is left empty
                          nameBeforeEdit.current[player.id] = player.name;
                          // Select the whole name so one backspace (or just typing)
                          // replaces it. Mobile browsers place the caret after the
                          // tap, so select again once that has happened.
                          const input = e.currentTarget;
                          input.select();
                          window.setTimeout(() => {
                            if (document.activeElement === input) {
                              input.setSelectionRange(0, input.value.length);
                            }
                          }, 0);
                        }}
                        onChange={(e) =>
                          onPlayerNameChange(player.id, e.target.value)
                        }
                        onBlur={() => {
                          const previous = nameBeforeEdit.current[player.id];
                          if (!player.name.trim() && previous?.trim()) {
                            // nothing real was typed: bring back the earlier name
                            onPlayerNameChange(player.id, previous);
                          } else {
                            onPlayerNameBlur(player.id, playerIndex);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                      />
                    )}
                    {note && (
                      <span className="ph-row-note">{note}</span>
                    )}
                  </div>

                  {!bidding && score !== null && (
                    <span className={`ph-score ${hit ? 'is-hit' : ''}`}>
                      {hit ? `Exact +${score}` : `+${score}`}
                    </span>
                  )}

                  <PhoneStepper
                    label={`${display} ${bidding ? 'bid' : 'actual wins'}`}
                    value={bidding ? entry.estimate : entry.actual}
                    max={
                      bidding
                        ? summary.targetCount
                        : getActualMax(summary, entry.actual)
                    }
                    blocked={blocked}
                    disabled={bidding ? dealerWaiting : false}
                    onChange={(next) =>
                      onCellValueChange(
                        roundIndex,
                        player.id,
                        bidding ? 'estimate' : 'actual',
                        next,
                      )
                    }
                    onOpenPicker={() =>
                      setPicker({
                        playerId: player.id,
                        field: bidding ? 'estimate' : 'actual',
                      })
                    }
                  />
                </div>
              );
            })}
          </section>
        )}

        {tab === 'scores' && (
          <>
            <div className="ph-table-wrap">
              <table className="ph-table">
                <thead>
                  <tr>
                    <th className="ph-sticky-1">Player</th>
                    <th className="ph-sticky-2">Total</th>
                    {rounds.map((r, idx) => {
                      if (idx > activeRoundIndex) return null;
                      return (
                        <th
                          key={r.cards}
                          className="ph-round-head"
                          title={`Round of ${r.cards}`}
                        >
                          R-{r.cards}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {standings.map((s) => (
                    <tr
                      key={s.player.id}
                      className={
                        s.rank === 1 && s.total > 0 ? 'ph-leader-tr' : undefined
                      }
                    >
                      <td className="ph-sticky-1">
                        <span className="ph-table-player">
                          {s.rank === 1 && s.total > 0 ? (
                            <Crown
                              size={14}
                              className="ph-crown"
                              aria-label="Leader"
                            />
                          ) : (
                            <span className="ph-chip-rank">{s.rank}</span>
                          )}
                          <span
                            className="ph-dot"
                            style={{ background: s.player.color }}
                            aria-hidden="true"
                          />
                          <span className="ph-table-name">
                            {nameOf(s.player, s.index)}
                          </span>
                        </span>
                      </td>
                      <td className="ph-sticky-2 ph-table-total">{s.total}</td>
                      {rounds.map((r, idx) => {
                        if (idx > activeRoundIndex) return null;
                        const e = r.entries[s.player.id];
                        const done = roundSummaries[idx]?.isRoundComplete;
                        const sc = calculateRoundScore(
                          e?.estimate ?? null,
                          e?.actual ?? null,
                        );
                        const isHit = isExactEstimateHit(e?.estimate, e?.actual);
                        if (!done) {
                          return (
                            <td key={r.cards}>
                              <div className="ph-cell is-now">
                                <span className="ph-cell-line">
                                  {e?.estimate != null ? `bid ${e.estimate}` : 'now'}
                                </span>
                                <span className="ph-cell-score">·</span>
                              </div>
                            </td>
                          );
                        }
                        return (
                          <td key={r.cards}>
                            <div className={`ph-cell ${isHit ? 'is-hit' : 'is-miss'}`}>
                              <span className="ph-cell-line">
                                {e?.estimate}/{e?.actual}
                              </span>
                              <span className="ph-cell-score">{sc}</span>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="ph-legend">
              <span className="ph-legend-swatch is-hit" /> Bonus
              <span className="ph-legend-hint">Small line: bid / won</span>
            </p>
            {topTotal > 0 && standings.length > 1 && (
              <p className="ph-lead-note">
                {nameOf(standings[0].player, standings[0].index)} leads
                {standings[1].total < topTotal
                  ? ` by ${topTotal - standings[1].total} point${
                      topTotal - standings[1].total === 1 ? '' : 's'
                    }`
                  : ' (tied)'}
              </p>
            )}
          </>
        )}
      </main>

      {/* Action bar */}
      {tab === 'round' && !isGameFinished && (
        <div className="ph-action">
          {bidding ? (
            <>
              <div className={`ph-status ${danger ? 'is-danger' : summary.canStartPlay ? 'is-ok' : ''}`}>
                {summary.hasForbiddenEstimateTotal
                  ? `Bids total ${summary.targetCount}, which is not allowed`
                  : `Bids ${summary.estimatesEntered === 0 ? '—' : summary.estimateSum} (cannot total ${summary.targetCount})`}
              </div>
              <button
                type="button"
                className="ph-btn is-primary is-wide"
                disabled={!summary.canStartPlay}
                onClick={() => onStartRound(roundIndex)}
              >
                {summary.canStartPlay ? (
                  <>
                    <Play size={16} fill="currentColor" />
                    Play round
                  </>
                ) : (
                  getBidHint(summary, players.length) ?? 'Not ready'
                )}
              </button>
            </>
          ) : (
            <>
              <div
                className={`ph-status ${
                  actualsHint.state === 'exact'
                    ? 'is-ok'
                    : actualsHint.state === 'over'
                    ? 'is-danger'
                    : ''
                }`}
              >
                Wins assigned {actualsHint.total} of {actualsHint.target}
              </div>
              <div className="ph-action-row">
                {summary.actualsEntered === 0 && (
                  <button
                    type="button"
                    className="ph-btn"
                    onClick={() => onUnlockBids(roundIndex)}
                  >
                    <RotateCcw size={16} />
                    Edit bids
                  </button>
                )}
                <button
                  type="button"
                  className="ph-btn is-primary is-wide"
                  disabled={!summary.canFinishRound}
                  onClick={() => onCompleteRound(roundIndex)}
                >
                  {summary.canFinishRound ? (
                    isLastRound ? (
                      <>
                        <Check size={16} />
                        Finish game
                      </>
                    ) : (
                      <>
                        Next round
                        <ArrowRight size={16} />
                      </>
                    )
                  ) : (
                    actualsHint.reason ?? 'Not ready'
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Tab bar */}
      <nav className="ph-tabbar" aria-label="Sections">
        <button
          type="button"
          className={`ph-tab ${tab === 'round' ? 'is-active' : ''}`}
          aria-current={tab === 'round' ? 'page' : undefined}
          onClick={() => setTab('round')}
        >
          <ClipboardList size={22} />
          Round
        </button>
        <button
          type="button"
          className={`ph-tab ${tab === 'scores' ? 'is-active' : ''}`}
          aria-current={tab === 'scores' ? 'page' : undefined}
          onClick={() => setTab('scores')}
        >
          <BarChart3 size={22} />
          Scores
        </button>
      </nav>

      {/* Number picker */}
      {picker && pickerPlayer && (
        <div className="ph-overlay" onClick={() => setPicker(null)}>
          <div
            className="ph-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Pick a number"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ph-sheet-grip" aria-hidden="true" />
            <div className="ph-sheet-head">
              <span className="ph-sheet-title">
                {nameOf(
                  pickerPlayer,
                  players.findIndex((p) => p.id === pickerPlayer.id),
                )}{' '}
                · {picker.field === 'estimate' ? 'bid' : 'actual wins'}
              </span>
              <button
                type="button"
                className="ph-icon-btn is-small"
                aria-label="Close"
                onClick={() => setPicker(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="ph-picker-grid">
              {Array.from({ length: pickerMax + 1 }, (_, n) => (
                <button
                  key={n}
                  type="button"
                  className={`ph-picker-btn ${pickerValue === n ? 'is-selected' : ''} ${
                    pickerBlocked === n ? 'is-blocked' : ''
                  }`}
                  disabled={pickerBlocked === n}
                  onClick={() => {
                    onCellValueChange(roundIndex, pickerPlayer.id, picker.field, n);
                    setPicker(null);
                  }}
                >
                  {n}
                </button>
              ))}
            </div>
            {pickerBlocked !== null && (
              <p className="ph-picker-note">
                {pickerBlocked} is blocked: the bids would add up to{' '}
                {summary.targetCount}.
              </p>
            )}
            {pickerValue !== null && (
              <button
                type="button"
                className="ph-btn is-wide"
                onClick={() => {
                  onCellValueChange(roundIndex, pickerPlayer.id, picker.field, null);
                  setPicker(null);
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {/* Leaderboard sheet */}
      {sheet === 'leaders' && (
        <div className="ph-overlay" onClick={closeSheet}>
          <div
            className="ph-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Leaderboard"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ph-sheet-grip" aria-hidden="true" />
            <div className="ph-sheet-head">
              <span className="ph-sheet-title is-big">Leaderboard</span>
              <span className="ph-sheet-sub">
                {roundSummaries.filter((s) => s.isRoundComplete).length} of{' '}
                {rounds.length} rounds done
              </span>
            </div>
            <ol className="ph-leaders">
              {standings.map((s) => (
                <li
                  key={s.player.id}
                  className={`ph-leader ${s.rank === 1 && s.total > 0 ? 'ph-leader-row is-leader' : ''}`}
                >
                  <span className="ph-leader-rank">
                    {s.rank === 1 && s.total > 0 ? (
                      <Crown size={18} className="ph-crown" aria-label="Leader" />
                    ) : (
                      s.rank
                    )}
                  </span>
                  <div className="ph-leader-main">
                    <div className="ph-leader-line">
                      <span className="ph-leader-name">
                        <span
                          className="ph-dot"
                          style={{ background: s.player.color }}
                          aria-hidden="true"
                        />
                        {nameOf(s.player, s.index)}
                        <span className="ph-leader-hits">{s.hits} Bonus</span>
                      </span>
                      <span className="ph-leader-gap">
                        {s.total === topTotal ? 'leader' : `−${topTotal - s.total}`}
                      </span>
                      <span className="ph-leader-total">{s.total}</span>
                    </div>
                    <div className="ph-bar">
                      <div
                        className="ph-bar-fill"
                        style={{
                          width: `${topTotal > 0 ? (s.total / topTotal) * 100 : 0}%`,
                          background: s.player.color,
                        }}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            <button
              type="button"
              className="ph-btn is-wide"
              onClick={() => {
                setTab('scores');
                closeSheet();
              }}
            >
              Open full table
            </button>
          </div>
        </div>
      )}

      {/* Menu sheet */}
      {sheet === 'menu' && (
        <div className="ph-overlay" onClick={closeSheet}>
          <div
            className="ph-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ph-sheet-grip" aria-hidden="true" />
            <div className="ph-sheet-head">
              <span className="ph-sheet-title is-big">Menu</span>
              <button
                type="button"
                className="ph-icon-btn is-small"
                aria-label="Close menu"
                onClick={closeSheet}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ph-menu-group">
              <span className="ph-menu-label">Players</span>
              <div className="ph-seg">
                {[4, 5, 6, 7].map((count) => (
                  <button
                    key={count}
                    type="button"
                    className={`ph-seg-btn ${players.length === count ? 'is-active' : ''}`}
                    onClick={() => {
                      closeSheet();
                      onPlayerCountChange(count);
                    }}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>

            <div className="ph-menu-buttons">
              <button type="button" className="ph-btn" onClick={onToggleSound}>
                {soundOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
                Sound & vibration {soundOn ? 'on' : 'off'}
              </button>
              <button type="button" className="ph-btn" onClick={onToggleDark}>
                {darkMode ? <Sun size={16} /> : <Moon size={16} />}
                {darkMode ? 'Light mode' : 'Dark mode'}
              </button>
            </div>

            {install.state !== 'hidden' && (
              <>
                <button
                  type="button"
                  className="ph-btn is-wide"
                  onClick={() => (install.state === 'prompt' ? void install.install().then(closeSheet) : setIosHelp((v) => !v))}
                >
                  <Download size={16} />
                  Install app
                </button>
                {install.state === 'ios' && iosHelp && (
                  <p className="ph-install-help">Tap the Share button in Safari, then “Add to Home Screen”. The game then opens full screen, like an app.</p>
                )}
              </>
            )}

            <button
              type="button"
              className="ph-btn is-danger is-wide"
              onClick={() => {
                closeSheet();
                onNewGame();
              }}
            >
              <RotateCcw size={16} />
              New game
            </button>

            {onExit && (
              <button
                type="button"
                className="ph-btn is-wide"
                onClick={() => {
                  closeSheet();
                  onExit();
                }}
              >
                Exit
              </button>
            )}

            <p className="ph-version">
              &copy; {new Date().getFullYear()} Bonus Card Game by PJ4
              <br />
              {VERSION_LABEL}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
