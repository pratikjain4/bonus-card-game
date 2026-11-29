import type { KeyboardEvent, MutableRefObject } from 'react';

export interface DigitBuffer {
  digits: string;
  ts: number;
}

interface HandleNumericKeyDownParams {
  e: KeyboardEvent<HTMLButtonElement>;
  disabled: boolean;
  value: number | null;
  max: number;
  digitBufferRef: MutableRefObject<DigitBuffer | null>;
  onChange: (next: number | null) => void;
  onClosePopover: () => void;
  onTab?: (shiftKey: boolean) => boolean;
  /** Called when a key press is refused (number too big / already at the limit). */
  onInvalid?: () => void;
  /** A number that may not be entered (it would make the bids total the round's count). */
  blocked?: number | null;
}

/**
 * Shared keyboard handler for numeric picker buttons:
 * supports direct single/two-digit number typing, ArrowUp/ArrowRight (+1) and
 * ArrowDown/ArrowLeft (-1) stepping,
 * Backspace/Delete clearing, and custom Tab/Shift+Tab navigation.
 */
export function handleNumericPickerKeyDown({
  e,
  disabled,
  value,
  max,
  digitBufferRef,
  onChange,
  onClosePopover,
  onTab,
  onInvalid,
  blocked = null,
}: HandleNumericKeyDownParams) {
  if (disabled) return;
  const isBlocked = (n: number) => blocked !== null && n === blocked;

  if (e.key === 'Tab') {
    digitBufferRef.current = null;
    onClosePopover();
    if (onTab?.(e.shiftKey)) {
      e.preventDefault();
    }
    return;
  }

  if (e.key === 'Backspace' || e.key === 'Delete') {
    e.preventDefault();
    digitBufferRef.current = null;
    onClosePopover();
    onChange(null);
    return;
  }

  if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
    e.preventDefault();
    digitBufferRef.current = null;
    onClosePopover();
    if (value !== null && value >= max) {
      onInvalid?.();
      return;
    }
    let next = value === null ? 0 : Math.min(max, value + 1);
    if (isBlocked(next)) next += 1; // step over the blocked number
    if (next > max) {
      onInvalid?.();
      return;
    }
    onChange(next);
    return;
  }

  if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
    e.preventDefault();
    digitBufferRef.current = null;
    onClosePopover();
    if (value === null || value <= 0) {
      onChange(null);
      return;
    }
    let prevValue = value - 1;
    if (isBlocked(prevValue)) prevValue -= 1; // step over the blocked number
    onChange(prevValue < 0 ? null : prevValue);
    return;
  }

  if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    onClosePopover();
    const now = Date.now();
    const prev = digitBufferRef.current;

    if (prev && now - prev.ts < 700) {
      const combined = Number(prev.digits + e.key);
      if (combined <= max) {
        if (isBlocked(combined)) {
          digitBufferRef.current = null;
          onInvalid?.();
          return;
        }
        onChange(combined);
        digitBufferRef.current =
          combined > 0 && combined * 10 <= max
            ? { digits: String(combined), ts: now }
            : null;
        return;
      }
    }

    const single = Number(e.key);
    if (single <= max && isBlocked(single)) {
      digitBufferRef.current = null;
      onInvalid?.();
      return;
    }
    if (single <= max) {
      onChange(single);
      digitBufferRef.current =
        single > 0 && single * 10 <= max ? { digits: e.key, ts: now } : null;
    } else {
      digitBufferRef.current = null;
      onInvalid?.();
    }
  }
}
