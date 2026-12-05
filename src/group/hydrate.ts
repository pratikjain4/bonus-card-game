import type { Card } from '../play/cards';
import type { HandState } from '../play/engine';
import type { PublicHand } from './protocol';

/** Stands in for a card the viewer is not allowed to see. It is never drawn: only its presence (the count) matters. */
export const HIDDEN_CARD: Card = { suit: 'S', rank: 2 };

/**
 * Rebuilds a HandState from what the server sent, so the same table UI (and the same engine helpers such as
 * legalCards / legalBids) that the play-vs-bots game uses can show a group game.
 * Seats whose cards are not visible to this player are filled with HIDDEN_CARD placeholders of the right count.
 */
export function hydrateHand(h: PublicHand, you: number): HandState {
  const hidden = (n: number) => Array.from({ length: n }, () => HIDDEN_CARD);
  const hands: Card[][] = h.sizes.map((size, i) => {
    if (i === you) return h.blindCards ? hidden(size) : h.mine;
    const seen = h.blindCards?.[i];
    // (a spectator is not shown the blind cards either: it gets face-down placeholders, so the table can show who still holds one)
    if (h.blindCards) return seen && size > 0 ? [seen] : you < 0 ? hidden(size) : [];
    return hidden(size);
  });
  return {
    roundIndex: h.roundIndex,
    cards: h.cards,
    trump: h.trump,
    dealer: h.dealer,
    hands,
    bids: h.bids,
    tricksWon: h.tricksWon,
    phase: h.phase,
    turn: h.turn,
    leader: h.leader,
    trick: h.trick,
    tricks: h.tricks,
  };
}
