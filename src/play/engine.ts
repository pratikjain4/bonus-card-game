import {
  buildRoundCardCounts,
  calculateRoundScore,
  getRoundTargetCount,
  getStartingCards,
} from '../game/bonusRules';
import { createDeck, shuffle, sameCard, sortHand, SUITS, type Card, type Suit } from './cards';

export interface TrickPlay {
  player: number;
  card: Card;
}

export interface CompletedTrick {
  leader: number;
  plays: TrickPlay[];
  winner: number;
}

export interface HandState {
  roundIndex: number;
  /** Cards each player holds (0 = the blind round, which deals 1 face-down card). */
  cards: number;
  trump: Suit | null;
  dealer: number;
  hands: Card[][];
  bids: (number | null)[];
  tricksWon: number[];
  phase: 'bidding' | 'playing' | 'done';
  /** Whose turn it is (bidding or playing). */
  turn: number;
  leader: number;
  trick: TrickPlay[];
  tricks: CompletedTrick[];
}

/** Trump rotates every round: ♠ ♦ ♣ ♥ …; the blind round (0 cards) has no trump. */
const TRUMP_ORDER: Suit[] = ['S', 'D', 'C', 'H'];
export function trumpForRound(roundIndex: number, cards: number): Suit | null {
  return cards === 0 ? null : TRUMP_ORDER[roundIndex % TRUMP_ORDER.length];
}

export function roundCardCounts(playerCount: number): number[] {
  return buildRoundCardCounts(getStartingCards(playerCount), true);
}

/** Number of tricks played (and total tricks that must be won) in a round. */
export const tricksInRound = (cards: number) => getRoundTargetCount(cards);

export function dealHand(
  playerCount: number,
  roundIndex: number,
  cards: number,
  dealer: number,
  rng: () => number = Math.random,
): HandState {
  const each = tricksInRound(cards);
  const deck = shuffle(createDeck(), rng);
  const hands = Array.from({ length: playerCount }, (_, p) =>
    sortHand(deck.slice(p * each, (p + 1) * each)),
  );
  const first = (dealer + 1) % playerCount;
  return {
    roundIndex,
    cards,
    trump: trumpForRound(roundIndex, cards),
    dealer,
    hands,
    bids: Array(playerCount).fill(null),
    tricksWon: Array(playerCount).fill(0),
    phase: 'bidding',
    turn: first,
    leader: first,
    trick: [],
    tricks: [],
  };
}

// ---------------------------------------------------------------- bidding

/** The one bid the player may not make (only the last bidder, the dealer, is restricted). */
export function blockedBid(state: HandState, player: number): number | null {
  const others = state.bids.filter((_, i) => i !== player);
  if (others.some((b) => b === null)) return null;
  const target = tricksInRound(state.cards);
  const needed = target - others.reduce((s: number, b) => s + (b ?? 0), 0);
  return needed >= 0 && needed <= target ? needed : null;
}

export function legalBids(state: HandState, player: number): number[] {
  const blocked = blockedBid(state, player);
  const max = tricksInRound(state.cards);
  const out: number[] = [];
  for (let b = 0; b <= max; b++) if (b !== blocked) out.push(b);
  return out;
}

export function placeBid(state: HandState, player: number, bid: number): HandState {
  if (state.phase !== 'bidding' || state.turn !== player) throw new Error('Not this player’s turn to bid');
  if (!legalBids(state, player).includes(bid)) throw new Error('Illegal bid');
  const bids = state.bids.slice();
  bids[player] = bid;
  const n = bids.length;
  if (bids.every((b) => b !== null)) {
    const first = (state.dealer + 1) % n;
    return { ...state, bids, phase: 'playing', turn: first, leader: first };
  }
  return { ...state, bids, turn: (player + 1) % n };
}

// ---------------------------------------------------------------- playing

export function legalCards(state: HandState, player: number): Card[] {
  const hand = state.hands[player];
  if (state.trick.length === 0) return hand;
  const led = state.trick[0].card.suit;
  const follow = hand.filter((c) => c.suit === led);
  return follow.length > 0 ? follow : hand;
}

/** How strongly a card wins the trick: trumps beat the led suit, everything else cannot win. */
function power(card: Card, led: Suit, trump: Suit | null): number {
  if (trump && card.suit === trump) return 100 + card.rank;
  if (card.suit === led) return card.rank;
  return 0;
}

export function trickWinner(trick: TrickPlay[], trump: Suit | null): number {
  const led = trick[0].card.suit;
  let best = trick[0];
  for (const p of trick) if (power(p.card, led, trump) > power(best.card, led, trump)) best = p;
  return best.player;
}

export function playCard(state: HandState, player: number, card: Card): HandState {
  if (state.phase !== 'playing' || state.turn !== player || state.trick.length >= state.hands.length)
    throw new Error('Not this player’s turn to play');
  if (!legalCards(state, player).some((c) => sameCard(c, card))) throw new Error('Illegal card');
  const hands = state.hands.map((h, i) => (i === player ? h.filter((c) => !sameCard(c, card)) : h));
  const trick = [...state.trick, { player, card }];
  const n = hands.length;
  return { ...state, hands, trick, turn: trick.length === n ? -1 : (player + 1) % n };
}

export const isTrickComplete = (state: HandState) => state.trick.length === state.hands.length;

/** Awards a completed trick to its winner and starts the next one (or ends the round). */
export function resolveTrick(state: HandState): HandState {
  if (!isTrickComplete(state)) throw new Error('Trick is not complete');
  const winner = trickWinner(state.trick, state.trump);
  const tricksWon = state.tricksWon.slice();
  tricksWon[winner] += 1;
  const tricks = [...state.tricks, { leader: state.leader, plays: state.trick, winner }];
  const done = tricks.length >= tricksInRound(state.cards);
  return {
    ...state,
    tricksWon,
    tricks,
    trick: [],
    leader: winner,
    turn: done ? -1 : winner,
    phase: done ? 'done' : 'playing',
  };
}

export function handPoints(bid: number | null, won: number): number | null {
  return calculateRoundScore(bid, won);
}

// ---------------------------------------------------------------- bots

/** Rough chance that a card takes a trick. */
function winChance(card: Card, trump: Suit | null): number {
  const r = card.rank;
  if (trump && card.suit === trump) {
    return r === 14 ? 0.92 : r === 13 ? 0.82 : r === 12 ? 0.68 : r === 11 ? 0.55 : r >= 9 ? 0.42 : r >= 6 ? 0.3 : 0.2;
  }
  return r === 14 ? 0.62 : r === 13 ? 0.34 : r === 12 ? 0.16 : r === 11 ? 0.07 : r === 10 ? 0.03 : 0.01;
}

// average win chance of a card in the deck: the bot scales so the table's bids average out to the tricks available
const MEAN_CHANCE = (() => {
  const deck = createDeck();
  return deck.reduce((s, c) => s + winChance(c, 'S'), 0) / deck.length;
})();

function nearestLegal(state: HandState, player: number, want: number): number {
  const legal = legalBids(state, player);
  return legal.reduce((best, b) => (Math.abs(b - want) < Math.abs(best - want) ? b : best), legal[0]);
}

export function botBid(state: HandState, player: number): number {
  const n = state.hands.length;
  if (state.cards === 0) {
    // blind round: the bot sees everyone else's card but not its own
    const seen = state.hands.flatMap((h, i) => (i === player ? [] : h));
    const unseen = createDeck().filter((c) => !seen.some((s) => sameCard(s, c)));
    const leader = (state.dealer + 1) % n;
    const ledCard = leader === player ? null : state.hands[leader][0];
    let wins = 0;
    for (const mine of unseen) {
      const led = ledCard ? ledCard.suit : mine.suit;
      if (mine.suit !== led) continue;
      const beaten = seen.some((c) => c.suit === led && c.rank > mine.rank);
      if (!beaten) wins++;
    }
    return nearestLegal(state, player, wins / unseen.length >= 0.5 ? 1 : 0);
  }
  const k = 1 / (n * MEAN_CHANCE);
  const expected = state.hands[player].reduce(
    (s, c) => s + Math.min(0.95, winChance(c, state.trump) * k),
    0,
  );
  return nearestLegal(state, player, Math.round(expected));
}

export function botCard(state: HandState, player: number): Card {
  const legal = legalCards(state, player);
  if (legal.length === 1) return legal[0];
  const bid = state.bids[player] ?? 0;
  const wantWin = bid - state.tricksWon[player] > 0;
  const byChance = (a: Card, b: Card) => winChance(a, state.trump) - winChance(b, state.trump);

  if (state.trick.length === 0) {
    const sorted = legal.slice().sort(byChance);
    return wantWin ? sorted[sorted.length - 1] : sorted[0];
  }

  const led = state.trick[0].card.suit;
  const bestPower = Math.max(...state.trick.map((p) => power(p.card, led, state.trump)));
  const winners = legal.filter((c) => power(c, led, state.trump) > bestPower);
  const losers = legal.filter((c) => power(c, led, state.trump) <= bestPower);
  const strength = (c: Card) => (state.trump && c.suit === state.trump ? 100 : 0) + c.rank;
  const asc = (a: Card, b: Card) => strength(a) - strength(b);

  if (wantWin) {
    if (winners.length) return winners.slice().sort(asc)[0]; // cheapest card that still wins
    return legal.slice().sort(asc)[0]; // cannot win: throw the lowest card
  }
  if (losers.length) return losers.slice().sort(asc)[losers.length - 1]; // highest card that still loses
  return legal.slice().sort(asc)[legal.length - 1]; // forced to win: get rid of the highest
}

export { SUITS };
