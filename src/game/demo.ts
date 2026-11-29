import {
  getDealerIndexForRound,
  getRoundRobinPlayers,
  getRoundSummary,
  getRoundTargetCount,
  Player,
  RoundData,
} from './bonusRules';

const randInt = (min: number, max: number) =>
  min + Math.floor(Math.random() * (max - min + 1));

/**
 * Testing helper: advances the game by one valid step (one estimate, Play,
 * one actual, or Next Round). Returns null when the game is already finished.
 */
export function demoStep(
  rounds: RoundData[],
  players: Player[],
): RoundData[] | null {
  const idx = rounds.findIndex(
    (r) => !getRoundSummary(r, players).isRoundComplete,
  );
  if (idx === -1) return null;

  const round = rounds[idx];
  const summary = getRoundSummary(round, players);
  const target = getRoundTargetCount(round.cards);
  const dealerIdx = getDealerIndexForRound(idx, 0, players.length);
  const dealer = players[dealerIdx];
  const entryOf = (p: Player) =>
    round.entries[p.id] ?? { estimate: null, actual: null };

  const patch = (next: Partial<RoundData>): RoundData[] =>
    rounds.map((r, i) => (i === idx ? { ...r, ...next } : r));
  const setEntry = (p: Player, field: 'estimate' | 'actual', value: number) =>
    patch({
      entries: {
        ...round.entries,
        [p.id]: { ...entryOf(p), [field]: value },
      },
    });

  // 1) Estimates: round-robin starting with the player after the dealer,
  //    dealer bids last (same order as a real game).
  if (!round.started) {
    if (!summary.allEstimatesEntered) {
      const order = getRoundRobinPlayers(players, dealerIdx).map(
        (item) => item.player,
      );
      const next = order.find((p) => entryOf(p).estimate === null)!;
      let value = randInt(0, target);
      if (next === dealer) {
        const forbidden = target - summary.estimateSum;
        const options = Array.from({ length: target + 1 }, (_, n) => n).filter(
          (n) => n !== forbidden,
        );
        value = options[randInt(0, options.length - 1)];
      }
      return setEntry(next, 'estimate', value);
    }
    // 2) Play
    return patch({ started: true });
  }

  // 3) Actuals (reporting real-life results, so order is random): tricks are dealt out fairly. A random pending player is
  // picked each step (so seat order gives no advantage), and takes a binomial
  // share of the remaining tricks (each trick goes to them with chance 1/n).
  if (!summary.allActualsEntered) {
    const pending = players.filter((p) => entryOf(p).actual === null);
    const next = pending[randInt(0, pending.length - 1)];
    const remaining = target - summary.actualSum;
    let value = remaining;
    if (pending.length > 1) {
      value = 0;
      for (let t = 0; t < remaining; t++) {
        if (Math.random() < 1 / pending.length) value += 1;
      }
    }
    return setEntry(next, 'actual', value);
  }

  // 4) Next Round / Finish
  return patch({ completed: true });
}
