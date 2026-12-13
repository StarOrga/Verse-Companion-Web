/**
 * The bodies' posters (scripts/bake-body-posters.mjs → public/planet/bodies/posters/):
 * each planet as the body engine itself draws it, at a few fixed engine clocks.
 *
 * Why: a Verse subpage's big planet is the engine's living body, but the engine
 * needs a context, its shaders and ~0.5 MB of maps first. Until then the scene
 * showed a flat CSS gradient, and the planet visibly jumped from that disc to the
 * real one (2026-12-13, 1-1.5 s on a busy GPU). A poster is the engine's own first
 * frame: the engine starts its clock at the poster's clock, so the live planet
 * takes over pixel for pixel instead of replacing a stand-in.
 *
 * Every page load picks one slot (by wall clock, so visits still show another
 * face) and keeps it: the scene's CSS and the engine read the same slot.
 * Free of the DOM: the worker never needs it, the engine passes the clock on.
 */

import type { BodyKind } from './body-gl';

/** The planets that have posters (the sun is drawn live only). */
export type PosterKind = Exclude<BodyKind, 'sun'>;

/** Where the posters live, relative to the document base (`<base href="/">`). */
export const BODY_POSTER_DIR = 'planet/bodies/posters/';

/** How many faces per planet are baked. */
export const POSTER_SLOTS = 6;

/**
 * Engine clock of a slot, in ms. 19 s apart: with the planets' turn periods
 * (70 / 110 / 130 s) the six slots spread every planet over its whole turn.
 * Keep in step with scripts/bake-body-posters.mjs (it imports this file).
 */
export const POSTER_STEP_MS = 19_000;

/** Edge length of a baked poster, px (a WebP with alpha, square, the disc fills it). */
export const POSTER_SIZE = 768;

export const posterClock = (slot: number): number => slot * POSTER_STEP_MS;

export const posterFile = (kind: PosterKind, slot: number): string => `${kind}-${slot}.webp`;

/** Slot for a wall-clock time: another one every minute, so every visit shows another face. */
export function posterSlotAt(epochMs: number): number {
  return Math.floor(epochMs / 60_000) % POSTER_SLOTS;
}

let pageSlot: number | null = null;

/** This page load's slot: chosen on first use, then fixed, so the CSS poster and the engine agree. */
export function pagePosterSlot(): number {
  pageSlot ??= posterSlotAt(Date.now());
  return pageSlot;
}

/** Resets the page's slot (specs only). */
export function resetPagePosterSlot(slot: number | null = null): void {
  pageSlot = slot;
}

/** Root-relative URL of a poster, for CSS (`url(...)` in a custom property resolves against the document). */
export const posterUrl = (kind: PosterKind, slot: number): string => `/${BODY_POSTER_DIR}${posterFile(kind, slot)}`;
