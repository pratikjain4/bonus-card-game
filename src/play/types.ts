import type { HistoryEntry } from '../group/protocol';

export type { HistoryEntry };

/** One player at the table, as the table UI needs to know them. */
export interface Seat {
  id: string;
  name: string;
  color: string;
  /** This seat is the person looking at the screen. */
  isMe: boolean;
  /** A computer player. */
  isBot: boolean;
  /** A person whose connection has dropped (group games only). */
  offline?: boolean;
}

/** What the table UI shows once a game is on. */
export type GameStage = 'playing' | 'summary' | 'over';
