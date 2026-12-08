// The messages exchanged between the browser and the Group Play server.
// This file is imported by BOTH sides (the React app and the Cloudflare Worker), so it must stay free of
// browser and Cloudflare APIs: types and plain constants only.
import type { Card, Suit } from '../play/cards';
import type { BotLevel } from '../play/engine';

export const MIN_ROOM_PLAYERS = 4;
export const MAX_ROOM_PLAYERS = 7;
/** The longest player name, for people and bots alike (everywhere: scoreboard, Play vs Bots, Group Play). */
export const MAX_NAME_LENGTH = 8;
/** How many spectators one room accepts at the same time. */
export const MAX_SPECTATORS = 10;

/** Room codes: 5 lowercase letters, no digits (26^5 ≈ 11.9 million combinations). */
export const CODE_ALPHABET = 'abcdefghijklmnopqrstuvwxyz';
export const CODE_LENGTH = 5;
export const isRoomCode = (s: string) =>
  s.length === CODE_LENGTH && [...s].every((ch) => CODE_ALPHABET.includes(ch));
/** Tidies what a person typed or pasted into a room code (capitals are fine: links made earlier in capitals still work). */
export const normalizeRoomCode = (s: string) => s.replace(/[\s-]/g, '').toLowerCase();

/** Bots in a group game are limited to the cheap levels: the Expert bot's search is too heavy for the server. */
export const GROUP_BOT_LEVELS: BotLevel[] = ['basic', 'intermediate'];

export type RoomStage = 'lobby' | 'playing' | 'summary' | 'over';

export interface HistoryEntry {
  bids: number[];
  won: number[];
}

export interface ViewSeat {
  id: string;
  name: string;
  color: string;
  /** null for a person, otherwise the bot's skill level. */
  bot: BotLevel | null;
  /** Whether a person's browser is currently connected (bots are always "connected"). */
  connected: boolean;
  isHost: boolean;
}

/**
 * The state of a round as one player may see it. Other players' cards are never sent: only how many they hold.
 * (In the last, blind round everybody sees everybody else's single card, but not their own, as in the real game.)
 */
export interface PublicHand {
  roundIndex: number;
  cards: number;
  trump: Suit | null;
  dealer: number;
  bids: (number | null)[];
  tricksWon: number[];
  phase: 'bidding' | 'wildcard' | 'playing' | 'done';
  turn: number;
  leader: number;
  trick: { player: number; card: Card }[];
  tricks: { leader: number; plays: { player: number; card: Card }[]; winner: number }[];
  /** How many cards each seat still holds. */
  sizes: number[];
  /** Your own cards (empty in the blind round, where you cannot see your card). */
  mine: Card[];
  /** Blind round only: the card every OTHER seat holds (null for your own seat and for seats that have played). */
  blindCards: (Card | null)[] | null;
}

export interface RoomView {
  code: string;
  stage: RoomStage;
  /** Index (in `seats`) of the player receiving this view. */
  you: number;
  seats: ViewSeat[];
  /** Counts up with every new game, so the app can reset its animations. */
  gameNo: number;
  startDealer: number;
  /** True for the short game (5 cards down to the blind round). */
  short: boolean;
  history: HistoryEntry[];
  hand: PublicHand | null;
  /** When the round summary moves on by itself (ms since the epoch), or null. */
  autoNextAt: number | null;
  /** While a real player is to estimate / pick the wildcard / play: ms left before a random legal move is made for them. Otherwise null. */
  turnLeftMs: number | null;
  /** How many big-screen viewers (spectators) are connected. */
  watching: number;
}

// ---------------------------------------------------------------- client -> server

/**
 * The first message on every connection. `token` is empty for a new player, or the secret from an earlier visit to
 * take that seat back. (It travels in a message, not in the URL, so it never ends up in logs.)
 */
export interface HelloMsg {
  t: 'hello';
  name: string;
  token: string;
  /** True for a spectator: a read-only connection (no seat) that shows the game on a big screen. */
  spectator?: boolean;
  /** The colour this person would like (used if nobody has it yet; otherwise they get a free one). */
  color?: string;
}

export type ClientMsg =
  | { t: 'addBot'; level: BotLevel }
  | { t: 'kick'; id: string } // host: removes a player from the lobby, or hands a disconnected player's seat to a bot mid-game
  | { t: 'color'; color: string } // lobby: pick your own colour (not one somebody else has)
  | { t: 'length'; short: boolean } // host, in the lobby: full game or the short one
  | { t: 'start' }
  | { t: 'bid'; n: number }
  | { t: 'wild'; suit: Suit }
  | { t: 'play'; card: Card | null } // card is ignored (and may be null) in the blind round: you hold only one
  | { t: 'next' } // host: on from the round summary
  | { t: 'again' } // host: after the game, a new game with the same players
  | { t: 'toLobby' } // host: abandon the game and go back to the lobby
  | { t: 'leave' };

// ---------------------------------------------------------------- server -> client

export type ServerMsg =
  | { t: 'welcome'; token: string; seatId: string }
  | { t: 'view'; view: RoomView }
  | { t: 'error'; msg: string };

/** WebSocket close codes the server uses (4000–4999 are free for applications). */
export const CLOSE = {
  notFound: 4004,
  unavailable: 4003, // the game has already started, or the room is full
  kicked: 4001,
  left: 4002,
  closed: 4005, // the room was shut down
  hostLeft: 4006, // the host chose Leave, which deletes the room for everybody
} as const;
