import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import {
  CodexComponentModalComponent,
  ComponentInspectEntry,
} from './codex-component-modal.component';
import { fakeSupabase } from '../testing/fake-supabase';

// The overlay is the answer to "wenn ich auf die Waffe drücke, soll sich ein
// Fenster öffnen — vor allem die Tabelle mit allen Werten", so these guard that
// the table actually renders every value the payload carries, not just the
// curated headline chips.

const PANTHER: ComponentInspectEntry = {
  className: 'KLWE_LaserRepeater_S3',
  kind: 'weapon',
  name: 'CF-337 Panther Repeater',
  port: 'Hardpoint Weapon Top Left',
  count: 3,
  size: 3,
  grade: 'A',
  manufacturerCode: 'KLA',
  typeLabel: 'Gun',
  payload: {
    entityKind: 'weapon',
    className: 'KLWE_LaserRepeater_S3',
    size: 3,
    grade: 'A',
    subType: 'Gun',
    weaponParams: { heatPerShot: 12.5 },
  },
  ammoPayload: {
    speed: 1480,
    lifetime: 1.3,
    impactDamage: { energy: 43.65 },
  },
};

describe('CodexComponentModalComponent', () => {
  let fixture: ComponentFixture<CodexComponentModalComponent>;

  function render(entry: ComponentInspectEntry | null): HTMLElement {
    fixture.componentRef.setInput('entry', entry);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CodexComponentModalComponent],
      // A catch-all route, so the detail link's plain click navigates somewhere.
      providers: [fakeSupabase().provider, provideRouter([{ path: '**', children: [] }]), provideTranslateService({})],
    }).compileComponents();
    fixture = TestBed.createComponent(CodexComponentModalComponent);
  });

  it('renders nothing while no component is selected', () => {
    const el = render(null);
    expect(el.querySelector('sc-popup')).toBeNull();
  });

  it('leads with the item identity and the hardpoint it sits on', () => {
    const el = render(PANTHER);
    expect(el.querySelector('.scp-title')?.textContent?.trim()).toBe(
      'CF-337 Panther Repeater',
    );
    expect(el.querySelector('.scp-ev')?.textContent?.trim()).toBe('Gun · 3× S3');
    expect(el.querySelector('.cm-meta-txt')?.textContent?.trim()).toBe('KLA · Gun');
    expect(el.querySelector('.cm-port')?.textContent).toContain('Hardpoint Weapon Top Left');
  });

  it('shows the curated headline stats with their units', () => {
    const el = render(PANTHER);
    const values = Array.from(el.querySelectorAll('.cm-headline dd')).map((d) =>
      d.textContent?.trim(),
    );
    expect(values).toContain('43.65');
    expect(values).toContain('1,480 m/s');
  });

  it('renders the full value table, including the projectile block', () => {
    const el = render(PANTHER);
    const keys = Array.from(el.querySelectorAll('.ct-key')).map((k) => k.textContent?.trim());
    // weaponParams row …
    expect(keys).toContain('Heat Per Shot');
    // … and the ammo payload's own numbers, in their own block.
    expect(el.querySelector('.cm-block.ammo')).toBeTruthy();
    expect(keys).toContain('Speed');
    expect(keys).toContain('Lifetime');
  });

  it('emits closed on the button and Escape, never on a click beside it', async () => {
    let closes = 0;
    fixture.componentInstance.closed.subscribe(() => closes++);
    const el = render(PANTHER);
    (el.querySelector('.scp-scrim') as HTMLElement).click();
    expect(closes).toBe(0);
    // The close plays its collapse to a line (about half the open time) before the host hears of it.
    (el.querySelector('.scp-x') as HTMLButtonElement).click();
    expect(el.querySelector('sc-popup')?.classList.contains('pm-out')).toBe(true);
    await vi.waitFor(() => expect(closes).toBe(1), { timeout: 3000 });
    render(PANTHER)
      .querySelector('.scp-frame')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await vi.waitFor(() => expect(closes).toBe(2), { timeout: 3000 });
  });

  it('says so instead of rendering an empty window when nothing is extracted', () => {
    const el = render({ ...PANTHER, payload: null, ammoPayload: undefined });
    expect(el.querySelector('.cm-empty')).toBeTruthy();
    expect(el.querySelector('.cm-table')).toBeNull();
  });

  it('moves focus into the dialog when it opens', async () => {
    const el = render(PANTHER);
    await fixture.whenStable();
    expect(document.activeElement).toBe(el.querySelector('.scp-frame'));
    expect(el.querySelector('.scp-frame')!.classList).toContain('sc-dialog');
  });

  it('stays open when the detail link is ctrl+clicked into a new tab, closes on a plain click', () => {
    let closes = 0;
    fixture.componentInstance.closed.subscribe(() => closes++);
    const el = render(PANTHER);
    const link = el.querySelector('.scp-acts a') as HTMLAnchorElement;
    // Swallow the browser default AFTER the page's handlers, so no real tab
    // opens. On the link itself: the panel stops propagation, so a listener on
    // window would never see the click.
    const swallow = (ev: Event) => ev.preventDefault();
    link.addEventListener('click', swallow);
    link.dispatchEvent(new MouseEvent('click', { button: 0, ctrlKey: true, bubbles: true, cancelable: true }));
    expect(closes).toBe(0);
    link.dispatchEvent(new MouseEvent('click', { button: 0, bubbles: true, cancelable: true }));
    link.removeEventListener('click', swallow);
    expect(closes).toBe(1);
  });
});
