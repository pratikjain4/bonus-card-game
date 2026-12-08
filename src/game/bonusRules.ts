export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 7;
export const DECK_SIZE = 52;

export interface Player {
  id: string;
  name: string;
  /** Identity color (dot in the leaderboard, line in the progress chart). */
  color?: string;
}

// Colors ordered around the color wheel. Each has at least ~3:1 contrast
// against BOTH the white (light mode) and near-black (dark mode) surfaces, so
// no dot is hard to see in either theme (no pale yellows, no dark slates).
// For N players we take evenly spaced entries so any two players differ a lot.
export const PLAYER_COLORS = [
  '#dc2626', // red
  '#ea580c', // orange
  '#d97706', // amber
  '#4d9e0e', // green
  '#0d9488', // teal
  '#3b82f6', // blue
  '#6366f1', // indigo
  '#a855f7', // purple
  '#db2777', // pink
];

// Hue (degrees) of each entry in PLAYER_COLORS, used to keep players far apart.
const PLAYER_COLOR_HUES = [0, 21, 32, 94, 175, 217, 239, 271, 333];

function minHueGap(indices: number[]): number {
  let best = 360;
  for (let i = 0; i < indices.length; i++) {
    for (let j = i + 1; j < indices.length; j++) {
      const d = Math.abs(PLAYER_COLOR_HUES[indices[i]] - PLAYER_COLOR_HUES[indices[j]]);
      best = Math.min(best, Math.min(d, 360 - d));
    }
  }
  return best;
}

function pickContrastingColors(count: number): string[] {
  const total = PLAYER_COLORS.length;
  // Try every combination of `count` colors; keep those whose two closest
  // colors are as far apart as possible, then pick one of them at random.
  let bestGap = -1;
  let bestSets: number[][] = [];
  const walk = (start: number, chosen: number[]) => {
    if (chosen.length === count) {
      const gap = minHueGap(chosen);
      if (gap > bestGap + 0.001) {
        bestGap = gap;
        bestSets = [[...chosen]];
      } else if (Math.abs(gap - bestGap) <= 0.001) {
        bestSets.push([...chosen]);
      }
      return;
    }
    for (let i = start; i < total; i++) walk(i + 1, [...chosen, i]);
  };
  walk(0, []);
  const set = bestSets[Math.floor(Math.random() * bestSets.length)];
  const picked = set.map((i) => PLAYER_COLORS[i]);
  // Shuffle who gets which color.
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [picked[i], picked[j]] = [picked[j], picked[i]];
  }
  return picked;
}

/** Gives every player a new random color, spread far apart on the wheel. */
export function recolorPlayers(players: Player[]): Player[] {
  const colors = pickContrastingColors(players.length);
  return players.map((p, i) => ({ ...p, color: colors[i] }));
}

/** A palette colour nobody has taken, as far (on the colour wheel) from the taken ones as possible. */
export function nextFreeColor(taken: (string | undefined)[]): string {
  const used = taken.map((c) => PLAYER_COLORS.indexOf(c ?? '')).filter((i) => i >= 0);
  let best = 0;
  let bestGap = -1;
  PLAYER_COLORS.forEach((_, i) => {
    if (used.includes(i)) return;
    // distance on the colour wheel to the nearest taken colour
    const nearest = used.length ? Math.min(...used.map((u) => minHueGap([i, u]))) : 360;
    if (nearest > bestGap) { bestGap = nearest; best = i; }
  });
  return PLAYER_COLORS[best];
}

/** Colors from the palette that no other player has taken (the player's own stays available). */
export function availableColorsFor(players: Player[], playerId: string): string[] {
  const taken = new Set(
    players.filter((p) => p.id !== playerId && p.color).map((p) => p.color),
  );
  return PLAYER_COLORS.filter((c) => !taken.has(c));
}

/** Recolors only if colors are missing or from an older palette (old saves). */
export function withPlayerColors(players: Player[]): Player[] {
  const valid = players.every(
    (p) => p.color && PLAYER_COLORS.includes(p.color),
  );
  return valid ? players : recolorPlayers(players);
}

export interface RoundEntry {
  estimate: number | null;
  actual: number | null;
}

export interface RoundData {
  cards: number;
  started?: boolean;
  completed?: boolean;
  /** Not part of this game (the short game, or the blind round only). */
  skipped?: boolean;
  entries: Record<string, RoundEntry>;
}

export interface GameConfig {
  includeRoundZero: boolean;
  startAtThirteenAlways: boolean;
}

export interface RoundSummary {
  cards: number;
  targetCount: number;
  estimatesEntered: number;
  actualsEntered: number;
  estimateSum: number;
  actualSum: number;
  allEstimatesEntered: boolean;
  allActualsEntered: boolean;
  hasForbiddenEstimateTotal: boolean;
  isPartialForbiddenMatch: boolean;
  forbiddenNextBid: number | null;
  actualsMismatch: boolean;
  isStarted: boolean;
  canStartPlay: boolean;
  canFinishRound: boolean;
  isPlaying: boolean;
  isRoundComplete: boolean;
}

export interface PlayerStats {
  total: number;
  hits: number;
  completedRounds: number;
}

export const DEFAULT_CONFIG: GameConfig = {
  includeRoundZero: true,
  startAtThirteenAlways: false,
};

export function createDefaultPlayers(count = 4): Player[] {
  const safeCount = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, count));
  return recolorPlayers(
    Array.from({ length: safeCount }, (_, index) => ({
      id: `p-${index + 1}`,
      name: `Player ${index + 1}`,
    })),
  );
}

export function getStartingCards(
  playerCount: number,
  startAtThirteenAlways = false,
): number {
  if (startAtThirteenAlways) {
    return 13;
  }
  const safeCount = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, playerCount));
  return Math.floor(DECK_SIZE / safeCount);
}

export function buildRoundCardCounts(
  startingCards: number,
  includeRoundZero = true,
): number[] {
  const counts: number[] = [];
  for (let c = startingCards; c >= 1; c--) {
    counts.push(c);
  }
  if (includeRoundZero) {
    counts.push(0);
  }
  return counts;
}

export function createEmptyRounds(
  players: Player[],
  config: GameConfig = DEFAULT_CONFIG,
): RoundData[] {
  const startingCards = getStartingCards(
    players.length,
    config.startAtThirteenAlways,
  );
  const counts = buildRoundCardCounts(startingCards, config.includeRoundZero);

  return counts.map((cards) => {
    const entries: Record<string, RoundEntry> = {};
    for (const p of players) {
      entries[p.id] = { estimate: null, actual: null };
    }
    return { cards, started: false, completed: false, entries };
  });
}

export function getRoundTargetCount(cards: number): number {
  return cards === 0 ? 1 : cards;
}

/**
 * Resize rounds when player count or config changes while preserving matching
 * round entries by card count where possible.
 */
export function syncRoundsWithPlayersAndConfig(
  existingRounds: RoundData[],
  players: Player[],
  config: GameConfig,
): RoundData[] {
  const startingCards = getStartingCards(
    players.length,
    config.startAtThirteenAlways,
  );
  const counts = buildRoundCardCounts(startingCards, config.includeRoundZero);
  const byCards = new Map<number, RoundData>(
    existingRounds.map((r) => [r.cards, r]),
  );

  return counts.map((cards) => {
    const prev = byCards.get(cards);
    const maxValue = getRoundTargetCount(cards);
    const entries: Record<string, RoundEntry> = {};
    let hasAnyActual = false;
    for (const p of players) {
      const prevEntry = prev?.entries[p.id];
      const actual =
        prevEntry?.actual !== null &&
        prevEntry?.actual !== undefined &&
        prevEntry.actual <= maxValue
          ? prevEntry.actual
          : null;
      if (actual !== null) hasAnyActual = true;
      entries[p.id] = prevEntry
        ? {
            estimate:
              prevEntry.estimate !== null && prevEntry.estimate <= maxValue
                ? prevEntry.estimate
                : null,
            actual,
          }
        : { estimate: null, actual: null };
    }
    return {
      cards,
      started: Boolean(prev?.started || hasAnyActual),
      completed: Boolean(prev?.completed),
      entries,
    };
  });
}

/**
 * Bonus scoring rule:
 * Exact match (actual === estimate) awards 10 + actual points;
 * missing the estimate awards the actual score itself.
 */
export function calculateRoundScore(
  estimate: number | null,
  actual: number | null,
): number | null {
  if (estimate === null || actual === null) {
    return null;
  }
  return estimate === actual ? 10 + actual : actual;
}

export function isExactEstimateHit(
  estimate: number | null | undefined,
  actual: number | null | undefined,
): boolean {
  return (
    estimate !== null &&
    estimate !== undefined &&
    actual !== null &&
    actual !== undefined &&
    estimate === actual
  );
}

export function getRoundSummary(
  round: RoundData,
  players: Player[],
): RoundSummary {
  let estimatesEntered = 0;
  let actualsEntered = 0;
  let estimateSum = 0;
  let actualSum = 0;

  for (const player of players) {
    const entry = round.entries[player.id];
    if (entry?.estimate !== null && entry?.estimate !== undefined) {
      estimatesEntered += 1;
      estimateSum += entry.estimate;
    }
    if (entry?.actual !== null && entry?.actual !== undefined) {
      actualsEntered += 1;
      actualSum += entry.actual;
    }
  }

  const targetCount = getRoundTargetCount(round.cards);
  const allEstimatesEntered = estimatesEntered === players.length;
  const allActualsEntered = actualsEntered === players.length;

  // Total estimates cannot match the round's trick/card count (1 for blind Game of 0).
  const matchesTarget = estimatesEntered > 0 && estimateSum === targetCount;
  const hasForbiddenEstimateTotal = matchesTarget && allEstimatesEntered;
  const isPartialForbiddenMatch = matchesTarget && !allEstimatesEntered;

  let forbiddenNextBid: number | null = null;
  if (estimatesEntered === players.length - 1) {
    const needed = targetCount - estimateSum;
    if (needed >= 0 && needed <= targetCount) {
      forbiddenNextBid = needed;
    }
  }

  const actualsMismatch = allActualsEntered && actualSum !== targetCount;
  const isStarted = Boolean(round.started);
  const isRoundComplete =
    Boolean(round.completed) &&
    isStarted &&
    allEstimatesEntered &&
    allActualsEntered &&
    actualSum === targetCount;
  const canStartPlay =
    allEstimatesEntered &&
    !hasForbiddenEstimateTotal &&
    !isStarted &&
    !isRoundComplete;
  const canFinishRound =
    isStarted &&
    !isRoundComplete &&
    allEstimatesEntered &&
    allActualsEntered &&
    actualSum === targetCount;
  const isPlaying = isStarted && !isRoundComplete;

  return {
    cards: round.cards,
    targetCount,
    estimatesEntered,
    actualsEntered,
    estimateSum,
    actualSum,
    allEstimatesEntered,
    allActualsEntered,
    hasForbiddenEstimateTotal,
    isPartialForbiddenMatch,
    forbiddenNextBid,
    actualsMismatch,
    isStarted,
    canStartPlay,
    canFinishRound,
    isPlaying,
    isRoundComplete,
  };
}

export function getInProgressRoundIndex(
  rounds: RoundData[],
  summaries: RoundSummary[],
): number {
  return rounds.findIndex((round, idx) => {
    const s = summaries[idx];
    if (!s || s.isRoundComplete) return false;
    return Boolean(round.started) || s.estimatesEntered > 0;
  });
}

export function isRoundDisabled(
  roundIndex: number,
  inProgressRoundIndex: number,
  activeRoundIndex: number,
  isGameFinished: boolean,
): boolean {
  if (isGameFinished) return false;
  if (inProgressRoundIndex !== -1) {
    return roundIndex !== inProgressRoundIndex;
  }
  return roundIndex > activeRoundIndex;
}

export function getPlayerStats(
  rounds: RoundData[],
  players: Player[],
  onlyCompleted = false,
): Record<string, PlayerStats> {
  const stats: Record<string, PlayerStats> = {};
  for (const player of players) {
    stats[player.id] = { total: 0, hits: 0, completedRounds: 0 };
  }

  for (const round of rounds) {
    if (onlyCompleted && !round.completed) continue;
    for (const player of players) {
      const entry = round.entries[player.id];
      const score = calculateRoundScore(
        entry?.estimate ?? null,
        entry?.actual ?? null,
      );
      if (score !== null) {
        stats[player.id].completedRounds += 1;
        stats[player.id].total += score;
        if (isExactEstimateHit(entry?.estimate, entry?.actual)) {
          stats[player.id].hits += 1;
        }
      }
    }
  }

  return stats;
}

export function getDealerIndexForRound(
  roundIndex: number,
  startingDealerIndex: number,
  playerCount: number,
): number {
  if (playerCount <= 0) return 0;
  return (startingDealerIndex + roundIndex) % playerCount;
}

export interface RoundRobinPlayer {
  player: Player;
  playerIndex: number;
  isDealer: boolean;
}

/**
 * Returns players in round-robin bidding order starting to the left of the
 * dealer and ending with the dealer last.
 */
export function getRoundRobinPlayers(
  players: Player[],
  dealerIndex: number,
): RoundRobinPlayer[] {
  const count = players.length;
  if (count === 0) return [];
  const safeDealer = ((dealerIndex % count) + count) % count;

  const ordered: RoundRobinPlayer[] = [];
  for (let offset = 1; offset <= count; offset++) {
    const idx = (safeDealer + offset) % count;
    ordered.push({
      player: players[idx],
      playerIndex: idx,
      isDealer: idx === safeDealer,
    });
  }
  return ordered;
}

export function canDealerBid(
  round: RoundData,
  players: Player[],
  dealerIndex: number,
): boolean {
  return players.every(
    (p, idx) =>
      idx === dealerIndex ||
      (round.entries[p.id]?.estimate !== null &&
        round.entries[p.id]?.estimate !== undefined),
  );
}

export type MedalTier = 'gold' | 'silver' | 'bronze';

/** Podium tier by total score (ties share a tier; null outside the top 3). */
export function getMedalTier(total: number, allTotals: number[]): MedalTier | null {
  const position = allTotals.filter((t) => t > total).length;
  return position === 0 ? 'gold' : position === 1 ? 'silver' : position === 2 ? 'bronze' : null;
}

/**
 * Seat index of the player who should enter their estimate next
 * (round-robin from the player after the dealer; the dealer bids last).
 * Null once bidding is over or the round is finished.
 */
export function getNextBidderIndex(
  round: RoundData,
  players: Player[],
  dealerIndex: number,
): number | null {
  if (round.started || round.completed) return null;
  const next = getRoundRobinPlayers(players, dealerIndex).find(
    (item) => (round.entries[item.player.id]?.estimate ?? null) === null,
  );
  return next ? next.playerIndex : null;
}

export interface ActualsHint {
  total: number;
  target: number;
  state: 'under' | 'exact' | 'over';
  /** Why the round cannot be finished yet; null when it can. */
  reason: string | null;
}

/** Live "Actual total: X / N" info plus a plain-language reason Next Round is disabled. */
export function getActualsHint(
  summary: RoundSummary,
  playerCount: number,
): ActualsHint {
  const total = summary.actualSum;
  const target = summary.targetCount;
  const state = total === target ? 'exact' : total > target ? 'over' : 'under';
  let reason: string | null = null;
  if (!summary.canFinishRound) {
    const missing = playerCount - summary.actualsEntered;
    if (missing > 0) {
      reason = `${missing} to go`;
    } else if (total < target) {
      reason = `${target - total} short of ${target}`;
    } else if (total > target) {
      reason = `${total - target} over ${target}`;
    }
  }
  return { total, target, state, reason };
}

/** Why Play is not available yet while bidding; null once Play is allowed. */
export function getBidHint(
  summary: RoundSummary,
  playerCount: number,
): string | null {
  if (summary.canStartPlay) return null;
  const missing = playerCount - summary.estimatesEntered;
  if (missing === 0 && summary.hasForbiddenEstimateTotal) {
    return `Total can't be ${summary.targetCount}`;
  }
  if (missing === 1 && summary.forbiddenNextBid !== null) {
    return `Last bid can't be ${summary.forbiddenNextBid}`;
  }
  if (missing > 0) return `${missing} to go`;
  return null;
}

/**
 * The one bid this player may not make: when everyone else has already bid,
 * the bids must not add up to the round's card count, so that exact number
 * is blocked. Null while someone else has yet to bid (nothing is blocked).
 */
export function getBlockedBid(
  round: RoundData,
  players: Player[],
  playerId: string,
): number | null {
  const others = players.filter((p) => p.id !== playerId);
  const entered = others.map((p) => round.entries[p.id]?.estimate ?? null);
  if (entered.some((v) => v === null)) return null;
  const target = getRoundTargetCount(round.cards);
  const needed = target - entered.reduce((sum: number, v) => sum + (v ?? 0), 0);
  return needed >= 0 && needed <= target ? needed : null;
}

/**
 * The most a player may enter as their Actual: the round's total minus what the
 * other players have already entered (their own current value does not count).
 */
export function getActualMax(
  summary: RoundSummary,
  ownActual: number | null | undefined,
): number {
  return Math.max(0, summary.targetCount - (summary.actualSum - (ownActual ?? 0)));
}
