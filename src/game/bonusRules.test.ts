import { describe, expect, it } from 'vitest';
import {
  buildRoundCardCounts,
  calculateRoundScore,
  canDealerBid,
  createDefaultPlayers,
  createEmptyRounds,
  DEFAULT_CONFIG,
  getActualMax,
  getActualsHint,
  getBidHint,
  getBlockedBid,
  getDealerIndexForRound,
  getInProgressRoundIndex,
  getMedalTier,
  getNextBidderIndex,
  getPlayerStats,
  getRoundRobinPlayers,
  getRoundSummary,
  getRoundTargetCount,
  availableColorsFor,
  PLAYER_COLORS,
  getStartingCards,
  isExactEstimateHit,
  isRoundDisabled,
  type Player,
  type RoundData,
} from './bonusRules';

/** Builds a round for `players` from [estimate, actual] pairs (null = not entered yet). */
function makeRound(
  cards: number,
  players: Player[],
  values: [number | null, number | null][],
  flags: Partial<Pick<RoundData, 'started' | 'completed'>> = {},
): RoundData {
  const entries: RoundData['entries'] = {};
  players.forEach((p, i) => {
    const [estimate, actual] = values[i] ?? [null, null];
    entries[p.id] = { estimate, actual };
  });
  return { cards, entries, started: false, completed: false, ...flags };
}

const four = createDefaultPlayers(4);

describe('scoring', () => {
  it('gives nothing until both the estimate and the actual are entered', () => {
    expect(calculateRoundScore(null, null)).toBeNull();
    expect(calculateRoundScore(3, null)).toBeNull();
    expect(calculateRoundScore(null, 3)).toBeNull();
  });

  it('awards the actual number of wins when the estimate is missed', () => {
    expect(calculateRoundScore(3, 1)).toBe(1);
    expect(calculateRoundScore(0, 4)).toBe(4);
    expect(calculateRoundScore(5, 0)).toBe(0);
  });

  it('awards 10 + actual for an exact match', () => {
    expect(calculateRoundScore(2, 2)).toBe(12);
    expect(calculateRoundScore(0, 0)).toBe(10); // bidding nothing and winning nothing still earns the bonus
    expect(calculateRoundScore(13, 13)).toBe(23);
  });

  it('knows what an exact hit is', () => {
    expect(isExactEstimateHit(2, 2)).toBe(true);
    expect(isExactEstimateHit(0, 0)).toBe(true);
    expect(isExactEstimateHit(2, 3)).toBe(false);
    expect(isExactEstimateHit(null, 0)).toBe(false);
    expect(isExactEstimateHit(0, null)).toBe(false);
    expect(isExactEstimateHit(undefined, undefined)).toBe(false);
  });
});

describe('game setup', () => {
  it('deals 13 / 10 / 8 / 7 cards to start with 4 / 5 / 6 / 7 players', () => {
    expect(getStartingCards(4)).toBe(13);
    expect(getStartingCards(5)).toBe(10);
    expect(getStartingCards(6)).toBe(8);
    expect(getStartingCards(7)).toBe(7);
  });

  it('can force 13 cards and keeps the player count within 4 to 7', () => {
    expect(getStartingCards(7, true)).toBe(13);
    expect(getStartingCards(2)).toBe(13); // treated as 4 players
    expect(getStartingCards(20)).toBe(7); // treated as 7 players
  });

  it('counts down to 1 and then plays the blind Game of 0', () => {
    expect(buildRoundCardCounts(3)).toEqual([3, 2, 1, 0]);
    expect(buildRoundCardCounts(3, false)).toEqual([3, 2, 1]);
  });

  it('creates 14 empty rounds for 4 players, 13 down to 0', () => {
    const rounds = createEmptyRounds(four, DEFAULT_CONFIG);
    expect(rounds).toHaveLength(14);
    expect(rounds[0].cards).toBe(13);
    expect(rounds[12].cards).toBe(1);
    expect(rounds[13].cards).toBe(0);
    for (const round of rounds) {
      expect(round.started).toBe(false);
      expect(round.completed).toBe(false);
      for (const p of four) {
        expect(round.entries[p.id]).toEqual({ estimate: null, actual: null });
      }
    }
  });

  it('uses 1 as the target of the blind Game of 0 and the card count otherwise', () => {
    expect(getRoundTargetCount(0)).toBe(1);
    expect(getRoundTargetCount(1)).toBe(1);
    expect(getRoundTargetCount(13)).toBe(13);
  });
});

describe('dealer rotation', () => {
  it('moves the dealer one seat along every round and wraps around', () => {
    const dealers = Array.from({ length: 9 }, (_, i) => getDealerIndexForRound(i, 0, 4));
    expect(dealers).toEqual([0, 1, 2, 3, 0, 1, 2, 3, 0]);
  });

  it('honours a different starting dealer', () => {
    expect(getDealerIndexForRound(0, 2, 4)).toBe(2);
    expect(getDealerIndexForRound(1, 2, 4)).toBe(3);
    expect(getDealerIndexForRound(2, 2, 4)).toBe(0);
  });

  it('copes with an empty table', () => {
    expect(getDealerIndexForRound(3, 0, 0)).toBe(0);
  });

  it('visits every seat equally often over a whole 7-player game', () => {
    const counts = new Array(7).fill(0);
    for (let r = 0; r < 8; r++) counts[getDealerIndexForRound(r, 0, 7)] += 1;
    expect(counts.filter((c) => c === 2)).toHaveLength(1); // 8 rounds, 7 seats: one seat deals twice
    expect(counts.reduce((a, b) => a + b, 0)).toBe(8);
  });

  it('bids round-robin starting after the dealer, with the dealer last', () => {
    const order = getRoundRobinPlayers(four, 0);
    expect(order.map((o) => o.playerIndex)).toEqual([1, 2, 3, 0]);
    expect(order.map((o) => o.isDealer)).toEqual([false, false, false, true]);
  });

  it('wraps the bidding order around the table', () => {
    expect(getRoundRobinPlayers(four, 2).map((o) => o.playerIndex)).toEqual([3, 0, 1, 2]);
    expect(getRoundRobinPlayers(four, 3).map((o) => o.playerIndex)).toEqual([0, 1, 2, 3]);
  });

  it('includes every player exactly once, with the dealer always last', () => {
    for (const count of [4, 5, 6, 7]) {
      const players = createDefaultPlayers(count);
      for (let dealer = 0; dealer < count; dealer++) {
        const order = getRoundRobinPlayers(players, dealer);
        expect(new Set(order.map((o) => o.playerIndex)).size).toBe(count);
        expect(order[count - 1].playerIndex).toBe(dealer);
        expect(order.filter((o) => o.isDealer)).toHaveLength(1);
      }
    }
  });

  it('points at the right next bidder and stops when bidding is over', () => {
    // dealer = seat 0, so the order is 1, 2, 3, 0
    const round = makeRound(13, four, [[null, null], [3, null], [null, null], [null, null]]);
    expect(getNextBidderIndex(round, four, 0)).toBe(2); // seat 1 has bid; seat 2 is next
    const allIn = makeRound(13, four, [[1, null], [3, null], [3, null], [3, null]]);
    expect(getNextBidderIndex(allIn, four, 0)).toBeNull();
    const started = makeRound(13, four, [[null, null], [null, null], [null, null], [null, null]], { started: true });
    expect(getNextBidderIndex(started, four, 0)).toBeNull();
  });
});

describe('the forbidden total (bids may not add up to the round)', () => {
  it('flags a total equal to the round once everyone has bid, and blocks Play', () => {
    const round = makeRound(13, four, [[4, null], [4, null], [4, null], [1, null]]); // 13
    const s = getRoundSummary(round, four);
    expect(s.estimateSum).toBe(13);
    expect(s.hasForbiddenEstimateTotal).toBe(true);
    expect(s.isPartialForbiddenMatch).toBe(false);
    expect(s.canStartPlay).toBe(false);
  });

  it('allows any other total and lets the round start', () => {
    for (const dealerBid of [0, 2, 5]) {
      const round = makeRound(13, four, [[4, null], [4, null], [4, null], [dealerBid, null]]);
      const s = getRoundSummary(round, four);
      expect(s.hasForbiddenEstimateTotal).toBe(false);
      expect(s.canStartPlay).toBe(true);
    }
  });

  it('warns early when the bids so far already equal the round', () => {
    const round = makeRound(13, four, [[13, null], [null, null], [null, null], [null, null]]);
    const s = getRoundSummary(round, four);
    expect(s.isPartialForbiddenMatch).toBe(true);
    expect(s.hasForbiddenEstimateTotal).toBe(false);
    expect(s.canStartPlay).toBe(false); // not everyone has bid yet
  });

  it('names the one bid the last player may not make', () => {
    const round = makeRound(13, four, [[null, null], [4, null], [4, null], [4, null]]);
    expect(getRoundSummary(round, four).forbiddenNextBid).toBe(1);
  });

  it('has no forbidden bid when the others already bid more than the round or too few have bid', () => {
    const over = makeRound(5, four, [[null, null], [4, null], [4, null], [4, null]]); // 12 > 5
    expect(getRoundSummary(over, four).forbiddenNextBid).toBeNull();
    const early = makeRound(13, four, [[null, null], [4, null], [null, null], [null, null]]);
    expect(getRoundSummary(early, four).forbiddenNextBid).toBeNull();
  });

  it('treats the blind Game of 0 as a round of 1', () => {
    const forbidden = makeRound(0, four, [[1, null], [0, null], [0, null], [0, null]]);
    expect(getRoundSummary(forbidden, four).hasForbiddenEstimateTotal).toBe(true);
    const fine = makeRound(0, four, [[0, null], [0, null], [0, null], [0, null]]);
    expect(getRoundSummary(fine, four).hasForbiddenEstimateTotal).toBe(false);
  });

  it('blocks the same number for whoever bids last, and nothing while someone is still to bid', () => {
    const round = makeRound(13, four, [[null, null], [4, null], [4, null], [4, null]]);
    expect(getBlockedBid(round, four, four[0].id)).toBe(1); // dealer
    // an earlier player editing their own bid is limited by what the OTHERS bid
    expect(getBlockedBid(round, four, four[1].id)).toBeNull(); // the dealer has not bid yet
    const allIn = makeRound(13, four, [[1, null], [4, null], [4, null], [3, null]]); // 12
    expect(getBlockedBid(allIn, four, four[1].id)).toBe(13 - (1 + 4 + 3));
    expect(getBlockedBid(allIn, four, four[0].id)).toBe(13 - (4 + 4 + 3));
  });

  it('has no blocked bid when the others already used more than the round', () => {
    const round = makeRound(5, four, [[null, null], [4, null], [4, null], [4, null]]);
    expect(getBlockedBid(round, four, four[0].id)).toBeNull();
  });

  it('only lets the dealer bid once everyone else has', () => {
    const waiting = makeRound(13, four, [[null, null], [4, null], [null, null], [4, null]]);
    expect(canDealerBid(waiting, four, 0)).toBe(false);
    const ready = makeRound(13, four, [[null, null], [4, null], [2, null], [4, null]]);
    expect(canDealerBid(ready, four, 0)).toBe(true);
  });

  it('explains why Play is not available yet', () => {
    const none = makeRound(13, four, []);
    expect(getBidHint(getRoundSummary(none, four), 4)).toBe('4 to go');
    const oneLeft = makeRound(13, four, [[null, null], [4, null], [4, null], [4, null]]);
    expect(getBidHint(getRoundSummary(oneLeft, four), 4)).toBe("Last bid can't be 1");
    const forbidden = makeRound(13, four, [[4, null], [4, null], [4, null], [1, null]]);
    expect(getBidHint(getRoundSummary(forbidden, four), 4)).toBe("Total can't be 13");
    const fine = makeRound(13, four, [[4, null], [4, null], [4, null], [0, null]]);
    expect(getBidHint(getRoundSummary(fine, four), 4)).toBeNull();
  });
});

describe('the Actual limits', () => {
  const started = (values: [number | null, number | null][]) =>
    makeRound(10, four, values, { started: true });

  it('lets a player take at most what the others have not already taken', () => {
    const round = started([[3, 5], [3, null], [3, null], [3, null]]);
    const s = getRoundSummary(round, four);
    expect(getActualMax(s, null)).toBe(5); // 10 - 5
    expect(getActualMax(s, 5)).toBe(10); // the 5 is their own: it is theirs to change
  });

  it('shrinks to zero once the total is used up and never goes negative', () => {
    const used = getRoundSummary(started([[3, 6], [3, 4], [3, null], [3, null]]), four);
    expect(getActualMax(used, null)).toBe(0);
    const over = getRoundSummary(started([[3, 9], [3, 9], [3, null], [3, null]]), four);
    expect(getActualMax(over, null)).toBe(0);
  });

  it('uses the whole round as the limit for the first player', () => {
    const s = getRoundSummary(started([[3, null], [3, null], [3, null], [3, null]]), four);
    expect(getActualMax(s, null)).toBe(10);
  });

  it('only lets the round finish when every actual is in and they add up to the round', () => {
    const exact = getRoundSummary(started([[3, 4], [3, 3], [3, 2], [3, 1]]), four);
    expect(exact.actualSum).toBe(10);
    expect(exact.canFinishRound).toBe(true);
    expect(exact.actualsMismatch).toBe(false);

    const short = getRoundSummary(started([[3, 4], [3, 3], [3, 2], [3, 0]]), four);
    expect(short.canFinishRound).toBe(false);
    expect(short.actualsMismatch).toBe(true);

    const missing = getRoundSummary(started([[3, 4], [3, 3], [3, 2], [3, null]]), four);
    expect(missing.canFinishRound).toBe(false);
    expect(missing.actualsMismatch).toBe(false); // not everyone has entered yet
  });

  it('cannot finish a round that has not been started', () => {
    const s = getRoundSummary(makeRound(10, four, [[3, 4], [3, 3], [3, 2], [3, 1]]), four);
    expect(s.canFinishRound).toBe(false);
  });

  it('is only complete once it was finished and everything adds up', () => {
    const done = getRoundSummary(makeRound(10, four, [[3, 4], [3, 3], [3, 2], [3, 1]], { started: true, completed: true }), four);
    expect(done.isRoundComplete).toBe(true);
    expect(done.isPlaying).toBe(false);
    const notFinished = getRoundSummary(started([[3, 4], [3, 3], [3, 2], [3, 1]]), four);
    expect(notFinished.isRoundComplete).toBe(false);
    expect(notFinished.isPlaying).toBe(true);
  });

  it('reports the running total and why Next Round is not available', () => {
    const none = getActualsHint(getRoundSummary(started([[3, null], [3, null], [3, null], [3, null]]), four), 4);
    expect(none).toMatchObject({ total: 0, target: 10, state: 'under', reason: '4 to go' });

    const one = getActualsHint(getRoundSummary(started([[3, 6], [3, null], [3, null], [3, null]]), four), 4);
    expect(one).toMatchObject({ total: 6, state: 'under', reason: '3 to go' });

    const last = getActualsHint(getRoundSummary(started([[3, 6], [3, 2], [3, 1], [3, null]]), four), 4);
    expect(last.reason).toBe('1 to go');

    const short = getActualsHint(getRoundSummary(started([[3, 6], [3, 2], [3, 1], [3, 0]]), four), 4);
    expect(short).toMatchObject({ total: 9, state: 'under', reason: '1 short of 10' });

    const over = getActualsHint(getRoundSummary(started([[3, 6], [3, 4], [3, 1], [3, 0]]), four), 4);
    expect(over).toMatchObject({ total: 11, state: 'over', reason: '1 over 10' });

    const ok = getActualsHint(getRoundSummary(started([[3, 6], [3, 2], [3, 1], [3, 1]]), four), 4);
    expect(ok).toMatchObject({ total: 10, state: 'exact', reason: null });
  });
});

describe('round order and locking', () => {
  it('only lets the first unfinished round be played, in order', () => {
    const rounds = createEmptyRounds(four, DEFAULT_CONFIG);
    const summaries = rounds.map((r) => getRoundSummary(r, four));
    const inProgress = getInProgressRoundIndex(rounds, summaries);
    expect(inProgress).toBe(-1); // nothing started
    expect(isRoundDisabled(0, inProgress, 0, false)).toBe(false);
    expect(isRoundDisabled(1, inProgress, 0, false)).toBe(true);
  });

  it('locks every other round while one is in progress', () => {
    const rounds = createEmptyRounds(four, DEFAULT_CONFIG);
    rounds[0] = makeRound(13, four, [[3, null], [null, null], [null, null], [null, null]]);
    const summaries = rounds.map((r) => getRoundSummary(r, four));
    const inProgress = getInProgressRoundIndex(rounds, summaries);
    expect(inProgress).toBe(0);
    expect(isRoundDisabled(0, inProgress, 0, false)).toBe(false);
    expect(isRoundDisabled(1, inProgress, 0, false)).toBe(true);
  });

  it('unlocks everything once the game is finished', () => {
    expect(isRoundDisabled(5, -1, 13, true)).toBe(false);
  });
});

describe('totals, bonuses and the podium', () => {
  const rounds: RoundData[] = [
    makeRound(3, four, [[1, 1], [1, 2], [1, 0], [0, 0]], { started: true, completed: true }), // 11, 2, 0, 10
    makeRound(3, four, [[2, 2], [0, 1], [1, 0], [0, 0]], { started: true, completed: true }), // 12, 1, 0, 10
    makeRound(2, four, [[1, 1], [1, 1], [0, 0], [0, 0]]), // not finished: must not count
  ];

  it('adds up the points of finished rounds and counts the exact hits', () => {
    const stats = getPlayerStats(rounds, four, true);
    expect(stats[four[0].id]).toMatchObject({ total: 23, hits: 2 });
    expect(stats[four[1].id]).toMatchObject({ total: 3, hits: 0 });
    expect(stats[four[2].id]).toMatchObject({ total: 0, hits: 0 });
    expect(stats[four[3].id]).toMatchObject({ total: 20, hits: 2 });
  });

  it('can include rounds that are still in progress when asked to', () => {
    const live = getPlayerStats(rounds, four, false);
    expect(live[four[0].id].total).toBe(23 + 11); // the unfinished round counts too
    expect(live[four[0].id].hits).toBe(3);
  });

  it('gives gold, silver and bronze to the top three and nothing to 4th', () => {
    const totals = [60, 50, 40, 20];
    expect(getMedalTier(60, totals)).toBe('gold');
    expect(getMedalTier(50, totals)).toBe('silver');
    expect(getMedalTier(40, totals)).toBe('bronze');
    expect(getMedalTier(20, totals)).toBeNull();
  });

  it('shares a place between tied players and skips the places they took', () => {
    // two winners: both gold, the next player is 3rd (bronze), the last is 4th (nothing)
    const winners = [60, 60, 40, 30];
    expect(getMedalTier(60, winners)).toBe('gold');
    expect(getMedalTier(40, winners)).toBe('bronze');
    expect(getMedalTier(30, winners)).toBeNull();
    // two tied for 2nd: both silver, the one below them is 4th (nothing)
    const secondTie = [60, 50, 50, 20];
    expect(getMedalTier(50, secondTie)).toBe('silver');
    expect(getMedalTier(20, secondTie)).toBeNull();
  });
});

describe('player color choice',()=>{
  it('offers 12 colors and hides the ones other players hold',()=>{
    expect(PLAYER_COLORS).toHaveLength(12);
    const players=createDefaultPlayers(4);
    const free=availableColorsFor(players,players[0].id);
    expect(free).toHaveLength(9);
    expect(free).toContain(players[0].color);
    for(const other of players.slice(1)) expect(free).not.toContain(other.color);
  });
});
