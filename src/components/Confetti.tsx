import { useMemo, type CSSProperties } from 'react';

// Soft, slightly muted colors so it feels like a celebration, not a firework show.
const COLORS = ['#f59e0b', '#fbbf24', '#3b82f6', '#60a5fa', '#10b981', '#ec4899', '#a855f7'];
// the winner bursts lean gold
const GOLDS = ['#f59e0b', '#fbbf24', '#fcd34d', '#f59e0b', '#fde68a', '#60a5fa', '#ec4899'];

export interface ConfettiBurst {
  x: number; // px from the left of the window
  y: number; // px from the top of the window
}

interface ConfettiProps {
  active: boolean;
  /** falling pieces (two gentle waves) */
  count?: number;
  /** small bursts popping out of these points (the winner's card(s)) */
  bursts?: ConfettiBurst[];
}

/** Pure-CSS confetti: a falling shower plus little bursts from the winner. No interaction. */
export function Confetti({ active, count = 56, bursts = [] }: ConfettiProps) {
  const falling = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const size = 6 + Math.random() * 6;
        const secondWave = i >= count / 2;
        return {
          id: i,
          left: 3 + Math.random() * 94,
          size,
          round: Math.random() < 0.3,
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          delay: (secondWave ? 1.4 : 0) + Math.random() * 0.9,
          duration: 2.7 + Math.random() * 1.5,
          drift: (Math.random() - 0.5) * 150,
          spin: (Math.random() < 0.5 ? -1 : 1) * (180 + Math.random() * 360),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [count, active],
  );

  const popped = useMemo(
    () =>
      bursts.flatMap((b, bi) =>
        Array.from({ length: 30 }, (_, i) => {
          const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5; // mostly upward fan
          const dist = 80 + Math.random() * 170;
          const second = i >= 18; // a smaller second pop a moment later
          return {
            id: `${bi}-${i}`,
            x: b.x,
            y: b.y,
            size: 5 + Math.random() * 6,
            round: Math.random() < 0.35,
            color: GOLDS[Math.floor(Math.random() * GOLDS.length)],
            delay: (second ? 1.2 : 0.15) + Math.random() * 0.25,
            duration: 1.7 + Math.random() * 0.9,
            dx: Math.cos(angle) * dist,
            dy: Math.sin(angle) * dist,
            fall: 90 + Math.random() * 120,
            spin: (Math.random() < 0.5 ? -1 : 1) * (200 + Math.random() * 400),
          };
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(bursts), active],
  );

  if (!active) return null;
  return (
    <div className="confetti" aria-hidden="true">
      {falling.map((p) => (
        <span
          key={p.id}
          className="confetti-piece"
          style={
            {
              left: `${p.left}%`,
              width: p.size,
              height: p.round ? p.size : p.size * 0.55,
              borderRadius: p.round ? '50%' : 2,
              background: p.color,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              ['--drift' as string]: `${p.drift}px`,
              ['--spin' as string]: `${p.spin}deg`,
            } as CSSProperties
          }
        />
      ))}
      {popped.map((p) => (
        <span
          key={p.id}
          className="confetti-pop"
          style={
            {
              left: p.x,
              top: p.y,
              width: p.size,
              height: p.round ? p.size : p.size * 0.55,
              borderRadius: p.round ? '50%' : 2,
              background: p.color,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              ['--dx' as string]: `${p.dx}px`,
              ['--dy' as string]: `${p.dy}px`,
              ['--fall' as string]: `${p.fall}px`,
              ['--spin' as string]: `${p.spin}deg`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
