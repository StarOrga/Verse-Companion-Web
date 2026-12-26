import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { OverlayContainer } from '@angular/cdk/overlay';
import { ScTooltipDirective } from './sc-tooltip.directive';

@Component({
  standalone: true,
  imports: [ScTooltipDirective],
  template: `
    <button
      type="button"
      class="a"
      aria-label="Add to hangar"
      [scTooltip]="textA()"
      [scTooltipTier]="tierA()"
      [scTooltipDisabled]="disabledA()"
    >
      +
    </button>
    <button type="button" class="b" aria-label="Pin to compare" [scTooltip]="textB()" scTooltipTier="label">★</button>
    <button type="button" class="c" [scTooltip]="'Clear search'">×</button>
  `,
})
class HostCmp {
  readonly textA = signal<string | null>('Add to hangar');
  readonly tierA = signal<'info' | 'label'>('info');
  readonly disabledA = signal(false);
  readonly textB = signal<string | null>('Pin to compare');
}

describe('ScTooltipDirective', () => {
  let fixture: ComponentFixture<HostCmp>;
  let overlayContainer: OverlayContainer;
  let overlayContainerElement: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostCmp],
    }).compileComponents();
    fixture = TestBed.createComponent(HostCmp);
    // The overlay's flexibleConnectedTo position strategy needs a real, laid
    // out origin (same reasoning as column-menu.component.spec.ts).
    document.body.appendChild(fixture.nativeElement);
    overlayContainer = TestBed.inject(OverlayContainer);
    overlayContainerElement = overlayContainer.getContainerElement();
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    overlayContainer.ngOnDestroy();
  });

  function btnA(): HTMLElement {
    return fixture.nativeElement.querySelector('.a') as HTMLElement;
  }
  function btnB(): HTMLElement {
    return fixture.nativeElement.querySelector('.b') as HTMLElement;
  }
  function btnC(): HTMLElement {
    return fixture.nativeElement.querySelector('.c') as HTMLElement;
  }
  function bubble(): HTMLElement | null {
    return overlayContainerElement.querySelector('.sc-tooltip-bubble');
  }
  // The directive listens for hover on the overlay PANE (the node it holds a
  // reference to), not on the inner `.sc-tooltip-bubble` div — real
  // `mouseenter`/`mouseleave` fire on every ancestor the pointer enters/
  // leaves, a behaviour `dispatchEvent` does not replicate for synthetic
  // events, so tests must target the exact listened-on node.
  function pane(): HTMLElement | null {
    return overlayContainerElement.querySelector('.cdk-overlay-pane');
  }
  // The host listens to pointer events (touch is filtered out), the pane to
  // mouse events — a real mouse fires both, so both are sent.
  function hoverIn(el: HTMLElement, pointerType = 'mouse'): void {
    el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, pointerType }));
    if (pointerType !== 'touch') el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
  }
  function hoverOut(el: HTMLElement): void {
    el.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false, pointerType: 'mouse' }));
    el.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
  }

  it('renders nothing when the tooltip text is empty', fakeAsync(() => {
    const cmp = fixture.componentInstance;
    cmp.textA.set(null);
    fixture.detectChanges();
    hoverIn(btnA());
    tick(2000);
    expect(bubble()).toBeNull();
  }));

  it('Info tier: not open at 1400ms, open at 1500ms', fakeAsync(() => {
    hoverIn(btnA());
    tick(1400);
    expect(bubble()).toBeNull();
    tick(100);
    expect(bubble()).not.toBeNull();
    expect(bubble()!.textContent).toContain('Add to hangar');
  }));

  it('Label tier on an action: waits the long delay', fakeAsync(() => {
    hoverIn(btnB());
    tick(1499);
    expect(bubble()).toBeNull();
    tick(1);
    expect(bubble()).not.toBeNull();
    expect(bubble()!.textContent).toContain('Pin to compare');
  }));

  it('skip delay: a second tooltip opens instantly within 300ms of the first closing', fakeAsync(() => {
    hoverIn(btnA());
    tick(1500);
    expect(bubble()).not.toBeNull();
    hoverOut(btnA());
    tick(150); // hover grace closes it
    expect(bubble()).toBeNull();

    tick(200); // still inside the 300ms skip window
    hoverIn(btnB());
    fixture.detectChanges();
    tick(0);
    expect(bubble()).not.toBeNull();
    expect(bubble()!.textContent).toContain('Pin to compare');
  }));

  it('keyboard (Tab) focus opens instantly; plain mouse focus does not', fakeAsync(() => {
    // Simulate the last-interaction-was-keyboard heuristic the directive
    // tracks itself (see sc-tooltip.directive.ts — real :focus-visible
    // heuristics are not reproducible with synthetic events).
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    btnA().focus();
    fixture.detectChanges();
    tick(0);
    expect(bubble()).not.toBeNull();
    btnA().blur();
    tick(200);
    expect(bubble()).toBeNull();

    // Plain mouse-driven focus (mousedown resets the modality heuristic to
    // "not keyboard") must NOT open instantly — only after the normal delay.
    document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    btnA().focus();
    fixture.detectChanges();
    tick(0);
    expect(bubble()).toBeNull();
  }));

  it('Escape closes the tooltip', fakeAsync(() => {
    hoverIn(btnA());
    tick(1500);
    expect(bubble()).not.toBeNull();
    btnA().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    tick(0);
    expect(bubble()).toBeNull();
  }));

  it('hoverable (WCAG 1.4.13): moving the pointer onto the bubble keeps it open', fakeAsync(() => {
    hoverIn(btnA());
    tick(1500);
    const el = bubble();
    expect(el).not.toBeNull();
    hoverOut(btnA());
    tick(100); // inside the grace period
    hoverIn(pane()!);
    tick(200); // would have closed by now if the bubble hover weren't honoured
    expect(bubble()).not.toBeNull();
    hoverOut(pane()!);
    tick(200);
    expect(bubble()).toBeNull();
  }));

  it('sets aria-describedby only when the tooltip text differs from the accessible name', fakeAsync(() => {
    // btnC has no aria-label and no text other than "×" — tooltip text
    // ("Clear search") differs from the accessible name, so describedby IS set.
    hoverIn(btnC());
    tick(1500);
    expect(btnC().getAttribute('aria-describedby')).toBeTruthy();
    hoverOut(btnC());
    tick(200);
    expect(btnC().hasAttribute('aria-describedby')).toBe(false);

    // btnB's aria-label ("Pin to compare") equals its tooltip text exactly —
    // describedby would read the name twice, so it must stay unset.
    hoverIn(btnB());
    tick(1500);
    expect(bubble()).not.toBeNull();
    expect(btnB().hasAttribute('aria-describedby')).toBe(false);
  }));

  it('never opens from a touch hover — a tap would otherwise show it a moment later', fakeAsync(() => {
    hoverIn(btnB(), 'touch');
    tick(2000);
    expect(bubble()).toBeNull();
  }));

  // REQ-8: touch has no hover, so the tooltip opens on a long-press and a tap anywhere else closes it.
  it('opens on a 500 ms touch long-press and closes on a tap outside', fakeAsync(() => {
    btnB().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: 5, clientY: 5 }));
    tick(499);
    expect(bubble()).toBeNull();
    tick(1);
    expect(bubble()?.textContent?.trim()).toBe('Pin to compare');
    btnB().dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
    tick(0);
    expect(bubble()).not.toBeNull();

    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
    tick(0);
    expect(bubble()).toBeNull();
  }));

  it('does not open when the finger lifts before the long-press', fakeAsync(() => {
    btnB().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
    tick(300);
    btnB().dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
    tick(1000);
    expect(bubble()).toBeNull();
  }));

  it('follows a text change while open, and Escape closes a hover-opened tooltip from anywhere', fakeAsync(() => {
    hoverIn(btnB());
    tick(1500);
    expect(bubble()?.textContent?.trim()).toBe('Pin to compare');

    fixture.componentInstance.textB.set('Pinned');
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    expect(bubble()?.textContent?.trim()).toBe('Pinned');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    tick(0);
    expect(bubble()).toBeNull();
  }));

  it('removes its overlay on destroy', fakeAsync(() => {
    hoverIn(btnA());
    tick(1500);
    expect(bubble()).not.toBeNull();
    fixture.destroy();
    tick(0);
    expect(overlayContainerElement.querySelector('.sc-tooltip-bubble')).toBeNull();
  }));

  it('destroy is null-safe when the overlay was disposed from outside (route change)', fakeAsync(() => {
    hoverIn(btnB());
    tick(1500);
    expect(bubble()).not.toBeNull();
    // Tear the overlay down underneath the directive, as a navigation does.
    const dir = (fixture.debugElement.query((d) => d.nativeElement === btnB())!.injector.get(ScTooltipDirective)) as unknown as {
      overlayRef: { dispose(): void } | null;
    };
    dir.overlayRef!.dispose();
    expect(() => fixture.destroy()).not.toThrow();
  }));
});

// A wrapper that only carries the tooltip of the control inside it (a disabled
// button's "why is this locked") — display: contents so it stays out of the
// layout. The admin, rank card and holo stage use this shape.
describe('ScTooltipDirective on a display: contents wrapper', () => {
  @Component({
    standalone: true,
    imports: [ScTooltipDirective],
    template: `
      <div style="margin: 200px 0 0 320px">
        <span class="wrap" style="display: contents" [scTooltip]="'Locked: last admin'" scTooltipTier="label">
          <button type="button" class="inner">Make viewer</button>
        </span>
      </div>
    `,
  })
  class WrapHost {}

  let fixture: ComponentFixture<WrapHost>;
  let overlayContainer: OverlayContainer;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [WrapHost] }).compileComponents();
    fixture = TestBed.createComponent(WrapHost);
    document.body.appendChild(fixture.nativeElement);
    overlayContainer = TestBed.inject(OverlayContainer);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    overlayContainer.ngOnDestroy();
  });

  const inner = () => fixture.nativeElement.querySelector('.inner') as HTMLButtonElement;
  const bubble = () => overlayContainer.getContainerElement().querySelector('.sc-tooltip-bubble') as HTMLElement | null;

  it('opens on keyboard focus of the control inside the wrapper', fakeAsync(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    inner().focus();
    fixture.detectChanges();
    tick(0);
    expect(bubble()?.textContent).toContain('Locked: last admin');
    inner().blur();
    tick(200);
    expect(bubble()).toBeNull();
  }));

  it('places the bubble at the control, not at the page origin', fakeAsync(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    inner().focus();
    fixture.detectChanges();
    tick(0);
    const pane = bubble()!.getBoundingClientRect();
    const btn = inner().getBoundingClientRect();
    // The wrapper itself measures 0×0 at (0,0); anchored to it the bubble
    // would sit in the top-left corner, far from the button.
    expect(Math.abs(pane.left + pane.width / 2 - (btn.left + btn.width / 2))).toBeLessThan(150);
    expect(Math.abs(pane.top - btn.top)).toBeLessThan(150);
    inner().blur();
    tick(200);
  }));
});

@Component({
  standalone: true,
  imports: [ScTooltipDirective],
  template: `
    <button type="button" class="outer" [scTooltip]="'Port: shield 1'" scTooltipTier="label">
      <span class="plain">Shield</span>
      <span class="chip" [scTooltip]="chipText()">Regen</span>
    </button>
  `,
})
class NestedHostCmp {
  readonly chipText = signal<string | null>('Regen per second');
}

describe('ScTooltipDirective with a tooltip host nested inside another', () => {
  let fixture: ComponentFixture<NestedHostCmp>;
  let overlayContainer: OverlayContainer;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [NestedHostCmp] }).compileComponents();
    fixture = TestBed.createComponent(NestedHostCmp);
    document.body.appendChild(fixture.nativeElement);
    overlayContainer = TestBed.inject(OverlayContainer);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    overlayContainer.ngOnDestroy();
  });

  const q = (sel: string) => fixture.nativeElement.querySelector(sel) as HTMLElement;
  const bubbles = () => Array.from(overlayContainer.getContainerElement().querySelectorAll('.sc-tooltip-bubble')) as HTMLElement[];

  // A real pointer moving onto `target` fires pointerover on it (bubbling),
  // then pointerenter on every newly entered host, outermost first.
  function moveOnto(target: HTMLElement, entered: HTMLElement[]): void {
    target.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    for (const el of entered) el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, pointerType: 'mouse' }));
  }
  function leave(el: HTMLElement): void {
    el.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false, pointerType: 'mouse' }));
  }

  it('hovering the inner host shows only the inner tooltip, never both', fakeAsync(() => {
    moveOnto(q('.chip'), [q('.outer'), q('.chip')]);
    tick(2000);
    expect(bubbles().length).toBe(1);
    expect(bubbles()[0].textContent).toContain('Regen per second');
  }));

  it('moving from the outer area onto the inner host closes the outer tooltip', fakeAsync(() => {
    moveOnto(q('.plain'), [q('.outer')]);
    tick(500);
    expect(bubbles().length).toBe(1);
    expect(bubbles()[0].textContent).toContain('Port: shield 1');

    moveOnto(q('.chip'), [q('.chip')]);
    tick(0);
    expect(bubbles().length).toBe(1);
    expect(bubbles()[0].textContent).toContain('Regen per second');

    // Back on the outer area: the inner one closes, the outer one returns.
    q('.plain').dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    leave(q('.chip'));
    tick(1000);
    expect(bubbles().length).toBe(1);
    expect(bubbles()[0].textContent).toContain('Port: shield 1');
    leave(q('.outer'));
    tick(200);
  }));

  it('an inner host without text does not silence the outer tooltip', fakeAsync(() => {
    fixture.componentInstance.chipText.set(null);
    fixture.detectChanges();
    moveOnto(q('.chip'), [q('.outer'), q('.chip')]);
    tick(500);
    expect(bubbles().length).toBe(1);
    expect(bubbles()[0].textContent).toContain('Port: shield 1');
    leave(q('.outer'));
    tick(200);
  }));
});

@Component({
  standalone: true,
  imports: [ScTooltipDirective],
  template: `
    <div style="margin: 200px 0 0 320px">
      <a class="card" href="#card" (click)="cardClicks = cardClicks + 1">
        Card
        <button type="button" class="info" aria-label="More info" [scTooltip]="'How the score is computed'" scTooltipTier="help">
          i
        </button>
      </a>
      <span class="q" [scTooltip]="'What quality means'" scTooltipTier="help">?</span>
      <button type="button" class="outside">Elsewhere</button>
      <button type="button" class="named" [scTooltip]="'Shield regen per second'">Regen</button>
      <button type="button" class="glyph" [scTooltip]="'Close'">✕</button>
      <button type="button" class="same" aria-label="Pin" [scTooltip]="'Pin'">Pin it</button>
      <button type="button" class="disc" aria-expanded="true" aria-label="Details" [scTooltip]="'Details'">ⓘ</button>
      <button type="button" class="fab" aria-expanded="false" aria-label="Open feedback (3)" [scTooltip]="'Open'" scTooltipTier="label">β 3</button>
      <button type="button" class="star" aria-label="Star 1" [scTooltip]="'Star 1'" scTooltipTier="value">★</button>
      <button type="button" class="locked" aria-disabled="true" aria-label="Save" [scTooltip]="'Sign in first'" scTooltipTier="label">💾</button>
      <button type="button" class="cut" [scTooltip]="'Aegis Avenger Titan'" scTooltipTier="label">Aegis Aven…</button>
    </div>
  `,
})
class TierHostCmp {
  cardClicks = 0;
}

describe('ScTooltipDirective tiers (feedback #473)', () => {
  let fixture: ComponentFixture<TierHostCmp>;
  let overlayContainer: OverlayContainer;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [TierHostCmp] }).compileComponents();
    fixture = TestBed.createComponent(TierHostCmp);
    document.body.appendChild(fixture.nativeElement);
    overlayContainer = TestBed.inject(OverlayContainer);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    overlayContainer.ngOnDestroy();
  });

  const q = (sel: string) => fixture.nativeElement.querySelector(sel) as HTMLElement;
  const bubble = () => overlayContainer.getContainerElement().querySelector('.sc-tooltip-bubble') as HTMLElement | null;
  const hoverIn = (el: HTMLElement) => el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, pointerType: 'mouse' }));
  const hoverOut = (el: HTMLElement) => el.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false, pointerType: 'mouse' }));

  it('help tier never opens on hover or keyboard focus', fakeAsync(() => {
    hoverIn(q('.info'));
    tick(3000);
    expect(bubble()).toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    q('.info').focus();
    tick(0);
    expect(bubble()).toBeNull();
  }));

  it('help tier opens at once on click, toggles, and the click does not reach the card link', fakeAsync(() => {
    expect(q('.info').getAttribute('aria-expanded')).toBe('false');
    q('.info').click();
    tick(0);
    expect(bubble()?.textContent).toContain('How the score is computed');
    expect(q('.info').getAttribute('aria-expanded')).toBe('true');
    expect(q('.info').getAttribute('aria-describedby')).toBeTruthy();
    expect(fixture.componentInstance.cardClicks).toBe(0);

    // Leaving with the pointer does not close a clicked tooltip.
    hoverOut(q('.info'));
    tick(500);
    expect(bubble()).not.toBeNull();

    q('.info').click();
    tick(0);
    expect(bubble()).toBeNull();
    expect(q('.info').getAttribute('aria-expanded')).toBe('false');
    expect(q('.info').hasAttribute('aria-describedby')).toBe(false);
  }));

  it('help tier closes on a pointerdown beside it and on Escape', fakeAsync(() => {
    q('.info').click();
    tick(0);
    expect(bubble()).not.toBeNull();
    q('.outside').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
    tick(0);
    expect(bubble()).toBeNull();

    q('.info').click();
    tick(0);
    expect(bubble()).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    tick(0);
    expect(bubble()).toBeNull();
  }));

  it('help tier on a bare span becomes a keyboard button that Enter and Space toggle', fakeAsync(() => {
    const span = q('.q');
    expect(span.getAttribute('role')).toBe('button');
    expect(span.getAttribute('tabindex')).toBe('0');
    span.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    tick(0);
    expect(bubble()?.textContent).toContain('What quality means');
    span.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    tick(0);
    expect(bubble()).toBeNull();
  }));

  it('leaves the aria-expanded of a host that is no help icon alone', () => {
    expect(q('.disc').getAttribute('aria-expanded')).toBe('true');
    expect(q('.named').hasAttribute('aria-expanded')).toBe(false);
  });

  it('without a tier, a labelled host waits the long delay', fakeAsync(() => {
    hoverIn(q('.named'));
    tick(1400);
    expect(bubble()).toBeNull();
    tick(100);
    expect(bubble()).not.toBeNull();
    hoverOut(q('.named'));
    tick(200);
  }));

  it('an action that the tooltip only names (glyph-only, or aria-label = tooltip) waits the long delay', fakeAsync(() => {
    hoverIn(q('.glyph'));
    tick(1400);
    expect(bubble()).toBeNull();
    tick(100);
    expect(bubble()?.textContent).toContain('Close');
    hoverOut(q('.glyph'));
    tick(1000);
    expect(bubble()).toBeNull();

    hoverIn(q('.same'));
    tick(1400);
    expect(bubble()).toBeNull();
    tick(100);
    expect(bubble()?.textContent).toContain('Pin');
    hoverOut(q('.same'));
    tick(200);
  }));

  it('an info glyph, a data mark, a disabled reason and a cut-off text stay short', fakeAsync(() => {
    for (const sel of ['.disc', '.star', '.locked', '.cut']) {
      hoverIn(q(sel));
      tick(499);
      expect(bubble(), sel).toBeNull();
      tick(1);
      expect(bubble(), sel).not.toBeNull();
      hoverOut(q(sel));
      tick(1000);
    }
  }));

  it('a short tooltip that just closed does not open an action tooltip at once', fakeAsync(() => {
    hoverIn(q('.cut'));
    tick(500);
    hoverOut(q('.cut'));
    tick(150);
    hoverIn(q('.fab'));
    tick(1400);
    expect(bubble()).toBeNull();
    tick(100);
    expect(bubble()?.textContent).toContain('Open');
    hoverOut(q('.fab'));
    tick(200);
  }));

  it('pressing a button that opens something drops its pending tooltip', fakeAsync(() => {
    hoverIn(q('.fab'));
    tick(600);
    q('.fab').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
    tick(3000);
    expect(bubble()).toBeNull();
    hoverOut(q('.fab'));
    tick(200);
  }));

  it('a long-press the browser took over does not swallow the next tap', fakeAsync(() => {
    const clicks = vi.fn();
    q('.fab').addEventListener('click', clicks);
    q('.fab').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
    tick(500);
    // Android shows its link menu: pointercancel, and no click ever follows.
    q('.fab').dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' }));
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
    tick(0);

    q('.fab').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
    q('.fab').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
    q('.fab').click();
    expect(clicks).toHaveBeenCalledTimes(1);
    tick(1000);
  }));

  it('closes on leaving again after Escape closed it under a pointer on the bubble', fakeAsync(() => {
    hoverIn(q('.fab'));
    tick(3000);
    hoverOut(q('.fab'));
    overlayContainer.getContainerElement().querySelector('.cdk-overlay-pane')!.dispatchEvent(new MouseEvent('mouseenter'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    tick(3000);
    expect(bubble()).toBeNull();

    hoverIn(q('.fab'));
    tick(3000);
    expect(bubble()).not.toBeNull();
    hoverOut(q('.fab'));
    tick(1000);
    expect(bubble()).toBeNull();
  }));
});
