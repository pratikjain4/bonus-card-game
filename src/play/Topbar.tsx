import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { VERSION_LABEL } from '../version';
import { isSoundEnabled, playChime, setSoundEnabled, subscribeSound } from '../game/sound';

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
        const next = !soundOn;
        setSoundEnabled(next); // inside the click, so the browser allows audio
        localStorage.setItem('bonus-play-sound', next ? 'on' : 'off');
        if (next) playChime();
      }}
      aria-label={soundOn ? 'Mute sounds' : 'Turn sound on'}
      aria-pressed={soundOn}
      title={soundOn ? 'Sound on (click to mute)' : 'Sound off (click to turn on)'}
    >
      <span className={`theme-icon-wrap sound-icon-wrap ${soundOn ? 'is-on' : 'is-off'}`} aria-hidden="true">
        <Volume2 size={16} className={`theme-icon sound-on-icon ${soundOn ? 'is-visible' : ''}`} />
        <VolumeX size={16} className={`theme-icon sound-off-icon ${soundOn ? '' : 'is-visible'}`} />
      </span>
    </button>
  );
}

/** The header of every play screen: the brand on the left, the screen's own buttons and the mute button on the right. */
export function Topbar({
  subtitle,
  onBrand,
  children,
}: {
  subtitle: string;
  onBrand: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <a
          className="brand brand-link"
          href="/"
          title="Back to the scorecard"
          onClick={(e) => {
            e.preventDefault();
            onBrand();
          }}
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
        </a>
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
