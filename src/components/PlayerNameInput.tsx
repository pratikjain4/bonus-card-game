import { useRef } from 'react';
import { MAX_NAME_LENGTH } from '../group/protocol';

interface PlayerNameInputProps {
  className: string;
  value: string;
  placeholder: string;
  ariaLabel: string;
  title?: string;
  disabled?: boolean;
  /** Called after Enter confirms the name (e.g. to jump on to the first bidder). */
  onEnter?: () => void;
  onChange: (value: string) => void;
  onBlur: () => void;
}

/**
 * Text input that selects its entire content on initial click/focus so typing
 * immediately replaces the current name without needing Backspace/Delete.
 */
export function PlayerNameInput({
  className,
  value,
  placeholder,
  ariaLabel,
  title,
  disabled = false,
  onEnter,
  onChange,
  onBlur,
}: PlayerNameInputProps) {
  const justFocusedRef = useRef(false);

  return (
    <input
      type="text"
      className={className}
      value={value}
      maxLength={MAX_NAME_LENGTH}
      placeholder={placeholder}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      readOnly={disabled}
      onFocus={(e) => {
        justFocusedRef.current = true;
        e.currentTarget.select();
      }}
      onMouseUp={(e) => {
        if (!justFocusedRef.current) return;
        justFocusedRef.current = false;
        if (e.currentTarget.selectionStart === e.currentTarget.selectionEnd) {
          e.preventDefault();
          e.currentTarget.select();
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.currentTarget.blur();
          if (e.key === 'Enter') onEnter?.();
        }
      }}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => {
        justFocusedRef.current = false;
        onBlur();
      }}
    />
  );
}
