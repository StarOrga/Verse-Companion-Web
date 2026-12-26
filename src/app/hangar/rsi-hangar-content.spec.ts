import type { Mock } from 'vitest';
import de from '../../../browser-extension/_locales/de/messages.json';
import en from '../../../browser-extension/_locales/en/messages.json';
// @ts-expect-error the extension has no build step: a plain script without types, read as text here
import script from '../../../browser-extension/src/content/rsi-hangar.js' with { loader: 'text' };

/**
 * The extension's RSI content script, run in this browser against a fake `chrome`
 * and a fake core module. The script is a self-starting IIFE without exports, so
 * the banner is reached through the shadow root it attaches.
 */
const CORE = `
export const MAX_PAGES = 10;
export const COMPANION_ORIGINS = ['https://companion.test'];
export const isLoggedInHangar = () => true;
export const parseHangarDocument = () => ({ pagination: { last: 1 }, ships: globalThis.__ships });
export const fingerprintShips = () => 'fp';
export const normalizeState = (s) => s ?? {};
export const recordDismissal = (s) => s;
export const shouldOfferImport = () => ({ offer: true, reason: 'new' });
export const toCompanionPayload = (ships) => ({ ships });
export const companionImportUrl = (o) => o + '/hangar/import';
`;

describe('extension content script: opening the review tab', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const realChrome = g['chrome'];
  let store: Record<string, unknown>;
  let root: ShadowRoot;
  let open: Mock;

  async function start(lastScan: unknown): Promise<void> {
    store = lastScan ? { lastScan } : {};
    g['__scCompanionHangarImport'] = false;
    g['__ships'] = [{ name: 'Carrack' }, { name: 'Aurora' }];
    g['chrome'] = {
      runtime: { getURL: () => `data:text/javascript,${encodeURIComponent(CORE)}` },
      i18n: { getMessage: (key: string) => (key in de && key in en ? key : '') },
      storage: {
        local: {
          get: async () => ({ ...store }),
          set: async (v: object) => void Object.assign(store, v),
          remove: async (k: string) => void delete store[k],
        },
        onChanged: { addListener: () => undefined },
      },
    };
    const attach = Element.prototype.attachShadow;
    vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) {
      return (root = attach.call(this, init));
    });
    open = vi.spyOn(window, 'open').mockReturnValue(null) as unknown as Mock;
    new Function(script as string)();
    await vi.waitFor(() => expect(document.getElementById('verse-companion-hangar-import')).toBeTruthy());
  }

  const act = (name: string) => root.querySelector<HTMLElement>(`[data-act="${name}"]`)!;

  afterEach(() => {
    document.getElementById('verse-companion-hangar-import')?.remove();
    vi.restoreAllMocks();
    g['chrome'] = realChrome;
  });

  it('opens the tab on the click when the list was read before it', async () => {
    await start(null);
    act('import').click();
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith('https://companion.test/hangar/import', '_blank', 'noopener'));
    expect(store['pendingImport']).toEqual({ ships: g['__ships'] });
  });

  // The regression: the crawl outlasts the click, and the popup blocker takes the tab.
  it('shows a link instead of a late window.open when the list has to be read first', async () => {
    await start({ fingerprint: 'fp', count: 2, at: Date.now() });
    expect(act('open').hidden).toBe(true);
    act('import').click();
    await vi.waitFor(() => expect(act('open').hidden).toBe(false));

    const link = act('open') as HTMLAnchorElement;
    expect(open).not.toHaveBeenCalled();
    expect([link.href, link.target, link.textContent]).toEqual(['https://companion.test/hangar/import', '_blank', 'bannerOpen']);
    expect(act('import').hidden).toBe(true);
    expect(root.querySelector('[data-el="lead"]')!.textContent).toBe('bannerReady');
    expect(store['pendingImport']).toEqual({ ships: g['__ships'] });

    link.addEventListener('click', (e) => e.preventDefault());
    link.click();
    await vi.waitFor(() => expect(document.getElementById('verse-companion-hangar-import')).toBeNull());
  });

  it('says so and allows another try when nothing could be read', async () => {
    await start({ fingerprint: 'fp', count: 2, at: Date.now() });
    g['__ships'] = [];
    act('import').click();
    await vi.waitFor(() => expect(root.querySelector('[data-el="lead"]')!.textContent).toBe('bannerReadFailed'));
    expect((act('import') as HTMLButtonElement).disabled).toBe(false);
    expect(store['pendingImport']).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
  });
});
