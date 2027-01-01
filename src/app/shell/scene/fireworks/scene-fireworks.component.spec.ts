import { TestBed } from '@angular/core/testing';
import { OPERA_MODE } from '../../../core/opera-mode';
import type { FireworkShow } from './firework-show';
import { HOLIDAYS } from './holidays';
import { SceneFireworksComponent } from './scene-fireworks.component';

describe('SceneFireworksComponent: the lighter show in Opera (#574)', () => {
  const showIn = (opera: boolean): (() => FireworkShow) & { switchTo(h: string): void } => {
    TestBed.configureTestingModule({ providers: [{ provide: OPERA_MODE, useValue: opera }] });
    const f = TestBed.createComponent(SceneFireworksComponent);
    f.componentRef.setInput('anchor', document.createElement('div'));
    const switchTo = (h: string): void => {
      f.componentRef.setInput('holiday', h);
      f.detectChanges();
    };
    switchTo('newYear');
    return Object.assign(() => (f.componentInstance as unknown as { show: FireworkShow }).show, { switchTo });
  };
  const webgl2 = () => !!document.createElement('canvas').getContext('webgl2');

  it('starts in full everywhere else', ({ skip }) => {
    if (!webgl2()) return skip('no WebGL2 in this browser');
    const show = showIn(false)();
    expect(show.density).toBe(1);
    expect(show.full).toBe(180_000);
  });

  it('starts light in Opera, with every act still on', ({ skip }) => {
    if (!webgl2()) return skip('no WebGL2 in this browser');
    const show = showIn(true)();
    expect(show.density).toBeCloseTo(0.45);
    expect(show.full).toBe(60_000);
    expect(show.on).toEqual({ twinkle: true, rocket: true, hq: true, giant: true });
  });

  it('stays light in Opera for every holiday it switches to', ({ skip }) => {
    if (!webgl2()) return skip('no WebGL2 in this browser');
    const show = showIn(true);
    for (const holiday of HOLIDAYS) {
      const before = show();
      show.switchTo(holiday);
      if (holiday !== 'newYear') expect(show(), holiday).not.toBe(before);
      expect(show().density, holiday).toBeCloseTo(0.45);
      expect(show().full, holiday).toBe(60_000);
    }
  });
});
