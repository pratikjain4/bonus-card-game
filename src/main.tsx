import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { PlayGame } from './play/PlayGame';

// The scorecard app stays mounted underneath, so its saved game and theme are untouched.
function Root() {
  const [playing, setPlaying] = useState(false);
  return (
    <>
      <App />
      {playing ? (
        <PlayGame onExit={() => setPlaying(false)} />
      ) : (
        <button className="play-launch" onClick={() => setPlaying(true)}>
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
