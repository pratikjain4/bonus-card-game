import { PLAYER_COLORS } from '../game/bonusRules';
import { describe, expect, it } from 'vitest';
import { createDeck, sameCard } from '../play/cards';
import { legalBids, legalCards, roundCardCounts, type HandState } from '../play/engine';
import { hydrateHand } from './hydrate';
import { BOT_NAMES, DEMO_NAMES } from '../game/demoNames';
import { CODE_ALPHABET, isRoomCode, normalizeRoomCode, type ClientMsg } from './protocol';
import {
  addPerson,
  applyAction,
  createRoom,
  isAbandoned,
  HUMAN_TURN_LIMIT,
  nextDelay,
  removePerson,
  sanitizeName,
  step,
  viewFor,
  viewForSpectator,
  type RoomState,
} from './roomLogic';

// a small seeded random generator so the tests are repeatable
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const NOBODY = new Set<string>();
const ctxAt = (now: number, rng = seeded(1), online: ReadonlySet<string> = NOBODY) => ({ now, rng, online });

function lobbyWith(people: string[], bots = 0, rng = seeded(7)): RoomState {
  let room = createRoom('abcde', 0);
  people.forEach((name, i) => {
    const r = addPerson(room, name, `token-${i}`, 0);
    if (!r.ok) throw new Error(r.error);
    room = r.room;
  });
  for (let b = 0; b < bots; b++) {
    const r = applyAction(room, room.hostId, { t: 'addBot', level: 'basic' }, ctxAt(0, rng));
    if (!r.ok) throw new Error(r.error);
    room = r.room;
  }
  return room;
}

const must = (r: ReturnType<typeof applyAction>): RoomState => {
  if (!r.ok) throw new Error(r.error);
  return r.room;
};

/** What a well-behaved person would send for the current situation, or null if nothing is needed from a person. */
function personMove(room: RoomState, seatId: string): ClientMsg | null {
  const h = room.hand as HandState;
  const i = room.seats.findIndex((s) => s.id === seatId);
  if (room.stage !== 'playing' || h.turn !== i) return null;
  if (h.phase === 'bidding') return { t: 'bid', n: legalBids(h, i)[0] };
  if (h.phase === 'wildcard') return { t: 'wild', suit: 'H' };
  if (h.phase === 'playing' && h.trick.length < h.hands.length) return { t: 'play', card: legalCards(h, i)[0] };
  return null;
}

/** Runs a whole game: persons act at once, everything else runs through the timer steps. */
function playToTheEnd(start: RoomState, rng = seeded(3)): RoomState {
  let room = start;
  let now = 1000;
  for (let guard = 0; guard < 20000 && room.stage !== 'over'; guard++) {
    const person = room.seats.find((s) => s.bot === null && personMove(room, s.id));
    if (person) {
      room = must(applyAction(room, person.id, personMove(room, person.id)!, ctxAt(now, rng)));
      continue;
    }
    if (room.stage === 'summary') {
      room = must(applyAction(room, room.hostId, { t: 'next' }, ctxAt(now, rng)));
      continue;
    }
    expect(room.due, 'the room must either wait for a person or have a step due').not.toBeNull();
    now = room.due!;
    room = step(room, ctxAt(now, rng));
  }
  return room;
}

describe('a person who runs out of time', () => {
  // four people, nobody ever answers: estimates and the wildcard wait for the person, only a card is played for them
  it('has estimates and the wildcard wait forever, but gets a 20 s limit on a card, a random legal one', () => {
    const lobby = lobbyWith(['Ann', 'Bo', 'Cy', 'Di']);
    let room = must(applyAction(lobby, lobby.hostId, { t: 'start' }, ctxAt(1)));
    const rng = seeded(5);
    const h0 = room.hand as HandState;
    const first = room.seats[h0.turn];
    expect(first.bot).toBe(null);
    expect(nextDelay(room, rng)).toBe(null); // someone has to estimate: no timer
    expect(viewFor({ ...room, due: 99999 }, first.id, NOBODY, 0, 1000).turnLeftMs).toBe(null);
    // everyone estimates and the wildcard is picked by the people themselves
    while ((room.hand as HandState).phase !== 'playing') {
      const h = room.hand as HandState;
      const move = personMove(room, room.seats[h.turn].id);
      room = must(applyAction(room, room.seats[h.turn].id, move!, ctxAt(2, rng)));
    }
    const h = room.hand as HandState;
    const delay = nextDelay(room, rng) as number;
    expect(delay).toBeGreaterThanOrEqual(HUMAN_TURN_LIMIT);
    const scheduled = { ...room, due: 5000 + delay };
    expect(viewFor(scheduled, scheduled.seats[h.turn].id, NOBODY, 0, 5000).turnLeftMs).toBe(delay);
    const before = h.hands[h.turn].length;
    const after = step(room, { now: 5000 + delay, rng }).hand as HandState;
    expect(after.hands[h.turn].length).toBe(before - 1); // one card was played for them
    expect(legalCards(h, h.turn).some((c) => c === h.hands[h.turn].find((x) => !after.hands[h.turn].includes(x)))).toBe(true);
  });

  it('shows no countdown on a bot turn or between tricks', () => {
    const lobby = lobbyWith(['Ann'], 3);
    const room = must(applyAction(lobby, lobby.hostId, { t: 'start' }, ctxAt(1)));
    const h = room.hand as HandState;
    const onBot = room.seats[h.turn].bot !== null;
    const v = viewFor({ ...room, due: 5000 }, room.hostId, NOBODY, 0, 1000);
    expect(v.turnLeftMs === null).toBe(onBot);
  });
});

describe('player names', () => {
  it('never offers a bot name longer than 8 characters, and shortens duplicates to fit', () => {
    expect(DEMO_NAMES.filter((n) => n.length > 8)).toEqual([]);
    expect(BOT_NAMES.length).toBeGreaterThan(40);
    expect(BOT_NAMES.filter((n) => n.length > 5)).toEqual([]);
    let room = createRoom('abcde', 0);
    for (const i of [0, 1, 2]) room = (addPerson(room, 'Abcdefghij', `t${i}`, 0) as { room: RoomState }).room;
    expect(room.seats.every((s) => s.name.length <= 8)).toBe(true);
    expect(new Set(room.seats.map((s) => s.name)).size).toBe(3);
  });
});

describe('room codes', () => {
  it('uses letters only and accepts only 5 characters', () => {
    expect(CODE_ALPHABET).toMatch(/^[a-z]+$/); // letters only, no digits
    expect(CODE_ALPHABET).toBe(CODE_ALPHABET.toLowerCase());
    expect(isRoomCode('abcde')).toBe(true);
    expect(isRoomCode('abcde3')).toBe(false);
    expect(isRoomCode('abcd')).toBe(false);
    expect(isRoomCode('abcd2')).toBe(false); // digits are not allowed
    expect(isRoomCode('abcd-')).toBe(false);
    expect(normalizeRoomCode(' ab-cde ')).toBe('abcde');
    expect(normalizeRoomCode('ABCDE')).toBe('abcde'); // links made in capitals still work
  });
});

describe('lobby', () => {
  it('makes the first person the host and keeps names tidy and unique', () => {
    let room = createRoom('abcde', 0);
    for (const n of ['  Asha  ', 'asha', '<b>Bo</b>', '']) {
      const r = addPerson(room, n, `t${n}`, 0);
      if (r.ok) room = r.room;
    }
    expect(room.hostId).toBe(room.seats[0].id);
    expect(room.seats.map((s) => s.name)).toEqual(['Asha', 'asha 2', 'bBo/b', 'Player']);
    expect(sanitizeName('x'.repeat(40))).toHaveLength(8);
  });

  it('only lets the host start, and needs 4 to 7 players', () => {
    const three = lobbyWith(['A', 'B', 'C']);
    expect(applyAction(three, three.hostId, { t: 'start' }, ctxAt(1)).ok).toBe(false);
    const four = must(applyAction(three, three.hostId, { t: 'addBot', level: 'basic' }, ctxAt(1)));
    const guest = four.seats[1].id;
    expect(applyAction(four, guest, { t: 'start' }, ctxAt(1)).ok).toBe(false);
    expect(must(applyAction(four, four.hostId, { t: 'start' }, ctxAt(1))).stage).toBe('playing');
  });

  it('refuses an 8th player and anyone arriving after the game has started', () => {
    const seven = lobbyWith(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
    expect(addPerson(seven, 'H', 't', 0).ok).toBe(false);
    const started = must(applyAction(seven, seven.hostId, { t: 'start' }, ctxAt(1)));
    expect(addPerson(started, 'late', 't', 0).ok).toBe(false);
  });

  it('only offers the cheap bot levels', () => {
    const room = lobbyWith(['A']);
    expect(applyAction(room, room.hostId, { t: 'addBot', level: 'expert' }, ctxAt(1)).ok).toBe(false);
  });

  it('passes the host role on when the host leaves, and is abandoned when nobody is left', () => {
    const room = lobbyWith(['A', 'B', 'C']);
    const left = removePerson(room, room.hostId);
    expect(left.seats).toHaveLength(2);
    expect(left.hostId).toBe(left.seats[0].id);
    let empty = left;
    for (const s of left.seats) empty = removePerson(empty, s.id);
    expect(isAbandoned(empty)).toBe(true);
  });
});

describe('what each player may see', () => {
  const started = must(applyAction(lobbyWith(['A', 'B', 'C', 'D']), 'p0', { t: 'start' }, ctxAt(1)));

  it('shows you only your own cards', () => {
    const h = started.hand!;
    for (let i = 0; i < 4; i++) {
      const view = viewFor(started, started.seats[i].id, NOBODY);
      expect(view.you).toBe(i);
      expect(view.hand!.mine).toEqual(h.hands[i]);
      // nothing in the view may contain another player's card
      const json = JSON.stringify(view);
      for (let j = 0; j < 4; j++) {
        if (j === i) continue;
        for (const c of h.hands[j]) expect(json.includes(JSON.stringify(c)) && !h.hands[i].some((m) => sameCard(m, c))).toBe(false);
      }
      expect(view.hand!.sizes).toEqual(h.hands.map((x) => x.length));
      expect(json).not.toContain('token');
    }
  });

  it('shows a spectator the table but never a card held in a hand, not even in the blind round', () => {
    const view = viewForSpectator(started, NOBODY, 2);
    expect(view.you).toBe(-1);
    expect(view.watching).toBe(2);
    expect(view.hand!.mine).toEqual([]);
    expect(view.hand!.sizes).toEqual(started.hand!.hands.map((h) => h.length));
    const handCards = started.hand!.hands.flat();
    const json = JSON.stringify(view);
    for (const c of handCards) expect(json).not.toContain(`"suit":"${c.suit}","rank":${c.rank}`);
    const blind = { ...started, hand: { ...started.hand!, roundIndex: 13, cards: 0, hands: [[{ suit: 'S' as const, rank: 14 }], [{ suit: 'H' as const, rank: 9 }], [{ suit: 'C' as const, rank: 3 }], [{ suit: 'D' as const, rank: 5 }]] } };
    const bv = viewForSpectator(blind, NOBODY);
    expect(bv.hand!.blindCards).toEqual([null, null, null, null]);
    expect(JSON.stringify(bv)).not.toContain('"rank":14');
    const hydrated = hydrateHand(bv.hand!, bv.you);
    expect(hydrated.hands.map((h) => h.length)).toEqual([1, 1, 1, 1]); // face-down placeholders: who still holds a card
  });

  it('rebuilds a playable hand on the receiving side', () => {
    const view = viewFor(started, 'p1', NOBODY);
    const hand = hydrateHand(view.hand!, view.you);
    expect(hand.hands[1]).toEqual(started.hand!.hands[1]);
    expect(hand.hands[0]).toHaveLength(started.hand!.hands[0].length);
    expect(legalBids(hand, 1)).toEqual(legalBids(started.hand!, 1));
  });

  it('in the blind round nobody is shown any card, not even the others’', () => {
    let room = started;
    room = { ...room, hand: { ...room.hand!, roundIndex: 13, cards: 0, hands: [[{ suit: 'S', rank: 14 }], [{ suit: 'H', rank: 9 }], [{ suit: 'C', rank: 3 }], [{ suit: 'D', rank: 5 }]] } };
    const view = viewFor(room, 'p2', NOBODY);
    expect(view.hand!.mine).toEqual([]);
    expect(view.hand!.blindCards).toEqual([null, null, null, null]);
    expect(JSON.stringify(view.hand)).not.toMatch(/"rank":(14|9|3|5)/);
    const hand = hydrateHand(view.hand!, view.you);
    expect(hand.hands.map((h) => h.length)).toEqual([1, 1, 1, 1]); // only who still holds a card is known
  });
});

describe('moves are checked by the server', () => {
  const started = must(applyAction(lobbyWith(['A', 'B', 'C', 'D']), 'p0', { t: 'start' }, ctxAt(1)));
  const first = started.hand!.turn;
  const firstId = started.seats[first].id;
  const other = started.seats[(first + 1) % 4].id;

  it('rejects an estimate out of turn, out of range, or fractional', () => {
    expect(applyAction(started, other, { t: 'bid', n: 1 }, ctxAt(2)).ok).toBe(false);
    expect(applyAction(started, firstId, { t: 'bid', n: 99 }, ctxAt(2)).ok).toBe(false);
    expect(applyAction(started, firstId, { t: 'bid', n: 1.5 }, ctxAt(2)).ok).toBe(false);
    expect(applyAction(started, firstId, { t: 'play', card: { suit: 'S', rank: 2 } }, ctxAt(2)).ok).toBe(false);
    expect(applyAction(started, firstId, { t: 'bid', n: 2 }, ctxAt(2)).ok).toBe(true);
  });

  it('rejects playing a card you do not hold or must not play', () => {
    let room = started;
    const rng = seeded(11);
    // everybody estimates, the chooser names a wildcard
    while (room.hand!.phase !== 'playing') {
      const h = room.hand!;
      const id = room.seats[h.turn].id;
      room = must(applyAction(room, id, h.phase === 'bidding' ? { t: 'bid', n: legalBids(h, h.turn)[0] } : { t: 'wild', suit: 'D' }, ctxAt(3, rng)));
    }
    const h = room.hand!;
    const id = room.seats[h.turn].id;
    const notMine = createDeck().find((c) => !h.hands[h.turn].some((m) => sameCard(m, c)))!;
    expect(applyAction(room, id, { t: 'play', card: notMine }, ctxAt(4)).ok).toBe(false);
    expect(applyAction(room, id, { t: 'play', card: { suit: 'X', rank: 99 } as never }, ctxAt(4)).ok).toBe(false);
    expect(applyAction(room, id, { t: 'play', card: h.hands[h.turn][0] }, ctxAt(4)).ok).toBe(true);
  });

  it('lets only the host run the game', () => {
    const guest = started.seats[1].id;
    for (const msg of [{ t: 'next' }, { t: 'again' }, { t: 'toLobby' }, { t: 'kick', id: 'p2' }] as ClientMsg[])
      expect(applyAction(started, guest, msg, ctxAt(2)).ok).toBe(false);
  });
});

describe('a whole game', () => {
  it('plays every round to the end with people and bots', () => {
    const start = must(applyAction(lobbyWith(['Asha', 'Bo'], 3), 'p0', { t: 'start' }, ctxAt(1, seeded(5))));
    const end = playToTheEnd(start);
    expect(end.stage).toBe('over');
    const rounds = roundCardCounts(5).length;
    expect(end.history).toHaveLength(rounds);
    // every round, each trick was won by somebody, so the tricks add up to the cards dealt
    end.history.forEach((h, r) => {
      const cards = roundCardCounts(5)[r];
      expect(h.won.reduce((a, b) => a + b, 0)).toBe(cards === 0 ? 1 : cards);
    });
  });

  it('works for every table size from 4 to 7', () => {
    for (let n = 4; n <= 7; n++) {
      const start = must(applyAction(lobbyWith(['Host'], n - 1), 'p0', { t: 'start' }, ctxAt(1, seeded(n))));
      expect(playToTheEnd(start, seeded(n + 100)).history).toHaveLength(roundCardCounts(n).length);
    }
  });

  it('waits for a person but never for a bot', () => {
    const start = must(applyAction(lobbyWith(['Asha'], 3), 'p0', { t: 'start' }, ctxAt(1)));
    const rng = seeded(2);
    const turnIsBot = start.seats[start.hand!.turn].bot !== null;
    expect(nextDelay(start, rng) !== null).toBe(turnIsBot);
  });
});

describe('leaving and dropping out', () => {
  const started = must(applyAction(lobbyWith(['A', 'B', 'C', 'D']), 'p0', { t: 'start' }, ctxAt(1)));

  it('hands the seat of a player who leaves mid-game to a bot, and the game goes on', () => {
    const after = must(applyAction(started, 'p2', { t: 'leave' }, ctxAt(2)));
    expect(after.stage).toBe('playing');
    expect(after.seats[2].bot).toBe('intermediate');
    expect(after.seats[2].token).toBe('');
    expect(playToTheEnd(after).stage).toBe('over');
  });

  it('lets the host replace a dropped player, but not one who is still connected', () => {
    const online = new Set(['p0', 'p1', 'p2', 'p3']);
    expect(applyAction(started, 'p0', { t: 'kick', id: 'p3' }, ctxAt(2, seeded(1), online)).ok).toBe(false);
    online.delete('p3');
    const after = must(applyAction(started, 'p0', { t: 'kick', id: 'p3' }, ctxAt(2, seeded(1), online)));
    expect(after.seats[3].bot).not.toBeNull();
  });

  it('deletes the room for everybody when the host leaves, but not when anybody else does', () => {
    const lobby = lobbyWith(['A', 'B', 'C']);
    expect(must(applyAction(lobby, 'p0', { t: 'leave' }, ctxAt(2))).closed).toBe(true);
    expect(must(applyAction(lobby, 'p1', { t: 'leave' }, ctxAt(2))).closed).toBeFalsy();
    // the same in the middle of a game
    expect(must(applyAction(started, 'p0', { t: 'leave' }, ctxAt(2))).closed).toBe(true);
    expect(must(applyAction(started, 'p3', { t: 'leave' }, ctxAt(2))).closed).toBeFalsy();
  });

  it('can go back to the lobby and start again', () => {
    const lobby = must(applyAction(started, 'p0', { t: 'toLobby' }, ctxAt(2)));
    expect(lobby.stage).toBe('lobby');
    expect(lobby.hand).toBeNull();
    expect(must(applyAction(lobby, 'p0', { t: 'start' }, ctxAt(3))).gameNo).toBe(started.gameNo + 1);
  });
});

describe('short game', () => {
  it('has 5, 4, 3, 2, 1 cards and then the blind round', () => {
    expect(roundCardCounts(4, true)).toEqual([5, 4, 3, 2, 1, 0]);
    expect(roundCardCounts(4)[0]).toBe(13);
    expect(roundCardCounts(7, true)).toEqual([5, 4, 3, 2, 1, 0]);
  });

  it('players pick their own colour in the lobby, never one that is taken, and it stays when the game starts', () => {
    const lobby = lobbyWith(['Ann', 'Bo', 'Cy', 'Di']);
    expect(new Set(lobby.seats.map((s) => s.color)).size).toBe(4);
    const [a, b] = lobby.seats;
    expect(applyAction(lobby, a.id, { t: 'color', color: b.color }, ctxAt(1)).ok).toBe(false);
    expect(applyAction(lobby, a.id, { t: 'color', color: '#123456' }, ctxAt(1)).ok).toBe(false);
    const free = PLAYER_COLORS.find((c) => !lobby.seats.some((s) => s.color === c))!;
    let room = must(applyAction(lobby, a.id, { t: 'color', color: free }, ctxAt(1)));
    expect(room.seats[0].color).toBe(free);
    room = must(applyAction(room, room.hostId, { t: 'start' }, ctxAt(2)));
    expect(room.seats[0].color).toBe(free);
    expect(applyAction(room, a.id, { t: 'color', color: b.color }, ctxAt(3)).ok).toBe(false);
  });

  it('a joining person gets the colour they asked for if it is free, otherwise a free one', () => {
    const lobby = lobbyWith(['Ann', 'Bo']);
    const taken = lobby.seats[0].color;
    const free = PLAYER_COLORS.find((c) => !lobby.seats.some((s) => s.color === c))!;
    const a = addPerson(lobby, 'Cy', 'tok1', 5, free);
    expect(a.ok && a.room.seats[2].color).toBe(free);
    const b = addPerson(lobby, 'Di', 'tok2', 5, taken);
    expect(b.ok && b.room.seats[2].color).not.toBe(taken);
    const c = addPerson(lobby, 'Ed', 'tok3', 5, '#nope');
    expect(c.ok && PLAYER_COLORS.includes(c.room.seats[2].color)).toBe(true);
  });

  it('only the host can pick it, and only in the lobby; it then deals 5 cards and ends after the blind round', () => {
    const lobby = lobbyWith(['Ann', 'Bo', 'Cy', 'Di']);
    const guest = lobby.seats[1].id;
    expect(applyAction(lobby, guest, { t: 'length', short: true }, ctxAt(1)).ok).toBe(false);
    let room = must(applyAction(lobby, lobby.hostId, { t: 'length', short: true }, ctxAt(1)));
    expect(viewFor(room, lobby.hostId, NOBODY).short).toBe(true);
    room = must(applyAction(room, room.hostId, { t: 'start' }, ctxAt(2)));
    expect(room.hand!.cards).toBe(5);
    expect(applyAction(room, room.hostId, { t: 'length', short: false }, ctxAt(3)).ok).toBe(false);
    const end = playToTheEnd(room);
    expect(end.stage).toBe('over');
    expect(end.history.length).toBe(6); // 5, 4, 3, 2, 1 cards and the blind round
  });

  it('a bot never takes the name of a person in the room (ignoring capitals), and a person joining later keeps theirs', () => {
    // a person called "sarah" is already in: no bot may be called Sarah, however many are added
    let room = lobbyWith(['sarah', 'Asha']);
    for (let k = 0; k < 4; k++) room = must(applyAction(room, room.hostId, { t: 'addBot', level: 'basic' }, ctxAt(0, seeded(k + 1))));
    expect(room.seats.filter((x) => x.bot).every((x) => x.name.toLowerCase() !== 'sarah')).toBe(true);
    // a bot is called Sarah first, then a friend called SARAH joins: the friend keeps the name, the bot is renamed
    for (let seed = 1; seed < 60; seed++) {
      let r = lobbyWith(['Host']);
      for (let k = 0; k < 4; k++) r = must(applyAction(r, r.hostId, { t: 'addBot', level: 'basic' }, ctxAt(0, seeded(seed + k))));
      const bot = r.seats.find((x) => x.bot);
      if (!bot) continue;
      const joined = addPerson({ ...r, seats: r.seats.slice(0, 5) }, bot.name.toUpperCase(), 'tok', 0);
      if (!joined.ok) throw new Error(joined.error);
      const names = joined.room.seats.map((x) => x.name.toLowerCase());
      expect(new Set(names).size).toBe(names.length);
      expect(joined.room.seats.find((x) => x.bot === null && x.name === bot.name.toUpperCase())).toBeTruthy();
    }
  });
});
