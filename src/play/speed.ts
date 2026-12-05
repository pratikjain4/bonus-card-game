// ?fast shortens the bot / animation pauses (used for automated testing)
export const SPEED = typeof location !== 'undefined' && location.search.includes('fast') ? 0.08 : 1;
