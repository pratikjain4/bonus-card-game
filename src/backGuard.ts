// While a game is on screen, the browser's Back button (or the phone's back gesture) should ask "leave the game?"
// instead of just leaving. The game screen registers what to do; main.tsx calls it when Back is pressed.
let guard: (() => void) | null = null;
export const setBackGuard = (fn: (() => void) | null) => { guard = fn; };
export const getBackGuard = () => guard;
