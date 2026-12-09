/**
 * Sound effects. The new-game chime is generated with the Web Audio API; the
 * error and end-of-game sounds are audio/error.mp3 and audio/success.mp3 (bundled
 * by Vite, so they work in `npm run dev` and in a production build). Everything is silent until the
 * player turns sound on with the speaker button.
 */
import errorSoundUrl from '../../audio/error.mp3';
import successSoundUrl from '../../audio/success.mp3';

let enabled = false;
let ctx: AudioContext | null = null;
const lastPlayed: Record<string, number> = {};

type AudioContextCtor = typeof AudioContext;

function getContext(): AudioContext | null {
  try {
    if (!ctx) {
      const Ctor: AudioContextCtor | undefined =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: AudioContextCtor })
          .webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

let errorAudio: HTMLAudioElement | null = null;

function getErrorAudio(): HTMLAudioElement | null {
  try {
    if (!errorAudio) {
      errorAudio = new Audio(errorSoundUrl);
      errorAudio.preload = 'auto';
    }
    return errorAudio;
  } catch {
    return null;
  }
}

let successAudio: HTMLAudioElement | null = null;

function getSuccessAudio(): HTMLAudioElement | null {
  try {
    if (!successAudio) {
      successAudio = new Audio(successSoundUrl);
      successAudio.preload = 'auto';
    }
    return successAudio;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
export const isSoundEnabled = () => enabled;
/** Lets any screen follow the sound on/off state (the scoreboard and the card game share it). */
export function subscribeSound(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setSoundEnabled(on: boolean) {
  const changed = enabled !== on;
  enabled = on;
  if (changed) listeners.forEach((fn) => fn());
  if (on) {
    getContext(); // create/resume while we are inside a user gesture
    getErrorAudio()?.load(); // fetch the mp3s now so they play instantly later
    getSuccessAudio()?.load();
  }
}

function tone(
  audio: AudioContext,
  freq: number,
  start: number,
  duration: number,
  type: OscillatorType,
  peak: number,
) {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(audio.destination);
  osc.start(start);
  osc.stop(start + duration + 0.03);
}

/** Don't let the same sound stack up if triggered many times in a row. */
function throttled(name: string, gapMs: number): boolean {
  const now = Date.now();
  if (now - (lastPlayed[name] ?? 0) < gapMs) return true;
  lastPlayed[name] = now;
  return false;
}

/** Bright two-note chime: an exact hit. */
export function playChime() {
  if (!enabled || throttled('chime', 120)) return;
  const audio = getContext();
  if (!audio) return;
  const t = audio.currentTime;
  tone(audio, 784, t, 0.35, 'sine', 0.16); // G5
  tone(audio, 1175, t + 0.11, 0.5, 'sine', 0.15); // D6
  tone(audio, 1568, t + 0.11, 0.35, 'sine', 0.05); // soft sparkle on top
}

/** Gentle rising two-note ping: it has just become your turn. */
export function playYourTurn() {
  if (!enabled || throttled('turn', 400)) return;
  const audio = getContext();
  if (!audio) return;
  const t = audio.currentTime;
  tone(audio, 660, t, 0.18, 'sine', 0.12); // E5
  tone(audio, 880, t + 0.12, 0.3, 'sine', 0.12); // A5
}

/** Soft, quiet tick: a gentle reminder that it is your turn. */
export function playTick() {
  if (!enabled || throttled('tick', 300)) return;
  const audio = getContext();
  if (!audio) return;
  const t = audio.currentTime;
  tone(audio, 1000, t, 0.07, 'triangle', 0.07);
}

/** A burst of filtered noise (the "air" of a card flipping or a whoosh); the filter frequency can sweep. */
function noise(audio: AudioContext, start: number, duration: number, fromHz: number, toHz: number, peak: number) {
  const length = Math.max(1, Math.floor(audio.sampleRate * duration));
  const buffer = audio.createBuffer(1, length, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  const src = audio.createBufferSource();
  src.buffer = buffer;
  const filter = audio.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 0.9;
  filter.frequency.setValueAtTime(fromHz, start);
  filter.frequency.exponentialRampToValueAtTime(toHz, start + duration);
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + duration * 0.25);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(audio.destination);
  src.start(start);
  src.stop(start + duration + 0.02);
}

/** Soft card-flip: a short papery swish with a tiny thump, when a card is turned over on the table. */
export function playCardFlip() {
  if (!enabled || throttled('flip', 90)) return;
  const audio = getContext();
  if (!audio) return;
  const t = audio.currentTime;
  noise(audio, t, 0.11, 3200, 1400, 0.1);
  tone(audio, 170, t + 0.01, 0.07, 'sine', 0.05);
}

/** A trick won by a wildcard (a trump beating the led suit): a rising whoosh and a quick sparkle, unlike the chime. */
export function playWildWin() {
  if (!enabled || throttled('wildwin', 400)) return;
  const audio = getContext();
  if (!audio) return;
  const t = audio.currentTime;
  noise(audio, t, 0.38, 500, 4200, 0.13);
  [740, 988, 1319, 1760].forEach((f, i) => tone(audio, f, t + 0.22 + i * 0.07, 0.28, 'triangle', 0.09));
}

/** A short buzz on phones (where the browser allows it). It follows the speaker button: sound off also means no vibration. */
export function buzz(ms = 35) {
  if (!enabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(ms);
  } catch {
    // not supported: nothing to do
  }
}

/** Error sound (audio/error.mp3): something not allowed happened. */
export function playAlert() {
  if (!enabled || throttled('alert', 150)) return;
  const audio = getErrorAudio();
  if (!audio) return;
  try {
    audio.currentTime = 0;
    void audio.play().catch(() => {
      // the browser blocked playback (no user gesture yet): stay silent
    });
  } catch {
    // ignore
  }
}

/** End-of-game sound (audio/success.mp3). */
export function playSuccess() {
  if (!enabled || throttled('success', 400)) return;
  const audio = getSuccessAudio();
  if (!audio) return;
  try {
    audio.currentTime = 0;
    void audio.play().catch(() => {
      // the browser blocked playback (no user gesture yet): stay silent
    });
  } catch {
    // ignore
  }
}
