import { describe, expect, it } from 'vitest';
import {
  calculateRoundScore,
  createDefaultPlayers,
  createEmptyRounds,
  DEFAULT_CONFIG,
  getActualMax,
  getBlockedBid,
  getDealerIndexForRound,
  getPlayerStats,
  getRoundRobinPlayers,
  getRoundSummary,
  getRoundTargetCount,
  type RoundData,
} from './bonusRules';
import { demoStep } from './demo';

/**
 * The demo plays whole games by itself, so it is a good way to check the rules
 * hold in every step of hundreds of random games.
 */
function playGame(playerCount: number) {
  const players = createDefaultPlayers(playerCount);
  let rounds: RoundData[] = createEmptyRounds(players, DEFAULT_CONFIG);
  const bidOrderViolations: string[] = [];
  const blockedBidsEntered: string[] = [];
  const actualOverLimit: string[] = [];
  const outOfOrder: string[] = [];
  let steps = 0;

  for (;;) {
    const before = rounds;
    const next = demoStep(rounds, players);
    if (!next) break;
    steps += 1;
    if (steps > 5000) throw new Error('game did not finish');

    const idx = next.findIndex((r, i) => r !== before[i]);
    const roundBefore = before[idx];
    const roundAfter = next[idx];

    // rounds are played strictly in order
    if (before.slice(0, idx).some((r) => !r.completed)) outOfOrder.push(`round ${idx}`);

    for (const p of players) {
      const was = roundBefore.entries[p.id];
      const now = roundAfter.entries[p.id];

      if (was.estimate === null && now.estimate !== null) {
        // bidding goes round-robin from the player after the dealer, dealer last
        const dealer = getDealerIndexForRound(idx, 0, players.length);
        const order = getRoundRobinPlayers(players, dealer).map((o) => o.player.id);
        const alreadyIn = players.filter((q) => roundBefore.entries[q.id].estimate !== null).length;
        if (order[alreadyIn] !== p.id) bidOrderViolations.push(`${p.id} in round ${idx}`);
        // the number the rules block for this player is never chosen
        const blocked = getBlockedBid(roundBefore, players, p.id);
        if (blocked !== null && now.estimate === blocked) blockedBidsEntered.push(`${p.id} in round ${idx}`);
      }

      if (was.actual === null && now.actual !== null) {
        const limit = getActualMax(getRoundSummary(roundBefore, players), null);
        if (now.actual > limit) actualOverLimit.push(`${p.id} in round ${idx}`);
      }
    }
    rounds = next;
  }
  return { players, rounds, steps, bidOrderViolations, blockedBidsEntered, actualOverLimit, outOfOrder };
}

describe('whole games played by the demo', () => {
  for (const playerCount of [4, 5, 6, 7]) {
    describe(`${playerCount} players`, () => {
      const games = Array.from({ length: 25 }, () => playGame(playerCount));

      it('always finishes with every round started and completed', () => {
        for (const g of games) {
          expect(g.rounds.every((r) => r.started && r.completed)).toBe(true);
          expect(g.rounds.map((r) => getRoundSummary(r, g.players).isRoundComplete)).not.toContain(false);
        }
      });

      it('never ends a round with actuals that do not add up to the round', () => {
        for (const g of games) {
          for (const r of g.rounds) {
            const sum = g.players.reduce((s, p) => s + (r.entries[p.id].actual ?? 0), 0);
            expect(sum).toBe(getRoundTargetCount(r.cards));
          }
        }
      });

      it('never produces bids that add up to the round (the forbidden total)', () => {
        for (const g of games) {
          for (const r of g.rounds) {
            const sum = g.players.reduce((s, p) => s + (r.entries[p.id].estimate ?? 0), 0);
            expect(sum).not.toBe(getRoundTargetCount(r.cards));
            expect(getRoundSummary(r, g.players).hasForbiddenEstimateTotal).toBe(false);
          }
        }
      });

      it('keeps every bid and actual within 0 to the size of the round', () => {
        for (const g of games) {
          for (const r of g.rounds) {
            const target = getRoundTargetCount(r.cards);
            for (const p of g.players) {
              const e = r.entries[p.id];
              expect(e.estimate).toBeGreaterThanOrEqual(0);
              expect(e.estimate).toBeLessThanOrEqual(target);
              expect(e.actual).toBeGreaterThanOrEqual(0);
              expect(e.actual).toBeLessThanOrEqual(target);
            }
          }
        }
      });

      it('bids in round-robin order with the dealer last, and never picks a blocked number', () => {
        for (const g of games) {
          expect(g.bidOrderViolations).toEqual([]);
          expect(g.blockedBidsEntered).toEqual([]);
        }
      });

      it('never enters an actual above the limit and plays the rounds in order', () => {
        for (const g of games) {
          expect(g.actualOverLimit).toEqual([]);
          expect(g.outOfOrder).toEqual([]);
        }
      });

      it('gives totals equal to the sum of the round scores', () => {
        for (const g of games) {
          const stats = getPlayerStats(g.rounds, g.players, true);
          for (const p of g.players) {
            const expected = g.rounds.reduce(
              (s, r) => s + (calculateRoundScore(r.entries[p.id].estimate, r.entries[p.id].actual) ?? 0),
              0,
            );
            expect(stats[p.id].total).toBe(expected);
            expect(stats[p.id].completedRounds).toBe(g.rounds.length);
          }
        }
      });

      it('has no more demo steps once the game is over', () => {
        const g = games[0];
        expect(demoStep(g.rounds, g.players)).toBeNull();
      });
    });
  }

  it('takes the points of a hand-checked round correctly', () => {
    const players = createDefaultPlayers(4);
    const round: RoundData = {
      cards: 5,
      started: true,
      completed: true,
      entries: {
        [players[0].id]: { estimate: 2, actual: 2 }, // exact: 12
        [players[1].id]: { estimate: 1, actual: 3 }, // miss: 3
        [players[2].id]: { estimate: 0, actual: 0 }, // exact zero: 10
        [players[3].id]: { estimate: 2, actual: 0 }, // miss: 0
      },
    };
    const stats = getPlayerStats([round], players, true);
    expect(players.map((p) => stats[p.id].total)).toEqual([12, 3, 10, 0]);
    expect(players.map((p) => stats[p.id].hits)).toEqual([1, 0, 1, 0]);
  });
});
