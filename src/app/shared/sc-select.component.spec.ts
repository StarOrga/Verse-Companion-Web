import { Component, signal, ChangeDetectionStrategy } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { ScSelectComponent, ScSelectOption } from './sc-select.component';

const OPTIONS: readonly ScSelectOption[] = [
  { value: 'verse', labelKey: 'tax.verse' },
  { value: 'in_game', labelKey: 'tax.inGame' },
  { value: 'out_of_game', labelKey: 'tax.outOfGame' },
];

@Component({
  standalone: true,
  imports: [ScSelectComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <sc-select
      [options]="options"
      [value]="value()"
      [disabled]="disabled()"
      placeholderKey="none"
      ariaLabel="Scope"
      (valueChange)="value.set($event)"
    />
  `,
})
class HostComponent {
  readonly options = OPTIONS;
  readonly value = signal<string | null>(null);
  readonly disabled = signal(false);
}

describe('ScSelectComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const el = <T extends HTMLElement>(sel: string) =>
    fixture.nativeElement.querySelector(sel) as T | null;
  const trigger = () => el<HTMLButtonElement>('.trigger')!;
  const options = () =>
    Array.from(fixture.nativeElement.querySelectorAll('.option')) as HTMLElement[];
  const key = (k: string, init: KeyboardEventInit = {}) => {
    trigger().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideTranslateService()],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders no native select — the OS-drawn popup is the whole point', () => {
    expect(el('select')).toBeNull();
    expect(trigger().getAttribute('role')).toBe('combobox');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('shows the placeholder until a value is picked', () => {
    expect(el('.value')!.textContent!.trim()).toBe('none');
    host.value.set('in_game');
    fixture.detectChanges();
    expect(el('.value')!.textContent!.trim()).toBe('tax.inGame');
  });

  it('gives the open list the name of the field', () => {
    trigger().click();
    fixture.detectChanges();
    expect(el('[role=listbox]')!.getAttribute('aria-label')).toBe('Scope');
  });

  it('opens on click and lists the placeholder plus every option', () => {
    expect(el('.panel')).toBeNull();
    trigger().click();
    fixture.detectChanges();

    expect(el('.panel')).not.toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(options().length).toBe(OPTIONS.length + 1);
    expect(options()[0].textContent!.trim()).toBe('none');
  });

  it('marks the current value as the selected option', () => {
    host.value.set('verse');
    fixture.detectChanges();
    trigger().click();
    fixture.detectChanges();

    const selected = options().filter((o) => o.getAttribute('aria-selected') === 'true');
    expect(selected.length).toBe(1);
    expect(selected[0].textContent!.trim()).toBe('tax.verse');
  });

  it('emits the picked value on click and closes', () => {
    trigger().click();
    fixture.detectChanges();
    options()[2].click();
    fixture.detectChanges();

    expect(host.value()).toBe('in_game');
    expect(el('.panel')).toBeNull();
  });

  it('emits null when the placeholder row is picked', () => {
    host.value.set('verse');
    fixture.detectChanges();
    trigger().click();
    fixture.detectChanges();
    options()[0].click();
    fixture.detectChanges();

    expect(host.value()).toBeNull();
  });

  it('drives the list from the keyboard (ArrowDown → Enter)', () => {
    key('ArrowDown'); // opens, active = placeholder (nothing picked yet)
    expect(el('.panel')).not.toBeNull();
    key('ArrowDown'); // → first real option
    key('Enter');

    expect(host.value()).toBe('verse');
    expect(el('.panel')).toBeNull();
  });

  it('jumps to the end and back to the start with End/Home', () => {
    key('ArrowDown');
    key('End');
    key('Enter');
    expect(host.value()).toBe('out_of_game');

    key('ArrowDown');
    key('Home');
    key('Enter');
    expect(host.value()).toBeNull();
  });

  it('closes on Escape without changing the value', () => {
    host.value.set('verse');
    fixture.detectChanges();
    key('ArrowDown');
    key('ArrowDown');
    key('Escape');

    expect(el('.panel')).toBeNull();
    expect(host.value()).toBe('verse');
  });

  it('jumps to a matching label when typing', () => {
    key('ArrowDown');
    key('t'); // every label starts with "tax." — the first match after the placeholder
    key('Enter');
    expect(host.value()).toBe('verse');
  });

  it('closes when a pointer lands outside', () => {
    trigger().click();
    fixture.detectChanges();
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    fixture.detectChanges();

    expect(el('.panel')).toBeNull();
  });

  it('stays shut while disabled', () => {
    host.disabled.set(true);
    fixture.detectChanges();

    trigger().click();
    key('ArrowDown');
    fixture.detectChanges();

    expect(el('.panel')).toBeNull();
    expect(trigger().disabled).toBe(true);
  });
});

/**
 * A caller that needs its labels in a language other than the UI's — the Codex
 * input actions, where an English-original switch has to show the taxonomy the
 * way the game names it. `label` is pre-resolved text and must beat `labelKey`.
 */
@Component({
  standalone: true,
  imports: [ScSelectComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <sc-select
      [options]="options()"
      [value]="value()"
      placeholderKey="tax.none"
      [placeholderLabel]="placeholderLabel()"
      (valueChange)="value.set($event)"
    />
  `,
})
class OverrideHostComponent {
  readonly options = signal<readonly ScSelectOption[]>([
    { value: 'verse', labelKey: 'tax.verse', label: 'Verse' },
    { value: 'in_game', labelKey: 'tax.inGame', label: 'In-Game (UI)' },
  ]);
  readonly value = signal<string | null>(null);
  readonly placeholderLabel = signal<string | null>('— none —');
}

describe('ScSelectComponent with pre-resolved labels', () => {
  let fixture: ComponentFixture<OverrideHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OverrideHostComponent],
      providers: [provideTranslateService()],
    }).compileComponents();
    fixture = TestBed.createComponent(OverrideHostComponent);
    fixture.detectChanges();
  });

  it('renders `label` over `labelKey` for the trigger and every option', () => {
    const trigger = fixture.nativeElement.querySelector('.trigger') as HTMLButtonElement;
    // Placeholder first: no value picked yet.
    expect(trigger.textContent!.trim()).toBe('— none —');

    trigger.click();
    fixture.detectChanges();
    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('.option .label') as NodeListOf<HTMLElement>,
    ).map((e) => e.textContent!.trim());
    expect(labels).toEqual(['— none —', 'Verse', 'In-Game (UI)']);

    fixture.componentInstance.value.set('in_game');
    fixture.detectChanges();
    expect(trigger.textContent!.trim()).toBe('In-Game (UI)');
  });

  it('still falls back to the i18n key when no `label` is supplied', () => {
    fixture.componentInstance.options.set([{ value: 'verse', labelKey: 'tax.verse' }]);
    fixture.componentInstance.placeholderLabel.set(null);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('.trigger') as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();
    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('.option .label') as NodeListOf<HTMLElement>,
    ).map((e) => e.textContent!.trim());
    // No translations loaded in this harness, so ngx-translate echoes the keys.
    expect(labels).toEqual(['tax.none', 'tax.verse']);
  });
});

describe('ScSelectComponent — allowEmpty=false (required picker)', () => {
  @Component({
    standalone: true,
    imports: [ScSelectComponent],
    template: `
      <sc-select
        [options]="options"
        [allowEmpty]="false"
        [value]="value()"
        placeholderKey="none"
        ariaLabel="Role"
        (valueChange)="value.set($event)"
      />
    `,
  })
  class RequiredHost {
    readonly options = OPTIONS;
    readonly value = signal<string | null>('verse');
  }

  let fixture: ComponentFixture<RequiredHost>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RequiredHost],
      providers: [provideTranslateService()],
    }).compileComponents();
    fixture = TestBed.createComponent(RequiredHost);
    fixture.detectChanges();
  });

  it('offers no empty row — a role picker has no "nothing picked" answer', () => {
    (fixture.nativeElement.querySelector('.trigger') as HTMLButtonElement).click();
    fixture.detectChanges();
    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('.option .label') as NodeListOf<HTMLElement>,
    ).map((e) => e.textContent!.trim());
    expect(labels).toEqual(['tax.verse', 'tax.inGame', 'tax.outOfGame']);
  });

  it('never emits null', () => {
    (fixture.nativeElement.querySelector('.trigger') as HTMLButtonElement).click();
    fixture.detectChanges();
    const opts = Array.from(
      fixture.nativeElement.querySelectorAll('.option') as NodeListOf<HTMLElement>,
    );
    opts[2].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('out_of_game');
  });
});

describe('ScSelectComponent — disabled options', () => {
  // The rank card's "same size class" scope: listed, not pickable (#523).
  const WITH_DISABLED: readonly ScSelectOption[] = [
    { value: 'sizeClass', labelKey: 'scope.sizeClass', disabled: true },
    { value: 'all', labelKey: 'scope.all' },
    { value: 'career', labelKey: 'scope.career' },
  ];

  @Component({
    standalone: true,
    imports: [ScSelectComponent],
    template: `
      <sc-select
        [options]="options"
        [allowEmpty]="false"
        [value]="value()"
        ariaLabel="Scope"
        (valueChange)="value.set($event)"
      />
    `,
  })
  class DisabledHost {
    readonly options = WITH_DISABLED;
    readonly value = signal<string | null>('sizeClass');
  }

  let fixture: ComponentFixture<DisabledHost>;
  const trigger = () => fixture.nativeElement.querySelector('.trigger') as HTMLButtonElement;
  const opts = () => Array.from(fixture.nativeElement.querySelectorAll('.option') as NodeListOf<HTMLElement>);
  const key = (k: string) => {
    trigger().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DisabledHost],
      providers: [provideTranslateService()],
    }).compileComponents();
    fixture = TestBed.createComponent(DisabledHost);
    fixture.detectChanges();
  });

  it('shows a disabled current value on the trigger and marks the row aria-disabled', () => {
    expect(fixture.nativeElement.querySelector('.value').textContent.trim()).toBe('scope.sizeClass');
    trigger().click();
    fixture.detectChanges();
    expect(opts()[0].getAttribute('aria-disabled')).toBe('true');
    expect(opts()[1].hasAttribute('aria-disabled')).toBe(false);
  });

  it('ignores a click on the disabled row', () => {
    fixture.componentInstance.value.set('all');
    fixture.detectChanges();
    trigger().click();
    fixture.detectChanges();
    opts()[0].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('all');
  });

  it('steps past the disabled row with the arrow keys and Home', () => {
    fixture.componentInstance.value.set('career');
    fixture.detectChanges();
    key('ArrowDown'); // opens on "career"
    key('Home'); // first ENABLED row: "all"
    key('Enter');
    expect(fixture.componentInstance.value()).toBe('all');

    key('ArrowDown'); // opens on "all"
    key('ArrowUp'); // nothing enabled above — stays on "all"
    key('Enter');
    expect(fixture.componentInstance.value()).toBe('all');
  });
});

/**
 * A translated label with interpolation — the suspension length reads
 * "{{days}} days", so the option carries its parameters next to the key.
 */
@Component({
  standalone: true,
  imports: [ScSelectComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <sc-select
      [options]="options"
      [value]="value()"
      [allowEmpty]="false"
      (valueChange)="value.set($event)"
    />
  `,
})
class ParamsHostComponent {
  readonly options: readonly ScSelectOption[] = [
    { value: 'x', labelKey: 'forever' },
    { value: '7', labelKey: 'd', labelParams: { days: 7 } },
  ];
  readonly value = signal<string | null>('x');
}

describe('ScSelectComponent — labelParams', () => {
  let fixture: ComponentFixture<ParamsHostComponent>;
  const trigger = () => fixture.nativeElement.querySelector('.trigger') as HTMLButtonElement;
  const key = (k: string) => {
    trigger().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ParamsHostComponent],
      providers: [provideTranslateService()],
    }).compileComponents();
    const i18n = TestBed.inject(TranslateService);
    i18n.setTranslation('en', { d: '{{days}} days', forever: 'Forever' });
    i18n.use('en');
    fixture = TestBed.createComponent(ParamsHostComponent);
    fixture.detectChanges();
  });

  it('interpolates the parameters on the trigger and in the list', () => {
    trigger().click();
    fixture.detectChanges();
    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('.option .label') as NodeListOf<HTMLElement>,
    ).map((e) => e.textContent!.trim());
    expect(labels).toEqual(['Forever', '7 days']);

    fixture.componentInstance.value.set('7');
    fixture.detectChanges();
    expect(trigger().textContent!.trim()).toBe('7 days');
  });

  it('jumps to the interpolated text when typing', () => {
    key('7');
    key('Enter');
    expect(fixture.componentInstance.value()).toBe('7');
  });
});

@Component({
  standalone: true,
  imports: [ScSelectComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <sc-select [options]="options" [value]="value()" [filterable]="true" placeholderKey="any"
               ariaLabel="Place" (valueChange)="value.set($event)" />
  `,
})
class FilterHostComponent {
  readonly options: readonly ScSelectOption[] = [
    { value: 'Stanton|Area18', labelKey: '', label: 'Area18 · Stanton', groupKey: 'g.stanton' },
    { value: 'Stanton|Lorville', labelKey: '', label: 'Lorville · Stanton', groupKey: 'g.stanton' },
    { value: 'Pyro|Orbituary', labelKey: '', label: 'Orbituary · Pyro', groupKey: 'g.pyro' },
    { value: 'Pyro|Ruin', labelKey: '', label: 'Ruin Station · Pyro', groupKey: 'g.pyro' },
  ];
  readonly value = signal<string | null>(null);
}

describe('ScSelectComponent — filterable and groups', () => {
  let fixture: ComponentFixture<FilterHostComponent>;
  const q = <T extends HTMLElement>(sel: string) => fixture.nativeElement.querySelector(sel) as T | null;
  const labels = () =>
    Array.from(fixture.nativeElement.querySelectorAll('.option .label') as NodeListOf<HTMLElement>).map((e) => e.textContent!.trim());
  const keyOn = (el: HTMLElement, k: string) => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    fixture.detectChanges();
  };
  const type = (text: string) => {
    const f = q<HTMLInputElement>('.filter')!;
    f.value = text;
    f.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [FilterHostComponent], providers: [provideTranslateService()] }).compileComponents();
    const i18n = TestBed.inject(TranslateService);
    i18n.setTranslation('en', {
      any: 'Anywhere',
      g: { stanton: 'Stanton', pyro: 'Pyro' },
      common: { select: { filter: 'Type to filter', noMatch: 'No match' } },
    });
    i18n.use('en');
    fixture = TestBed.createComponent(FilterHostComponent);
    // Attached, so focus moves into the filter box like on a page.
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });
  afterEach(() => fixture.nativeElement.remove());

  it('shows no filter box while closed, one when open, with the group headings', async () => {
    expect(q('.filter')).toBeNull();
    q<HTMLButtonElement>('.trigger')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const f = q<HTMLInputElement>('.filter')!;
    expect(f).not.toBeNull();
    expect(document.activeElement).toBe(f);
    expect(f.getAttribute('placeholder')).toBe('Type to filter');
    const groups = Array.from(fixture.nativeElement.querySelectorAll('.group') as NodeListOf<HTMLElement>).map((e) => e.textContent!.trim());
    expect(groups).toEqual(['Stanton', 'Pyro']);
    expect(labels()).toEqual(['Anywhere', 'Area18 · Stanton', 'Lorville · Stanton', 'Orbituary · Pyro', 'Ruin Station · Pyro']);
  });

  it('filters case-insensitively and picks with the keyboard from the box', () => {
    q<HTMLButtonElement>('.trigger')!.click();
    fixture.detectChanges();
    type('PYRO');
    expect(labels()).toEqual(['Orbituary · Pyro', 'Ruin Station · Pyro']);
    const f = q<HTMLInputElement>('.filter')!;
    keyOn(f, 'ArrowDown');
    keyOn(f, 'Enter');
    expect(fixture.componentInstance.value()).toBe('Pyro|Ruin');
    expect(q('.filter')).toBeNull();
  });

  it('says so when nothing matches, and Escape closes back to the trigger', () => {
    q<HTMLButtonElement>('.trigger')!.click();
    fixture.detectChanges();
    type('zzz');
    expect(labels()).toEqual([]);
    expect(q('[data-state="no-match"]')!.textContent!.trim()).toBe('No match');
    keyOn(q<HTMLInputElement>('.filter')!, 'Escape');
    expect(q('.panel')).toBeNull();
    expect(document.activeElement).toBe(q('.trigger'));
  });

  it('a key typed on the closed trigger opens the list filtered by it', () => {
    keyOn(q<HTMLButtonElement>('.trigger')!, 'l');
    expect(q<HTMLInputElement>('.filter')!.value).toBe('l');
    expect(labels()).toEqual(['Lorville · Stanton']);
  });

  it('Enter that confirms an IME candidate does not pick an option', () => {
    q<HTMLButtonElement>('.trigger')!.click();
    fixture.detectChanges();
    type('PYRO');
    q('.filter')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBeNull();
    expect(q('.filter')).not.toBeNull();
  });
});
