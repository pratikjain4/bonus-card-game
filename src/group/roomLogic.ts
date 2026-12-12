// The rules of a Group Play room, as plain functions: no sockets, no storage, no clock of its own.
// The Cloudflare Durable Object (server/src/room.ts) is a thin shell around this file, which is why it can be unit-tested.
//
// A room is a lobby, then a game that runs round after round until the last (blind) round has been scored.
// The server is the only place where the deck is dealt and moves are checked, so nobody can see another
// player's hand or play a card they are not allowed to.
import { getDealerIndexForRound, nextFreeColor, PLAYER_COLORS } from '../game/bonusRules';
import { pickBotNames } from '../game/demoNames';
import { SUITS, type Card } from '../play/cards';
import {
  botBid,
  botCard,
  botWildcard,
  chooseWildcard,
  dealHand,
  isTrickComplete,
  legalBids,
  legalCards,
  placeBid,
  playCard,
  resolveTrick,
  roundCardCounts,
  tricksInRound,
  type BotLevel,
  type HandState,
} from '../play/engine';
import {
  GROUP_BOT_LEVELS,
  MAX_NAME_LENGTH,
  MAX_ROOM_PLAYERS,
  MIN_ROOM_PLAYERS,
  type ClientMsg,
  type HistoryEntry,
  type PublicHand,
  type RoomStage,
  type RoomView,
} from './protocol';

export interface RoomSeat {
  id: string;
  name: string;
  color: string;
  /** null for a person. */
  bot: BotLevel | null;
  /** Secret that lets a person's browser take the seat back after a refresh or a dropped connection. Never sent to clients. */
  token: string;
}

export interface RoomState {
  code: string;
  createdAt: number;
  /** Last time anybody did something (ms since the epoch). */
  lastActive: number;
  stage: RoomStage;
  seats: RoomSeat[];
  hostId: string;
  startDealer: number;
  /** The short game (5 cards down to the blind round); chosen by the host in the lobby. */
  short?: boolean;
  gameNo: number;
  hand: HandState | null;
  history: HistoryEntry[];
  /** When the next automatic step (a bot's move, the end of a trick, ...) should run, or null if the room is waiting for a person. */
  due: number | null;
  /** Counter used to give every seat a unique id. */
  seatSeq: number;
  /** Set when the host has left: the room is deleted and everybody is sent away. */
  closed?: boolean;
}

// ---------------------------------------------------------------- timing (ms)
export const BID_THINK = 1500;
export const WILD_THINK = 2200;
/** From the last card of a trick until it is awarded: the app shows the cards, slides them together, then flies them to the winner. */
export const TRICK_SHOW = 3350;
/** The app announces the wildcard for ~3 s before the first card of a round may be played. */
export const FIRST_PLAY_EXTRA = 3000;
export const ROUND_DONE = 700;
/** A real player who has not played a card this long after it became their turn gets a random legal card played for them (estimates and the wildcard choice always wait for the person). */
export const HUMAN_TURN_LIMIT = 20_000;
/** The app shows the countdown only for the last part of that time. */
export const COUNTDOWN_SHOWN = 10_000;
/** The round summary moves on by itself after this long if the host does not press Next (same limit as a card play). */
export const SUMMARY_AUTO = 10_000;
/** A room nobody is connected to is thrown away after this long. */
export const IDLE_EXPIRY = 24 * 60 * 60 * 1000; // a room nobody has played in for this long is deleted, with all its data

export type Rng = () => number;
export interface Ctx {
  now: number;
  rng: Rng;
  /** Ids of the seats that currently have a connected browser. */
  online: ReadonlySet<string>;
}

export type Result = { ok: true; room: RoomState } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

// ---------------------------------------------------------------- creating / joining

export function createRoom(code: string, now: number): RoomState {
  return {
    code,
    createdAt: now,
    lastActive: now,
    stage: 'lobby',
    seats: [],
    hostId: '',
    startDealer: 0,
    gameNo: 0,
    hand: null,
    history: [],
    due: null,
    seatSeq: 0,
  };
}

export function sanitizeName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw : '';
  // eslint-disable-next-line no-control-regex
  const clean = s.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  return clean.slice(0, MAX_NAME_LENGTH).trim();
}

function uniqueName(seats: RoomSeat[], wanted: string): string {
  const taken = new Set(seats.map((s) => s.name.toLowerCase()));
  if (!taken.has(wanted.toLowerCase())) return wanted;
  for (let k = 2; k < 100; k++) {
    const suffix = ` ${k}`;
    const candidate = wanted.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd() + suffix;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return wanted;
}

const freeColor = (room: RoomState) => nextFreeColor(room.seats.map((s) => s.color));

/** A new person takes a seat in the lobby. The first person to join is the host. */
export function addPerson(
  room: RoomState,
  rawName: string,
  token: string,
  now: number,
  preferredColor?: string,
): { ok: true; room: RoomState; seatId: string } | { ok: false; error: string } {
  if (room.stage !== 'lobby') return { ok: false, error: 'This game has already started.' };
  if (room.seats.length >= MAX_ROOM_PLAYERS) return { ok: false, error: 'This room is full.' };
  const id = `p${room.seatSeq}`;
  // only other PEOPLE can make a name "taken": a bot that happens to share it is the one that gets renamed (below)
  const name = uniqueName(room.seats.filter((x) => x.bot === null), sanitizeName(rawName) || 'Player');
  const seat: RoomSeat = { id, name, color: preferredColor && PLAYER_COLORS.includes(preferredColor) && !room.seats.some((x) => x.color === preferredColor) ? preferredColor : freeColor(room), bot: null, token };
  // a bot with the same name (ignoring capitals) as this person gets a different name
  const used = new Set([...room.seats.map((x) => x.name.toLowerCase()), name.toLowerCase()]);
  const seats = room.seats.map((x) => {
    if (x.bot === null || x.name.toLowerCase() !== name.toLowerCase()) return x;
    const fresh = pickBotNames(100).find((n) => !used.has(n.toLowerCase())) ?? x.name;
    used.add(fresh.toLowerCase());
    return { ...x, name: fresh };
  });
  const next: RoomState = {
    ...room,
    seats: [...seats, seat],
    seatSeq: room.seatSeq + 1,
    hostId: room.hostId || id,
    lastActive: now,
  };
  return { ok: true, room: next, seatId: id };
}

export const findSeatByToken = (room: RoomState, token: string): RoomSeat | undefined =>
  token ? room.seats.find((s) => s.bot === null && s.token === token) : undefined;

const humans = (room: RoomState) => room.seats.filter((s) => s.bot === null);

// ---------------------------------------------------------------- the game

function startGame(room: RoomState, rng: Rng): RoomState {
  const n = room.seats.length;
  const startDealer = Math.floor(rng() * n);
  const counts = roundCardCounts(n, !!room.short);
  return {
    ...room,
    stage: 'playing',
    gameNo: room.gameNo + 1,
    startDealer,
    history: [],
    hand: dealHand(n, 0, counts[0], getDealerIndexForRound(0, startDealer, n), rng),
  };
}

function nextRound(room: RoomState, rng: Rng): RoomState {
  const h = room.hand;
  if (!h) return room;
  const n = room.seats.length;
  const counts = roundCardCounts(n, !!room.short);
  const r = h.roundIndex + 1;
  if (r >= counts.length) return { ...room, stage: 'over' };
  return { ...room, stage: 'playing', hand: dealHand(n, r, counts[r], getDealerIndexForRound(r, room.startDealer, n), rng) };
}

const isCard = (c: unknown): c is Card =>
  !!c &&
  typeof c === 'object' &&
  SUITS.includes((c as Card).suit) &&
  Number.isInteger((c as Card).rank) &&
  (c as Card).rank >= 2 &&
  (c as Card).rank <= 14;

/** Handles one message from a player. Returns the new room, or the reason the move was refused. */
export function applyAction(room: RoomState, seatId: string, msg: ClientMsg, ctx: Ctx): Result {
  const idx = room.seats.findIndex((s) => s.id === seatId);
  if (idx < 0) return fail('You are not in this room.');
  const isHost = room.hostId === seatId;
  const touch = (r: RoomState): Result => ({ ok: true, room: schedule({ ...r, lastActive: ctx.now }, ctx) });

  switch (msg.t) {
    case 'addBot': {
      if (!isHost) return fail('Only the host can add bots.');
      if (room.stage !== 'lobby') return fail('Bots can only be added in the lobby.');
      if (room.seats.length >= MAX_ROOM_PLAYERS) return fail('This room is full.');
      if (!GROUP_BOT_LEVELS.includes(msg.level)) return fail('That bot level is not available in group games.');
      const used = new Set(room.seats.map((s) => s.name.toLowerCase()));
      const name = pickBotNames(100).find((x) => !used.has(x.toLowerCase())) ?? 'Bot';
      const seat: RoomSeat = { id: `p${room.seatSeq}`, name, color: freeColor(room), bot: msg.level, token: '' };
      return touch({ ...room, seats: [...room.seats, seat], seatSeq: room.seatSeq + 1 });
    }

    case 'length': {
      if (!isHost) return fail('Only the host can choose the game length.');
      if (room.stage !== 'lobby') return fail('The length can only be changed in the lobby.');
      return touch({ ...room, short: msg.short === true });
    }

    case 'color': {
      if (room.stage !== 'lobby') return fail('Colours can only be changed in the lobby.');
      if (!PLAYER_COLORS.includes(msg.color)) return fail('Unknown colour.');
      if (room.seats.some((s) => s.id !== seatId && s.color === msg.color)) return fail('Someone already has that colour.');
      return touch({ ...room, seats: room.seats.map((s) => (s.id === seatId ? { ...s, color: msg.color } : s)) });
    }

    case 'kick': {
      if (!isHost) return fail('Only the host can remove players.');
      if (msg.id === seatId) return fail('Use Leave to leave the room yourself.');
      const target = room.seats.find((s) => s.id === msg.id);
      if (!target) return fail('That player is not in the room.');
      if (room.stage === 'lobby') return touch({ ...room, seats: room.seats.filter((s) => s.id !== msg.id) });
      if (target.bot !== null) return fail('That seat already belongs to a bot.');
      if (ctx.online.has(target.id)) return fail('That player is connected; you can only replace a player who has dropped out.');
      return touch(replaceWithBot(room, target.id));
    }

    case 'start': {
      if (!isHost) return fail('Only the host can start the game.');
      if (room.stage !== 'lobby') return fail('The game has already started.');
      if (room.seats.length < MIN_ROOM_PLAYERS)
        return fail(`You need at least ${MIN_ROOM_PLAYERS} players: invite more friends or add bots.`);
      return touch(startGame(room, ctx.rng));
    }

    case 'bid': {
      const h = room.hand;
      if (room.stage !== 'playing' || !h || h.phase !== 'bidding') return fail('It is not the estimating phase.');
      if (h.turn !== idx) return fail('It is not your turn.');
      if (!Number.isInteger(msg.n) || !legalBids(h, idx).includes(msg.n)) return fail('You cannot make that estimate.');
      return touch({ ...room, hand: placeBid(h, idx, msg.n) });
    }

    case 'wild': {
      const h = room.hand;
      if (room.stage !== 'playing' || !h || h.phase !== 'wildcard') return fail('It is not time to choose the wildcard.');
      if (h.turn !== idx) return fail('It is not your turn.');
      if (!SUITS.includes(msg.suit)) return fail('Unknown suit.');
      return touch({ ...room, hand: chooseWildcard(h, idx, msg.suit) });
    }

    case 'play': {
      const h = room.hand;
      if (room.stage !== 'playing' || !h || h.phase !== 'playing' || isTrickComplete(h)) return fail('It is not time to play a card.');
      if (h.turn !== idx) return fail('It is not your turn.');
      // in the blind round you hold one card you cannot see, so there is nothing to choose
      const card = h.cards === 0 ? h.hands[idx][0] : msg.card;
      if (!isCard(card)) return fail('Unknown card.');
      try {
        return touch({ ...room, hand: playCard(h, idx, card) });
      } catch {
        return fail('You cannot play that card.');
      }
    }

    case 'next': {
      if (!isHost) return fail('Only the host can start the next round.');
      if (room.stage !== 'summary') return fail('The round is not finished yet.');
      return touch(nextRound(room, ctx.rng));
    }

    case 'again': {
      if (!isHost) return fail('Only the host can start a new game.');
      if (room.stage !== 'over') return fail('The game is not over yet.');
      return touch(startGame(room, ctx.rng));
    }

    case 'toLobby': {
      if (!isHost) return fail('Only the host can go back to the lobby.');
      if (room.stage === 'lobby') return fail('You are already in the lobby.');
      return touch({ ...room, stage: 'lobby', hand: null, history: [] });
    }

    case 'leave':
      // the host leaving deletes the room for everybody; anybody else just gives up their seat
      if (isHost) return { ok: true, room: { ...room, closed: true, due: null, lastActive: ctx.now } };
      return touch(removePerson(room, seatId));
  }
  return fail('Unknown action.');
}

/** A person who leaves the lobby just goes; one who leaves mid-game is replaced by a bot so the others can finish. */
export function removePerson(room: RoomState, seatId: string): RoomState {
  const left = room.stage === 'lobby' ? { ...room, seats: room.seats.filter((s) => s.id !== seatId) } : replaceWithBot(room, seatId);
  return passHost(left);
}

function replaceWithBot(room: RoomState, seatId: string): RoomState {
  return {
    ...room,
    seats: room.seats.map((s) => (s.id === seatId ? { ...s, bot: 'intermediate' as BotLevel, token: '' } : s)),
  };
}

/** If the host is gone, the next person in line takes over. */
function passHost(room: RoomState): RoomState {
  if (room.seats.some((s) => s.id === room.hostId && s.bot === null)) return room;
  const next = humans(room)[0];
  return { ...room, hostId: next ? next.id : '' };
}

/** A room with nobody left in it can be thrown away. */
export const isAbandoned = (room: RoomState) => humans(room).length === 0;

// ---------------------------------------------------------------- automatic steps (bots, tricks, round end)

const isBotSeat = (room: RoomState, i: number) => room.seats[i]?.bot != null;

function botThinkTime(h: HandState, who: number, rng: Rng): number {
  // a bot "thinks" 1 – 4 s with a full hand, like a person; the fewer cards it holds the quicker it decides
  const frac = h.hands[who].length / Math.max(1, tricksInRound(h.cards));
  const lo = 500 + 500 * frac;
  return legalCards(h, who).length > 1 ? lo + rng() * (500 + 2500 * frac) : Math.min(1000, lo);
}

/** How long until the room next has to do something on its own, or null if it is waiting for a person. */
/** How long the round-start banner plays on the table (ms). */
const ROUND_INTRO = 2800;

export function nextDelay(room: RoomState, rng: Rng): number | null {
  if (room.stage === 'summary') return SUMMARY_AUTO;
  const h = room.hand;
  if (room.stage !== 'playing' || !h) return null;
  switch (h.phase) {
    case 'bidding':
      // the round banner plays first on every screen, so the first estimate of a round waits for it
      return isBotSeat(room, h.turn) ? BID_THINK + (h.bids.every((b) => b === null) ? ROUND_INTRO : 0) : null;
    case 'wildcard':
      return isBotSeat(room, h.turn) ? WILD_THINK : null;
    case 'playing': {
      if (isTrickComplete(h)) return TRICK_SHOW;
      const opening = h.tricks.length === 0 && h.trick.length === 0;
      if (!isBotSeat(room, h.turn)) return (opening ? FIRST_PLAY_EXTRA : 0) + HUMAN_TURN_LIMIT;
      return (opening ? FIRST_PLAY_EXTRA : 0) + botThinkTime(h, h.turn, rng);
    }
    case 'done':
      return ROUND_DONE;
  }
}

/** Works out (and stores) when the next automatic step is due. */
export function schedule(room: RoomState, ctx: Pick<Ctx, 'now' | 'rng'>): RoomState {
  const delay = nextDelay(room, ctx.rng);
  return { ...room, due: delay === null ? null : ctx.now + delay };
}

/** Does the one automatic thing the room was waiting to do (it is only called once `due` has passed). */
const randomOf = <T,>(items: readonly T[], rng: Rng): T => items[Math.min(items.length - 1, Math.floor(rng() * items.length))];

export function step(room: RoomState, ctx: Pick<Ctx, 'now' | 'rng'>): RoomState {
  const h = room.hand;
  let next = room;
  if (room.stage === 'summary') {
    next = nextRound(room, ctx.rng);
  } else if (room.stage === 'playing' && h) {
    const who = h.turn;
    const level = room.seats[who]?.bot ?? 'basic';
    switch (h.phase) {
      case 'bidding':
        if (isBotSeat(room, who)) next = { ...room, hand: placeBid(h, who, safely(() => botBid(h, who, level), () => legalBids(h, who)[0])) };
        break;
      case 'wildcard':
        if (isBotSeat(room, who)) next = { ...room, hand: chooseWildcard(h, who, safely(() => botWildcard(h, who, level), () => SUITS[0])) };
        break;
      case 'playing':
        if (isTrickComplete(h)) next = { ...room, hand: resolveTrick(h) };
        else if (isBotSeat(room, who))
          next = { ...room, hand: playCard(h, who, safely(() => botCard(h, who, level), () => legalCards(h, who)[0])) };
        else next = { ...room, hand: playCard(h, who, randomOf(legalCards(h, who), ctx.rng)) }; // a person ran out of time: a random legal card
        break;
      case 'done':
        next = {
          ...room,
          stage: 'summary',
          history: room.history.length === h.roundIndex ? [...room.history, { bids: h.bids as number[], won: h.tricksWon }] : room.history,
        };
        break;
    }
  }
  return schedule(next, ctx);
}

/** A bot must never be able to stall the table: if its code ever throws, play something legal instead. */
function safely<T>(primary: () => T, fallback: () => T): T {
  try {
    return primary();
  } catch (e) {
    console.error('bot failed, using a fallback move', e);
    return fallback();
  }
}

// ---------------------------------------------------------------- what each player is allowed to see

function publicHand(h: HandState, you: number): PublicHand {
  const blind = h.cards === 0;
  return {
    roundIndex: h.roundIndex,
    cards: h.cards,
    trump: h.trump,
    dealer: h.dealer,
    bids: h.bids,
    tricksWon: h.tricksWon,
    phase: h.phase,
    turn: h.turn,
    leader: h.leader,
    trick: h.trick,
    tricks: h.tricks,
    sizes: h.hands.map((x) => x.length),
    mine: blind ? [] : (h.hands[you] ?? []),
    // the blind round: nobody sees any card (not even the others') until it is played
    blindCards: blind ? h.hands.map(() => null) : null,
  };
}

/** How long (ms) until a real player's card is played for them, or null when no person is to play a card. */
function personsTurnEndsIn(room: RoomState, now: number): number | null {
  const h = room.hand;
  if (room.stage === 'summary' && room.due !== null) return Math.max(0, room.due - now); // the "Next Round" countdown
  if (room.stage !== 'playing' || !h || room.due === null) return null;
  if (h.phase !== 'playing' || isTrickComplete(h) || isBotSeat(room, h.turn)) return null;
  return Math.max(0, room.due - now);
}

export function viewFor(room: RoomState, seatId: string, online: ReadonlySet<string>, watching = 0, now = Date.now()): RoomView {
  const you = room.seats.findIndex((s) => s.id === seatId);
  return {
    code: room.code,
    stage: room.stage,
    you,
    seats: room.seats.map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      bot: s.bot,
      connected: s.bot !== null || online.has(s.id),
      isHost: s.id === room.hostId,
    })),
    gameNo: room.gameNo,
    startDealer: room.startDealer,
    short: !!room.short,
    history: room.history,
    hand: room.hand ? publicHand(room.hand, you) : null,
    autoNextAt: room.stage === 'summary' ? room.due : null,
    turnLeftMs: personsTurnEndsIn(room, now),
    watching,
  };
}

/**
 * What a spectator (a big screen) may see: everything on the table, but no cards held in anybody's hand.
 * Even the blind round's single cards stay hidden, because a screen the players can see would show them their own card.
 */
export function viewForSpectator(room: RoomState, online: ReadonlySet<string>, watching = 0): RoomView {
  const view = viewFor(room, '', online, watching); // no seat: "you" is -1 and nothing is dealt to this viewer
  if (view.hand) view.hand = { ...view.hand, mine: [], blindCards: view.hand.blindCards ? view.hand.blindCards.map(() => null) : null };
  return view;
}
