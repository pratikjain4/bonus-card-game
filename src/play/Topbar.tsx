import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { VERSION_LABEL } from '../version';
import { isSoundEnabled, playChime, setSoundEnabled, subscribeSound } from '../game/sound';

/** Turns sound and vibration on or off (the mute button, and the Alt+M shortcut). */
export function toggleSound() {
  const next = !isSoundEnabled();
  setSoundEnabled(next);
  localStorage.setItem('bonus-play-sound', next ? 'on' : 'off');
  if (next) playChime();
}

/** The mute button, shared by every play screen. */
export function SoundButton() {
  const soundOn = useSyncExternalStore(subscribeSound, isSoundEnabled);
  const [justToggled, setJustToggled] = useState(false);
  return (
    <button
      type="button"
      className={`btn btn-icon sound-btn ${justToggled ? 'just-toggled' : ''}`}
      onMouseLeave={() => setJustToggled(false)}
      onBlur={() => setJustToggled(false)}
      onClick={() => {
        setJustToggled(true);
        toggleSound(); // inside the click, so the browser allows audio
      }}
      aria-label={soundOn ? 'Mute sounds' : 'Turn sound on'}
      aria-pressed={soundOn}
      data-key="Alt+M"
      title={soundOn ? 'Sound and vibration on (click to mute)' : 'Sound and vibration off (click to turn on)'}
    >
      <span className={`theme-icon-wrap sound-icon-wrap ${soundOn ? 'is-on' : 'is-off'}`} aria-hidden="true">
        <Volume2 size={16} className={`theme-icon sound-on-icon ${soundOn ? 'is-visible' : ''}`} />
        <VolumeX size={16} className={`theme-icon sound-off-icon ${soundOn ? '' : 'is-visible'}`} />
      </span>
    </button>
  );
}

function Brand({ onBrand, children }: { onBrand?: () => void; children: ReactNode }) {
  if (!onBrand) return <div className="brand">{children}</div>;
  return (
    <a
      className="brand brand-link"
      data-key="Alt+H"
      href="/"
      title="Go to the home page"
      onClick={(e) => {
        e.preventDefault();
        onBrand();
      }}
    >
      {children}
    </a>
  );
}

/** The header of every play screen: the brand on the left, the screen's own buttons and the mute button on the right. */
export function Topbar({
  subtitle,
  onBrand,
  children,
}: {
  subtitle: string;
  /** Where the brand goes; leave it out on the home page, where it is plain text. */
  onBrand?: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Brand
          onBrand={onBrand}
        >
          <div className="brand-badge" aria-hidden="true">
            <span>♠</span>
            <span>♥</span>
            <span>♦</span>
            <span>♣</span>
          </div>
          <div>
            <h1 className="brand-title">Bonus Card Game</h1>
            <p className="brand-subtitle">{subtitle}</p>
          </div>
        </Brand>
        <div className="controls-bar">
          {children}
          <SoundButton />
        </div>
      </div>
    </header>
  );
}

export function PlayFooter({ note }: { note: string }) {
  return (
    <footer className="app-footer pg-footer">
      <span>&copy; {new Date().getFullYear()} Bonus Card Game by PJ4</span>
      <span className="app-footer-sep" aria-hidden="true">&middot;</span>
      <span>{note}</span>
      <span className="app-footer-sep" aria-hidden="true">&middot;</span>
      <span className="app-footer-version" title="Version running">{VERSION_LABEL}</span>
    </footer>
  );
}
