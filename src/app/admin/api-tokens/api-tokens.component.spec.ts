import { provideRouter } from '@angular/router';
import type { Mock } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { FrameClock, installFrameClock } from '../../testing/frames';
import { ApiTokenRow, ApiTokensService, CreatedToken } from './api-tokens.service';
import { ApiTokensComponent } from './api-tokens.component';

const ROW_A: ApiTokenRow = {
  id: 'tok-a',
  name: 'CI pipeline',
  prefix: 'scc_a1b2',
  scopes: ['news:read', 'ships:read'],
  created_at: '2026-09-01T10:00:00Z',
  last_used_at: null,
  revoked_at: null,
};
const ROW_B: ApiTokenRow = { ...ROW_A, id: 'tok-b', name: 'Dashboard', prefix: 'scc_c3d4', scopes: ['*:read'] };

describe('ApiTokensComponent', () => {
  let svc: {
    list: Mock;
    create: Mock;
    revoke: Mock;
  };
  let confirm: Mock;
  let frames: FrameClock;

  async function mount(rows: ApiTokenRow[] = [ROW_A, ROW_B]) {
    // A closing [scDialog] hands focus back on the next animation frame. A
    // real frame never comes while the test page is hidden (a headed browser
    // behind other windows), and its pending rAF kept whenStable() waiting
    // into the 5 s timeout — so the spec plays the frame clock itself.
    frames = installFrameClock();
    svc = {
      list: vi.fn().mockName('list').mockResolvedValue(rows),
      create: vi.fn().mockName('create'),
      revoke: vi.fn().mockName('revoke').mockResolvedValue(undefined),
    };
    confirm = vi.fn().mockName('confirm').mockResolvedValue(true);
    await TestBed.configureTestingModule({
      imports: [ApiTokensComponent],
      providers: [
        provideRouter([]),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ApiTokensService, useValue: svc },
        { provide: ScConfirmService, useValue: { confirm } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ApiTokensComponent);
    await settle(fixture);
    return fixture;
  }

  async function settle(fixture: ComponentFixture<ApiTokensComponent>) {
    fixture.detectChanges();
    await fixture.whenStable();
    frames.runFrame();
    fixture.detectChanges();
  }

  const q = (f: ComponentFixture<unknown>, sel: string) => (f.nativeElement as HTMLElement).querySelector(sel);
  const qa = (f: ComponentFixture<unknown>, sel: string) =>
    Array.from((f.nativeElement as HTMLElement).querySelectorAll(sel));

  afterEach(() => TestBed.resetTestingModule());

  it('opens with the admin page header: hub crumb, hub group eyebrow, the only <h1> (#422)', async () => {
    const f = await mount();
    const crumb = q(f, 'sc-page-header nav a') as HTMLAnchorElement;
    expect(crumb.getAttribute('href')).toBe('/admin/hub');
    expect(crumb.textContent!.trim()).toBe('adminHub.title');
    expect(q(f, 'sc-page-header .eyebrow')!.textContent!.trim()).toBe('adminHub.groups.people');
    expect(qa(f, 'h1').map((h) => h.textContent!.trim())).toEqual(['admin.tokens.title']);
  });

  it('renders one row per token with its prefix and scopes', async () => {
    const f = await mount();
    const rows = qa(f, 'tbody tr');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('CI pipeline');
    expect(rows[0].textContent).toContain('scc_a1b2');
    expect(rows[0].querySelectorAll('.scope-pill').length).toBe(2);
    expect(rows[0].textContent).toContain('admin.tokens.neverUsed');
  });

  it('shows the empty state for an empty list', async () => {
    const f = await mount([]);
    expect(q(f, 'table')).toBeNull();
    expect(q(f, '.empty')?.textContent).toContain('admin.tokens.empty');
  });

  it('shows the error key and no empty state when loading fails', async () => {
    const f = await mount();
    svc.list.mockRejectedValue(Object.assign(new Error('list_failed'), { status: 500 }));
    await f.componentInstance.refresh();
    await settle(f);
    expect(q(f, '.err')?.textContent).toContain('errors.server');
    expect(f.componentInstance.loadError()).toBe('errors.server');
    // A load failure offers a retry that reloads the list and clears the error.
    svc.list.mockResolvedValue([ROW_A]);
    (q(f, '.err button') as HTMLButtonElement).click();
    await settle(f);
    expect(f.componentInstance.loadError()).toBeNull();
  });

  it('create shows the plaintext token exactly once', async () => {
    const f = await mount([ROW_A]);
    const created: CreatedToken = { plaintext: 'scc_secret_plaintext', token: ROW_B };
    svc.create.mockResolvedValue(created);
    svc.list.mockResolvedValue([ROW_A, ROW_B]);

    (q(f, '.head-actions button') as HTMLButtonElement).click();
    await settle(f);
    const name = q(f, 'sc-popup input[type="text"]') as HTMLInputElement;
    name.value = '  Bot  ';
    name.dispatchEvent(new Event('input'));
    (q(f, 'sc-popup .scope-toggle[data-scope="news:read"]') as HTMLInputElement).click();
    await settle(f);
    (q(f, 'sc-popup form') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
    await settle(f);

    expect(svc.create).toHaveBeenCalledTimes(1);
    expect(svc.create).toHaveBeenCalledWith('Bot', ['news:read'], 90);
    expect(q(f, '.reveal-token')?.textContent).toContain('scc_secret_plaintext');
    expect(qa(f, 'tbody tr').length).toBe(2);
    expect((f.nativeElement as HTMLElement).textContent!.split('scc_secret_plaintext').length - 1).toBe(1);

    (q(f, 'sc-popup .scp-f .sc-action--primary') as HTMLButtonElement).click();
    await settle(f);
    expect(q(f, '.reveal-token')).toBeNull();
    expect((f.nativeElement as HTMLElement).textContent).not.toContain('scc_secret_plaintext');
  });

  it('keeps the create dialog open and shows the error key when creating fails', async () => {
    const f = await mount([]);
    svc.create.mockRejectedValue(Object.assign(new Error('forbidden'), { status: 403, code: 'forbidden' }));
    (q(f, '.head-actions button') as HTMLButtonElement).click();
    await settle(f);
    const name = q(f, 'sc-popup input[type="text"]') as HTMLInputElement;
    name.value = 'Bot';
    name.dispatchEvent(new Event('input'));
    (q(f, 'sc-popup .scope-toggle[data-scope="news:read"]') as HTMLInputElement).click();
    await settle(f);
    (q(f, 'sc-popup form') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
    await settle(f);
    expect(q(f, 'sc-popup .err')?.textContent).toContain('errors.forbidden');
    expect(q(f, '.reveal-token')).toBeNull();
  });

  it.each([
    ['duplicate_name', 409, 'admin.tokens.dialog.error.duplicateName', 1],
    ['expiry_not_applied', 201, 'admin.tokens.dialog.error.expiryNotApplied', 1],
    // Still active on the server: the list is read again, so it can be revoked there.
    ['expiry_not_applied_active', 201, 'admin.tokens.dialog.error.expiryNotAppliedActive', 2],
  ])('names the refusal %s in the dialog and shows no token', async (code, status, key, lists) => {
    const f = await mount([]);
    svc.create.mockRejectedValue(Object.assign(new Error(code), { status, code }));
    (q(f, '.head-actions button') as HTMLButtonElement).click();
    await settle(f);
    f.componentInstance.newName.set('Bot');
    f.componentInstance.toggleScope('patch:read', true);
    await f.componentInstance.onCreateSubmit(new Event('submit', { cancelable: true }));
    await settle(f);
    expect(q(f, 'sc-popup .err')?.textContent).toContain(key);
    expect(q(f, '.reveal-token')).toBeNull();
    expect(svc.list).toHaveBeenCalledTimes(lists);
  });

  it('opens with nothing ticked and the 90-day default (least privilege)', async () => {
    const f = await mount([]);
    (q(f, '.head-actions button') as HTMLButtonElement).click();
    await settle(f);
    expect(qa(f, 'sc-popup .scope-toggle').length).toBe(5);
    expect(qa(f, 'sc-popup .scope-toggle').some((c) => (c as HTMLInputElement).checked)).toBe(false);
    expect(qa(f, 'sc-popup fieldset[data-category]').length).toBe(2);
    expect(f.componentInstance.expiry()).toBe(90);
  });

  it('a template prefills scopes, lifetime and an empty name', async () => {
    const f = await mount([]);
    svc.create.mockResolvedValue({ plaintext: 'scc_x', token: ROW_A });
    (q(f, '.head-actions button') as HTMLButtonElement).click();
    await settle(f);
    (q(f, 'sc-popup .tpl[data-template="codex"]') as HTMLButtonElement).click();
    await settle(f);
    expect(f.componentInstance.selectedScopes()).toEqual(['ships:read', 'components:read', 'keybinds:read']);
    expect(f.componentInstance.newName()).toMatch(/^codex-reader-\d{4}-\d{2}-\d{2}-[0-9a-z]{4}$/);
    expect(q(f, 'sc-popup .tpl[data-template="codex"]')!.getAttribute('aria-pressed')).toBe('true');
    // A changed pick no longer equals the template: the selection reads as custom.
    (q(f, 'sc-popup .scope-toggle[data-scope="news:read"]') as HTMLInputElement).click();
    await settle(f);
    expect(f.componentInstance.activeTemplate()).toBeNull();
    expect(q(f, 'sc-popup .tpl-custom')).not.toBeNull();
  });

  it('a category toggle ticks and clears its whole group', async () => {
    const f = await mount([]);
    (q(f, '.head-actions button') as HTMLButtonElement).click();
    await settle(f);
    const verse = q(f, 'sc-popup fieldset[data-category="verse"] .cat-toggle') as HTMLInputElement;
    verse.click();
    await settle(f);
    expect(f.componentInstance.selectedScopes()).toEqual(['patch:read', 'news:read']);
    (q(f, 'sc-popup fieldset[data-category="verse"] .cat-toggle') as HTMLInputElement).click();
    await settle(f);
    expect(f.componentInstance.selectedScopes()).toEqual([]);
  });

  it('sends "never" as a null lifetime and warns about it', async () => {
    const f = await mount([]);
    svc.create.mockResolvedValue({ plaintext: 'scc_x', token: { ...ROW_A, expires_at: null } });
    (q(f, '.head-actions button') as HTMLButtonElement).click();
    await settle(f);
    f.componentInstance.newName.set('Bot');
    f.componentInstance.toggleScope('patch:read', true);
    f.componentInstance.setExpiry('never');
    await settle(f);
    expect(q(f, 'sc-popup .never-warn')).not.toBeNull();
    await f.componentInstance.onCreateSubmit(new Event('submit', { cancelable: true }));
    expect(svc.create).toHaveBeenCalledWith('Bot', ['patch:read'], null);
  });

  it('marks an expired token in the list', async () => {
    const f = await mount([{ ...ROW_A, expires_at: '2020-01-01T00:00:00Z' }]);
    expect(q(f, 'tbody tr .status-pill.expired')?.textContent).toContain('admin.tokens.expired');
  });

  it('does not create without a name and at least one scope', async () => {
    const f = await mount([]);
    (q(f, '.head-actions button') as HTMLButtonElement).click();
    await settle(f);
    const submit = q(f, 'sc-popup button[type="submit"]') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await f.componentInstance.onCreateSubmit(new Event('submit', { cancelable: true }));
    expect(svc.create).not.toHaveBeenCalled();
  });

  it('asks before revoking and revokes after a confirm', async () => {
    const f = await mount();
    (q(f, 'tbody tr .sc-action--danger') as HTMLButtonElement).click();
    await settle(f);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(vi.mocked(confirm).mock.lastCall![0]).toEqual(
      expect.objectContaining({ params: { name: 'CI pipeline' }, tone: 'danger' }),
    );
    expect(svc.revoke).toHaveBeenCalledTimes(1);
    expect(svc.revoke).toHaveBeenCalledWith('tok-a');
    expect(q(f, '.flash.success')).not.toBeNull();
    expect(svc.list).toHaveBeenCalledTimes(2);
  });

  it('does not revoke when the confirm is declined', async () => {
    const f = await mount();
    confirm.mockResolvedValue(false);
    (q(f, 'tbody tr .sc-action--danger') as HTMLButtonElement).click();
    await settle(f);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(svc.revoke).not.toHaveBeenCalled();
    expect(q(f, '.flash')).toBeNull();
  });

  it('shows an error flash when the revoke fails', async () => {
    const f = await mount();
    svc.revoke.mockRejectedValue(Object.assign(new Error('revoke_failed'), { status: 500 }));
    (q(f, 'tbody tr .sc-action--danger') as HTMLButtonElement).click();
    await settle(f);
    expect(q(f, '.flash.error')?.textContent).toContain('admin.tokens.revokeError');
    expect(f.componentInstance.revokingId()).toBeNull();
  });
});
