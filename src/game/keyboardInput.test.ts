import type { KeyboardEvent } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleNumericPickerKeyDown, type DigitBuffer } from './keyboardInput';

type Setup = {
  value?: number | null;
  max?: number;
  blocked?: number | null;
  disabled?: boolean;
  onTab?: (shift: boolean) => boolean;
};

/** A tiny harness: presses keys on a number field and records what it did. */
function field(setup: Setup = {}) {
  const buffer = { current: null as DigitBuffer | null };
  const onChange = vi.fn();
  const onInvalid = vi.fn();
  const onClosePopover = vi.fn();
  let value = setup.value ?? null;
  const press = (key: string, extra: Partial<KeyboardEvent<HTMLButtonElement>> = {}) => {
    const preventDefault = vi.fn();
    const e = {
      key,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      preventDefault,
      ...extra,
    } as unknown as KeyboardEvent<HTMLButtonElement>;
    handleNumericPickerKeyDown({
      e,
      disabled: setup.disabled ?? false,
      value,
      max: setup.max ?? 13,
      digitBufferRef: buffer,
      onChange: (next) => {
        value = next; // behave like the real field: the new value is what the next key sees
        onChange(next);
      },
      onClosePopover,
      onTab: setup.onTab,
      onInvalid,
      blocked: setup.blocked ?? null,
    });
    return { preventDefault };
  };
  return { press, onChange, onInvalid, onClosePopover, current: () => value };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T12:00:00'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('typing numbers', () => {
  it('sets a single digit', () => {
    const f = field();
    f.press('5');
    expect(f.onChange).toHaveBeenLastCalledWith(5);
  });

  it('builds a two-digit number from two quick key presses', () => {
    const f = field({ max: 13 });
    f.press('1');
    vi.advanceTimersByTime(300);
    f.press('2');
    expect(f.onChange).toHaveBeenLastCalledWith(12);
  });

  it('starts over when the second digit comes after a pause', () => {
    const f = field({ max: 13 });
    f.press('1');
    vi.advanceTimersByTime(900);
    f.press('2');
    expect(f.onChange).toHaveBeenLastCalledWith(2);
  });

  it('falls back to the single digit when the two-digit number would be too big', () => {
    const f = field({ max: 13 });
    f.press('1');
    f.press('4'); // 14 > 13
    expect(f.onChange).toHaveBeenLastCalledWith(4);
  });

  it('refuses a number above the limit and reports it', () => {
    const f = field({ max: 4 });
    f.press('9');
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.onInvalid).toHaveBeenCalledTimes(1);
  });

  it('ignores digits typed with Ctrl, Alt or Meta held (browser shortcuts)', () => {
    const f = field();
    f.press('5', { ctrlKey: true });
    f.press('5', { altKey: true });
    f.press('5', { metaKey: true });
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.onInvalid).not.toHaveBeenCalled();
  });

  it('clears the field with Backspace or Delete', () => {
    const f = field({ value: 7 });
    f.press('Backspace');
    expect(f.onChange).toHaveBeenLastCalledWith(null);
    const g = field({ value: 7 });
    g.press('Delete');
    expect(g.onChange).toHaveBeenLastCalledWith(null);
  });
});

describe('arrow keys', () => {
  it('Up and Right add one; from empty they start at 0', () => {
    const f = field({ value: null });
    f.press('ArrowUp');
    expect(f.current()).toBe(0);
    f.press('ArrowRight');
    expect(f.current()).toBe(1);
    f.press('ArrowUp');
    expect(f.current()).toBe(2);
  });

  it('Down and Left subtract one, and going below 0 clears the field', () => {
    const f = field({ value: 2 });
    f.press('ArrowDown');
    expect(f.current()).toBe(1);
    f.press('ArrowLeft');
    expect(f.current()).toBe(0);
    f.press('ArrowDown');
    expect(f.current()).toBeNull();
  });

  it('stays empty when Down is pressed on an empty field', () => {
    const f = field({ value: null });
    f.press('ArrowDown');
    expect(f.current()).toBeNull();
  });

  it('stops at the limit and reports it', () => {
    const f = field({ value: 5, max: 5 });
    f.press('ArrowUp');
    expect(f.current()).toBe(5);
    expect(f.onInvalid).toHaveBeenCalledTimes(1);
  });

  it('stops the page from scrolling', () => {
    const f = field({ value: 1 });
    expect(f.press('ArrowUp').preventDefault).toHaveBeenCalled();
    expect(f.press('ArrowDown').preventDefault).toHaveBeenCalled();
  });
});

describe('a blocked number (the forbidden bid)', () => {
  it('cannot be typed', () => {
    const f = field({ blocked: 4 });
    f.press('4');
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.onInvalid).toHaveBeenCalledTimes(1);
  });

  it('cannot be built from two digits, and the first digit stays', () => {
    const f = field({ blocked: 12, max: 13 });
    f.press('1');
    f.press('2');
    expect(f.current()).toBe(1);
    expect(f.onInvalid).toHaveBeenCalledTimes(1);
  });

  it('is stepped over by the arrow keys in both directions', () => {
    const f = field({ value: 3, blocked: 4, max: 13 });
    f.press('ArrowUp');
    expect(f.current()).toBe(5);
    f.press('ArrowDown');
    expect(f.current()).toBe(3);
  });

  it('is skipped when starting from an empty field', () => {
    const f = field({ value: null, blocked: 0 });
    f.press('ArrowUp');
    expect(f.current()).toBe(1);
  });

  it('reports a refusal when the blocked number is the very top', () => {
    const f = field({ value: 12, blocked: 13, max: 13 });
    f.press('ArrowUp');
    expect(f.current()).toBe(12);
    expect(f.onInvalid).toHaveBeenCalledTimes(1);
  });

  it('clears instead of landing on a blocked 0 when stepping down', () => {
    const f = field({ value: 1, blocked: 0 });
    f.press('ArrowDown');
    expect(f.current()).toBeNull();
  });
});

describe('Tab and disabled fields', () => {
  it('lets the page handle Tab unless the field moved focus itself', () => {
    const handled = field({ onTab: () => true });
    expect(handled.press('Tab').preventDefault).toHaveBeenCalled();
    const notHandled = field({ onTab: () => false });
    expect(notHandled.press('Tab').preventDefault).not.toHaveBeenCalled();
  });

  it('passes Shift along so it can move backwards', () => {
    const onTab = vi.fn(() => true);
    const f = field({ onTab });
    f.press('Tab', { shiftKey: true });
    expect(onTab).toHaveBeenCalledWith(true);
  });

  it('closes the picker and drops half-typed digits on Tab', () => {
    const f = field({ max: 13 });
    f.press('1');
    f.press('Tab');
    expect(f.onClosePopover).toHaveBeenCalled();
    f.press('2'); // the buffer was dropped, so this is a fresh single digit
    expect(f.onChange).toHaveBeenLastCalledWith(2);
  });

  it('does nothing at all when the field is disabled', () => {
    const f = field({ disabled: true, value: 3 });
    f.press('5');
    f.press('ArrowUp');
    f.press('Backspace');
    f.press('Tab');
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.onInvalid).not.toHaveBeenCalled();
    expect(f.onClosePopover).not.toHaveBeenCalled();
  });
});
