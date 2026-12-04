import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus } from 'lucide-react';
import { playAlert } from '../game/sound';
import {
  DigitBuffer,
  handleNumericPickerKeyDown,
} from '../game/keyboardInput';

interface BentoStepperProps {
  label: string;
  value: number | null;
  max: number;
  onChange: (next: number | null) => void;
  ariaLabel: string;
  isEstimate?: boolean;
  isDealer?: boolean;
  hideLabel?: boolean;
  compact?: boolean;
  disabled?: boolean;
  /** Show the value as a plain box (no -/+ buttons or picker). */
  readOnly?: boolean;
  /** Tooltip shown while disabled (overrides the default hint). */
  disabledHint?: string;
  valueRef?: (el: HTMLButtonElement | null) => void;
  onTab?: (shiftKey: boolean) => boolean;
  /** A number that cannot be chosen (greyed out in the picker, skipped by the steppers). */
  blockedValue?: number | null;
}

interface MenuPosition {
  top: number;
  left: number;
  openUpward: boolean;
}

export function BentoStepper({
  label,
  value,
  max,
  onChange,
  ariaLabel,
  isEstimate = false,
  isDealer = false,
  hideLabel = false,
  compact = false,
  disabled = false,
  readOnly = false,
  disabledHint,
  valueRef,
  onTab,
  blockedValue = null,
}: BentoStepperProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPosition>({
    top: 0,
    left: 0,
    openUpward: false,
  });

  const valueBtnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const digitBufferRef = useRef<DigitBuffer | null>(null);
  const options = Array.from({ length: max + 1 }, (_, i) => i);

  useLayoutEffect(() => {
    if (!open || !valueBtnRef.current) return;
    const rect = valueBtnRef.current.getBoundingClientRect();
    const menuWidth = 176;
    const estimatedHeight =
      options.length <= 4 ? 86 : options.length <= 8 ? 124 : 168;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward =
      spaceBelow < estimatedHeight + 12 && rect.top > estimatedHeight;
    const rawLeft = rect.left + rect.width / 2 - menuWidth / 2;
    const clampedLeft = Math.max(
      8,
      Math.min(rawLeft, window.innerWidth - menuWidth - 8),
    );

    setPos({
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      left: clampedLeft,
      openUpward,
    });
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        valueBtnRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        valueBtnRef.current?.focus();
      }
    };

    const handleScrollOrResize = () => setOpen(false);

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  const handleDecrement = () => {
    if (disabled || value === null) return;
    if (value <= 0) {
      onChange(null);
      return;
    }
    let prev = value - 1;
    if (prev === blockedValue) prev -= 1; // skip the blocked number
    onChange(prev < 0 ? null : prev);
  };

  // next value up, skipping the blocked number (null when there is none)
  const nextUp = (() => {
    if (value !== null && value >= max) return null;
    let n = value === null ? 0 : value + 1;
    if (n === blockedValue) n += 1;
    return n <= max ? n : null;
  })();

  const handleIncrement = () => {
    if (disabled || nextUp === null) return;
    onChange(nextUp);
  };

  if (readOnly) {
    return (
      <div
        className={`bento-stepper-group ${isEstimate ? 'is-estimate' : ''} ${
          compact ? 'is-compact' : ''
        } is-readonly`}
      >
        {!hideLabel && <span className="bento-stepper-label">{label}</span>}
        <div
          className={`bento-stepper-pill is-readonly ${
            isDealer ? 'is-dealer-pill' : ''
          }`}
          role="img"
          aria-label={`${ariaLabel}: ${value === null ? 'none' : value}`}
        >
          <span className="bento-static-val mono">{value === null ? '—' : value}</span>
          {isDealer && (
            <span className="dealer-mini-badge" title="Dealer for this round">
              D
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`bento-stepper-group ${isEstimate ? 'is-estimate' : ''} ${
        compact ? 'is-compact' : ''
      } ${disabled ? 'is-disabled' : ''}`}
    >
      {!hideLabel && <span className="bento-stepper-label">{label}</span>}
      <div
        className={`bento-stepper-pill ${
          isDealer ? 'is-dealer-pill' : ''
        } ${value !== null && !disabled ? 'is-done' : ''}`}
      >
        <button
          type="button"
          tabIndex={-1}
          className="bento-step-btn"
          aria-label={`Decrease ${ariaLabel}`}
          disabled={disabled || value === null}
          onClick={handleDecrement}
        >
          <Minus size={12} />
        </button>

        <button
          ref={(el) => {
            valueBtnRef.current = el;
            valueRef?.(el);
          }}
          type="button"
          role="combobox"
          disabled={disabled}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label={ariaLabel}
          className={`bento-step-val mono ${value === null ? 'is-empty' : ''}`}
          title={
            disabled
              ? disabledHint
                ? disabledHint
                : label === 'Actual'
                ? 'Click Play after all estimates to enter actuals'
                : 'Estimates locked'
              : 'Type a number or click to pick'
          }
          onClick={() => {
            if (!disabled) setOpen((prev) => !prev);
          }}
          onKeyDown={(e) => {
            handleNumericPickerKeyDown({
              e,
              disabled,
              value,
              max,
              digitBufferRef,
              onChange,
              onClosePopover: () => setOpen(false),
              onTab,
              onInvalid: playAlert,
              blocked: blockedValue,
            });
          }}
        >
          {value === null ? '—' : value}
        </button>

        <button
          type="button"
          tabIndex={-1}
          className="bento-step-btn"
          aria-label={`Increase ${ariaLabel}`}
          disabled={disabled || nextUp === null}
          onClick={handleIncrement}
        >
          <Plus size={12} />
        </button>

        {isDealer && (
          <span className="dealer-mini-badge" title="Dealer for this round">
            D
          </span>
        )}
      </div>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            className={`number-popover ${isEstimate ? 'is-estimate' : ''} ${
              pos.openUpward ? 'open-upward' : ''
            }`}
            style={{ top: pos.top, left: pos.left }}
          >
            <div className="number-popover-grid">
              {options.map((n) => {
                const isSelected = value === n;
                const isBlocked = blockedValue === n;
                return (
                  <button
                    key={n}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={isBlocked}
                    title={
                      isBlocked
                        ? `Not allowed: the bids would total ${max}`
                        : undefined
                    }
                    className={`number-option mono ${
                      isSelected ? 'is-selected' : ''
                    } ${isBlocked ? 'is-blocked' : ''}`}
                    onClick={() => {
                      onChange(n);
                      setOpen(false);
                    }}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
            {value !== null && (
              <button
                type="button"
                className="number-clear-option"
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                }}
              >
                Clear (—)
              </button>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
