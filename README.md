# Bonus Card Game

A modern web app for tracking scores in the **Bonus** card game (4–7 players, 52-card deck).

## Features

- **4 to 7 Players:** Auto-scales Round 1 cards (`13` for 4 players, `10` for 5, `8` for 6, `7` for 7) down to `1`, ending with **Game of 0** (`1` blind card).
- **Hook Rule Validation:** The **Count** column and **Bid Count Validator** warn in **red** if everyone's estimates add up to the round's card count (or `1` in Game of 0).
- **Play-Round Gating:** Actual wins (`Act`) stay locked until all estimates are valid and you click **Play Round** (or **Play**). Other rounds stay locked while a round is in progress.
- **Scoring:** Matching your estimate awards `10 + Actual` points; missing awards your `Actual` score.
- **Two Views:** Switch anytime between **Bento** (live leaderboard, score trend chart, validator gauge, round cards) and **Classic** (full table view).
- **Play vs Bots:** Tap **Play vs Bots** (next to New Game) to actually play the game: a real 52-card deck, you pick the cards, 3–6 computer players (Basic, Intermediate or Expert) estimate and play, with animations and the full scorecard (bid / won / points / totals, dealer marker, trick log) tracked automatically. Rules: after the estimates, the player with the highest estimate (the first to estimate on a tie) picks the round's **wildcard suit**; follow suit if you can, otherwise play any card (a pass) or a wildcard, which beats every other suit (the higher wildcard wins), the dealer cannot make the bids add up to the number of tricks, and the last round is a blind one-card round.
- **Auto-Save & Themes:** Player names, scores, view preference, and Light / Black-and-Grey Dark Mode save automatically in your browser.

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
