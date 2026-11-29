import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { pageBarTopPx, usePageBarLane } from './page-bar-lane';

describe('pageBarTopPx', () => {
  it('is the bar bottom offset plus its height while the bar is shown', () => {
    expect(pageBarTopPx(true, 58, 80)).toBe(138);
  });
  it('is 0 while hidden or off-layout', () => {
    expect(pageBarTopPx(false, 58, 80)).toBe(0);
    expect(pageBarTopPx(true, 0, 80)).toBe(0);
  });
  it('is 0 when the bar is parked at the top (computed bottom is auto, so NaN)', () => {
    expect(pageBarTopPx(true, 44, Number.NaN)).toBe(0);
  });
});
