// Where the Group Play server lives.
//   Local development: `npm run dev:server` starts it on http://localhost:8787 (used automatically).
//   Online: set VITE_GROUP_SERVER_URL (e.g. https://bonus-card-game-server.<you>.workers.dev) in the Vercel project settings.
const configured = (import.meta.env.VITE_GROUP_SERVER_URL as string | undefined)?.trim();

export const SERVER_URL: string | null = configured
  ? configured.replace(/\/+$/, '')
  : import.meta.env.DEV
    ? 'http://localhost:8787'
    : null;

export const roomSocketUrl = (code: string) => `${SERVER_URL!.replace(/^http/, 'ws')}/api/rooms/${code}/ws`;

/** Asks the server for a new room and returns its code. */
export async function createRoomOnServer(): Promise<string> {
  if (!SERVER_URL) throw new Error('Group Play is not set up on this site yet.');
  let res: Response;
  try {
    res = await fetch(`${SERVER_URL}/api/rooms`, { method: 'POST' });
  } catch {
    throw new Error('Could not reach the game server. Check your internet connection and try again.');
  }
  if (!res.ok) throw new Error('The game server could not create a room. Please try again in a moment.');
  const body = (await res.json()) as { code?: string };
  if (!body.code) throw new Error('The game server sent an unexpected answer.');
  return body.code;
}

/** The page address that brings a friend straight into a room. */
export const inviteLink = (code: string) => `${window.location.origin}/room/${code}`;

/** The page address of the read-only big-screen view of a room. */
export const watchLink = (code: string) => `${window.location.origin}/watch/${code}`;
