import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { RoleService } from '../auth/role.service';
import { FEEDBACK_KEY, trackFeedbackKey } from '../core/feedback-press.util';
import { FeedbackCaptureComponent } from './feedback-capture.component';
import {
  captureLine,
  inPage,
  isCaptureClick,
  meaningfulElement,
  nameOf,
  regionsFor,
  roleOf,
  spotFor,
} from './feedback-capture.util';
import { FeedbackComposerSeedService } from './feedback-composer-seed.service';
import { FeedbackSpotDirective } from './feedback-spot.directive';
import { FeedbackSpotService } from './feedback-spot.service';

const t = (key: string, params?: Record<string, string>) =>
  params ? `${key}(${Object.values(params).join('|')})` : key;

function click(init: MouseEventInit): MouseEvent {
  return new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
}

function key(type: 'keydown' | 'keyup', k = FEEDBACK_KEY, init: KeyboardEventInit = {}, on: EventTarget = document.body): void {
  on.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true, ...init }));
}

describe('isCaptureClick', () => {
  const MODS = ['shiftKey', 'altKey', 'ctrlKey', 'metaKey'] as const;
  const link = document.createElement('a');
  link.href = '#x';
  const inner = document.createElement('span');
  link.append(inner);
  const plain = document.createElement('div');
  let stop: () => void;

  beforeEach(() => {
    stop = trackFeedbackKey();
  });
  afterEach(() => stop());

  it('a click while F2 is held captures anywhere, links included (#540)', () => {
    expect(isCaptureClick(click({}), plain)).toBe(false);
    key('keydown');
    expect(isCaptureClick(click({}), plain)).toBe(true);
    expect(isCaptureClick(click({}), inner)).toBe(true);
    key('keydown', FEEDBACK_KEY, { repeat: true });
    expect(isCaptureClick(click({}), plain)).toBe(true);
    key('keyup');
    expect(isCaptureClick(click({}), plain)).toBe(false);
  });

  it('works with the caret in a text field (F2 types nothing), even when the field stops the key event', () => {
    const field = document.createElement('textarea');
    field.addEventListener('keydown', (e) => e.stopImmediatePropagation());
    document.body.append(field);
    key('keydown', FEEDBACK_KEY, {}, field);
    expect(isCaptureClick(click({}), plain)).toBe(true);
    field.remove();
  });

  it('no browser modifier captures: Shift (#540), Alt (#496), Ctrl (#482), Cmd', () => {
    for (const mod of MODS) {
      expect(isCaptureClick(click({ [mod]: true }), plain)).toBe(false);
      expect(isCaptureClick(click({ [mod]: true }), inner)).toBe(false);
    }
  });

  it('leaves chorded and non-left clicks alone while F2 is held', () => {
    key('keydown');
    for (const mod of MODS) expect(isCaptureClick(click({ [mod]: true }), plain)).toBe(false);
    expect(isCaptureClick(click({ button: 1 }), plain)).toBe(false);
  });

  it('a chorded F2 and any other key arm nothing', () => {
    key('keydown', FEEDBACK_KEY, { ctrlKey: true });
    key('keydown', 'f');
    expect(isCaptureClick(click({}), plain)).toBe(false);
  });

  it('a release the page never sees leaves no stuck key: blur, tab change; a repeat does not re-arm', () => {
    key('keydown');
    window.dispatchEvent(new Event('blur'));
    expect(isCaptureClick(click({}), plain)).toBe(false);
    key('keydown', FEEDBACK_KEY, { repeat: true });
    expect(isCaptureClick(click({}), plain)).toBe(false);
    key('keydown');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(isCaptureClick(click({}), plain)).toBe(false);
  });

  it('follows no key once stopped', () => {
    key('keydown');
    stop();
    expect(isCaptureClick(click({}), plain)).toBe(false);
    key('keydown');
    expect(isCaptureClick(click({}), plain)).toBe(false);
  });

  it('never captures the feedback UI itself', () => {
    const fab = document.createElement('sc-feedback-fab');
    const btn = document.createElement('button');
    fab.append(btn);
    key('keydown');
    expect(isCaptureClick(click({}), btn)).toBe(false);
  });
});

describe('element description', () => {
  it('names a button by its text and a labelled control by aria-label', () => {
    const b = document.createElement('button');
    b.textContent = '  Laser-Repeater S3 ';
    expect(roleOf(b)).toBe('button');
    expect(nameOf(b)).toBe('Laser-Repeater S3');
    b.setAttribute('aria-label', 'Schließen');
    expect(nameOf(b)).toBe('Schließen');
  });

  it('never quotes a text field’s typed value', () => {
    const i = document.createElement('input');
    i.value = 'geheim';
    i.placeholder = 'Suche';
    expect(roleOf(i)).toBe('field');
    expect(nameOf(i)).toBe('Suche');
  });

  it('shortens long text', () => {
    const p = document.createElement('a');
    p.textContent = 'x'.repeat(200);
    expect(nameOf(p).length).toBeLessThanOrEqual(60);
  });
});

describe('captureLine', () => {
  const el = { role: 'button' as const, name: 'Laser-Repeater S3' };
  const spot = { kind: 'spot' as const, label: { key: 'L', subKey: 'W', text: null } };

  it('joins view, section and element', () => {
    expect(captureLine([spot], { view: 'classic', path: '/p' }, el, t)).toBe(
      'codex.holo.toggle.classicHint: L W › feedbackCapture.element(feedbackCapture.role.button|Laser-Repeater S3)',
    );
  });

  it('falls back to the route path without a marked section, and to the bare role without a name', () => {
    expect(captureLine([], { view: null, path: '/codex/ships' }, { role: 'image', name: '' }, t)).toBe(
      '/codex/ships › feedbackCapture.role.image',
    );
  });

  it('a shell region gets neither the route nor the Codex view (feedback #342)', () => {
    const header = { kind: 'landmark' as const, key: 'feedbackCapture.area.header', name: '' };
    const nav = { kind: 'landmark' as const, key: 'feedbackCapture.area.navigation', name: 'Haupt' };
    expect(captureLine([header, nav], null, { role: 'button', name: 'Profilbild' }, t)).toBe(
      'feedbackCapture.area.header › feedbackSpot.titled(feedbackCapture.area.navigation|Haupt) › ' +
        'feedbackCapture.element(feedbackCapture.role.button|Profilbild)',
    );
  });

  it('a landmark inside the page keeps the route in front; more than two regions show outermost and innermost', () => {
    const dialog = { kind: 'landmark' as const, key: 'D', name: '' };
    const menu = { kind: 'landmark' as const, key: 'M', name: '' };
    expect(captureLine([dialog, spot, menu], { view: null, path: '/x' }, el, t)).toBe(
      '/x › D › M › feedbackCapture.element(feedbackCapture.role.button|Laser-Repeater S3)',
    );
  });
});

describe('capture of the shell header (feedback #342)', () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = document.createElement('div');
    root.innerHTML = `
      <header id="top">
        <nav aria-label="Haupt"><a id="news" href="/news"><svg id="ico"></svg>News</a></nav>
        <div class="profile-menu">
          <button id="avatar" type="button" aria-label="Konto-Menü" data-feedback-name="Profilbild (Konto-Menü)">
            <img id="pic" src="data:," alt="" />
          </button>
          <div role="menu" aria-label="Konto"><button id="out" role="menuitem">Abmelden</button></div>
        </div>
      </header>
      <div data-feedback-area="feedbackCapture.area.bar"><button id="bar" type="button" aria-label="Suche öffnen"><svg id="barico"></svg></button></div>
      <main><article><header id="inner"><span id="inner-t">Titel</span></header></article></main>`;
    document.body.append(root);
  });

  afterEach(() => root.remove());

  const q = (id: string) => root.querySelector(`#${id}`)!;

  it('an F2+click on the avatar image names the account button, not a nameless image', () => {
    const el = meaningfulElement(q('pic'));
    expect(el.id).toBe('avatar');
    expect(roleOf(el)).toBe('button');
    expect(nameOf(el)).toBe('Profilbild (Konto-Menü)');
  });

  it('the area is the header, not the route — and the page view stays out', () => {
    const target = q('pic');
    expect(inPage(target)).toBe(false);
    const regions = regionsFor(target, null);
    expect(regions).toEqual([{ kind: 'landmark', key: 'feedbackCapture.area.header', name: '' }]);
    const el = meaningfulElement(target);
    expect(captureLine(regions, null, { role: roleOf(el), name: nameOf(el) }, t)).toBe(
      'feedbackCapture.area.header › feedbackCapture.element(feedbackCapture.role.button|Profilbild (Konto-Menü))',
    );
  });

  it('names navigation, menus and attribute-marked regions, outermost first', () => {
    expect(regionsFor(q('ico'), null).map((r) => r.kind === 'landmark' && r.key)).toEqual([
      'feedbackCapture.area.header',
      'feedbackCapture.area.navigation',
    ]);
    expect(meaningfulElement(q('ico')).id).toBe('news');
    const menu = regionsFor(q('out'), null);
    expect(menu[1]).toEqual({ kind: 'landmark', key: 'feedbackCapture.area.menu', name: 'Konto' });
    expect(roleOf(q('out'))).toBe('menuitem');
    expect(regionsFor(q('barico'), null)).toEqual([{ kind: 'landmark', key: 'feedbackCapture.area.bar', name: '' }]);
    expect(nameOf(meaningfulElement(q('barico')))).toBe('Suche öffnen');
  });

  it('a header inside the page’s own article is no shell header', () => {
    expect(inPage(q('inner-t'))).toBe(true);
    expect(regionsFor(q('inner-t'), null)).toEqual([]);
  });
});

describe('FeedbackCaptureComponent', () => {
  @Component({
    standalone: true,
    imports: [FeedbackSpotDirective],
    template: `
      <section id="sec" [scFeedbackSpot]="'codex.detail.columnLoadout'">
        <button id="btn" type="button" (click)="fired.set(fired() + 1)">Laser-Repeater S3</button>
        <a id="lnk" href="#nowhere" (click)="$event.preventDefault()">Zum Schiff</a>
      </section>
    `,
  })
  class PageComponent {
    readonly fired = signal(0);
  }

  function setup(admin: boolean) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: RoleService, useValue: { isAdmin: signal(admin) } },
      ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { feedbackCapture: { element: '{{role}} “{{name}}”' } });
    translate.use('en');
    const cap = TestBed.createComponent(FeedbackCaptureComponent);
    const page = TestBed.createComponent(PageComponent);
    document.body.append(page.nativeElement);
    cap.detectChanges();
    page.detectChanges();
    const seeds = TestBed.inject(FeedbackComposerSeedService);
    return { cap, page, seeds, root: page.nativeElement as HTMLElement };
  }

  afterEach(() => TestBed.resetTestingModule());

  /** The gesture: F2 down, the click, F2 up. */
  function point(el: Element): MouseEvent {
    key('keydown');
    const ev = fire(el, {});
    key('keyup');
    return ev;
  }

  /** The page's own handler cancels the link, so no spec can open a real tab. */
  function fire(el: Element, init: MouseEventInit): MouseEvent {
    const ev = click(init);
    el.dispatchEvent(ev);
    return ev;
  }

  it('admin: F2+click captures the element, cancels its action and seeds the draft', () => {
    const { page, seeds, root } = setup(true);
    const ev = point(root.querySelector('#btn')!);
    expect(ev.defaultPrevented).toBe(true);
    expect(page.componentInstance.fired()).toBe(0);
    const body = seeds.take('admin:new')?.body ?? '';
    expect(body).toContain('›');
    expect(body).toContain('Laser-Repeater S3');
    expect(seeds.openRequests()).toBe(1);
    root.remove();
  });

  it('admin: Ctrl+click and Shift+click capture nothing and reach the page (#482, #540)', () => {
    const { page, seeds, root } = setup(true);
    const ev = fire(root.querySelector('#btn')!, { ctrlKey: true });
    expect(ev.defaultPrevented).toBe(false);
    expect(seeds.openRequests()).toBe(0);
    expect(page.componentInstance.fired()).toBe(1);

    fire(root.querySelector('#lnk')!, { ctrlKey: true });
    expect(seeds.openRequests()).toBe(0);

    const shifted = fire(root.querySelector('#btn')!, { shiftKey: true });
    expect(shifted.defaultPrevented).toBe(false);
    expect(page.componentInstance.fired()).toBe(2);
    expect(seeds.openRequests()).toBe(0);
    root.remove();
  });

  it('non-admin: nothing is captured and the click reaches the page', () => {
    const { page, seeds, root } = setup(false);
    const ev = point(root.querySelector('#btn')!);
    fire(root.querySelector('#btn')!, { ctrlKey: true });
    expect(ev.defaultPrevented).toBe(false);
    expect(page.componentInstance.fired()).toBe(2);
    expect(seeds.openRequests()).toBe(0);
    expect(TestBed.inject(FeedbackSpotService).captureActive()).toBe(false);
    root.remove();
  });

  it('with the dock active the gesture opens its bubble — for a collaborator too — and seeds no old draft', () => {
    const { cap, page, seeds, root } = setup(false);
    const picked: Element[] = [];
    TestBed.inject(FeedbackSpotService).captureSink.set((el) => picked.push(el));
    cap.detectChanges();
    TestBed.tick();

    const ev = point(root.querySelector('#btn')!);
    expect(ev.defaultPrevented).toBe(true);
    expect(page.componentInstance.fired()).toBe(0);
    expect(picked.map((el) => el.id)).toEqual(['btn']);
    expect(seeds.openRequests()).toBe(0);

    // Ctrl+click never points (#482): on a link it opens the tab.
    fire(root.querySelector('#btn')!, { ctrlKey: true });
    expect(picked.length).toBe(1);
    fire(root.querySelector('#lnk')!, { ctrlKey: true });
    expect(picked.length).toBe(1);
    // Alt+click no longer points (#496) — on a link it is the browser's download.
    fire(root.querySelector('#btn')!, { altKey: true });
    expect(picked.length).toBe(1);
    // The F2+click on a link is cancelled, so nothing navigates.
    const onLink = point(root.querySelector('#lnk')!);
    expect(onLink.defaultPrevented).toBe(true);
    expect(picked.map((el) => el.id)).toEqual(['btn', 'lnk']);
    root.remove();
  });

  it('finds the innermost marked section', () => {
    const { root } = setup(true);
    const spots = TestBed.inject(FeedbackSpotService).spots();
    expect(spotFor(spots, root.querySelector('#btn')!)?.el.id).toBe('sec');
    expect(spotFor(spots, document.body)).toBeNull();
    root.remove();
  });
});
