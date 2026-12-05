// End-to-end check of a running Group Play server (start it with `npm run dev`, then run `npm run smoke`).
// It plays the part of four browsers: creates a room, joins, starts, estimates, names a wildcard, plays tricks,
// drops and rejoins a connection, and checks that nobody is ever sent another player's cards.
const BASE = process.argv[2] ?? 'http://localhost:8787';
const WS_BASE = BASE.replace(/^http/, 'ws');
let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${what}`);
  if (!ok) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await sleep(25);
  }
  throw new Error(`timed out waiting for: ${what}`);
};

class Client {
  constructor(code, name, token = '', spectator = false) {
    this.name = name;
    this.view = null;
    this.errors = [];
    this.closed = null;
    this.token = token;
    this.everSeen = []; // every raw message, to search for leaked cards
    this.ws = new WebSocket(`${WS_BASE}/api/rooms/${code}/ws`);
    this.ws.onopen = () => this.send({ t: 'hello', name, token, ...(spectator ? { spectator: true } : {}) });
    this.ws.onmessage = (e) => {
      this.everSeen.push(e.data);
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') {
        this.token = m.token;
        this.seatId = m.seatId;
      } else if (m.t === 'view') this.view = m.view;
      else if (m.t === 'error') this.errors.push(m.msg);
    };
    this.ws.onclose = (e) => (this.closed = { code: e.code, reason: e.reason });
  }
  send(msg) {
    this.ws.send(JSON.stringify(msg));
  }
  get me() {
    return this.view?.seats[this.view.you];
  }
}

const created = await fetch(`${BASE}/api/rooms`, { method: 'POST' }).then((r) => r.json());
const code = created.code;
check(/^[a-z]{5}$/.test(code), `room code looks right (${code})`);

// --- a bad code is refused without making a room
const ghost = new Client('zzzzz', 'Ghost');
await until(() => ghost.closed, 'closing for an unknown room');
check(ghost.closed.code === 4004, 'joining a room that does not exist is refused (4004)');

// --- four people join
const names = ['Asha', 'Bo', 'Cy', 'Di'];
const players = [];
for (const n of names) {
  const c = new Client(code, n);
  await until(() => c.view, `${n} gets a view`);
  players.push(c);
}
await until(() => players[0].view.seats.length === 4, 'four seats in the lobby');
check(players[0].me.isHost && !players[1].me.isHost, 'first person is the host');
check(players.every((p) => p.view.stage === 'lobby'), 'everyone is in the lobby');

// --- only the host may start
players[1].send({ t: 'start' });
await until(() => players[1].errors.length, 'an error for a non-host start');
check(true, 'a guest cannot start the game');

players[0].send({ t: 'start' });
await until(() => players.every((p) => p.view.stage === 'playing'), 'game started');
check(players.every((p) => p.view.hand.mine.length === 13), 'everyone holds 13 cards in a 4-player round 1');

// --- nobody is sent anybody else's cards
const cardKey = (c) => `${c.rank}${c.suit}`;
const mineBy = players.map((p) => new Set(p.view.hand.mine.map(cardKey)));
let leaked = false;
players.forEach((p, i) => {
  const raw = p.everSeen.join('');
  mineBy.forEach((set, j) => {
    if (i === j) return;
    for (const k of set) {
      const rank = parseInt(k, 10);
      const suit = k.slice(-1);
      if (raw.includes(`"suit":"${suit}","rank":${rank}`) || raw.includes(`"rank":${rank},"suit":"${suit}"`)) leaked = true;
    }
  });
});
check(!leaked, "no player's messages contain another player's cards");
check(players.every((p) => players.filter((q) => q !== p).every((q) => !p.everSeen.join('').includes(q.token))), 'tokens are private (nobody receives another token)');
check(new Set(players.map((p) => p.token)).size === 4, 'each player has their own token');

// --- a spectator (a big screen) watches without a seat and is never shown a hand
const tv = new Client(code, 'Screen', '', true);
await until(() => tv.view, 'the spectator gets a view');
check(tv.view.you === -1 && tv.view.seats.length === 4, 'a spectator has no seat and does not count as a player');
check(tv.view.stage === 'playing' && tv.view.hand.sizes.every((n) => n === 13), 'it can join a game already in progress and sees how many cards each seat holds');
check(tv.view.hand.mine.length === 0, 'a spectator is sent no cards in hand');
{
  const raw = tv.everSeen.join('');
  const anyCard = mineBy.some((set) => [...set].some((k) => raw.includes(`"suit":"${k.slice(-1)}","rank":${parseInt(k, 10)}`) || raw.includes(`"rank":${parseInt(k, 10)},"suit":"${k.slice(-1)}"`)));
  check(!anyCard, "none of the players' cards is sent to the spectator");
}
check(tv.token === '' && !players.some((p) => p.everSeen.join('').includes('"spectator"')), 'a spectator gets no token');
await until(() => players[0].view.watching === 1, 'players are told one screen is watching');
check(tv.view.watching === 1, 'the spectator is counted as watching');
const bidsBefore = JSON.stringify(players[0].view.hand.bids);
tv.send({ t: 'bid', n: 1 });
tv.send({ t: 'start' });
tv.send({ t: 'kick', id: players[1].seatId });
await sleep(300);
check(JSON.stringify(players[0].view.hand.bids) === bidsBefore && players[0].view.seats.length === 4 && players[0].view.stage === 'playing', 'a spectator cannot act: estimates, starting and removing players are ignored');

// --- everybody estimates (in turn order), then the highest picks a wildcard
const byId = (id) => players.find((p) => p.seatId === id);
const act = async (round) => {
  while (true) {
    const v = players[0].view;
    if (v.hand.phase === 'playing' && v.hand.tricks.length >= round) return;
    const turnSeat = v.seats[v.hand.turn];
    if (!turnSeat) { await sleep(50); continue; }
    const p = byId(turnSeat.id);
    const h = p.view.hand;
    if (h.phase === 'bidding') {
      const before = JSON.stringify(h.bids);
      // the dealer may not make the total equal the cards: try 0 then 1
      p.send({ t: 'bid', n: 1 });
      await sleep(80);
      if (p.errors.length && JSON.stringify(p.view.hand.bids) === before) { p.errors.length = 0; p.send({ t: 'bid', n: 0 }); }
      await until(() => JSON.stringify(p.view.hand.bids) !== before, 'bid accepted');
    } else if (h.phase === 'wildcard') {
      p.send({ t: 'wild', suit: 'H' });
      await until(() => p.view.hand.phase === 'playing', 'wildcard chosen');
    } else if (h.phase === 'playing') {
      if (h.trick.length === 4) { await sleep(100); if (round && players[0].view.hand.tricks.length >= round) return; await sleep(200); continue; }
      // follow suit if possible
      const led = h.trick[0]?.card.suit;
      const mine = h.mine;
      const legal = led && mine.some((c) => c.suit === led) ? mine.filter((c) => c.suit === led) : mine;
      const before = h.trick.length;
      p.send({ t: 'play', card: legal[0] });
      await until(() => p.view.hand.trick.length !== before || p.view.hand.tricks.length > 0, 'card played');
      if (h.trick.length === 3) return 'trick-complete';
    } else await sleep(50);
  }
};
await act(0);
check(players[0].view.hand.trump === 'H', 'the wildcard suit is announced to everybody');

// --- play cards illegally
const cur = players[0].view.hand;
const wrong = byId(players[0].view.seats[(cur.turn + 1) % 4].id);
wrong.errors.length = 0;
wrong.send({ t: 'play', card: wrong.view.hand.mine[0] });
await sleep(150);
check(wrong.errors.length > 0, 'playing out of turn is refused');

// --- play out the first trick, following suit; the server awards it on its own timer
for (let k = 0; k < 4; k++) {
  const v = players[0].view;
  const p = byId(v.seats[v.hand.turn].id);
  const h = p.view.hand;
  const led = h.trick[0]?.card.suit;
  const legal = led && h.mine.some((c) => c.suit === led) ? h.mine.filter((c) => c.suit === led) : h.mine;
  const before = h.trick.length;
  p.send({ t: 'play', card: legal[0] });
  await until(() => players[0].view.hand.trick.length === before + 1, 'card shows up for everyone');
}
check(players[0].view.hand.trick.length === 4, 'all four cards of the trick are on the table');
await until(() => players[0].view.hand.tricks.length >= 1, 'trick awarded by the server timer', 8000);
check(players[0].view.hand.tricks[0].plays.length === 4, 'the first trick was awarded with 4 cards');
check(players.every((p) => p.view.hand.sizes.every((s) => s === 12)), 'every seat holds 12 cards after one trick');

// --- Cy drops and comes back with the same token: same seat, same cards
const cy = players[2];
const cyCards = JSON.stringify(cy.view.hand.mine);
const cyToken = cy.token;
cy.ws.close();
await until(() => players[0].view.seats[2].connected === false, 'others see Cy drop');
check(true, 'others are told when a player drops');
const cy2 = new Client(code, 'ignored-name', cyToken);
await until(() => cy2.view, 'Cy rejoins');
check(JSON.stringify(cy2.view.hand.mine) === cyCards, 'Cy gets the same cards back after reconnecting');
check(cy2.view.you === 2, 'Cy gets the same seat back');
await until(() => players[0].view.seats[2].connected === true, 'others see Cy return');
players[2] = cy2;

// --- a stranger cannot take a seat once the game has started
const late = new Client(code, 'Late');
await until(() => late.closed, 'late joiner refused');
check(late.closed.code === 4003, 'joining a game in progress is refused (4003)');

// --- the host replaces a player who dropped
const di = players[3];
di.ws.close();
await until(() => players[0].view.seats[3].connected === false, 'Di drops');
players[0].send({ t: 'kick', id: players[0].view.seats[3].id });
await until(() => players[0].view.seats[3].bot, 'Di replaced by a bot');
check(true, 'the host can hand a dropped player’s seat to a bot');

// --- a guest leaving only frees their own seat (a bot takes over)
players[1].send({ t: 'leave' });
await until(() => players[1].closed, 'Bo leaves');
await until(() => players[0].view.seats[1].bot, 'Bo replaced by a bot');
check(players[0].view.seats.length === 4 && !players[2].closed, 'a guest leaving does not disturb the others');

// --- the host leaving deletes the room for everybody
players[0].send({ t: 'leave' });
await until(() => players[2].closed, 'Cy is sent away');
check(players[2].closed.code === 4006, 'when the host leaves, everybody else is closed out with 4006');
await until(() => tv.closed, 'the spectator is closed out too');
check(tv.closed.code === 4006, 'a spectator is closed out with 4006 when the room is deleted');
const gone = new Client(code, 'Cy', players[2].token);
await until(() => gone.closed, 'the deleted room cannot be joined');
check(gone.closed.code === 4004, 'the deleted room no longer exists (4004)');

for (const p of players) try { p.ws.close(); } catch {}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
