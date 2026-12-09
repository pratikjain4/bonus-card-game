// A full-screen camera view that reads a room's QR code. It only accepts this game's own room links (or a bare 5-letter code).
import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { X, Flashlight } from 'lucide-react';
import { CODE_LENGTH, isRoomCode, normalizeRoomCode } from './protocol';

/** The room code inside a scanned QR code, or null if it is not one of ours. */
export function roomCodeFromQr(text: string): string | null {
  const t = text.trim();
  try {
    const u = new URL(t);
    const m = u.pathname.match(/^\/room\/([^/]+)\/?$/i);
    if (u.origin === window.location.origin && m) {
      const c = normalizeRoomCode(decodeURIComponent(m[1]));
      return isRoomCode(c) ? c : null;
    }
    return null;
  } catch {
    const c = normalizeRoomCode(t);
    return t.length === CODE_LENGTH && isRoomCode(c) ? c : null;
  }
}

export const cameraAvailable = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

export function QrScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState('');
  const [wrong, setWrong] = useState(false); // the last QR code seen was not a room link
  const [torch, setTorch] = useState<boolean | null>(null); // null = this camera has no torch
  const trackRef = useRef<MediaStreamTrack | null>(null);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    let wrongTimer = 0;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      } catch (e) {
        const name = e instanceof DOMException ? e.name : '';
        setProblem(
          name === 'NotAllowedError' || name === 'SecurityError'
            ? 'The camera is blocked. Allow camera access for this site, or type the code instead.'
            : name === 'NotFoundError' || name === 'OverconstrainedError'
              ? 'No camera was found on this device. You can type the code instead.'
              : 'The camera could not be started. You can type the code instead.',
        );
        return;
      }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      const track = stream.getVideoTracks()[0];
      trackRef.current = track;
      setTorch((track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch ? false : null);
      const v = videoRef.current!;
      v.srcObject = stream;
      await v.play().catch(() => {});
      const tick = () => {
        if (stopped) return;
        if (ctx && v.videoWidth > 0) {
          const scale = Math.min(1, 640 / v.videoWidth);
          canvas.width = Math.round(v.videoWidth * scale);
          canvas.height = Math.round(v.videoHeight * scale);
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          if (hit) {
            const code = roomCodeFromQr(hit.data);
            if (code) { stopped = true; onCode(code); return; }
            setWrong(true);
            window.clearTimeout(wrongTimer);
            wrongTimer = window.setTimeout(() => setWrong(false), 2000);
          }
        }
        timer = window.setTimeout(tick, 150);
      };
      tick();
    })();

    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(wrongTimer);
      window.removeEventListener('keydown', onKey);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleTorch = async () => {
    const next = !torch;
    try {
      await trackRef.current?.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorch(next);
    } catch { /* not allowed: leave it off */ }
  };

  return (
    <div className="gp-scan" role="dialog" aria-modal="true" aria-label="Scan a room QR code">
      <video ref={videoRef} className="gp-scan-video" playsInline muted />
      <div className="gp-scan-bar">
        <b>Scan QR code</b>
        <button type="button" className="gp-scan-x" onClick={onClose} aria-label="Close"><X size={20} /></button>
      </div>
      {!problem && (
        <div className="gp-scan-frame" aria-hidden="true"><i /><i /><i /><i /><u /></div>
      )}
      <p className="gp-scan-msg">
        {problem || (wrong ? 'That QR code is not a room for this game.' : 'Point the camera at the room’s QR code')}
      </p>
      <div className="gp-scan-foot">
        {torch !== null && !problem && (
          <button type="button" className="gp-scan-btn" onClick={toggleTorch}><Flashlight size={16} /> {torch ? 'Torch off' : 'Torch'}</button>
        )}
        <button type="button" className="gp-scan-btn" onClick={onClose}>Type the code instead</button>
      </div>
    </div>
  );
}
