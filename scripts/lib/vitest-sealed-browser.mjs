/**
 * The test browser reaches this machine only. The guards in src/app/testing/vitest-setup.ts see what a script asks for
 * (fetch, XHR, an image's src); a picture in CSS, a font or a preconnect goes past them and used to load from the live
 * project and from RSI's media host. Chrome is therefore told to use a proxy that does not exist: everything but
 * loopback fails at once, on every machine alike, and the runner's own server is not affected.
 *
 * The Angular builder owns the launch options (only CHROME_BIN comes from outside), so the launch itself is wrapped.
 */
import { createRequire } from 'node:module';

/** Port 9 (discard) of this machine: nothing listens there. */
export const SEAL_ARGS = ['--proxy-server=http://127.0.0.1:9', '--disable-background-networking'];

const SEALED = Symbol.for('verse-companion/sealed-browser');

export function sealBrowser(chromium = createRequire(import.meta.url)('playwright').chromium) {
  if (chromium[SEALED]) return;
  chromium[SEALED] = true;
  const launch = chromium.launch.bind(chromium);
  chromium.launch = (options = {}) => launch({ ...options, args: [...(options.args ?? []), ...SEAL_ARGS] });
}
