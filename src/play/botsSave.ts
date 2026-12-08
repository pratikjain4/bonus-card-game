// Play vs Bots keeps its game in the browser's storage, so a refresh (or pull-to-refresh on a phone) carries on where it was.
import type { BotLevel, HandState } from './engine';
import type { GameStage, HistoryEntry, Seat } from './types';

const KEY = 'bonus-play-bots-game';
const MAX_AGE_MS = 12 * 60 * 60 * 1000; // an abandoned game is forgotten after half a day

export interface SavedBotsGame {
  v: 1;
  savedAt: number;
  stage: GameStage;
  seats: Seat[];
  botLevel: BotLevel;
  startDealer: number;
  short?: boolean | 'blind';
  dealNo: number;
  hand: HandState;
  history: HistoryEntry[];
}

export function saveBotsGame(game: Omit<SavedBotsGame, 'v' | 'savedAt'>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, savedAt: Date.now(), ...game } satisfies SavedBotsGame));
  } catch {
    /* storage full or blocked: the game just won't survive a refresh */
  }
}

export function clearBotsGame(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** The saved game, or null if there is none, it is too old, or it does not look right (then it is thrown away). */
export function loadBotsGame(): SavedBotsGame | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<SavedBotsGame> | null;
    const ok =
      !!d &&
      d.v === 1 &&
      typeof d.savedAt === 'number' &&
      Date.now() - d.savedAt < MAX_AGE_MS &&
      (d.stage === 'playing' || d.stage === 'summary' || d.stage === 'over') &&
      Array.isArray(d.seats) &&
      d.seats.length >= 4 &&
      d.seats.length <= 7 &&
      d.seats.filter((s) => s.isMe).length === 1 &&
      !!d.hand &&
      Array.isArray(d.hand.hands) &&
      d.hand.hands.length === d.seats.length &&
      Array.isArray(d.history) &&
      typeof d.dealNo === 'number' &&
      typeof d.startDealer === 'number' &&
      (d.botLevel === 'basic' || d.botLevel === 'intermediate' || d.botLevel === 'expert');
    if (!ok) {
      clearBotsGame();
      return null;
    }
    return d as SavedBotsGame;
  } catch {
    clearBotsGame();
    return null;
  }
}
