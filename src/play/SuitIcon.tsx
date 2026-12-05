import type { Suit } from './cards';

const PATHS: Record<Suit, string> = {
  S: 'M50 4C50 4 11 36 11 61c0 14 11 22 22 22 7 0 12-3 16-9-1 9-4 15-10 19h22c-6-4-9-10-10-19 4 6 9 9 16 9 11 0 22-8 22-22C89 36 50 4 50 4z',
  H: 'M50 92C50 92 6 63 6 33 6 18 18 8 31 8c9 0 16 5 19 12 3-7 10-12 19-12 13 0 25 10 25 25 0 30-44 59-44 59z',
  C: 'M50 6c-11 0-19 8-19 19 0 5 2 10 5 14-3-2-6-3-10-3C16 36 8 44 8 56s8 19 18 19c6 0 11-3 15-8-1 11-5 18-11 22h40c-6-4-10-11-11-22 4 5 9 8 15 8 10 0 18-8 18-19S84 36 74 36c-4 0-7 1-10 3 3-4 5-9 5-14 0-11-8-19-19-19z',
  D: 'M50 3L88 50 50 97 12 50z',
};

/** A suit symbol drawn as a fixed shape, so it looks identical on every device. Sized by font-size (1em), coloured by the text colour. */
export function SuitIcon({ suit }: { suit: Suit }) {
  return (
    <svg className="suit-icon" viewBox="0 0 100 100" width="1em" height="1em" fill="currentColor" aria-hidden="true" focusable="false">
      <path d={PATHS[suit]} />
    </svg>
  );
}
