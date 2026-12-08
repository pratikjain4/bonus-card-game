// A round colour dot; tapping it opens a 3 x 3 grid of colours. Colours in `taken` belong to someone else and cannot be picked.
import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { PLAYER_COLORS } from '../game/bonusRules';

export function ColorPicker({
  value,
  taken = [],
  onPick,
  align = 'right',
  size = 40,
}: {
  value: string;
  taken?: string[];
  onPick: (color: string) => void;
  /** which edge of the dot the popup lines up with */
  align?: 'left' | 'right';
  size?: number;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  return (
    <div className="pg-colorpick" ref={box}>
      <button
        type="button"
        className="pg-sw-trigger"
        style={{ background: value, width: size, height: size }}
        title="Choose your colour"
        aria-label="Choose your colour"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      />
      {open && (
        <div className={`pg-sw-pop is-${align}`} role="radiogroup" aria-label="Your colour">
          {PLAYER_COLORS.map((c) => {
            const used = taken.includes(c);
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={value === c}
                aria-label={used ? 'Taken' : 'Colour'}
                disabled={used}
                className={`pg-swatch ${value === c ? 'is-on' : ''}`}
                style={{ background: c }}
                onClick={() => { onPick(c); setOpen(false); }}
              >
                {value === c && <Check size={14} strokeWidth={3} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
