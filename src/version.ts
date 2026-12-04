declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;
declare const __APP_BUILT_AT__: string;

const built = new Date(__APP_BUILT_AT__).toLocaleString('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

// package.json "1.0.3" is shown as "v1.03" (major.patch, padded), matching the git tag.
const [major, , patch] = __APP_VERSION__.split('.');
const shortVersion = `v${major}.${patch.padStart(2, '0')}`;

/** e.g. "v1.03 · fd94213 · built 4 Dec 2026, 11:20" (plus "dev" when running the dev server). */
export const VERSION_LABEL = [
  shortVersion,
  __APP_COMMIT__,
  import.meta.env.DEV ? 'dev' : `built ${built}`,
].join(' · ');
