# Bonus Card Game

A modern web app for tracking scores in the **Bonus** card game (4–7 players, 52-card deck).

## Features

- **4 to 7 Players:** Auto-scales Round 1 cards (`13` for 4 players, `10` for 5, `8` for 6, `7` for 7) down to `1`, ending with **Game of 0** (`1` blind card).
- **Hook Rule Validation:** The **Count** column and **Bid Count Validator** warn in **red** if everyone's estimates add up to the round's card count (or `1` in Game of 0).
- **Play-Round Gating:** Actual wins (`Act`) stay locked until all estimates are valid and you click **Play Round** (or **Play**). Other rounds stay locked while a round is in progress.
- **Scoring:** Matching your estimate awards `10 + Actual` points; missing awards your `Actual` score.
- **Two Views:** Switch anytime between **Bento** (live leaderboard, score trend chart, validator gauge, round cards) and **Classic** (full table view).
- **Start page:** the home page offers three choices: **Scoreboard only** (the score-keeper, also at `/scoreboard`), **Play vs Bots** and **Group Play**. The **Exit** button on the scoreboard (it asks first) brings you back to it.
- **Play vs Bots:** Choose **Play vs Bots** on the start page to actually play the game: a real 52-card deck, you pick the cards, 3–6 computer players (Basic, Intermediate or Expert) estimate and play, with animations and the full scorecard (bid / won / points / totals, dealer marker, trick log) tracked automatically. Rules: after the estimates, the player with the highest estimate (the first to estimate on a tie) picks the round's **wildcard suit**; follow suit if you can, otherwise play any card (a pass) or a wildcard, which beats every other suit (the higher wildcard wins), the dealer cannot make the bids add up to the number of tricks, and the last round is a blind one-card round.
- **Refresh-safe:** both game modes survive a page refresh (and pull-to-refresh on phones) and carry on from where they were. Play vs Bots saves its game in your browser for up to 12 hours.
- **Group Play (online, with friends):** Choose **Group Play** on the start page. Create a room, share its link (or its 8-character code), and friends join from their own phones or laptops. The host can add bots to fill empty seats, and start once 4 to 7 players are in. Everyone sees only their own cards; a server deals and checks every move, and a refreshed or dropped player is put back in their seat. See **Group Play setup** below.
- **Auto-Save & Themes:** Player names, scores, view preference, and Light / Black-and-Grey Dark Mode save automatically in your browser.

---

## Group Play setup (one-time, free)

Play vs Bots runs entirely in the browser. **Group Play** also needs a small game server, because the cards must be dealt and the moves checked in one trusted place. It runs on Cloudflare (Workers + Durable Objects, one per room) and costs nothing at this scale. The website itself can stay on Vercel.

```
browser (Vercel site)  ──WebSocket──►  Cloudflare Worker  ──►  one Durable Object per room
```

### Try it on your own computer

```bash
npm install
npm run install:server     # once: installs the server's tools into server/
npm run dev:server         # terminal 1: game server on http://localhost:8787
npm run dev                # terminal 2: the website on http://localhost:4800
```

Open the site, choose **Group Play → Create room**, then open the invite link in a second browser window (or a private window) to be a second player.
To check the server on its own, run `npm --prefix server run smoke` while it is running.

### Put it online

1. Make a free account at https://dash.cloudflare.com (no card needed for the free plan).
2. Deploy the server. The first time, it opens a browser to log in:
   ```bash
   npm run install:server
   npm run deploy:server
   ```
   It prints an address such as `https://bonus-card-game-server.YOURNAME.workers.dev`.
3. In Vercel, open the project, then **Settings → Environment Variables**, and add
   `VITE_GROUP_SERVER_URL` = that address (no trailing slash). Redeploy the site so it picks the value up.
4. Recommended: in `server/wrangler.toml` change `ALLOWED_ORIGINS` from `"*"` to your own site, e.g. `"https://your-game.vercel.app,http://localhost:4800"`, then run `npm run deploy:server` again. This stops other websites from using your server.

Friends then open `https://your-game.vercel.app/room/abcde` (the link the lobby shows) and type a name.

### How it behaves

- Rooms hold 4 to 7 players (people and bots). The host starts the game and moves rounds on. If the host presses **Leave**, the room is deleted: everyone else is sent back to the game menu with a short message.
- Someone who refreshes the page, or loses signal, gets their seat and cards back automatically. If they have dropped out and the table is waiting for them, the host can let a bot take over; a guest who chooses Leave is replaced by a bot straight away.
- A round summary moves on by itself after a minute if the host does not press Next.
- Group bots are Basic or Intermediate (the Expert bot is too heavy for the server).
- **Big-screen view (spectator):** on the Group Play screen choose **Watch**, type the room code, and the screen shows the table read-only: estimates, tricks, the wildcard, scores and the final results, but never a card held in anybody's hand (not even the blind round's single cards, because the players can see that screen). It takes no seat, needs no name, and can join at any time. The lobby also has a **Big-screen view** button, and the address is `/watch/<code>`. Up to 10 screens can watch one room.
- A room nobody has played in for 24 hours is deleted automatically, together with everything stored for it. Nothing is stored about players beyond the name they typed.
- There is no turn timer: a slow player holds up the table (the host can replace a disconnected one).

---

## Easiest Way to Run (Windows — No Coding Needed)

1. **Install Node.js (one-time step):**
   - Go to **https://nodejs.org/** and download the **LTS** installer.
   - Run the installer and click **Next** until it finishes.
2. **Start the app:**
   - Open this folder and double-click **`Start Bonus Game.bat`**.
   - On the very first run, it will automatically install dependencies (~15 seconds) and then open **http://localhost:4800/** in your browser.
   - Keep the black command window open while you play; close it when you are done.

> **Tip for sharing via email or chat:** Use **`bonus-card-game.zip`** (or zip this folder *without* `node_modules`). Whoever receives it just unzips it, installs Node.js once if needed, and double-clicks **`Start Bonus Game.bat`**.

---

## Manual Setup (Windows, Mac, or Linux)

1. Install **Node.js (LTS)** from https://nodejs.org/.
2. Open a terminal inside this folder and run:
   ```bash
   npm install
   npm run dev
   ```
3. Open the link printed in the terminal (usually **http://localhost:4800/**) in your browser.

---

## Optional: Host Online (Zero Setup for Friends)

If you want friends to open it from a normal website link on any phone or laptop without installing anything:

1. Run:
   ```bash
   npm run build
   ```
2. Upload the generated `dist/` folder to any free static host such as **Netlify Drop** (`https://app.netlify.com/drop`), **Vercel**, or **Cloudflare Pages**.

---

## Automated Tests

The game rules have automated tests (scoring, the forbidden bid total, the Actual limits, the dealer rotation, keyboard number entry, and whole random games played by the demo).

```bash
npm test          # run all tests once
npm run test:watch   # re-run automatically while you edit
```

The tests live next to the code in `src/game/*.test.ts`.
