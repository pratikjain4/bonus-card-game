import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { PlayGame, type PlayRoute } from './play/PlayGame';

const PATHS: Record<PlayRoute, string> = { select: '/game-options', play: '/play-vs-bots' };
type Route = PlayRoute | 'home';

const routeFromPath = (): Route => {
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
  if (path === PATHS.play) return 'play';
  if (path === PATHS.select) return 'select';
  return 'home';
};

// The scorecard app stays mounted underneath, so its saved game and theme are untouched.
function Root() {
  const [route, setRoute] = useState<Route>(routeFromPath);

  // the browser's back / forward buttons move between the screens
  useEffect(() => {
    const sync = () => setRoute(routeFromPath());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  // the tab title follows the screen
  useEffect(() => {
    document.title = route === 'home' ? 'Bonus Scoreboard' : 'Bonus Card Game';
  }, [route]);

  const go = (next: Route, replace = false) => {
    const url = next === 'home' ? '/' : PATHS[next];
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
    setRoute(next);
  };

  return (
    <>
      <App onPlay={() => go('select')} />
      {route !== 'home' && <PlayGame route={route} onRoute={(r, replace) => go(r, replace)} onExit={() => go('home')} />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
