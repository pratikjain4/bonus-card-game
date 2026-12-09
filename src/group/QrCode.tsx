// A QR code for the invite link, drawn as one SVG path (no images, nothing sent anywhere).
import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';

function QrSvg({ value, label, className }: { value: string; label: string; className?: string }) {
  const { n, d } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { n, d };
  }, [value]);
  const q = 3; // the quiet border a scanner needs
  return (
    <svg className={className ?? 'gp-qr'} viewBox={`${-q} ${-q} ${n + 2 * q} ${n + 2 * q}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect x={-q} y={-q} width={n + 2 * q} height={n + 2 * q} fill="#fff" />
      <path d={d} fill="#111" />
    </svg>
  );
}

/** A small QR code that opens a big one in a pop-up when tapped; a tap anywhere outside it (or Esc) closes it. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      <button type="button" className="gp-qr-btn" onClick={() => setOpen(true)} aria-label="Enlarge QR code" title="Tap to enlarge">
        <QrSvg value={value} label={label} />
      </button>
      {open && (
        <div className="gp-qr-pop" onClick={() => setOpen(false)} role="dialog" aria-modal="true" aria-label="QR code">
          <div className="gp-qr-pop-card" onClick={(e) => e.stopPropagation()}>
            <QrSvg value={value} label={label} className="gp-qr-big" />
            <small>Scan with a phone camera to join</small>
          </div>
        </div>
      )}
    </>
  );
}
