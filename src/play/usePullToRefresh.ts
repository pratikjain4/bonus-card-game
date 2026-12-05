import { useEffect } from 'react';

/**
 * Lets phone users pull down to refresh on the play screens. The scorecard's phone layout blocks that gesture (phone.css),
 * but a refreshed game picks up where it was: Group Play keeps the game on the server, Play vs Bots saves it in the browser
 * (see botsSave.ts). The CSS that undoes the block is in play.css (`html.pg-refresh-ok`).
 */
export function useAllowPullToRefresh() {
  useEffect(() => {
    document.documentElement.classList.add('pg-refresh-ok');
    return () => document.documentElement.classList.remove('pg-refresh-ok');
  }, []);
}
