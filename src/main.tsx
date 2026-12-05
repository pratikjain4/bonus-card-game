import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { GroupHome, GroupRoom } from './group/GroupGame';
import { ModeSelect } from './play/ModeSelect';
import { PlayGame, type PlayRoute } from './play/PlayGame';

// Where each screen lives in the address bar:
//   /                      the scorecard
//   /game-options          choose Play vs Bots or Group Play
//   /play-vs-bots          Play vs Bots: setup          /play-vs-bots/game   Play vs Bots: a game in progress
//   /group-play            Group Play: create or join a room
//   /room/abcd2345         inside a room (this is the link friends are sent)
type Route =
  | { name: 'home' }
  | { name: 'modes' }
  | { name: 'bots'; play: PlayRoute }
  | { name: 'group' }
  | { name: 'room'; code: string };

const BOTS_PATHS: Record<PlayRoute, string> = { select: '/play-vs-bots', play: '/play-vs-bots/game' };

const routeFromPath = (): Route => {
  const path = window.location.pathname.replace(/\/+$/, '');
  const lower = path.toLowerCase();
  if (lower === '/game-options') return { name: 'modes' };
  if (lower === BOTS_PATHS.play) return { name: 'bots', play: 'play' };
  if (lower === BOTS_PATHS.select) return { name: 'bots', play: 'select' };
  if (lower === '/group-play') return { name: 'group' };
  const room = path.match(/^\/room\/([^/]+)$/i);
  if (room) return { name: 'room', code: decodeURIComponent(room[1]).replace(/[\s-]/g, '').toLowerCase() };
  return { name: 'home' };
};

const pathOf = (r: Route) =>
  r.name === 'modes' ? '/game-options' : r.name === 'bots' ? BOTS_PATHS[r.play] : r.name === 'group' ? '/group-play' : r.name === 'room' ? `/room/${r.code}` : '/';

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
    document.title = route.name === 'home' ? 'Bonus Scoreboard' : 'Bonus Card Game';
  }, [route]);

  const go = (next: Route, replace = false) => {
    const url = pathOf(next);
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
    setRoute(next);
  };

  return (
    <>
      <App onPlay={() => go({ name: 'modes' })} />
      {route.name === 'modes' && (
        <ModeSelect
          onBots={() => go({ name: 'bots', play: 'select' })}
          onGroup={() => go({ name: 'group' })}
          onExit={() => go({ name: 'home' })}
        />
      )}
      {route.name === 'bots' && (
        <PlayGame
          route={route.play}
          onRoute={(r, replace) => go({ name: 'bots', play: r }, replace)}
          onExit={() => go({ name: 'home' })}
          onBack={() => go({ name: 'modes' })}
        />
      )}
      {route.name === 'group' && (
        <GroupHome onRoom={(code) => go({ name: 'room', code })} onBack={() => go({ name: 'modes' })} />
      )}
      {route.name === 'room' && (
        <GroupRoom
          key={route.code}
          code={route.code}
          onHome={() => go({ name: 'home' })}
          onBack={() => go({ name: 'group' })}
        />
      )}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
