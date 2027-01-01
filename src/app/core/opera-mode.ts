import { InjectionToken } from '@angular/core';
import { type BrowserHints, isOpera } from './browser';

/**
 * Opera mode (admin feedback #574). Readers reported about 5 pictures a second on the start page in
 * Opera, never in Chrome or Edge. So in Opera, and only there, the costly background elements are
 * drawn more cheaply. Every other browser gets the full picture, and no function differs.
 *
 * This file is the one place that decides it. What is reduced (docs/performance-plan.md, section 10):
 * background clocks at half pace ({@link OPERA_TICK_MS}), planets with fewer pixels ({@link sceneDpr}),
 * the lighter fireworks at about 30 pictures a second, and two window-sized layers of the planets'
 * projection (`html[data-sc-opera]`, briefing-transmit). The settings tell the reader.
 */
export const OPERA_MODE = new InjectionToken<boolean>('OPERA_MODE', {
  providedIn: 'root',
  factory: () => typeof navigator !== 'undefined' && isOpera(navigator as BrowserHints),
});

/** On `<html>` in Opera, for stylesheets. */
export const OPERA_ATTR = 'data-sc-opera';

/** The background clocks' step in Opera: half the 15 Hz of everywhere else, so half the whole-window frames at rest. */
export const OPERA_TICK_MS = 133;

/** The share of the screen's pixels per edge a planet is drawn with in Opera. */
const OPERA_SCALE = 0.75;

/** The pixel density the planets are drawn at: the screen's own, in Opera a share of it and never above one. */
export function sceneDpr(opera: boolean, dpr = devicePixelRatio): number {
  return opera ? Math.min(1, (dpr || 1) * OPERA_SCALE) : dpr;
}

/** Marks the document before the app starts, so no layer is first drawn in full. */
export function markOperaMode(root: HTMLElement = document.documentElement, nav: BrowserHints = navigator as BrowserHints): void {
  root.toggleAttribute(OPERA_ATTR, isOpera(nav));
}
