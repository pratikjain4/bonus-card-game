// A one-screen "how it works" with a tiny animated example, shown once to a new player before their first game.
import { useEffect, useState } from 'react';
import { PlayingCard } from './PlayingCard';
import { SuitIcon } from './SuitIcon';
import type { Card, Suit } from './cards';

const SEEN_KEY = 'bonus-howitworks-seen';
// Shown once per calendar day (local time): we store today's date and compare.
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
export const hasSeenHowItWorks = () => {
  try { const v = localStorage.getItem(SEEN_KEY); return v === today(); } catch { return true; }
};
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, today()); } catch { /* private mode: it just shows again */ } };

const HAND: Card[] = [
  { suit: 'S', rank: 14 }, { suit: 'H', rank: 13 }, { suit: 'H', rank: 9 }, { suit: 'C', rank: 7 }, { suit: 'D', rank: 4 },
];
const TRICK: { who: string; card: Card; win?: boolean }[] = [
  { who: 'Ann', card: { suit: 'S', rank: 12 } },
  { who: 'Bo', card: { suit: 'S', rank: 14 } },
  { who: 'You', card: { suit: 'H', rank: 3 }, win: true },
  { who: 'Cy', card: { suit: 'S', rank: 9 } },
];
const SUIT_ORDER: Suit[] = ['S', 'H', 'C', 'D'];

const STEPS = [
  { title: '1 · Estimate', text: 'Look at your cards and say how many tricks you think you will win.' },
  { title: '2 · Wildcard', text: 'The highest estimate picks the wildcard suit. It beats every other suit.' },
  { title: '3 · Play', text: 'Take turns playing a card. The best card wins the trick. Win exactly as many as you estimated for +10 bonus points.' },
];

export function HowItWorks({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const last = step === STEPS.length - 1;
  // it plays by itself (one step every 4.5 s); the buttons let a quick reader move on
  useEffect(() => {
    if (last) return;
    const id = window.setTimeout(() => setStep((s) => s + 1), 4500);
    return () => window.clearTimeout(id);
  }, [step, last]);
  const finish = () => { markSeen(); onDone(); };

  // keyboard: Enter, Space or → for the next step (and to finish), Esc to skip
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape') { e.preventDefault(); finish(); }
      else if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); if (last) finish(); else setStep((x) => x + 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [last]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="hiw" role="dialog" aria-modal="true" aria-label="How it works">
      <div className="hiw-card">
        <h2>How it works</h2>
        <div className="hiw-stage" key={step}>
          {step === 0 && (
            <div className="hiw-est">
              <div className="hiw-hand" style={{ ['--cw' as string]: '40px' }}>
                {HAND.map((c, i) => <PlayingCard key={i} card={c} />)}
              </div>
              <div className="hiw-chip">Estimate <b>2</b></div>
            </div>
          )}
          {step === 1 && (
            <div className="hiw-wild">
              <div className="hiw-suits">
                {SUIT_ORDER.map((s) => (
                  <span key={s} className={`hiw-suit ${s === 'H' ? 'is-pick' : ''} ${s === 'H' || s === 'D' ? 'is-red' : ''}`}><SuitIcon suit={s} /></span>
                ))}
              </div>
              <div className="hiw-chip">Wildcard <b className="is-red"><SuitIcon suit="H" /></b></div>
            </div>
          )}
          {step === 2 && (
            <div className="hiw-play" style={{ ['--cw' as string]: '44px' }}>
              <div className="hiw-trick">
                {TRICK.map((t, i) => (
                  <div key={t.who} className={`hiw-played ${t.win ? 'is-win' : ''}`} style={{ ['--i' as string]: i }}>
                    <PlayingCard card={t.card} />
                    <small>{t.who}</small>
                    {t.win && <em>Wins!</em>}
                  </div>
                ))}
              </div>
              <div className="hiw-chip is-bonus">Estimate 2 · won 2 <b>+10</b></div>
            </div>
          )}
        </div>
        <h3>{STEPS[step].title}</h3>
        <p>{STEPS[step].text}</p>
        <div className="hiw-dots" aria-hidden="true">{STEPS.map((_, i) => <span key={i} className={i === step ? 'on' : ''} />)}</div>
        <div className="hiw-actions">
          {!last && <button type="button" className="pg-btn" onClick={finish}>Skip</button>}
          <button type="button" className="pg-btn primary" onClick={last ? finish : () => setStep(step + 1)}>{last ? 'Got it, let’s play' : 'Next'}</button>
        </div>
      </div>
    </div>
  );
}
