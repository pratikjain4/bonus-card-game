import { VERSION_LABEL } from '../version';
import {
  calculateRoundScore,
  getMedalTier,
  isExactEstimateHit,
  Player,
  RoundData,
} from './bonusRules';

const SCALE = 2; // 2x pixel density for a crisp, shareable image
const FONT = "'Inter', 'Segoe UI', system-ui, sans-serif";

// Same look as the app: only the winner's card is gold; 2nd / 3rd keep a regular card and
// get a small "2nd" / "3rd" badge. Players stay in their fixed seating order.
const WINNER = { fill: '#fde68a', fillSoft: '#fef3c7', stroke: '#f59e0b', text: '#92400e', badge: '#fbd98a' };
const BADGE = {
  silver: { fill: '#e2e8f0', text: '#334155', label: '2nd' },
  bronze: { fill: '#f6e1d3', text: '#9a3412', label: '3rd' },
} as const;

const FALLBACK_DOT = '#94a3b8';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Player color dot with the same white ring + thin outline as the app. */
function drawDot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  color: string | undefined,
  radius = 8,
) {
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 3, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 2, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = color ?? FALLBACK_DOT;
  ctx.fill();
}

/** Small crown icon (the winner's badge). */
function drawCrown(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.save();
  ctx.strokeStyle = WINNER.text;
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy + 5);
  ctx.lineTo(cx - 9, cy - 5);
  ctx.lineTo(cx - 4, cy);
  ctx.lineTo(cx, cy - 7);
  ctx.lineTo(cx + 4, cy);
  ctx.lineTo(cx + 9, cy - 5);
  ctx.lineTo(cx + 8, cy + 5);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy + 8);
  ctx.lineTo(cx + 8, cy + 8);
  ctx.stroke();
  ctx.restore();
}

/** Renders the final results to a PNG data URL. */
export function renderResultsImage(
  players: Player[],
  rounds: RoundData[],
  isDemo = false,
): string {
  const name = (p: Player, i: number) => p.name.trim() || `Player ${i + 1}`;

  const totals = players.map((p) =>
    rounds.reduce(
      (sum, r) =>
        sum +
        (calculateRoundScore(
          r.entries[p.id]?.estimate ?? null,
          r.entries[p.id]?.actual ?? null,
        ) ?? 0),
      0,
    ),
  );
  const hits = players.map(
    (p) =>
      rounds.filter((r) =>
        isExactEstimateHit(r.entries[p.id]?.estimate, r.entries[p.id]?.actual),
      ).length,
  );
  const topScore = Math.max(0, ...totals);
  const winners = players
    .map((p, i) => ({ p, i }))
    .filter(({ i }) => totals[i] === topScore)
    .map(({ p, i }) => name(p, i));

  const W = 1400;
  const PAD = 40;
  const gameColW = 90;
  const playerColW = (W - PAD * 2 - gameColW) / players.length;
  const rowH = 44;
  const headH = 74;
  const cardH = 96;
  const titleH = 164;
  // page 1 (results) is `baseH` tall; the score progression chart is a second "page" below it
  const baseH =
    titleH + cardH + 30 + headH + rounds.length * rowH + rowH + PAD + 24;
  const chartPageH = 720;
  const footerH = 44;
  const H = baseH + chartPageH + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  // Background
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, W, H);

  // Title
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 34px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillText('Bonus — Final Results', PAD, 62);
  ctx.font = `500 16px ${FONT}`;
  ctx.fillStyle = '#64748b';
  ctx.fillText(
    `${new Date().toLocaleString(undefined, {
      dateStyle: 'full',
      timeStyle: 'short',
    })}  •  ${players.length} players  •  ${rounds.length} rounds`,
    PAD,
    90,
  );
  if (topScore > 0) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#92400e';
    ctx.font = `800 18px ${FONT}`;
    ctx.fillText(
      `Winner: ${winners.join(' & ')} (${topScore} points)`,
      W - PAD,
      62,
    );
  }

  // Game progress bar (flat, soft blue) — complete at the end of the game
  const completed = rounds.filter((r) => r.completed).length;
  const barY = 126;
  const barW = W - PAD * 2;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 13px ${FONT}`;
  ctx.fillText(isDemo ? 'Demo Game progress' : 'Game progress', PAD, barY - 6);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#475569';
  ctx.font = `700 12px ${FONT}`;
  ctx.fillText(
    `${completed} / ${rounds.length} rounds · ${Math.round(
      (completed / Math.max(1, rounds.length)) * 100,
    )}%`,
    W - PAD,
    barY - 6,
  );
  ctx.fillStyle = '#e2e8f0';
  roundRect(ctx, PAD, barY, barW, 8, 3);
  ctx.fill();
  const fillW = barW * (completed / Math.max(1, rounds.length));
  if (fillW > 0) {
    const grad = ctx.createLinearGradient(PAD, 0, PAD + barW, 0);
    grad.addColorStop(0, '#5aa2f5');
    grad.addColorStop(1, '#2f7de8');
    ctx.fillStyle = grad;
    roundRect(ctx, PAD, barY, fillW, 8, 3);
    ctx.fill();
  }

  // Player cards — fixed seating order; winner in gold, 2nd / 3rd as small text badges
  const cardGap = 14;
  const cardW = (W - PAD * 2 - cardGap * (players.length - 1)) / players.length;
  const cardY = titleH;
  players.forEach((p, i) => {
    const tier = totals[i] > 0 ? getMedalTier(totals[i], totals) : null;
    const isWinner = tier === 'gold';
    const x = PAD + i * (cardW + cardGap);
    if (isWinner) {
      const g = ctx.createLinearGradient(x, cardY, x + cardW, cardY + cardH);
      g.addColorStop(0, WINNER.fillSoft);
      g.addColorStop(1, WINNER.fill);
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = '#ffffff';
    }
    ctx.strokeStyle = isWinner ? WINNER.stroke : '#e2e8f0';
    ctx.lineWidth = 2;
    roundRect(ctx, x, cardY, cardW, cardH, 14);
    ctx.fill();
    ctx.stroke();

    // rank badge, top right: crown for the winner, "2nd" / "3rd" as text
    if (isWinner || tier === 'silver' || tier === 'bronze') {
      const badgeW = isWinner ? 34 : 38;
      const bx = x + cardW - 16 - badgeW;
      const by = cardY + 14;
      ctx.fillStyle = isWinner ? WINNER.badge : BADGE[tier as 'silver' | 'bronze'].fill;
      roundRect(ctx, bx, by, badgeW, 26, 8);
      ctx.fill();
      if (isWinner) {
        drawCrown(ctx, bx + badgeW / 2, by + 12);
      } else {
        const b2 = BADGE[tier as 'silver' | 'bronze'];
        ctx.fillStyle = b2.text;
        ctx.font = `800 12px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(b2.label, bx + badgeW / 2, by + 17);
      }
    }

    drawDot(ctx, x + 28, cardY + 34, p.color, 8);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${players.length > 5 ? 17 : 20}px ${FONT}`;
    ctx.fillText(name(p, i), x + 50, cardY + 40, cardW - 62 - 44);
    const dense = players.length > 5;
    const noteText = `( ${hits[i]} Bonus )`;
    ctx.font = `600 ${dense ? 11 : 13}px ${FONT}`;
    const noteW = ctx.measureText(noteText).width;
    ctx.fillStyle = isWinner ? WINNER.text : '#0f172a';
    ctx.font = `800 ${dense ? 17 : 24}px ${FONT}`;
    ctx.fillText(`${totals[i]} points`, x + 18, cardY + 78, cardW - 18 - 16 - noteW - 8);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748b';
    ctx.font = `600 ${dense ? 11 : 13}px ${FONT}`;
    ctx.fillText(noteText, x + cardW - 16, cardY + 78);
  });

  // Score table
  const tableTop = titleH + cardH + 30;
  const tableW = W - PAD * 2;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  roundRect(ctx, PAD, tableTop, tableW, headH + (rounds.length + 1) * rowH, 14);
  ctx.fill();
  ctx.stroke();

  // header: dot + name, then Estimate / Actual / Points labels
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 15px ${FONT}`;
  ctx.fillText('Game of', PAD + gameColW / 2, tableTop + 40);
  const subW = (playerColW - 20) / 3;
  players.forEach((p, i) => {
    const colX = PAD + gameColW + i * playerColW;
    const cx = colX + playerColW / 2;
    const label = name(p, i);
    ctx.font = `700 15px ${FONT}`;
    const tw = Math.min(ctx.measureText(label).width, playerColW - 60);
    const groupW = 22 + 10 + tw;
    const startX = cx - groupW / 2;
    drawDot(ctx, startX + 8, tableTop + 25, p.color, 7);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(label, startX + 32, tableTop + 30, playerColW - 60);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 11px ${FONT}`;
    ['Estimate', 'Actual', 'Points'].forEach((t, k) => {
      ctx.fillText(t, colX + 10 + subW * k + subW / 2, tableTop + 58);
    });
  });
  ctx.strokeStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.moveTo(PAD, tableTop + headH);
  ctx.lineTo(PAD + tableW, tableTop + headH);
  ctx.stroke();

  // rows
  rounds.forEach((round, ri) => {
    const y = tableTop + headH + ri * rowH;
    if (ri % 2 === 1) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(PAD + 1, y, tableW - 2, rowH);
    }
    ctx.fillStyle = '#1d4ed8';
    ctx.font = `800 16px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(round.cards), PAD + gameColW / 2, y + 28);

    players.forEach((p, i) => {
      const e = round.entries[p.id];
      const score = calculateRoundScore(e?.estimate ?? null, e?.actual ?? null);
      const hit = isExactEstimateHit(e?.estimate, e?.actual);
      const colX = PAD + gameColW + i * playerColW;
      if (hit) {
        ctx.fillStyle = '#dcfce7';
        roundRect(ctx, colX + 6, y + 5, playerColW - 12, rowH - 10, 8);
        ctx.fill();
      }
      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748b';
      ctx.font = `500 14px ${FONT}`;
      ctx.fillText(
        e?.estimate === null || e?.estimate === undefined ? '–' : String(e.estimate),
        colX + 10 + subW * 0.5,
        y + 28,
      );
      ctx.fillText(
        e?.actual === null || e?.actual === undefined ? '–' : String(e.actual),
        colX + 10 + subW * 1.5,
        y + 28,
      );
      ctx.fillStyle = hit ? '#15803d' : '#0f172a';
      ctx.font = `800 16px ${FONT}`;
      ctx.fillText(
        score === null ? '–' : `+${score}`,
        colX + 10 + subW * 2.5,
        y + 28,
      );
    });
  });

  // totals row
  const ty = tableTop + headH + rounds.length * rowH;
  ctx.strokeStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.moveTo(PAD, ty);
  ctx.lineTo(PAD + tableW, ty);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 15px ${FONT}`;
  ctx.fillText('Total', PAD + gameColW / 2, ty + 29);
  players.forEach((_, i) => {
    const cx = PAD + gameColW + i * playerColW + playerColW / 2;
    const isWinner = totals[i] > 0 && getMedalTier(totals[i], totals) === 'gold';
    const totalText = String(totals[i]);
    const noteText = `( ${hits[i]} Bonus )`;
    ctx.font = `800 20px ${FONT}`;
    const tw = ctx.measureText(totalText).width;
    const boxW = tw + 28;
    ctx.font = `600 12px ${FONT}`;
    const nw = ctx.measureText(noteText).width;
    const gap = 10;
    const startX = cx - (boxW + gap + nw) / 2;
    // the total in its small box (gold for the winner)
    ctx.fillStyle = isWinner ? WINNER.fill : '#ffffff';
    ctx.strokeStyle = isWinner ? WINNER.stroke : '#e2e8f0';
    ctx.lineWidth = 1.5;
    roundRect(ctx, startX, ty + 8, boxW, 34, 10);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = isWinner ? WINNER.text : '#0f172a';
    ctx.font = `800 20px ${FONT}`;
    ctx.fillText(totalText, startX + boxW / 2, ty + 32);
    // the bonus count beside it, smaller and outside the box
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText(noteText, startX + boxW + gap, ty + 29);
  });

  // vertical separators: between "Game of" and the first player, and between players
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.3;
  const tableBottom = tableTop + headH + (rounds.length + 1) * rowH;
  for (let i = 0; i < players.length; i++) {
    const lx = PAD + gameColW + i * playerColW;
    ctx.beginPath();
    ctx.moveTo(lx, tableTop + 1);
    ctx.lineTo(lx, tableBottom - 1);
    ctx.stroke();
  }

  // footer
  ctx.textAlign = 'left';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `500 12px ${FONT}`;
  ctx.fillText(
    'Green = exact match (10 + actual points). ( N Bonus ) = number of exact matches. The winner is in gold; 2nd and 3rd are labelled.',
    PAD,
    baseH - 18,
  );

  // ---------------------------------------------------------------
  // Page 2: score progression (the same chart as in the app)
  // ---------------------------------------------------------------
  const py = baseH;
  ctx.save();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(PAD, py - 4);
  ctx.lineTo(W - PAD, py - 4);
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 30px ${FONT}`;
  ctx.fillText('Bonus — Score Progression', PAD, py + 62);
  ctx.fillStyle = '#64748b';
  ctx.font = `500 16px ${FONT}`;
  ctx.fillText(
    `Total points after each finished round  •  ${players.length} players  •  ${rounds.length} rounds`,
    PAD,
    py + 90,
  );

  const cTop = py + 118;
  const cH = 510;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  roundRect(ctx, PAD, cTop, W - PAD * 2, cH, 14);
  ctx.fill();
  ctx.stroke();

  // running total per player after each round
  const running = players.map(() => 0);
  const series = players.map(() => [0]);
  rounds.forEach((r) => {
    players.forEach((pl, i) => {
      running[i] +=
        calculateRoundScore(
          r.entries[pl.id]?.estimate ?? null,
          r.entries[pl.id]?.actual ?? null,
        ) ?? 0;
      series[i].push(running[i]);
    });
  });
  const steps = Math.max(1, rounds.length);
  const yTop = Math.ceil(Math.max(20, ...running) / 10) * 10;
  const pL = PAD + 78;
  const pR = W - PAD - 40;
  const pT = cTop + 36;
  const pB = cTop + cH - 138;
  const X = (i: number) => pL + (i / steps) * (pR - pL);
  const Y = (v: number) => pB - (v / yTop) * (pB - pT);

  // horizontal grid + score labels
  ctx.font = `500 14px ${FONT}`;
  for (let g = 0; g <= 5; g++) {
    const v = Math.round((yTop / 5) * g);
    ctx.strokeStyle = g === 0 ? '#cbd5e1' : '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pL, Y(v));
    ctx.lineTo(pR, Y(v));
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(String(v), pL - 14, Y(v) + 5);
  }
  // round labels along the bottom
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `500 14px ${FONT}`;
  ctx.fillText('Start', X(0), pB + 26);
  rounds.forEach((r, i) => ctx.fillText(String(r.cards), X(i + 1), pB + 26));
  ctx.font = `600 13px ${FONT}`;
  ctx.fillText('Game of (cards)', (pL + pR) / 2, pB + 52);

  // one line per player (the winner a little thicker)
  const topTotal = Math.max(...running);
  players.forEach((pl, i) => {
    const color = pl.color ?? FALLBACK_DOT;
    ctx.strokeStyle = color;
    ctx.lineWidth = running[i] === topTotal ? 4.2 : 3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    series[i].forEach((v, k) => (k === 0 ? ctx.moveTo(X(k), Y(v)) : ctx.lineTo(X(k), Y(v))));
    ctx.stroke();
    ctx.fillStyle = color;
    series[i].forEach((v, k) => {
      ctx.beginPath();
      ctx.arc(X(k), Y(v), 3.6, 0, Math.PI * 2);
      ctx.fill();
    });
  });

  // legend: color dot, name and final total
  ctx.font = `700 16px ${FONT}`;
  const legend = players.map((pl, i) => {
    const label = name(pl, i);
    const total = `${running[i]}`;
    const wText = ctx.measureText(label).width;
    const wTotal = ctx.measureText(total).width;
    return { pl, label, total, w: 26 + wText + 10 + wTotal };
  });
  const gapL = 30;
  const legendW = legend.reduce((a, l) => a + l.w, 0) + gapL * (legend.length - 1);
  let lx = (W - legendW) / 2;
  const ly = cTop + cH - 36;
  legend.forEach((l) => {
    drawDot(ctx, lx + 8, ly - 5, l.pl.color, 6);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 16px ${FONT}`;
    ctx.fillText(l.label, lx + 26, ly);
    const nameW = ctx.measureText(l.label).width;
    ctx.fillStyle = '#64748b';
    ctx.font = `800 16px ${FONT}`;
    ctx.fillText(l.total, lx + 26 + nameW + 10, ly);
    lx += l.w + gapL;
  });

  ctx.textAlign = 'left';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `500 12px ${FONT}`;
  ctx.fillText(
    'Each line is a player’s running total after every finished round; the winner’s line is a little thicker.',
    PAD,
    H - footerH - 18,
  );

  // app footer
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD, H - footerH);
  ctx.lineTo(W - PAD, H - footerH);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `500 13px ${FONT}`;
  ctx.fillText(
    `© ${new Date().getFullYear()} Bonus Card Game by PJ4 · ${VERSION_LABEL}`,
    W / 2,
    H - 16,
  );
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png');
}

export function downloadResultsImage(
  players: Player[],
  rounds: RoundData[],
  isDemo = false,
) {
  const url = renderResultsImage(players, rounds, isDemo);
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  const a = document.createElement('a');
  a.href = url;
  a.download = `bonus-results-${stamp}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
