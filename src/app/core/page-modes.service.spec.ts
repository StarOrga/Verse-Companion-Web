import { DestroyRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { PageModesService } from './page-modes.service';

/** A stand-in for a component's DestroyRef: `end()` runs what was registered. */
function owner(): { ref: DestroyRef; end: () => void } {
  const fns: (() => void)[] = [];
  return { ref: { onDestroy: (fn: () => void) => (fns.push(fn), () => undefined) } as unknown as DestroyRef, end: () => fns.forEach((f) => f()) };
}

describe('PageModesService (#552)', () => {
  it('names every published mode, follows it, and forgets it with its owner', () => {
    const svc = TestBed.inject(PageModesService);
    expect(svc.text()).toBeNull();
    const hq = signal<string | null>('chart');
    const shell = owner();
    const page = owner();
    svc.publish('hq', hq, shell.ref);
    svc.publish('storage', () => 'deck', page.ref);
    expect(svc.text()).toBe('hq=chart · storage=deck');
    hq.set('classic');
    expect(svc.text()).toBe('hq=classic · storage=deck');
    page.end();
    expect(svc.text()).toBe('hq=classic');
    hq.set(null);
    expect(svc.text()).toBeNull();
    shell.end();
  });
});
