export type Suit = 'S' | 'H' | 'D' | 'C';

export interface Card {
  suit: Suit;
  /** 2–10, 11 = J, 12 = Q, 13 = K, 14 = A */
  rank: number;
}

export const SUITS: Suit[] = ['S', 'H', 'C', 'D']; // alternating black / red for hand sorting
export const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SUIT_NAME: Record<Suit, string> = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
export const isRedSuit = (s: Suit) => s === 'H' || s === 'D';

const FACE: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const rankLabel = (rank: number) => FACE[rank] ?? String(rank);
export const cardId = (c: Card) => `${c.rank}${c.suit}`;
export const sameCard = (a: Card, b: Card) => a.suit === b.suit && a.rank === b.rank;
export const cardName = (c: Card) => `${rankLabel(c.rank)}${SUIT_SYMBOL[c.suit]}`;

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) deck.push({ suit, rank });
  return deck;
}

export function shuffle<T>(items: T[], rng: () => number = Math.random): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Suits grouped (black / red alternating), lowest to highest (2 … Ace) inside each suit. */
export function sortHand(hand: Card[]): Card[] {
  return hand
    .slice()
    .sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || a.rank - b.rank);
}
