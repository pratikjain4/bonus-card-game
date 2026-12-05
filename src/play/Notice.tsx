import { useEffect } from 'react';
import { Info } from 'lucide-react';

/** A short message that pops up over any screen and goes away by itself (or when OK is pressed). */
export function Notice({ message, onClose, seconds = 7 }: { message: string; onClose: () => void; seconds?: number }) {
  useEffect(() => {
    const t = window.setTimeout(onClose, seconds * 1000);
    return () => window.clearTimeout(t);
  }, [message, seconds, onClose]);
  return (
    <div className="pg-notice-backdrop" onClick={onClose}>
      <div className="pg-notice" role="alert" onClick={(e) => e.stopPropagation()}>
        <Info size={22} className="pg-notice-icon" />
        <p>{message}</p>
        <button className="pg-btn primary small" autoFocus onClick={onClose}>OK</button>
      </div>
    </div>
  );
}
