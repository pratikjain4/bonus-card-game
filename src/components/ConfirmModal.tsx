import { useEffect, useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Which button gets the keyboard focus when it opens: 'cancel' makes a stray Enter or Space keep things as they are. */
  initialFocus?: 'confirm' | 'cancel';
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Yes',
  cancelLabel = 'No',
  onConfirm,
  onCancel,
  initialFocus = 'confirm',
}: ConfirmModalProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  // When the dialog opens, put the keyboard focus on the confirm button so a
  // single Space (or Enter) press chooses it. Escape always cancels.
  useEffect(() => {
    if (!open) return;
    (initialFocus === 'cancel' ? cancelBtnRef : confirmRef).current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        className="modal-card"
        style={{ maxWidth: 440 }}
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        aria-describedby="confirm-modal-desc"
      >
        <div className="modal-header">
          <h2 id="confirm-modal-title" className="modal-title">
            <AlertTriangle
              size={18}
              style={{ color: 'var(--warning-text)' }}
            />
            {title}
          </h2>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onCancel}
            aria-label="Close confirmation"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <p id="confirm-modal-desc" style={{ margin: 0 }}>
            {message}
          </p>
        </div>

        <div className="modal-footer">
          <button ref={cancelBtnRef} type="button" className="btn" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className="btn btn-danger-outline"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
