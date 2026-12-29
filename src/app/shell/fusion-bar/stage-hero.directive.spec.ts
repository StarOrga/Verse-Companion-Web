import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { BetaService } from '../../core/beta.service';
import { ShellChromeService } from './shell-chrome.service';
import { StageHeroDirective, stageSlotTarget } from './stage-hero.directive';

@Component({
  standalone: true,
  imports: [StageHeroDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div scStageHero><p style="height: 20px; margin: 0">title</p><div data-stage-slot style="height: 40px"></div></div>`,
})
class HeroHost {}

describe('StageHeroDirective', () => {
  let css: HTMLStyleElement;
  let host: HTMLElement;

  beforeEach(() => {
    css = document.createElement('style');
    // The two rules of styles.scss that meet here; the second one applies under reduced motion.
    css.textContent = `[data-stage-hero] { margin-top: var(--_hero-shift, 0px); }
      * { transition-duration: 0.01ms !important; }`;
    document.head.append(css);
    host = document.createElement('div');
    host.style.cssText = 'position: absolute; top: 0; left: 0; width: 300px; display: flow-root;';
    document.body.append(host);
  });
  afterEach(() => {
    css.remove();
    host.remove();
  });

  it('settles at the slot target with reduced motion instead of jumping up and down', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: BetaService, useValue: { isEnabled: () => signal(true) } },
        { provide: ShellChromeService, useValue: { stageSearch: signal('stage'), snap: signal(false) } },
      ],
    });
    const fixture = TestBed.createComponent(HeroHost);
    host.append(fixture.nativeElement);
    const slotTop = () => host.querySelector('[data-stage-slot]')!.getBoundingClientRect().top + window.scrollY;
    fixture.detectChanges();
    const tops: number[] = [];
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      tops.push(Math.round(slotTop()));
    }
    expect([...new Set(tops)]).toEqual([stageSlotTarget(window.innerHeight)]);
  });
});
