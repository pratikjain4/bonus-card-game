// A QR code for the invite link, drawn as one SVG path (no images, nothing sent anywhere).
import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

export function QrCode({ value, label }: { value: string; label: string }) {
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
    <svg className="gp-qr" viewBox={`${-q} ${-q} ${n + 2 * q} ${n + 2 * q}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect x={-q} y={-q} width={n + 2 * q} height={n + 2 * q} fill="#fff" />
      <path d={d} fill="#111" />
    </svg>
  );
}
