import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideTranslateService } from '@ngx-translate/core';
import { CodexSpecSheetComponent } from './codex-spec-sheet.component';
import { RoleService } from '../../auth/role.service';

describe('CodexSpecSheetComponent', () => {
  async function setup(admin: boolean, showRaw = true) {
    await TestBed.configureTestingModule({
      imports: [CodexSpecSheetComponent],
      providers: [
        provideTranslateService({}),
        { provide: RoleService, useValue: { isAdmin: signal(admin) } },
      ],
    }).compileComponents();
    const fixture: ComponentFixture<CodexSpecSheetComponent> = TestBed.createComponent(CodexSpecSheetComponent);
    fixture.componentRef.setInput('sections', []);
    fixture.componentRef.setInput('showRaw', showRaw);
    fixture.componentRef.setInput('rawJson', '{"secret":1}');
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  function rawToggle(el: HTMLElement): HTMLButtonElement | undefined {
    return Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      /codex\.detail\.(show|hide)Raw/.test(b.textContent ?? ''));
  }

  afterEach(() => TestBed.resetTestingModule());

  it('renders neither the raw toggle nor the raw JSON for a non-admin', async () => {
    const { el } = await setup(false);
    expect(rawToggle(el)).toBeUndefined();
    expect(el.querySelector('pre.raw')).toBeNull();
    expect(el.textContent).not.toContain('secret');
  });

  it('shows the hot-accent raw toggle and the raw JSON for an admin', async () => {
    const { fixture, el } = await setup(true);
    const btn = rawToggle(el);
    expect(btn).toBeDefined();
    expect(btn!.classList.contains('raw-toggle-admin')).toBe(true);
    expect(el.querySelector('pre.raw')?.textContent).toContain('secret');

    let toggled = 0;
    fixture.componentInstance.toggleRaw.subscribe(() => toggled++);
    btn!.click();
    expect(toggled).toBe(1);
  });
});
