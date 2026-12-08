import type { CSSProperties } from 'react';
import { SuitIcon } from './SuitIcon';
import { isRedSuit, rankLabel, SUIT_SYMBOL, type Card } from './cards';

interface PlayingCardProps {
  card?: Card;
  faceDown?: boolean;
  className?: string;
  style?: CSSProperties;
  ref?: (el: HTMLDivElement | null) => void;
}

/** A standard playing card face (or its back). Size comes from the --cw CSS variable of its parent. */
export function PlayingCard({ card, faceDown, className = '', style, ref }: PlayingCardProps) {
  if (faceDown || !card) {
    return <div ref={ref} className={`pc pc-back ${className}`} style={style} aria-label="Face-down card"><span className="pc-back-in" /></div>;
  }
  const sym = SUIT_SYMBOL[card.suit];
  const label = rankLabel(card.rank);
  return (
    <div
      ref={ref}
      className={`pc ${isRedSuit(card.suit) ? 'is-red' : ''} ${className}`}
      style={style}
      aria-label={`${label} of ${sym}`}
    >
      <span className="pc-corner pc-tl"><b>{label}</b><i><SuitIcon suit={card.suit} /></i></span>
      <span className="pc-pip"><SuitIcon suit={card.suit} /></span>
      <span className="pc-corner pc-br"><b>{label}</b><i><SuitIcon suit={card.suit} /></i></span>
    </div>
  );
}
