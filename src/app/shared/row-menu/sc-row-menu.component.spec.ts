import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Overlay, OverlayContainer, OverlayRef } from '@angular/cdk/overlay';
import { provideTranslateService } from '@ngx-translate/core';
import { ScRowMenuComponent, ScRowMenuItem } from './sc-row-menu.component';

describe('ScRowMenuComponent', () => {
  let fixture: ComponentFixture<ScRowMenuComponent>;
  let overlay: OverlayContainer;
  let picked: string[];

  const items: ScRowMenuItem[] = [
    { id: 'a', label: 'Alpha' },
    { id: 'b', label: 'Beta', disabled: true, hint: 'Locked' },
    { id: 'c', label: 'Gamma', tone: 'danger' },
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ScRowMenuComponent],
      providers: [provideTranslateService()],
    }).compileComponents();
    fixture = TestBed.createComponent(ScRowMenuComponent);
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('label', 'More');
    picked = [];
    fixture.componentInstance.picked.subscribe((id) => picked.push(id));
    document.body.appendChild(fixture.nativeElement);
    overlay = TestBed.inject(OverlayContainer);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    overlay.ngOnDestroy();
  });

  const trigger = () => fixture.nativeElement.querySelector('button') as HTMLButtonElement;
  const menuItems = () => Array.from(overlay.getContainerElement().querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));

  /** A page scroll is a run of events. In full-suite runs a single one was missed now and then (cause not found, never alone). */
  const scrollUntil = (check: () => void) =>
    vi.waitFor(() => {
      document.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
      check();
    });

  it('opens a menu with every item and marks the trigger expanded', () => {
    trigger().click();
    fixture.detectChanges();
    expect(menuItems().map((i) => i.textContent!.trim())).toEqual(['Alpha', 'BetaLocked', 'Gamma']);
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
  });

  it('emits the id of a picked item and closes with focus back on the trigger', () => {
    trigger().click();
    fixture.detectChanges();
    menuItems()[2].click();
    fixture.detectChanges();
    expect(picked).toEqual(['c']);
    expect(menuItems().length).toBe(0);
    expect(document.activeElement).toBe(trigger());
  });

  it('gives the focus back to the trigger when a scroll closes the menu', async () => {
    trigger().click();
    fixture.detectChanges();
    await Promise.resolve();
    expect(document.activeElement).toBe(menuItems()[0]);
    // A page scroll fires on the document, and that is where the CDK listens; an event sent to window never gets there.
    await scrollUntil(() => expect(menuItems().length).toBe(0));
    expect(document.activeElement).toBe(trigger());
  });

  it('disposes the overlay when a scroll closes the menu, and opens again', async () => {
    const create = vi.spyOn(TestBed.inject(Overlay), 'create');
    for (let i = 0; i < 2; i++) {
      trigger().click();
      fixture.detectChanges();
      expect(menuItems().length).toBe(3);
      // The newest overlay is the menu: the trigger's tooltip makes one too when the focus comes back after a keyboard spec.
      const dispose = vi.spyOn(create.mock.results.at(-1)!.value as OverlayRef, 'dispose');
      await scrollUntil(() => expect(dispose).toHaveBeenCalledTimes(1));
      expect(menuItems().length).toBe(0);
    }
  });

  it('does not emit for a disabled item and keeps the menu open', () => {
    trigger().click();
    fixture.detectChanges();
    menuItems()[1].click();
    expect(picked).toEqual([]);
    expect(menuItems().length).toBe(3);
  });

  it('closes on Escape and returns focus to the trigger', () => {
    trigger().click();
    fixture.detectChanges();
    menuItems()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(menuItems().length).toBe(0);
    expect(document.activeElement).toBe(trigger());
  });

  it('moves focus with the arrow keys and wraps', () => {
    trigger().click();
    fixture.detectChanges();
    const first = menuItems()[0];
    first.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(menuItems()[2]);
    menuItems()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(menuItems()[0]);
  });
});
