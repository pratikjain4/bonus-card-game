import { describe, expect, it } from 'vitest';
import {
  BOT_LEVELS, blockedBid, botBid, botCard, botWildcard, chooseWildcard, wildcardChooser, dealHand, isTrickComplete, legalBids, legalCards, placeBid, playCard,
  resolveTrick, roundCardCounts, trickWinner, tricksInRound, type HandState,
} from './engine';
import { createDeck, sameCard } from './cards';

function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

/** After the last estimate the highest estimate names the wildcard. */
function pickWildcard(s: HandState, level: 'basic' | 'intermediate' | 'expert' = 'intermediate'): HandState {
  return s.phase === 'wildcard' ? chooseWildcard(s, s.turn, botWildcard(s, s.turn, level)) : s;
}

function playWholeHand(state: HandState): HandState {
  const n = state.hands.length;
  let s = state;
  while (s.phase === 'bidding') s = placeBid(s, s.turn, botBid(s, s.turn));
  s = pickWildcard(s);
  while (s.phase === 'playing') {
    while (!isTrickComplete(s)) s = playCard(s, s.turn, botCard(s, s.turn));
    s = resolveTrick(s);
  }
  expect(s.hands.every((h) => h.length === 0)).toBe(true);
  expect(n).toBe(s.hands.length);
  return s;
}

describe('deal', () => {
  it('deals distinct cards: cards per player (1 in the blind round)', () => {
    for (const n of [4, 5, 6, 7]) {
      const counts = roundCardCounts(n);
      expect(counts[counts.length - 1]).toBe(0);
      for (const cards of counts) {
        const s = dealHand(n, 0, cards, 0, seeded(n * 31 + cards));
        const all = s.hands.flat();
        expect(all).toHaveLength(n * tricksInRound(cards));
        expect(new Set(all.map((c) => `${c.rank}${c.suit}`)).size).toBe(all.length);
      }
    }
  });
  it('has no wildcard suit until the bidding is over', () => {
    for (const cards of roundCardCounts(4)) expect(dealHand(4, 3, cards, 0, seeded(cards)).trump).toBeNull();
  });
});

describe('bidding', () => {
  it('starts left of the dealer and the dealer bids last', () => {
    let s = dealHand(4, 0, 5, 2, seeded(1));
    expect(s.turn).toBe(3);
    const order: number[] = [];
    while (s.phase === 'bidding') {
      order.push(s.turn);
      s = placeBid(s, s.turn, 1);
    }
    expect(order).toEqual([3, 0, 1, 2]);
  });
  it('blocks the dealer from making the bids add up to the cards', () => {
    let s = dealHand(4, 0, 5, 3, seeded(2));
    s = placeBid(s, 0, 2);
    s = placeBid(s, 1, 1);
    s = placeBid(s, 2, 1);
    expect(blockedBid(s, 3)).toBe(1);
    expect(legalBids(s, 3)).not.toContain(1);
    expect(() => placeBid(s, 3, 1)).toThrow();
    expect(placeBid(s, 3, 2).phase).toBe('wildcard');
  });
  it('does not block when the remaining bid would be negative', () => {
    let s = dealHand(4, 0, 2, 3, seeded(3));
    s = placeBid(s, 0, 2);
    s = placeBid(s, 1, 2);
    s = placeBid(s, 2, 2);
    expect(blockedBid(s, 3)).toBeNull();
  });
  it('the blind round (1 trick) bids 0 or 1 and the dealer cannot make the total 1', () => {
    let s = dealHand(4, 13, 0, 0, seeded(4));
    s = placeBid(s, 1, 1);
    s = placeBid(s, 2, 0);
    s = placeBid(s, 3, 0);
    expect(legalBids(s, 0)).toEqual([1]);
  });
});

describe('playing', () => {
  it('must follow suit when able', () => {
    const base = dealHand(4, 0, 3, 0, seeded(5));
    const s: HandState = {
      ...base,
      phase: 'playing',
      turn: 2,
      trick: [{ player: 1, card: { suit: 'H', rank: 9 } }],
      hands: [[], [], [{ suit: 'H', rank: 3 }, { suit: 'S', rank: 14 }], []],
    };
    expect(legalCards(s, 2)).toEqual([{ suit: 'H', rank: 3 }]);
  });
  it('any card is legal when void in the led suit', () => {
    const base = dealHand(4, 0, 3, 0, seeded(5));
    const s: HandState = {
      ...base, phase: 'playing', turn: 2,
      trick: [{ player: 1, card: { suit: 'H', rank: 9 } }],
      hands: [[], [], [{ suit: 'C', rank: 3 }, { suit: 'S', rank: 14 }], []],
    };
    expect(legalCards(s, 2)).toHaveLength(2);
  });
  it('highest trump wins, otherwise the highest card of the led suit', () => {
    const t = (...c: [number, 'S' | 'H' | 'D' | 'C', number][]) =>
      c.map(([player, suit, rank]) => ({ player, card: { suit, rank } }));
    expect(trickWinner(t([0, 'H', 5], [1, 'H', 12], [2, 'D', 14], [3, 'H', 9]), 'S')).toBe(1);
    expect(trickWinner(t([0, 'H', 5], [1, 'S', 2], [2, 'S', 7], [3, 'H', 14]), 'S')).toBe(2);
    expect(trickWinner(t([0, 'H', 5], [1, 'S', 2], [2, 'S', 7], [3, 'H', 14]), null)).toBe(3);
  });
  it('rejects playing out of turn or an illegal card', () => {
    let s = dealHand(4, 0, 3, 0, seeded(6));
    while (s.phase === 'bidding') s = placeBid(s, s.turn, legalBids(s, s.turn)[0]);
    s = pickWildcard(s);
    const other = (s.turn + 1) % 4;
    expect(() => playCard(s, other, s.hands[other][0])).toThrow();
  });
});

describe('whole games with bots', () => {
  it('every hand finishes with all tricks awarded exactly once', () => {
    for (const n of [4, 5, 6, 7]) {
      roundCardCounts(n).forEach((cards, r) => {
        for (let k = 0; k < 4; k++) {
          const s = playWholeHand(dealHand(n, r, cards, (r + k) % n, seeded(n * 1000 + r * 10 + k)));
          expect(s.tricksWon.reduce((a, b) => a + b, 0)).toBe(tricksInRound(cards));
          expect(s.tricks).toHaveLength(tricksInRound(cards));
          const total = s.bids.reduce((a: number, b) => a + (b ?? 0), 0);
          expect(total).not.toBe(tricksInRound(cards));
          // all 52 cards at most once across tricks
          const seen = s.tricks.flatMap((t) => t.plays.map((p) => p.card));
          expect(seen.every((c, i) => seen.findIndex((d) => sameCard(c, d)) === i)).toBe(true);
        }
      });
    }
  });
  it('bots land on their bid a fair share of the time', () => {
    let hit = 0, total = 0;
    for (let k = 0; k < 120; k++) {
      const s = playWholeHand(dealHand(4, k, 6, k % 4, seeded(900 + k)));
      s.bids.forEach((b, i) => { total++; if (b === s.tricksWon[i]) hit++; });
    }
    expect(hit / total).toBeGreaterThan(0.3);
  });
  it('uses a full 52-card deck', () => {
    expect(createDeck()).toHaveLength(52);
  });
});

describe('bot skill levels', () => {
  for (const level of BOT_LEVELS) {
    it(`${level} bots only make legal estimates and cards through a whole game`, () => {
      const n = 5;
      roundCardCounts(n).forEach((c, r) => {
        let s = dealHand(n, r, c, r % n);
        while (s.phase === 'bidding') {
          const b = botBid(s, s.turn, level);
          expect(legalBids(s, s.turn)).toContain(b);
          s = placeBid(s, s.turn, b);
        }
        expect(s.phase).toBe('wildcard');
        const suit = botWildcard(s, s.turn, level);
        s = chooseWildcard(s, s.turn, suit);
        expect(s.trump).toBe(suit);
        while (s.phase === 'playing') {
          if (isTrickComplete(s)) { s = resolveTrick(s); continue; }
          const card = botCard(s, s.turn, level);
          expect(legalCards(s, s.turn).some((l) => l.suit === card.suit && l.rank === card.rank)).toBe(true);
          s = playCard(s, s.turn, card);
        }
        expect(s.tricksWon.reduce((a, b) => a + b, 0)).toBe(tricksInRound(c));
      });
    });
  }
});

describe('wildcard', () => {
  const bidAll = (s: HandState, bids: number[]) => {
    for (const b of bids) s = placeBid(s, s.turn, b);
    return s;
  };
  it('the highest estimate picks the suit; on a tie the one who estimated first', () => {
    // dealer 3: estimating order is 0, 1, 2, 3
    let s = bidAll(dealHand(4, 0, 6, 3, seeded(3)), [2, 3, 3, 1]);
    expect(s.phase).toBe('wildcard');
    expect(s.turn).toBe(1);
    expect(wildcardChooser(s)).toBe(1);
    s = bidAll(dealHand(4, 0, 6, 1, seeded(3)), [2, 3, 3, 1]); // dealer 1: order is 2, 3, 0, 1 -> player 3 was first with a 3
    expect(s.turn).toBe(3);
  });
  it('even when everyone estimates 0, the first to estimate picks', () => {
    const s = bidAll(dealHand(4, 0, 5, 2, seeded(4)), [0, 0, 0, 0]);
    expect(s.phase).toBe('wildcard');
    expect(s.turn).toBe(3);
  });
  it('works in the blind round too', () => {
    const s = bidAll(dealHand(4, 0, 0, 0, seeded(5)), [0, 1, 1, 0]);
    expect(s.phase).toBe('wildcard');
    expect(s.turn).toBe(2);
  });
  it('only the chooser can name it, then the chooser leads', () => {
    const s = bidAll(dealHand(4, 0, 5, 3, seeded(6)), [1, 2, 1, 2]);
    expect(() => chooseWildcard(s, 0, 'H')).toThrow();
    const t = chooseWildcard(s, s.turn, 'H');
    expect(t.trump).toBe('H');
    expect(t.phase).toBe('playing');
    expect(t.turn).toBe(s.turn); // the chooser leads, not the player left of the dealer
  });
  it('a wildcard beats the led suit and the higher wildcard wins', () => {
    const t = (...c: [number, 'S' | 'H' | 'D' | 'C', number][]) =>
      c.map(([player, suit, rank]) => ({ player, card: { suit, rank } }));
    expect(trickWinner(t([0, 'S', 14], [1, 'D', 13], [2, 'H', 2], [3, 'S', 9]), 'H')).toBe(2);
    expect(trickWinner(t([0, 'S', 14], [1, 'H', 5], [2, 'H', 9], [3, 'S', 9]), 'H')).toBe(2);
    expect(trickWinner(t([0, 'H', 4], [1, 'H', 12], [2, 'S', 14], [3, 'H', 9]), 'H')).toBe(1); // led suit is the wildcard suit
  });
  it('you must follow suit; only without the led suit may you pass or use the wildcard', () => {
    let s = dealHand(4, 0, 3, 0, seeded(8));
    s = chooseWildcard(bidAll(s, [1, 1, 1, 1]), 1, 'H');
    s = { ...s, hands: s.hands.map((h, i) => (i === 1 ? [{ suit: 'D' as const, rank: 3 }, { suit: 'H' as const, rank: 5 }, { suit: 'C' as const, rank: 7 }] : h)) };
    s = { ...s, turn: 1, trick: [{ player: 0, card: { suit: 'S' as const, rank: 9 } }] };
    expect(legalCards(s, 1)).toHaveLength(3); // void in spades: anything goes
    s = { ...s, hands: s.hands.map((h, i) => (i === 1 ? [...h, { suit: 'S' as const, rank: 2 }] : h)) };
    expect(legalCards(s, 1)).toEqual([{ suit: 'S', rank: 2 }]); // holding a spade: must follow, even with wildcards in hand
  });
});

describe('rules hold for every player count (4–7)', () => {
  const COUNTS = [4, 5, 6, 7];

  it('rounds go from floor(52/n) cards down to 1, then a blind round', () => {
    for (const n of COUNTS) {
      const c = roundCardCounts(n);
      const top = Math.floor(52 / n);
      expect(tricksInRound(c[0])).toBe(top);
      expect(c.slice(0, -1).map(tricksInRound)).toEqual(Array.from({ length: top }, (_, i) => top - i));
      expect(c[c.length - 1]).toBe(0);
      expect(tricksInRound(0)).toBe(1);
    }
  });

  it('estimating starts left of the dealer, the dealer is last, and only the dealer is restricted', () => {
    for (const n of COUNTS) for (const cards of roundCardCounts(n)) for (let dealer = 0; dealer < n; dealer++) {
      let s = dealHand(n, 0, cards, dealer, seeded(n * 100 + cards + dealer));
      const order: number[] = [];
      while (s.phase === 'bidding') {
        order.push(s.turn);
        if (order.length < n) expect(blockedBid(s, s.turn)).toBeNull();
        s = placeBid(s, s.turn, legalBids(s, s.turn)[0]);
      }
      expect(order).toEqual(Array.from({ length: n }, (_, k) => (dealer + 1 + k) % n));
      expect(order[n - 1]).toBe(dealer);
      expect(s.bids.reduce((a: number, b) => a + (b ?? 0), 0)).not.toBe(tricksInRound(cards));
    }
  });

  it('the highest estimate (first to estimate on a tie) names the wildcard and leads the first trick', () => {
    for (const n of COUNTS) for (const cards of roundCardCounts(n)) for (let dealer = 0; dealer < n; dealer++) {
      let s = dealHand(n, 0, cards, dealer, seeded(n * 7 + cards + dealer));
      while (s.phase === 'bidding') s = placeBid(s, s.turn, botBid(s, s.turn));
      expect(s.phase).toBe('wildcard');
      const order = Array.from({ length: n }, (_, k) => (dealer + 1 + k) % n);
      const max = Math.max(...(s.bids as number[]));
      const expected = order.find((p) => s.bids[p] === max)!;
      expect(s.turn).toBe(expected);
      const t = chooseWildcard(s, s.turn, 'D');
      expect(t.phase).toBe('playing');
      expect(t.trump).toBe('D');
      expect(t.turn).toBe(expected);
      expect(t.leader).toBe(expected);
    }
  });

  it('follow suit; void players may pass any card or play a wildcard; highest wildcard wins; winner leads next', () => {
    for (const n of COUNTS) {
      const cards = Math.floor(52 / n);
      for (let k = 0; k < 6; k++) {
        let s = dealHand(n, 0, cards, k % n, seeded(n * 55 + k));
        while (s.phase === 'bidding') s = placeBid(s, s.turn, botBid(s, s.turn));
        s = chooseWildcard(s, s.turn, SUITS_FOR_TEST[k % 4]);
        while (s.phase === 'playing') {
          while (!isTrickComplete(s)) {
            const led = s.trick[0]?.card.suit;
            const legal = legalCards(s, s.turn);
            const hand = s.hands[s.turn];
            if (led && hand.some((c) => c.suit === led)) expect(legal.every((c) => c.suit === led)).toBe(true);
            else expect(legal).toHaveLength(hand.length);
            s = playCard(s, s.turn, botCard(s, s.turn));
          }
          const expectedWinner = trickWinner(s.trick, s.trump);
          const plays = s.trick;
          const led = plays[0].card.suit;
          const wild = plays.filter((p) => p.card.suit === s.trump);
          const pool = wild.length && s.trump !== led ? wild : plays.filter((p) => p.card.suit === led);
          expect(expectedWinner).toBe(pool.reduce((b, p) => (p.card.rank > b.card.rank ? p : b)).player);
          s = resolveTrick(s);
          if (s.phase === 'playing') expect(s.leader).toBe(expectedWinner);
        }
        expect(s.tricksWon.reduce((a, b) => a + b, 0)).toBe(tricksInRound(cards));
      }
    }
  });
});

const SUITS_FOR_TEST = ['S', 'H', 'D', 'C'] as const;
