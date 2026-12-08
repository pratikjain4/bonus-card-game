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
  /** The wildcard suit of the round (chosen by the highest estimate after the bidding), or null until chosen. */
  trump: Suit | null;
  dealer: number;
  hands: Card[][];
  bids: (number | null)[];
  tricksWon: number[];
  phase: 'bidding' | 'wildcard' | 'playing' | 'done';
  /** Whose turn it is (bidding or playing). */
  turn: number;
  leader: number;
  trick: TrickPlay[];
  tricks: CompletedTrick[];
}

/** The card count of every round: the full game, or the short game (5, 4, 3, 2, 1 cards, then the blind round). */
/** Cards in the first round of the short game. */
export const SHORT_GAME_CARDS = 5;

export function roundCardCounts(playerCount: number, short: boolean | 'blind' = false): number[] {
  if (short === 'blind') return [0]; // TEMPORARY: the blind round only, for testing
  return buildRoundCardCounts(short ? SHORT_GAME_CARDS : getStartingCards(playerCount), true);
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
    trump: null, // the wildcard suit, chosen after the bidding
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
    // the highest estimate (the earliest to estimate, on a tie) now picks the wildcard suit
    return { ...state, bids, phase: 'wildcard', turn: wildcardChooser({ ...state, bids }) };
  }
  return { ...state, bids, turn: (player + 1) % n };
}

/** Who picks the wildcard: the highest estimate; on a tie, the one who estimated first. */
export function wildcardChooser(state: HandState): number {
  const n = state.hands.length;
  let best = (state.dealer + 1) % n;
  for (let k = 1; k < n; k++) {
    const p = (state.dealer + 1 + k) % n;
    if ((state.bids[p] ?? 0) > (state.bids[best] ?? 0)) best = p;
  }
  return best;
}

/** The chooser names the wildcard suit and play begins. */
export function chooseWildcard(state: HandState, player: number, suit: Suit): HandState {
  if (state.phase !== 'wildcard' || state.turn !== player) throw new Error('Not this player’s turn to choose the wildcard');
  const first = player; // whoever estimated highest and named the wildcard leads the first trick
  return { ...state, trump: suit, phase: 'playing', turn: first, leader: first };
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
  return deck.reduce((s, c) => s + winChance(c, null), 0) / deck.length;
})();

function nearestLegal(state: HandState, player: number, want: number): number {
  const legal = legalBids(state, player);
  return legal.reduce((best, b) => (Math.abs(b - want) < Math.abs(best - want) ? b : best), legal[0]);
}

export type BotLevel = 'basic' | 'intermediate' | 'expert';
export const BOT_LEVELS: BotLevel[] = ['basic', 'intermediate', 'expert'];

const pick = <T,>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];

/** Rough expected tricks for a hand, from card strengths only. */
function roughExpected(state: HandState, player: number): number {
  const n = state.hands.length;
  const k = 1 / (n * MEAN_CHANCE);
  return state.hands[player].reduce((sum, c) => sum + Math.min(0.95, winChance(c, state.trump) * k), 0);
}

/** The "play it sensibly" heuristic: win cheaply when more tricks are wanted, otherwise duck. */
function heuristicCard(state: HandState, player: number, wantWin: boolean): Card {
  const legal = legalCards(state, player);
  if (legal.length === 1) return legal[0];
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

const needsMore = (state: HandState, player: number) => (state.bids[player] ?? 0) - state.tricksWon[player] > 0;

// ---- basic: simple rules of thumb, sloppy, and sometimes just random
function basicBid(state: HandState, player: number): number {
  // a beginner: guesses, barely looks at the hand
  if (state.cards === 0) return nearestLegal(state, player, Math.random() < 0.5 ? 0 : 1);
  const total = tricksInRound(state.cards);
  if (Math.random() < 0.45) return nearestLegal(state, player, Math.floor(Math.random() * (Math.min(total, Math.ceil(total / 2) + 1) + 1)));
  const noisy = roughExpected(state, player) + (Math.random() * 2 - 1) * 3;
  return nearestLegal(state, player, Math.max(0, Math.round(noisy)));
}

function basicCard(state: HandState, player: number): Card {
  const legal = legalCards(state, player);
  if (legal.length === 1) return legal[0];
  if (Math.random() < 0.8) return pick(legal); // mostly just plays something
  const sorted = legal.slice().sort((a, b) => a.rank - b.rank);
  return needsMore(state, player) ? sorted[sorted.length - 1] : sorted[0];
}

// ---- intermediate: sensible estimate and "cheapest winner / highest loser" play
function intermediateBid(state: HandState, player: number): number {
  // blind round: nobody sees any card, so there is nothing to go on; a 0 pays far more than a 1 is worth, so mostly 0 (now and then a 1, so the wildcard changes hands)
  if (state.cards === 0) return nearestLegal(state, player, Math.random() < 0.15 ? 1 : 0);
  // The highest estimate names the wildcard. If this hand could take that role, count on naming its own best suit.
  const plain = roughExpected(state, player);
  const highest = Math.max(0, ...state.bids.map((b) => b ?? 0));
  const withWild = Math.max(...SUITS.map((su) => roughExpected({ ...state, trump: su }, player)));
  const want = Math.round(withWild) > highest ? plain + 0.3 * (withWild - plain) : plain;
  return nearestLegal(state, player, Math.round(want));
}

const intermediateCard = (state: HandState, player: number) => heuristicCard(state, player, needsMore(state, player));

// ---- expert: counts the cards, samples what the others may hold and plays out the rest of the round

/** Which suits each player is known to be out of (they once failed to follow). */
function knownVoids(state: HandState): Set<Suit>[] {
  const voids = state.hands.map(() => new Set<Suit>());
  const scan = (plays: TrickPlay[]) => {
    if (!plays.length) return;
    const led = plays[0].card.suit;
    for (const p of plays) if (p.card.suit !== led) voids[p.player].add(led);
  };
  state.tricks.forEach((t) => scan(t.plays));
  scan(state.trick);
  return voids;
}

/** A random, plausible deal of the cards the bot cannot see to the other players. */
function sampleHands(state: HandState, player: number, voids: Set<Suit>[], unseen: Card[]): Card[][] {
  const pool = shuffle(unseen);
  const hands = state.hands.map((h) => h);
  const others = state.hands.map((_, i) => i).filter((i) => i !== player);
  others.sort((a, b) => voids[b].size - voids[a].size); // most constrained first
  for (const i of others) {
    const need = state.hands[i].length;
    const mine: Card[] = [];
    for (let k = 0; k < pool.length && mine.length < need; k++) {
      if (!voids[i].has(pool[k].suit)) {
        mine.push(pool[k]);
        pool.splice(k, 1);
        k--;
      }
    }
    while (mine.length < need && pool.length) mine.push(pool.pop()!); // could not honour the voids: relax them
    hands[i] = mine;
  }
  return hands;
}

function unseenCards(state: HandState, player: number): Card[] {
  const known = [
    ...state.hands[player],
    ...state.tricks.flatMap((t) => t.plays.map((p) => p.card)),
    ...state.trick.map((p) => p.card),
  ];
  return createDeck().filter((c) => !known.some((k) => sameCard(k, c)));
}

/** Plays the round out with the sensible heuristic for everybody; returns the final state. */
function playOut(start: HandState, wantWinAll: boolean): HandState {
  let s = start;
  for (let guard = 0; guard < 2000; guard++) {
    if (isTrickComplete(s)) {
      s = resolveTrick(s);
      if (s.phase === 'done') return s;
      continue;
    }
    s = playCard(s, s.turn, wantWinAll ? heuristicCard(s, s.turn, true) : intermediateCard(s, s.turn));
  }
  return s;
}

const SEARCH_MS = 60;

function expertBid(state: HandState, player: number): number {
  const legal = legalBids(state, player);
  const total = tricksInRound(state.cards);
  // blind round: no card is known to anybody, and a 0 is worth much more than the chance of a 1 (the estimate is made blind)
  if (state.cards === 0) return nearestLegal(state, player, 0);
  const n = state.hands.length;
  const first = (state.dealer + 1) % n;
  const unseen = unseenCards(state, player);
  const voids = state.hands.map(() => new Set<Suit>());
  const dist = new Array(total + 1).fill(0);
  // An estimate above everybody's so far wins the wildcard: then this bot names its best suit and leads, so play that out too.
  const distWild = new Array(total + 1).fill(0);
  const own = state.hands[player];
  const bestSuit = SUITS.slice().sort((a, b) => own.filter((c) => c.suit === b).reduce((x, c) => x + 1 + c.rank / 14, 0) - own.filter((c) => c.suit === a).reduce((x, c) => x + 1 + c.rank / 14, 0))[0];
  const highest = Math.max(0, ...state.bids.map((b) => b ?? 0));
  let runs = 0;
  const t0 = performance.now();
  while (runs < 24 || (runs < 160 && performance.now() - t0 < SEARCH_MS)) {
    const hands = sampleHands(state, player, voids, unseen);
    const sim: HandState = {
      ...state,
      hands,
      phase: 'playing',
      turn: first,
      leader: first,
      trick: [],
      tricks: [],
      tricksWon: state.hands.map(() => 0),
    };
    dist[playOut(sim, true).tricksWon[player]]++;
    distWild[playOut({ ...sim, trump: bestSuit, turn: player, leader: player }, true).tricksWon[player]]++;
    runs++;
  }
  let best = legal[0];
  let bestScore = -1;
  for (const b of legal) {
    let e = 0;
    const d = b > highest ? distWild : dist;
    for (let t = 0; t <= total; t++) e += (d[t] / runs) * (calculateRoundScore(b, t) ?? 0);
    if (e > bestScore) {
      bestScore = e;
      best = b;
    }
  }
  return best;
}

function expertCard(state: HandState, player: number): Card {
  const legal = legalCards(state, player);
  if (legal.length === 1) return legal[0];
  const bid = state.bids[player] ?? 0;
  const unseen = unseenCards(state, player);
  const voids = knownVoids(state);
  const mine = legal.map(() => 0); // summed score for the bot itself
  const hits = legal.map(() => 0); // how often it hits its own estimate
  const spoiled = legal.map(() => 0); // how many rivals end up missing their estimate
  let runs = 0;
  const t0 = performance.now();
  while (runs < 10 || (runs < 220 && performance.now() - t0 < SEARCH_MS)) {
    const hands = sampleHands(state, player, voids, unseen);
    legal.forEach((card, ci) => {
      const end = playOut(playCard({ ...state, hands }, player, card), false);
      mine[ci] += calculateRoundScore(bid, end.tricksWon[player]) ?? 0;
      if (end.tricksWon[player] === bid) hits[ci]++;
      end.bids.forEach((b, i) => {
        if (i !== player && b !== end.tricksWon[i]) spoiled[ci]++;
      });
    });
    runs++;
  }
  // Own estimate first. When it is out of reach (too few chances to hit it), play to wreck the rivals' estimates instead.
  const bestHit = Math.max(...hits) / runs;
  const spoilWeight = bestHit < 0.3 ? 10 : 0.5;
  const totals = mine.map((m, i) => m + spoilWeight * spoiled[i]);
  const fallback = intermediateCard(state, player);
  let bi = 0;
  for (let i = 1; i < legal.length; i++) {
    if (totals[i] > totals[bi] + 1e-9 || (Math.abs(totals[i] - totals[bi]) <= 1e-9 && sameCard(legal[i], fallback))) bi = i;
  }
  return legal[bi];
}

/** The bot names a wildcard suit. */
export function botWildcard(state: HandState, player: number, level: BotLevel = 'intermediate'): Suit {
  if (level === 'basic') return pick(SUITS);
  // blind round: nobody has seen a card, so there is nothing to base the suit on
  if (state.cards === 0) return pick(SUITS);
  const own = state.hands[player];
  const holding = (su: Suit) => own.filter((c) => c.suit === su);
  const quality = (su: Suit) => holding(su).reduce((sum, c) => sum + 1 + c.rank / 14, 0);
  const ranked = SUITS.slice().sort((a, b) => quality(b) - quality(a));
  if (level === 'intermediate') return ranked[0];
  // expert: try each suit, play the rest of the round out many times and keep the one that best suits its own estimate
  const bid = state.bids[player] ?? 0;
  const unseen = unseenCards(state, player);
  const voids = state.hands.map(() => new Set<Suit>());
  // the chooser has the highest estimate, so it needs tricks: only consider its two strongest suits (a thin suit would rarely deliver)
  const candidates = bid > 0 ? ranked.slice(0, 2) : SUITS.slice();
  const totals = new Map<Suit, number>(SUITS.map((x) => [x, 0]));
  const first = player; // the wildcard chooser leads
  let runs = 0;
  const t0 = performance.now();
  while (runs < 12 || (runs < 120 && performance.now() - t0 < SEARCH_MS)) {
    const hands = sampleHands(state, player, voids, unseen);
    for (const su of candidates) {
      const sim: HandState = { ...state, hands, trump: su, phase: 'playing', turn: first, leader: first, trick: [], tricks: [], tricksWon: state.hands.map(() => 0) };
      totals.set(su, (totals.get(su) ?? 0) + (calculateRoundScore(bid, playOut(sim, false).tricksWon[player]) ?? 0));
    }
    runs++;
  }
  return candidates.slice().sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0) || ranked.indexOf(a) - ranked.indexOf(b))[0];
}

export function botBid(state: HandState, player: number, level: BotLevel = 'intermediate'): number {
  if (level === 'basic') return basicBid(state, player);
  if (level === 'expert') return expertBid(state, player);
  return intermediateBid(state, player);
}

export function botCard(state: HandState, player: number, level: BotLevel = 'intermediate'): Card {
  if (level === 'basic') return basicCard(state, player);
  if (level === 'expert') return expertCard(state, player);
  return intermediateCard(state, player);
}

export { SUITS };
