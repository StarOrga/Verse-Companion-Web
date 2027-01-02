import { ChangeDetectionStrategy, Component, ViewEncapsulation, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { AnalyticsService } from '../../../core/analytics.service';
import { ViewportModeService } from '../../../core/viewport-mode';
import { FireworkDeskComponent } from './firework-desk.component';
import { FireworkDeskService } from './firework-desk.service';
import { FIREWORK_VIEW_ATTR, FireworkViewService } from './firework-view.service';

@Component({ selector: 'sc-test-page', standalone: true, template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class PageComponent {}

/** Brings the real global rules into the test page. */
@Component({
  selector: 'sc-test-rules',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './_firework-view.scss',
  template: '',
})
class RulesComponent {}

describe('only the fireworks (#576)', () => {
  let root: HTMLElement, off: () => void, track: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<FireworkDeskComponent>;
  const q = <T extends HTMLElement>(s: string): T | null => root.querySelector<T>(s);
  const seen = (s: string): string => getComputedStyle(q(s)!).visibility;
  const settleTransitions = (): void => document.getAnimations().forEach((a) => a instanceof CSSTransition && a.finish());
  const press = (key: string): void => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    fixture.detectChanges();
  };
  const click = (s: string): void => {
    q(s)!.click();
    fixture.detectChanges();
  };

  const setup = async (phone = false): Promise<void> => {
    track = vi.fn();
    const no = signal(false);
    TestBed.configureTestingModule({
      imports: [RulesComponent, FireworkDeskComponent],
      providers: [
        provideRouter([{ path: '**', component: PageComponent }]),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: AnalyticsService, useValue: { track } },
        { provide: ViewportModeService, useValue: { phone: signal(phone), compact: no, tablet: no, barOff: no } },
      ],
    });
    await TestBed.inject(Router).navigateByUrl('/verse');
    TestBed.createComponent(RulesComponent);
    const desk = TestBed.inject(FireworkDeskService);
    off = desk.attach(() => undefined);
    desk.inView.set(true);
    fixture = TestBed.createComponent(FireworkDeskComponent);
    // The app's outline: root > routed content > shell > scene, page, desk.
    root = document.createElement('sc-root');
    root.innerHTML = `<div class="routed-content"><sc-shell><sc-shell-scene><i>planet</i></sc-shell-scene>
      <main><button class="page" style="visibility: visible">search</button></main><sc-firework-desk></sc-firework-desk></sc-shell></div>`;
    document.body.append(root);
    q('sc-firework-desk')!.append(fixture.nativeElement);
    fixture.detectChanges();
  };

  afterEach(() => {
    TestBed.inject(FireworkViewService).end();
    off();
    root.remove();
  });

  it('hides the page and keeps the scene and the desk, then brings the same page back', async () => {
    await setup();
    const page = q('.page')!;
    click('.fab');
    click('.only');
    expect(document.documentElement.getAttribute(FIREWORK_VIEW_ATTR)).toBe('on');
    // The fade runs on the document's timeline, which stands still while the browser draws no frames (a loaded
    // CI machine): start it, then end it here instead of waiting for frames.
    expect(seen('.page')).toBe('visible');
    settleTransitions();
    expect(seen('.page')).toBe('hidden');
    page.focus();
    expect(document.activeElement).not.toBe(page);
    for (const kept of ['sc-shell-scene i', '.fab', '.only']) expect(seen(kept), kept).toBe('visible');
    expect(track).toHaveBeenCalledWith('app:fireworks_view_toggle', { only_fireworks: true });

    click('.only');
    expect(q('.page')).toBe(page);
    expect(seen('.page')).toBe('visible');
    await expect.poll(() => document.documentElement.hasAttribute(FIREWORK_VIEW_ATTR), { timeout: 3000 }).toBe(false);
  });

  it('ends on Escape once the desk is closed; the first Escape closes the desk', async () => {
    await setup();
    const view = TestBed.inject(FireworkViewService);
    click('.fab');
    click('.only');
    q('.only')!.focus();
    press('Escape');
    expect(q('.only')).toBeNull();
    expect(view.on()).toBe(true);
    press('Escape');
    expect(view.on()).toBe(false);
  });

  it('keeps the hidden page\'s shortcuts quiet, and gives them back', async () => {
    await setup();
    const heard = vi.fn();
    document.addEventListener('keydown', heard);
    click('.fab');
    click('.only');
    press('/');
    expect(heard).not.toHaveBeenCalled();
    click('.only');
    press('/');
    expect(heard).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', heard);
  });

  it('ends with a navigation, and with the show', async () => {
    await setup();
    const view = TestBed.inject(FireworkViewService), desk = TestBed.inject(FireworkDeskService);
    click('.fab');
    click('.only');
    await TestBed.inject(Router).navigateByUrl('/codex');
    expect(view.on()).toBe(false);
    fixture.detectChanges();
    click('.only');
    expect(view.on()).toBe(true);
    desk.inView.set(false);
    TestBed.tick();
    expect(view.on()).toBe(false);
  });

  it('brings its own button where the Tools dial usually holds it', async () => {
    await setup(true);
    expect(q('.fab')).toBeNull();
    TestBed.inject(FireworkViewService).start(() => false);
    fixture.detectChanges();
    expect(q('.fab')).not.toBeNull();
  });
});
