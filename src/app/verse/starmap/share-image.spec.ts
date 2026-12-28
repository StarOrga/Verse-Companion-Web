import { shareImage } from './share-image';

describe('shareImage', () => {
  const blob = new Blob(['x'], { type: 'image/png' });
  const run = () => shareImage(blob, 'a.png', 'Title', 'https://example.test/x');
  let share: PropertyDescriptor | undefined;
  let clipboard: PropertyDescriptor | undefined;

  function browser(shareFn: (() => Promise<void>) | undefined, writeText: () => Promise<void>): void {
    Object.defineProperty(navigator, 'share', { configurable: true, value: shareFn });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  }

  beforeEach(() => {
    share = Object.getOwnPropertyDescriptor(navigator, 'share');
    clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  });
  afterEach(() => {
    for (const [key, own] of [['share', share], ['clipboard', clipboard]] as const) {
      if (own) Object.defineProperty(navigator, key, own);
      else delete (navigator as unknown as Record<string, unknown>)[key];
    }
  });

  it('says that a refused clipboard copied nothing', async () => {
    browser(undefined, () => Promise.reject(new DOMException('no', 'NotAllowedError')));
    expect(await run()).toBe('failed');
  });

  it('copies the link when the share sheet is refused', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    browser(() => Promise.reject(new DOMException('late', 'NotAllowedError')), writeText);
    expect(await run()).toBe('copy');
    expect(writeText).toHaveBeenCalledWith('https://example.test/x');
  });

  it('stays quiet when the reader dismissed the sheet', async () => {
    const writeText = vi.fn();
    browser(() => Promise.reject(new DOMException('bye', 'AbortError')), writeText);
    expect(await run()).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
  });
});
