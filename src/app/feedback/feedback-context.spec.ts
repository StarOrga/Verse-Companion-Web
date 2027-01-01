import { describe, expect, it } from 'vitest';
import {
  FEEDBACK_CONTEXT_LIMITS,
  appVersionOf,
  buildFeedbackContext,
  contextColumns,
  normalizeSpot,
  routeOf,
} from './feedback-context';
import { browserOf } from '../core/browser';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EDGE = `${CHROME} Edg/131.0.2903.51`;
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
const SAFARI = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

describe('feedback context', () => {
  it('keeps path and query but drops origin and fragment', () => {
    expect(routeOf('/codex/ships?q=c8')).toBe('/codex/ships?q=c8');
    expect(routeOf('https://versecompanion-alpha.vercel.app/hangar?x=1#top')).toBe('/hangar?x=1');
    expect(routeOf('')).toBe('/');
    expect(routeOf('verse')).toBe('/verse');
  });

  it('keeps the known β switches on the spot and on the device, and nothing else (#552)', () => {
    const beta = { shell: true, codex: false, other: true, verse: 'yes' } as never;
    const spot = { selector: '#a', label: 'a', rect: { x: 0, y: 0, w: 1, h: 1 }, viewport: { w: 1, h: 1 }, beta, view: 'hq=chart' };
    expect(normalizeSpot(spot)?.beta).toEqual({ shell: true, codex: false });
    expect(normalizeSpot(spot)).not.toHaveProperty('view');
    const ctx = buildFeedbackContext({ url: '/hq/storage', view: 'hq=chart · storage=deck', viewport: { w: 1920, h: 955 }, isPhone: false, beta });
    expect(contextColumns(ctx)).toMatchObject({ route: '/hq/storage', view: 'hq=chart · storage=deck', device: { beta: { shell: true, codex: false } }, spot: null });
  });

  it('names the browser with its major version, most specific first', () => {
    expect(browserOf(CHROME)).toBe('Chrome 131');
    expect(browserOf(EDGE)).toBe('Edge 131');
    expect(browserOf(FIREFOX)).toBe('Firefox 133');
    expect(browserOf(SAFARI)).toBe('Safari 18');
    expect(browserOf(undefined)).toBe('Unknown');
  });

  it('joins release and commit, and stays honest on a local build', () => {
    expect(appVersionOf('v0.302.4', '7226987abc')).toBe('0.302.4+7226987');
    expect(appVersionOf('v0.302.4', '')).toBe('0.302.4');
    expect(appVersionOf('dev', '7226987')).toBe('dev');
    expect(appVersionOf(undefined, null)).toBe('dev');
    expect(appVersionOf('v0.302.4', 'not-a-sha')).toBe('0.302.4');
  });

  it('normalises a spot: rounded numbers, collapsed label, bounded text; no selector = no spot', () => {
    const spot = normalizeSpot({
      selector: 'main > .card:nth-of-type(2)',
      label: '  C8  \n Pisces   ',
      rect: { x: 10.4, y: 20.6, w: 100.2, h: Number.NaN },
      viewport: { w: 1280, h: 800 },
    });
    expect(spot).toEqual({
      selector: 'main > .card:nth-of-type(2)',
      label: 'C8 Pisces',
      rect: { x: 10, y: 21, w: 100, h: 0 },
      viewport: { w: 1280, h: 800 },
    });
    expect(normalizeSpot({ ...spot!, scroll: 812.6 })).toEqual({ ...spot, scroll: 813 });
    expect(normalizeSpot({ ...spot!, scroll: 0 })).toEqual(spot);
    expect(normalizeSpot(null)).toBeNull();
    expect(normalizeSpot({ selector: '', label: '', rect: { x: 0, y: 0, w: 0, h: 0 }, viewport: { w: 0, h: 0 } })).toBeNull();
    const long = normalizeSpot({ selector: 'a'.repeat(900), label: 'b'.repeat(900), rect: { x: 0, y: 0, w: 1, h: 1 }, viewport: { w: 1, h: 1 } });
    expect(long?.selector.length).toBe(FEEDBACK_CONTEXT_LIMITS.selector);
    expect(long?.label.length).toBe(FEEDBACK_CONTEXT_LIMITS.label);
  });

  it('builds the insert columns', () => {
    const ctx = buildFeedbackContext({
      url: '/codex/ships?q=c8',
      view: ' Waffen ',
      userAgent: CHROME,
      viewport: { w: 390.4, h: 844 },
      isPhone: true,
      release: 'v0.302.4',
      commit: '7226987',
      spot: null,
    });
    expect(contextColumns(ctx)).toEqual({
      route: '/codex/ships?q=c8',
      view: 'Waffen',
      device: { browser: 'Chrome 131', viewport: { w: 390, h: 844 }, isPhone: true },
      app_version: '0.302.4+7226987',
      spot: null,
    });
    expect(buildFeedbackContext({ url: '/', viewport: { w: 1, h: 1 }, isPhone: false }).view).toBeNull();
  });
});
