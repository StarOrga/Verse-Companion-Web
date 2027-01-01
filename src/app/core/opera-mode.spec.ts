import { browserOf, isOpera } from './browser';
import { OPERA_ATTR, markOperaMode, sceneDpr } from './opera-mode';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
const OPERA = `${CHROME} OPR/142.0.0.0`;
const OTHERS = [
  CHROME,
  `${CHROME} Edg/158.0.0.0`,
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0',
  'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
];

describe('opera mode (#574)', () => {
  it('knows Opera by its user agent and Opera GX by its brand', () => {
    expect(browserOf(OPERA)).toBe('Opera 142');
    expect(isOpera({ userAgent: OPERA })).toBe(true);
    expect(isOpera({ userAgent: CHROME, userAgentData: { brands: [{ brand: 'Chromium' }, { brand: 'Opera GX' }] } })).toBe(true);
  });

  it('takes no other browser for Opera', () => {
    for (const userAgent of OTHERS) expect(isOpera({ userAgent }), userAgent).toBe(false);
    expect(isOpera({ userAgent: CHROME, userAgentData: { brands: [{ brand: 'Chromium' }, { brand: 'Google Chrome' }] } })).toBe(false);
    expect(isOpera({})).toBe(false);
    expect(isOpera(undefined)).toBe(false);
  });

  it('leaves Opera on iOS alone: that is WebKit', () => {
    const userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) OPiOS/16.0 Mobile/15E148 Safari/9537.53';
    expect(browserOf(userAgent)).toBe('Opera 16');
    expect(isOpera({ userAgent })).toBe(false);
  });

  it('marks the document in Opera only', () => {
    const root = document.createElement('html');
    markOperaMode(root, { userAgent: CHROME });
    expect(root.hasAttribute(OPERA_ATTR)).toBe(false);
    markOperaMode(root, { userAgent: OPERA });
    expect(root.hasAttribute(OPERA_ATTR)).toBe(true);
  });

  it('draws the planets at the screen\'s own density everywhere else', () => {
    for (const dpr of [1, 1.25, 2, 3]) expect(sceneDpr(false, dpr)).toBe(dpr);
    expect(sceneDpr(true, 1)).toBe(0.75);
    expect(sceneDpr(true, 2)).toBe(1);
  });
});
