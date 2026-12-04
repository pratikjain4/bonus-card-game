import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Crown,
  Lock,
  Pencil,
  Play,
  RotateCcw,
  Trash2,
  Maximize2,
  X,
} from 'lucide-react';
import {
  calculateRoundScore,
  canDealerBid,
  availableColorsFor,
  getDealerIndexForRound,
  getRoundRobinPlayers,
  getNextBidderIndex,
  getActualsHint,
  getBidHint,
  getBlockedBid,
  getActualMax,
  isExactEstimateHit,
  isRoundDisabled,
  Player,
  PlayerStats,
  RoundData,
  RoundSummary,
  getMedalTier,
} from '../game/bonusRules';
import { ColorPicker } from './ColorPicker';
import { BentoStepper } from './BentoStepper';
import { CountUp } from './CountUp';
import { PlayerNameInput } from './PlayerNameInput';

interface RankedPlayer extends PlayerStats {
  player: Player;
  index: number;
}

interface BentoDashboardProps {
  players: Player[];
  rounds: RoundData[];
  roundSummaries: RoundSummary[];
  rankedLeaderboard: RankedPlayer[];
  topScore: number;
  activeRoundIndex: number;
  inProgressRoundIndex: number;
  startingDealerIndex: number;
  isGameFinished: boolean;
  celebrating?: boolean;
  namesLocked: boolean;
  onPlayerNameChange: (playerId: string, name: string) => void;
  onPlayerColorChange: (playerId: string, color: string) => void;
  onPlayerNameBlur: (playerId: string, fallbackIndex: number) => void;
  onNameEnter?: () => void;
  onCellValueChange: (
    roundIndex: number,
    playerId: string,
    field: 'estimate' | 'actual',
    nextValue: number | null,
  ) => void;
  onStartRound: (roundIndex: number) => void;
  onCompleteRound: (roundIndex: number) => void;
  onUnlockBids: (roundIndex: number) => void;
  onClearRound: (roundIndex: number) => void;
}

const CHART_COLORS = [
  '#eab308', // #1 leader champagne gold
  '#3b82f6', // #2 soothing blue
  '#10b981', // #3 emerald
  '#8b8294', // #4 graphite silver
  '#f59e0b', // #5 amber
  '#60a5fa', // #6 sky blue
  '#a3a3a3', // #7 neutral grey
];

export function BentoDashboard({
  players,
  rounds,
  roundSummaries,
  rankedLeaderboard,
  topScore,
  activeRoundIndex,
  inProgressRoundIndex,
  startingDealerIndex,
  isGameFinished,
  celebrating = false,
  namesLocked,
  onPlayerNameChange,
  onPlayerColorChange,
  onPlayerNameBlur,
  onNameEnter,
  onCellValueChange,
  onStartRound,
  onCompleteRound,
  onUnlockBids,
  onClearRound,
}: BentoDashboardProps) {
  // The one round card that is open (at most one); null = every card is folded.
  const [focusedRoundIndex, setFocusedRoundIndex] = useState<number | null>(
    activeRoundIndex,
  );
  const bentoControlsRef = useRef<Record<string, HTMLButtonElement | null>>({});
  const [chartOpen, setChartOpen] = useState(false);

  useEffect(() => {
    if (!chartOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setChartOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chartOpen]);

  const handleBentoTab = (
    roundIndex: number,
    rrPos: number,
    field: 'est' | 'act',
    shiftKey: boolean,
  ): boolean => {
    if (!shiftKey) {
      for (let i = rrPos + 1; i < players.length; i++) {
        const nextEl = bentoControlsRef.current[`${roundIndex}-${field}-${i}`];
        if (nextEl && !nextEl.disabled) {
          nextEl.focus();
          return true;
        }
      }
      const actionEl = bentoControlsRef.current[`${roundIndex}-action`];
      if (actionEl && !actionEl.disabled) {
        actionEl.focus();
        return true;
      }
      return false;
    }

    for (let i = rrPos - 1; i >= 0; i--) {
      const prevEl = bentoControlsRef.current[`${roundIndex}-${field}-${i}`];
      if (prevEl && !prevEl.disabled) {
        prevEl.focus();
        return true;
      }
    }
    return false;
  };

  // Follow in-progress / active round automatically when state transitions.
  useEffect(() => {
    setFocusedRoundIndex(
      inProgressRoundIndex !== -1 ? inProgressRoundIndex : activeRoundIndex,
    );
  }, [activeRoundIndex, inProgressRoundIndex, rounds.length]);

  const safeFocusedIndex =
    focusedRoundIndex === null
      ? null
      : Math.min(focusedRoundIndex, Math.max(0, rounds.length - 1));
  // the Bid Count Validator follows the open card, or the live round when all are folded
  const validatorIndex =
    safeFocusedIndex ??
    (inProgressRoundIndex !== -1 ? inProgressRoundIndex : activeRoundIndex);
  const focusedRound = rounds[validatorIndex];
  const focusedSummary = roundSummaries[validatorIndex];

  // Build cumulative score progression series per ranked player across rounds.
  const chartData = useMemo(() => {
    const completedIndices: number[] = [];
    roundSummaries.forEach((s, idx) => {
      if (s.isRoundComplete) {
        completedIndices.push(idx);
      }
    });

    const maxPoints = Math.max(
      20,
      ...rankedLeaderboard.map((item) => item.total),
    );

    const series = rankedLeaderboard.map((item, rankIdx) => {
      let running = 0;
      const points: { x: number; y: number }[] = [{ x: 0, y: 0 }];
      completedIndices.forEach((rIdx, stepIdx) => {
        const entry = rounds[rIdx]?.entries[item.player.id];
        const score = calculateRoundScore(
          entry?.estimate ?? null,
          entry?.actual ?? null,
        );
        if (score !== null) {
          running += score;
        }
        points.push({ x: stepIdx + 1, y: running });
      });

      return {
        playerId: item.player.id,
        name: item.player.name.trim() || `Player ${item.index + 1}`,
        color: item.player.color ?? CHART_COLORS[rankIdx % CHART_COLORS.length],
        total: running,
        points,
      };
    });

    return {
      labels: completedIndices.map((i) => rounds[i]?.cards ?? 0),
      steps: Math.max(1, completedIndices.length),
      hasCompleted: completedIndices.length > 0,
      maxPoints,
      series,
    };
  }, [rankedLeaderboard, rounds, roundSummaries]);

  // Gauge arc geometry for Bid Count Validator
  const isRedCount = Boolean(
    focusedSummary &&
      (focusedSummary.hasForbiddenEstimateTotal ||
        focusedSummary.isPartialForbiddenMatch),
  );
  const isValidCount = Boolean(
    focusedSummary &&
      focusedSummary.allEstimatesEntered &&
      !focusedSummary.hasForbiddenEstimateTotal,
  );

  const gaugeRadius = 46;
  const arcLength = Math.PI * gaugeRadius;
  const ratio = focusedSummary
    ? Math.min(
        1,
        focusedSummary.estimateSum / Math.max(1, focusedSummary.targetCount),
      )
    : 0;
  const dashOffset = arcLength * (1 - ratio);

  return (
    <div className="bento-grid">
      {/* Left Bento Column: Live Leaderboard + Bid Count Validator */}
      <aside className="bento-left">
        {/* Live Leaderboard + Sparkline Card */}
        <section className="bento-card" aria-label="Live Leaderboard">
          <div className="bento-card-header">
            <h2 className="bento-card-title">Live Leaderboard</h2>
            <span className="bento-meta-pill mono">
              {roundSummaries.filter((s) => s.isRoundComplete).length}/
              {rounds.length} rounds done
            </span>
          </div>

          <div className="bento-leaderboard-list">
            {rankedLeaderboard.map((item) => {
              const isLeader = topScore > 0 && item.total === topScore;
              const medal =
                isGameFinished && item.total > 0
                  ? getMedalTier(
                      item.total,
                      rankedLeaderboard.map((r) => r.total),
                    )
                  : null;
              return (
                <div
                  key={item.player.id}
                  className={`bento-leader-row ${isLeader ? 'is-leader' : ''} ${
                    medal ? `medal-${medal}` : ''
                  }`}
                >
                  <div className="bento-leader-left">
                    <ColorPicker
                      color={item.player.color}
                      options={availableColorsFor(players, item.player.id)}
                      onChange={(c) => onPlayerColorChange(item.player.id, c)}
                      dotClassName="bento-player-dot"
                      label={`Change color for ${
                        item.player.name.trim() || `Player ${item.index + 1}`
                      }`}
                    />
                    <span className="bento-rank-slot">
                      {isLeader ? (
                        <Crown
                          size={14}
                          className="bento-crown"
                          aria-hidden="true"
                        />
                      ) : medal ? (
                        <span className={`bento-rank-text rank-${medal}`}>
                          {medal === 'silver' ? '2nd' : '3rd'}
                        </span>
                      ) : null}
                    </span>
                    <div className="bento-name-wrap">
                      <PlayerNameInput
                        onEnter={onNameEnter}
                        className="bento-name-input"
                        value={item.player.name}
                        placeholder={`Player ${item.index + 1}`}
                        ariaLabel={`Rename ${
                          item.player.name.trim() || `Player ${item.index + 1}`
                        }`}
                        title={
                          namesLocked
                            ? 'Names are locked once the game has started'
                            : 'Click to rename player (auto-saved)'
                        }
                        disabled={namesLocked}
                        onChange={(val) =>
                          onPlayerNameChange(item.player.id, val)
                        }
                        onBlur={() =>
                          onPlayerNameBlur(item.player.id, item.index)
                        }
                      />
                      {!namesLocked && (
                        <Pencil
                          size={11}
                          className="bento-edit-icon"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>
                  <div className="bento-leader-right">
                    <span className="bento-pts mono">
                      <CountUp value={item.total} active={celebrating} /> points
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Score Progression SVG Chart */}
          <div
            className="bento-chart-wrap is-clickable"
            role="button"
            tabIndex={0}
            title="Click to enlarge"
            aria-label="Enlarge score progression chart"
            onClick={() => setChartOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setChartOpen(true);
              }
            }}
          >
            <svg
              viewBox="0 0 320 74"
              className="bento-sparkline-svg"
              role="img"
              aria-label="Player score progression chart"
            >
              <line
                x1="6"
                y1="66"
                x2="314"
                y2="66"
                stroke="var(--border-subtle)"
                strokeWidth="1"
              />
              <line
                x1="6"
                y1="36"
                x2="314"
                y2="36"
                stroke="var(--border-subtle)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              {chartData.hasCompleted &&
                chartData.series.map((s) => {
                  const d = s.points
                    .map((pt, i) => {
                      const x = 6 + (pt.x / chartData.steps) * 308;
                      const y = 66 - (pt.y / chartData.maxPoints) * 56;
                      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <path
                      key={s.playerId}
                      d={d}
                      fill="none"
                      stroke={s.color}
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                })}
            </svg>
            <div className="bento-chart-caption">
              {chartData.hasCompleted
                ? 'Cumulative score trend across completed rounds'
                : 'Score progression chart updates as rounds complete'}
              <Maximize2
                size={11}
                className="bento-chart-expand"
                aria-hidden="true"
              />
            </div>
          </div>
        </section>

        {/* Bid Count Validator Card */}
        {focusedRound && focusedSummary && (
          <section
            className={`bento-card bento-validator-card ${
              isRedCount ? 'is-danger' : isValidCount ? 'is-valid' : ''
            }`}
            aria-label="Bid Count Validator"
          >
            <div className="bento-card-header">
              <h2 className="bento-card-title">Bid Count Validator</h2>
              <span className="bento-meta-pill">
                Round of {focusedRound.cards}
              </span>
            </div>

            <div className="bento-gauge-wrap">
              <svg
                viewBox="0 0 120 68"
                className="bento-gauge-svg"
                aria-hidden="true"
              >
                <path
                  d="M 14 58 A 46 46 0 0 1 106 58"
                  fill="none"
                  stroke="var(--border-strong)"
                  strokeWidth="8"
                  strokeLinecap="round"
                />
                <path
                  d="M 14 58 A 46 46 0 0 1 106 58"
                  fill="none"
                  stroke={
                    isRedCount
                      ? 'var(--danger-strong)'
                      : isValidCount
                      ? 'var(--success-text)'
                      : 'var(--text-primary)'
                  }
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={arcLength}
                  strokeDashoffset={dashOffset}
                  style={{ transition: 'stroke-dashoffset 0.25s ease, stroke 0.2s ease' }}
                />
              </svg>
              <div className="bento-gauge-readout mono">
                <span
                  className={
                    isRedCount ? 'danger' : isValidCount ? 'valid' : ''
                  }
                >
                  {focusedSummary.estimatesEntered === 0
                    ? '0'
                    : focusedSummary.estimateSum}
                </span>
                <span className="bento-gauge-denom">
                  /{focusedSummary.targetCount}
                </span>
              </div>
            </div>

            {focusedSummary.actualsMismatch && (
              <div className="bento-validator-status">
                <div className="bento-status-pill warn">
                  Actuals: {focusedSummary.actualSum}/
                  {focusedSummary.targetCount}
                </div>
              </div>
            )}
          </section>
        )}
      </aside>

      {/* Right Bento Column: Floating Round Cards Feed */}
      <section className="bento-right" aria-label="Round Cards Feed">
        {rounds.map((round, roundIndex) => {
          const summary = roundSummaries[roundIndex];
          const isExpanded = roundIndex === safeFocusedIndex;
          const isActive = roundIndex === activeRoundIndex && !isGameFinished;
          const dealerIdx = getDealerIndexForRound(
            roundIndex,
            startingDealerIndex,
            players.length,
          );

          const roundDanger =
            summary.hasForbiddenEstimateTotal ||
            summary.isPartialForbiddenMatch;
          const disabled = isRoundDisabled(
            roundIndex,
            inProgressRoundIndex,
            activeRoundIndex,
            isGameFinished,
          );
          const isCompleted = summary.isRoundComplete;
          const isLocked = disabled && !isCompleted;
          const canToggleCard = !isLocked;
          const hasRoundValues = players.some((p) => {
            const e = round.entries[p.id];
            return e?.estimate !== null || e?.actual !== null;
          });

          // Click an open card to fold it; click a closed one to open it (which folds the other).
          const handleToggleCard = () => {
            if (!canToggleCard) return;
            setFocusedRoundIndex(isExpanded ? null : roundIndex);
          };

          return (
            <article
              key={round.cards}
              aria-disabled={isLocked}
              className={`bento-round-card ${
                isExpanded ? 'is-expanded' : 'is-collapsed'
              } ${roundDanger ? 'is-danger' : ''} ${
                isActive ? 'is-active-round' : ''
              } ${isLocked ? 'is-disabled' : ''}`}
            >
              <div
                className={`bento-round-header ${
                  isExpanded && !isLocked && !isCompleted
                    ? 'has-center-action'
                    : ''
                }`}
                onClick={handleToggleCard}
                role="button"
                tabIndex={isLocked ? -1 : 0}
                aria-disabled={isLocked}
                aria-expanded={isExpanded}
                onKeyDown={(e) => {
                  if (isLocked) return;
                  // only react to keys pressed on the header itself, not on the
                  // buttons inside it (Play / Next Round / Edit Bids)
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleToggleCard();
                  }
                }}
              >
                <div className="bento-round-title-group">
                  <h3 className="bento-round-title">
                    Game of {round.cards}
                    {round.cards === 0 && (
                      <span className="bento-blind-tag">1 blind</span>
                    )}
                  </h3>
                  {isExpanded && isCompleted && (
                    <span className="bento-blind-tag">Read-only</span>
                  )}
                  {isExpanded && !isLocked && !isCompleted && (() => {
                    const ah = getActualsHint(summary, players.length);
                    const bidding = !summary.isStarted;
                    const pct = bidding
                      ? (summary.estimatesEntered / Math.max(1, players.length)) * 100
                      : Math.min(100, (ah.total / Math.max(1, ah.target)) * 100);
                    const tone = bidding
                      ? roundDanger
                        ? 'is-error'
                        : summary.allEstimatesEntered
                        ? 'is-playing'
                        : ''
                      : ah.state === 'exact'
                      ? 'is-playing'
                      : ah.state === 'over'
                      ? 'is-error'
                      : '';
                    return (
                      <span
                        className={`bento-inline-progress mono ${tone}`}
                        style={{ ['--p' as string]: `${pct}%` }}
                        role="status"
                        aria-live="polite"
                      >
                        {bidding
                          ? `Bids ${
                              summary.estimatesEntered === 0
                                ? '—'
                                : summary.estimateSum
                            } ≠ ${summary.targetCount}`
                          : `Actuals ${ah.total} / ${ah.target}`}
                      </span>
                    );
                  })()}
                  {!isExpanded && summary.estimatesEntered > 0 && (
                    <span className="bento-round-bids-mini mono">
                      Bids {summary.estimateSum} (≠ {summary.targetCount})
                    </span>
                  )}
                </div>

                {isExpanded && !isLocked && !isCompleted && (
                  <div className="bento-round-header-center">
                    {!summary.isStarted ? (
                      <button
                        ref={(el) => {
                          bentoControlsRef.current[`${roundIndex}-action`] = el;
                        }}
                        type="button"
                        className={`btn-play-round ${
                          summary.canStartPlay ? 'is-ready' : ''
                        }`}
                        disabled={!summary.canStartPlay}
                        onClick={(e) => {
                          e.stopPropagation();
                          onStartRound(roundIndex);
                        }}
                      >
                        {summary.canStartPlay ? (
                          <>
                            <Play size={11} fill="currentColor" />
                            Play
                          </>
                        ) : (
                          getBidHint(summary, players.length) ?? 'Not ready'
                        )}
                      </button>
                    ) : (
                      <button
                        ref={(el) => {
                          bentoControlsRef.current[`${roundIndex}-action`] = el;
                        }}
                        type="button"
                        className={`btn-play-round ${
                          summary.canFinishRound ? 'is-ready' : ''
                        }`}
                        disabled={!summary.canFinishRound}
                        onClick={(e) => {
                          e.stopPropagation();
                          onCompleteRound(roundIndex);
                        }}
                      >
                        {summary.canFinishRound ? (
                          roundIndex === rounds.length - 1 ? (
                            <>
                              <Check size={12} />
                              Finish Game
                            </>
                          ) : (
                            <>
                              Next Round
                              <ArrowRight size={12} />
                            </>
                          )
                        ) : (
                          getActualsHint(summary, players.length).reason ??
                          'Not ready'
                        )}
                      </button>
                    )}
                  </div>
                )}

                <div className="bento-round-header-right">
                  {isExpanded &&
                    !isLocked &&
                    summary.isPlaying &&
                    summary.actualsEntered === 0 && (
                      <button
                        type="button"
                        className="btn-edit-bids"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUnlockBids(roundIndex);
                        }}
                      >
                        <RotateCcw size={12} />
                        Edit Bids
                      </button>
                    )}
                  {isCompleted && (
                    <span className="bento-badge completed">Completed</span>
                  )}
                  {!isCompleted && summary.isPlaying && (
                    <span className="bento-badge active">
                      <span className="bento-active-dot" />
                      Playing
                    </span>
                  )}
                  {!isCompleted && !summary.isPlaying && isActive && (
                    <span className="bento-badge bidding">Bidding</span>
                  )}
                  {isLocked && (
                    <span
                      className="bento-badge locked"
                      title="Finish the active round first"
                    >
                      <Lock size={11} />
                      Locked
                    </span>
                  )}

                  {isExpanded && hasRoundValues && !isLocked && !isCompleted && (
                    <button
                      type="button"
                      className="bento-clear-round-btn"
                      title={`Clear Game of ${round.cards}`}
                      aria-label={`Clear Game of ${round.cards}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onClearRound(roundIndex);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}

                  <ChevronDown
                    size={16}
                    className={`bento-expand-icon ${
                      isExpanded ? 'is-rotated' : ''
                    }`}
                    aria-hidden="true"
                  />
                </div>
              </div>

              {/* Collapsed summary chips */}
              {!isExpanded && hasRoundValues && (
                <div
                  className="bento-collapsed-chips"
                  onClick={handleToggleCard}
                >
                  {players.map((player, pIdx) => {
                    const entry = round.entries[player.id] ?? {
                      estimate: null,
                      actual: null,
                    };
                    const score = calculateRoundScore(
                      entry.estimate,
                      entry.actual,
                    );
                    const isHit = isExactEstimateHit(
                      entry.estimate,
                      entry.actual,
                    );
                    return (
                      <div key={player.id} className="bento-summary-chip">
                        <span className="bento-chip-name">
                          <span
                            className="bento-player-dot is-small"
                            style={{ background: player.color }}
                            aria-hidden="true"
                          />
                          {player.name.trim() || `Player ${pIdx + 1}`}
                        </span>
                        <span
                          className={`bento-chip-score mono ${
                            isHit ? 'is-hit' : ''
                          }`}
                        >
                          {score === null
                            ? entry.estimate !== null
                              ? `Estimate ${entry.estimate}`
                              : '—'
                            : score > 0
                            ? `+${score}`
                            : '0'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Expanded player rows in round-robin order (Dealer last) */}
              {isExpanded && (
                <div className="bento-player-rows">
                  {(() => {
                    const dealerAllowedToBid = canDealerBid(
                      round,
                      players,
                      dealerIdx,
                    );
                    const nextBidderIdx =
                      isActive && !isLocked && !isCompleted
                        ? getNextBidderIndex(round, players, dealerIdx)
                        : null;
                    const livePhase =
                      isActive && !isLocked && !isCompleted
                        ? summary.isStarted
                          ? 'phase-play'
                          : 'phase-bid'
                        : '';
                    return getRoundRobinPlayers(players, dealerIdx).map(
                      ({ player, playerIndex: pIdx, isDealer }, rrPos) => {
                        const isTurn = pIdx === nextBidderIdx;
                        const entry = round.entries[player.id] ?? {
                          estimate: null,
                          actual: null,
                        };
                        const score = calculateRoundScore(
                          entry.estimate,
                          entry.actual,
                        );
                        const isHit = isExactEstimateHit(
                          entry.estimate,
                          entry.actual,
                        );
                        const isMiss = score !== null && !isHit;
                        const displayName =
                          player.name.trim() || `Player ${pIdx + 1}`;
                        const estDisabled =
                          isLocked ||
                          summary.isStarted ||
                          isCompleted ||
                          (isDealer && !dealerAllowedToBid);

                        return (
                          <div
                            key={player.id}
                            className={`bento-player-row ${
                              isDealer ? 'is-dealer' : ''
                            } ${isTurn ? 'is-turn' : ''} ${livePhase}`}
                          >
                            <div className="bento-player-row-name">
                              <span
                                className="bento-player-dot is-small"
                                style={{ background: player.color }}
                                aria-hidden="true"
                              />
                              <span>{displayName}</span>
                              {isTurn && (
                                <span
                                  className="turn-dot"
                                  role="img"
                                  title={isDealer ? 'Bids now (dealer bids last)' : 'Bids next'}
                                  aria-label="Bids next"
                                />
                              )}
                              {isDealer && (
                                <span
                                  className="bento-dealer-tag"
                                  title="Dealer for this round (bids last)"
                                >
                                  Dealer
                                </span>
                              )}
                            </div>

                            <div className="bento-player-row-controls">
                              <BentoStepper
                                label="Estimate"
                                isEstimate
                                disabled={estDisabled}
                                readOnly={
                                  summary.isStarted && entry.estimate !== null
                                }
                                blockedValue={getBlockedBid(round, players, player.id)}
                                max={summary.targetCount}
                                value={entry.estimate}
                                ariaLabel={`${displayName} Game of ${round.cards} Estimate`}
                                valueRef={(el) => {
                                  bentoControlsRef.current[
                                    `${roundIndex}-est-${rrPos}`
                                  ] = el;
                                }}
                                onTab={(shiftKey) =>
                                  handleBentoTab(
                                    roundIndex,
                                    rrPos,
                                    'est',
                                    shiftKey,
                                  )
                                }
                                onChange={(nextVal) =>
                                  onCellValueChange(
                                    roundIndex,
                                    player.id,
                                    'estimate',
                                    nextVal,
                                  )
                                }
                              />

                              <BentoStepper
                                label="Actual"
                                disabled={
                                  isLocked || !summary.isStarted || isCompleted
                                }
                                readOnly={summary.isRoundComplete && entry.actual !== null}
                                max={getActualMax(summary, entry.actual)}
                                value={entry.actual}
                                ariaLabel={`${displayName} Game of ${round.cards} Actual Wins`}
                                valueRef={(el) => {
                                  bentoControlsRef.current[
                                    `${roundIndex}-act-${rrPos}`
                                  ] = el;
                                }}
                                onTab={(shiftKey) =>
                                  handleBentoTab(
                                    roundIndex,
                                    rrPos,
                                    'act',
                                    shiftKey,
                                  )
                                }
                                onChange={(nextVal) =>
                                  onCellValueChange(
                                    roundIndex,
                                    player.id,
                                    'actual',
                                    nextVal,
                                  )
                                }
                              />

                              <div
                                className={`bento-row-score mono ${
                                  isHit ? 'is-hit' : isMiss ? 'is-miss' : ''
                                }`}
                                title={
                                  score === null
                                    ? 'Enter both Estimate and Actual'
                                    : isHit
                                    ? `Exact match! 10 + ${entry.actual} = ${score}`
                                    : `Missed estimate — actual score (${score} points)`
                                }
                              >
                                {score === null
                                  ? '—'
                                  : score > 0
                                  ? `+${score}`
                                  : '0'}
                              </div>
                            </div>
                          </div>
                        );
                      },
                    );
                  })()}
                </div>
              )}
            </article>
          );
        })}
      </section>

      {chartOpen && (
        <div className="modal-backdrop" onClick={() => setChartOpen(false)}>
          <div
            className="modal-card chart-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Score progression chart"
          >
            <div className="modal-header">
              <h2 className="modal-title">Score progression</h2>
              <button
                type="button"
                className="btn btn-icon"
                onClick={() => setChartOpen(false)}
                aria-label="Close chart"
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <svg
                viewBox="0 0 880 420"
                className="chart-modal-svg"
                role="img"
                aria-label="Player score progression chart, enlarged"
              >
                {(() => {
                  const L = 56;
                  const R = 24;
                  const T = 20;
                  const B = 48;
                  const w = 880 - L - R;
                  const h = 420 - T - B;
                  const top = Math.ceil(chartData.maxPoints / 10) * 10;
                  const ticks = Array.from({ length: 6 }, (_, i) =>
                    Math.round((top / 5) * i),
                  );
                  const X = (x: number) => L + (x / chartData.steps) * w;
                  const Y = (y: number) => T + h - (y / top) * h;
                  return (
                    <>
                      {ticks.map((t) => (
                        <g key={t}>
                          <line
                            x1={L}
                            x2={L + w}
                            y1={Y(t)}
                            y2={Y(t)}
                            stroke="var(--border-subtle)"
                            strokeWidth="1"
                          />
                          <text
                            x={L - 10}
                            y={Y(t) + 4}
                            textAnchor="end"
                            fontSize="12"
                            fill="var(--text-muted)"
                          >
                            {t}
                          </text>
                        </g>
                      ))}
                      <text x={L} y={420 - 24} fontSize="12" fill="var(--text-muted)" textAnchor="middle">
                        0
                      </text>
                      {chartData.labels.map((cards, i) => (
                        <text
                          key={i}
                          x={X(i + 1)}
                          y={420 - 24}
                          textAnchor="middle"
                          fontSize="12"
                          fill="var(--text-muted)"
                        >
                          {cards}
                        </text>
                      ))}
                      <text
                        x={L + w / 2}
                        y={420 - 6}
                        textAnchor="middle"
                        fontSize="11"
                        fill="var(--text-muted)"
                      >
                        Game of (cards)
                      </text>
                      {chartData.hasCompleted &&
                        chartData.series.map((sr) => (
                          <g key={sr.playerId}>
                            <path
                              d={sr.points
                                .map(
                                  (pt, i) =>
                                    `${i === 0 ? 'M' : 'L'} ${X(pt.x).toFixed(1)} ${Y(pt.y).toFixed(1)}`,
                                )
                                .join(' ')}
                              fill="none"
                              stroke={sr.color}
                              strokeWidth="3.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            {sr.points.map((pt, i) => (
                              <circle
                                key={i}
                                cx={X(pt.x)}
                                cy={Y(pt.y)}
                                r="3.6"
                                fill={sr.color}
                              />
                            ))}
                          </g>
                        ))}
                    </>
                  );
                })()}
              </svg>
              <div className="chart-modal-legend">
                {chartData.series.map((sr) => (
                  <span key={sr.playerId} className="chart-modal-legend-item">
                    <span
                      className="bento-player-dot"
                      style={{ background: sr.color }}
                    />
                    {sr.name}
                    <strong className="mono">{sr.total}</strong>
                  </span>
                ))}
              </div>
              {!chartData.hasCompleted && (
                <p className="bento-chart-caption" style={{ margin: 0 }}>
                  The chart fills in as rounds are completed.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
