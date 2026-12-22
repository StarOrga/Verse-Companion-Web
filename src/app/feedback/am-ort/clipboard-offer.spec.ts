import { clipboardImageType, mayReadClipboard, readClipboardImage, shouldOfferClipboard } from './clipboard-offer';

describe('clipboard offer (#531)', () => {
  describe('mayReadClipboard', () => {
    it('reads when the permission is granted, gesture or not', () => {
      expect(mayReadClipboard({ canRead: true, permission: 'granted', gesture: false })).toBe(true);
      expect(mayReadClipboard({ canRead: true, permission: 'granted', gesture: true })).toBe(true);
    });

    it('asks only inside the gesture that opened the bubble', () => {
      expect(mayReadClipboard({ canRead: true, permission: 'prompt', gesture: true })).toBe(true);
      expect(mayReadClipboard({ canRead: true, permission: 'prompt', gesture: false })).toBe(false);
    });

    it('never reads when denied, unknown or unsupported', () => {
      expect(mayReadClipboard({ canRead: true, permission: 'denied', gesture: true })).toBe(false);
      expect(mayReadClipboard({ canRead: true, permission: 'unknown', gesture: true })).toBe(false);
      expect(mayReadClipboard({ canRead: false, permission: 'granted', gesture: true })).toBe(false);
    });
  });

  describe('clipboardImageType', () => {
    it('prefers PNG, takes another image type, ignores text', () => {
      expect(clipboardImageType(['text/html', 'image/png'])).toBe('image/png');
      expect(clipboardImageType(['image/jpeg'])).toBe('image/jpeg');
      expect(clipboardImageType(['text/plain', 'text/html'])).toBeNull();
      expect(clipboardImageType([])).toBeNull();
    });
  });

  describe('shouldOfferClipboard', () => {
    it('offers a new image, not one turned down or already attached', () => {
      const none = new Set<string>();
      expect(shouldOfferClipboard('a', { dismissed: none, attached: none })).toBe(true);
      expect(shouldOfferClipboard('a', { dismissed: new Set(['a']), attached: none })).toBe(false);
      expect(shouldOfferClipboard('a', { dismissed: none, attached: new Set(['a']) })).toBe(false);
    });
  });

  describe('readClipboardImage', () => {
    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const fakeNav = (state: PermissionState | null, items: { types: string[]; blob?: Blob }[]) => {
      const read = vi.fn(async () => items.map((i) => ({ types: i.types, getType: async () => i.blob ?? png })));
      const nav = {
        clipboard: { read },
        permissions: {
          query: async () => {
            if (!state) throw new TypeError('clipboard-read is not a valid permission name');
            return { state };
          },
        },
      } as unknown as Navigator;
      return { nav, read };
    };

    it('returns the image with a stable hash when granted', async () => {
      const { nav } = fakeNav('granted', [{ types: ['text/plain'] }, { types: ['image/png'] }]);
      const a = await readClipboardImage(false, nav);
      const b = await readClipboardImage(false, nav);
      expect(a?.file.type).toBe('image/png');
      expect(a?.file.name).toBe('clipboard.png');
      expect(a?.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(a?.hash).toBe(b?.hash);
    });

    it('returns null without an image', async () => {
      const { nav } = fakeNav('granted', [{ types: ['text/plain'] }]);
      expect(await readClipboardImage(true, nav)).toBeNull();
    });

    it('does not touch the clipboard when the browser cannot say or without a gesture to ask in', async () => {
      const unknown = fakeNav(null, [{ types: ['image/png'] }]);
      expect(await readClipboardImage(true, unknown.nav)).toBeNull();
      expect(unknown.read).not.toHaveBeenCalled();
      const prompt = fakeNav('prompt', [{ types: ['image/png'] }]);
      expect(await readClipboardImage(false, prompt.nav)).toBeNull();
      expect(prompt.read).not.toHaveBeenCalled();
    });

    it('returns null when the Clipboard API is missing', async () => {
      expect(await readClipboardImage(true, {} as Navigator)).toBeNull();
    });
  });
});
