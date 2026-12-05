import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { PlayGame } from './play/PlayGame';

const PLAY_PATH = '/play-vs-bots';
const isPlayPath = () => window.location.pathname.toLowerCase().replace(/\/+$/, '') === PLAY_PATH;

// The scorecard app stays mounted underneath, so its saved game and theme are untouched.
function Root() {
  const [playing, setPlaying] = useState(isPlayPath);

  // the browser's back / forward buttons move between the two screens
  useEffect(() => {
    const sync = () => setPlaying(isPlayPath());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  // the tab title follows the screen
  useEffect(() => {
    document.title = playing ? 'Bonus Card Game' : 'Bonus Scoreboard';
  }, [playing]);

  const go = (play: boolean) => {
    window.history.pushState(null, '', play ? PLAY_PATH : '/');
    setPlaying(play);
  };

  return (
    <>
      <App />
      {playing ? (
        <PlayGame onExit={() => go(false)} />
      ) : (
        <button className="play-launch" onClick={() => go(true)}>
          🃏 Play vs bots
        </button>
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
