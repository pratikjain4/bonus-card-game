import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { GroupHome, GroupRoom, SpectatorRoom } from './group/GroupGame';
import { ModeSelect } from './play/ModeSelect';
import { Notice } from './play/Notice';
import { PlayGame, type PlayRoute } from './play/PlayGame';
import { initPwa } from './pwa';

initPwa();

// Where each screen lives in the address bar:
//   /                      the start page: Scoreboard only, Play vs Bots or Group Play (/game-options is the same page)
//   /scoreboard            the scorecard
//   /play-vs-bots          Play vs Bots: setup          /play-vs-bots/game   Play vs Bots: a game in progress
//   /group-play            Group Play: create or join a room
//   /room/abcde         inside a room (this is the link friends are sent)
//   /watch/abcde        watch a room on a big screen (read-only: no seat, no cards shown)
type Route =
  | { name: 'home' } // the start page with the three choices
  | { name: 'scoreboard' }
  | { name: 'bots'; play: PlayRoute }
  | { name: 'group' }
  | { name: 'room'; code: string }
  | { name: 'watch'; code: string }; // a read-only big-screen view of a room

const BOTS_PATHS: Record<PlayRoute, string> = { select: '/play-vs-bots', play: '/play-vs-bots/game' };

const routeFromPath = (): Route => {
  const path = window.location.pathname.replace(/\/+$/, '');
  const lower = path.toLowerCase();
  if (lower === '/scoreboard') return { name: 'scoreboard' };
  if (lower === BOTS_PATHS.play) return { name: 'bots', play: 'play' };
  if (lower === BOTS_PATHS.select) return { name: 'bots', play: 'select' };
  if (lower === '/group-play') return { name: 'group' };
  const watch = path.match(/^\/watch\/([^/]+)$/i);
  if (watch) return { name: 'watch', code: decodeURIComponent(watch[1]).replace(/[\s-]/g, '').toLowerCase() };
  const room = path.match(/^\/room\/([^/]+)$/i);
  if (room) return { name: 'room', code: decodeURIComponent(room[1]).replace(/[\s-]/g, '').toLowerCase() };
  return { name: 'home' };
};

const pathOf = (r: Route) =>
  r.name === 'scoreboard' ? '/scoreboard' : r.name === 'bots' ? BOTS_PATHS[r.play] : r.name === 'group' ? '/group-play' : r.name === 'room' ? `/room/${r.code}` : r.name === 'watch' ? `/watch/${r.code}` : '/';

// The scorecard app stays mounted underneath every screen, so its saved game and theme are untouched.
function Root() {
  const [route, setRoute] = useState<Route>(routeFromPath);
  const [notice, setNotice] = useState<string | null>(null); // a short pop-up shown over whatever screen is up

  // the browser's back / forward buttons move between the screens
  useEffect(() => {
    const sync = () => setRoute(routeFromPath());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  // the tab title follows the screen
  useEffect(() => {
    document.title = route.name === 'scoreboard' ? 'Bonus Scoreboard' : 'Bonus Card Game';
  }, [route]);

  // the old /game-options address is the start page now
  useEffect(() => {
    if (window.location.pathname.toLowerCase().replace(/\/+$/, '') === '/game-options') window.history.replaceState(null, '', '/');
  }, []);

  const go = (next: Route, replace = false) => {
    const url = pathOf(next);
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
    setRoute(next);
  };

  return (
    <>
      <App active={route.name === 'scoreboard'} onExit={() => go({ name: 'home' })} />
      {route.name === 'home' && (
        <ModeSelect
          onScoreboard={() => go({ name: 'scoreboard' })}
          onBots={() => go({ name: 'bots', play: 'select' })}
          onGroup={() => go({ name: 'group' })}
        />
      )}
      {route.name === 'bots' && (
        <PlayGame
          route={route.play}
          onRoute={(r, replace) => go({ name: 'bots', play: r }, replace)}
          onBack={() => go({ name: 'home' })}
        />
      )}
      {route.name === 'group' && (
        <GroupHome onRoom={(code) => go({ name: 'room', code })} onWatch={(code) => go({ name: 'watch', code })} onBack={() => go({ name: 'home' })} />
      )}
      {route.name === 'room' && (
        <GroupRoom
          key={route.code}
          code={route.code}
          onHome={() => go({ name: 'home' })}
          onBack={() => go({ name: 'group' })}
          onRoomDeleted={() => {
            go({ name: 'home' }, true);
            setNotice('The host left, so the game room was deleted.');
          }}
        />
      )}
      {route.name === 'watch' && (
        <SpectatorRoom
          key={route.code}
          code={route.code}
          onHome={() => go({ name: 'home' })}
          onBack={() => go({ name: 'group' })}
          onRoomDeleted={() => {
            go({ name: 'home' }, true);
            setNotice('The host left, so the game room was deleted.');
          }}
        />
      )}
      {notice && <Notice message={notice} onClose={() => setNotice(null)} />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
