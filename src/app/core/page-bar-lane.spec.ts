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

describe('usePageBarLane', () => {
  const shown = signal(true);

  @Component({
    selector: 'sc-lane-host',
    template: '',
    host: { style: 'position: fixed; bottom: 80px; left: 0; height: 58px; width: 100px; display: block' },
  })
  class LaneHost {
    constructor() {
      usePageBarLane(() => shown());
    }
  }

  const rootVar = () => document.documentElement.style.getPropertyValue('--sc-page-bar-top');
  const mount = (display?: string) => {
    const f = TestBed.createComponent(LaneHost);
    if (display) (f.nativeElement as HTMLElement).style.display = display;
    document.body.appendChild(f.nativeElement);
    f.detectChanges();
    return f;
  };

  beforeEach(() => shown.set(true));
  afterEach(() => {
    TestBed.resetTestingModule();
    document.documentElement.style.removeProperty('--sc-page-bar-top');
  });

  it('publishes the bar offset plus its height while shown, and 0 once hidden', () => {
    const f = mount();
    expect(rootVar()).toBe('138px');
    shown.set(false);
    f.detectChanges();
    expect(rootVar()).toBe('0px');
    f.nativeElement.remove();
  });

  it('clears the variable when the page is destroyed', () => {
    const f = mount();
    expect(rootVar()).toBe('138px');
    f.destroy();
    expect(rootVar()).toBe('0px');
    f.nativeElement.remove();
  });

  it('publishes 0 for a bar that is not laid out (display: none)', () => {
    const f = mount('none');
    expect(rootVar()).toBe('0px');
    f.nativeElement.remove();
  });
});
