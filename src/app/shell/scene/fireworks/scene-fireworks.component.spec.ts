import { TestBed } from '@angular/core/testing';
import { OPERA_MODE } from '../../../core/opera-mode';
import type { FireworkShow } from './firework-show';
import { SceneFireworksComponent } from './scene-fireworks.component';

describe('SceneFireworksComponent: the lighter show in Opera (#574)', () => {
  const showIn = (opera: boolean): FireworkShow => {
    TestBed.configureTestingModule({ providers: [{ provide: OPERA_MODE, useValue: opera }] });
    const f = TestBed.createComponent(SceneFireworksComponent);
    f.componentRef.setInput('anchor', document.createElement('div'));
    f.detectChanges();
    return (f.componentInstance as unknown as { show: FireworkShow }).show;
  };
  const webgl2 = () => !!document.createElement('canvas').getContext('webgl2');

  it('starts in full everywhere else', ({ skip }) => {
    if (!webgl2()) return skip('no WebGL2 in this browser');
    const show = showIn(false);
    expect(show.density).toBe(1);
    expect(show.full).toBe(180_000);
  });

  it('starts light in Opera, with every act still on', ({ skip }) => {
    if (!webgl2()) return skip('no WebGL2 in this browser');
    const show = showIn(true);
    expect(show.density).toBeCloseTo(0.45);
    expect(show.full).toBe(60_000);
    expect(show.on).toEqual({ twinkle: true, rocket: true, hq: true, giant: true });
  });
});
