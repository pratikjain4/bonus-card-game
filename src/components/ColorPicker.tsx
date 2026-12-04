import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface ColorPickerProps {
  /** the player's current color */
  color?: string;
  /** colors the player may pick (colors other players have taken are left out) */
  options: string[];
  onChange: (color: string) => void;
  /** class of the colored dot shown on the button */
  dotClassName: string;
  label: string;
  /** Locked: shows the color but cannot be changed. */
  disabled?: boolean;
}

/** A color dot that opens a small 3-column grid of the colors still free. */
export function ColorPicker({ color, options, onChange, dotClassName, label, disabled = false }: ColorPickerProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const width = popRef.current?.offsetWidth ?? 150;
    const height = popRef.current?.offsetHeight ?? 180;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), window.innerWidth - width - 8);
    const below = r.bottom + 8;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, r.top - height - 8) : below;
    setPos({ left, top });
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const dismiss = () => setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', dismiss);
    window.addEventListener('scroll', dismiss, true);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('scroll', dismiss, true);
    };
  }, [open]);

  if (disabled) {
    return (
      <span
        className={dotClassName}
        style={{ background: color }}
        title="Colors are locked once the game has started"
        aria-hidden="true"
      />
    );
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="color-pick-btn"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Change color"
        onClick={() => setOpen((o) => !o)}
      >
        <span className={dotClassName} style={{ background: color }} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div
            ref={popRef}
            className="color-pop"
            role="dialog"
            aria-label="Choose a color"
            style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
          >
            <div className="color-grid">
              {options.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`color-swatch ${c === color ? 'is-selected' : ''}`}
                  style={{ background: c }}
                  aria-label={`Color ${c}`}
                  aria-pressed={c === color}
                  onClick={() => {
                    onChange(c);
                    setOpen(false);
                  }}
                />
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
