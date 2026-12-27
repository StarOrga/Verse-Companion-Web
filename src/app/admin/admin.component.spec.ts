import { provideRouter } from '@angular/router';
import type { Mock } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { RoleService } from '../auth/role.service';
import { ScConfirmService } from '../shared/dialog/sc-confirm.service';
import { FakeCall, FakeResult, fakeSupabase } from '../testing/fake-supabase';
import { AdminComponent } from './admin.component';

const ME = 'user-me';
const T0 = '2026-08-01T10:00:00Z';

function user(id: string, email: string, role: 'admin' | 'collaborator' | 'viewer', extra: object = {}) {
  return {
    id,
    email,
    display_name: email.split('@')[0],
    username: null,
    role,
    created_at: T0,
    last_sign_in_at: T0,
    ...extra,
  };
}

interface World {
  users: object[];
  requests: object[];
  allowed: object[];
  reports: object[];
  /** Per-target overrides, checked before the world data. */
  override: Record<string, (call: FakeCall) => FakeResult>;
}

describe('AdminComponent', () => {
  let world: World;
  let calls: FakeCall[];
  let confirm: Mock;
  let signOut: Mock;
  let refreshRole: Mock;

  const emptyWorld = (): World => ({ users: [], requests: [], allowed: [], reports: [], override: {} });

  async function mount(): Promise<ComponentFixture<AdminComponent>> {
    const fake = fakeSupabase({
      answer: (call) => {
        const custom = world.override[call.target];
        if (custom) return custom(call);
        switch (call.target) {
          case 'list_users_for_admin':
            return { data: world.users };
          case 'pending_access_requests':
            return { data: world.requests };
          case 'list_allowed_emails':
            return { data: world.allowed };
          case 'list_reports_for_admin':
            return { data: world.reports };
          case 'invite-user':
            return { data: { status: 'invited' } };
          case 'delete-user':
            return { data: { ok: true } };
          default:
            return { data: null };
        }
      },
    });
    calls = fake.calls;
    confirm = vi.fn().mockName('confirm').mockResolvedValue(true);
    signOut = vi.fn().mockName('signOut').mockResolvedValue(undefined);
    refreshRole = vi.fn().mockName('refresh').mockResolvedValue(undefined);
    await TestBed.configureTestingModule({
      imports: [AdminComponent],
      providers: [
        provideRouter([]),
        fake.provider,
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: ScConfirmService, useValue: { confirm } },
        { provide: RoleService, useValue: { refresh: refreshRole } },
        { provide: AuthService, useValue: { user: () => ({ id: ME }), signOut } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminComponent);
    await settle(fixture);
    return fixture;
  }

  async function settle(fixture: ComponentFixture<AdminComponent>) {
    fixture.detectChanges();
    await fixture.whenStable();
    for (let i = 0; i < 40; i++) await Promise.resolve();
    fixture.detectChanges();
  }

  const el = (f: ComponentFixture<AdminComponent>) => f.nativeElement as HTMLElement;
  const row = (f: ComponentFixture<AdminComponent>, email: string) =>
    Array.from(el(f).querySelectorAll('tbody tr')).find((tr) => tr.textContent!.includes(email)) as HTMLElement;
  const button = (scope: Element, key: string) =>
    Array.from(scope.querySelectorAll('button')).find((b) => b.textContent!.trim() === key) as HTMLButtonElement;
  /** Drives a row-menu entry the way a pick in the kebab menu does. */
  const act = (f: ComponentFixture<AdminComponent>, email: string, id: string) =>
    f.componentInstance.onRowMenu(f.componentInstance.users().find((u) => u.email === email)!, id);
  const menuItem = (f: ComponentFixture<AdminComponent>, email: string, id: string) =>
    f.componentInstance.rowMenuItems(f.componentInstance.users().find((u) => u.email === email)!).find((i) => i.id === id)!;
  const called = (target: string) => calls.filter((c) => c.target === target);

  beforeEach(() => {
    world = emptyWorld();
  });

  describe('section bar', () => {
    const links = (f: ComponentFixture<AdminComponent>) =>
      Array.from(el(f).querySelectorAll<HTMLAnchorElement>('nav[data-section-bar] a'));

    it('links each section as a real /admin#id anchor, only the ones on the page', async () => {
      world.users = [user(ME, 'user@example.com', 'admin')];
      const f = await mount();
      expect(links(f).map((a) => a.getAttribute('href'))).toEqual(['/admin#requests', '/admin#people']);
      expect(links(f).map((a) => a.textContent!.trim())).toEqual(['admin.requests.title', 'admin.people.title']);
      for (const id of ['requests', 'people']) {
        expect(el(f).querySelector(`#${id}`), `#${id} is a jump target`).not.toBeNull();
      }
      expect(el(f).querySelector('#reports')).toBeNull();
    });

    it('grows its links to the touch size on a phone', async () => {
      world.users = [user(ME, 'user@example.com', 'admin')];
      const f = await mount();
      el(f).style.setProperty('--sc-tap-min', '48px');
      expect(links(f).map((a) => a.getBoundingClientRect().height)).toEqual([48, 48]);
    });

    it('adds Conspicuous accounts between the two while an account has open reports', async () => {
      world.users = [user(ME, 'user@example.com', 'admin'), user('u2', 'flagged@example.com', 'viewer', { report_count: 2 })];
      const f = await mount();
      expect(links(f).map((a) => a.getAttribute('href'))).toEqual(['/admin#requests', '/admin#reports', '/admin#people']);
      expect(el(f).querySelector('#reports')).not.toBeNull();
    });

    it('sticks under the shell header', async () => {
      const f = await mount();
      const bar = el(f).querySelector<HTMLElement>('nav[data-section-bar]')!;
      expect(getComputedStyle(bar).position).toBe('sticky');
    });
  });

  afterEach(() => TestBed.resetTestingModule());

  describe('page header', () => {
    it('opens with the admin page header: hub crumb, hub group eyebrow, the only <h1> (#422)', async () => {
      const f = await mount();
      const crumb = el(f).querySelector<HTMLAnchorElement>('sc-page-header nav a')!;
      expect(crumb.getAttribute('href')).toBe('/admin/hub');
      expect(crumb.textContent!.trim()).toBe('adminHub.title');
      expect(el(f).querySelector('sc-page-header .eyebrow')!.textContent!.trim()).toBe('adminHub.groups.people');
      expect(Array.from(el(f).querySelectorAll('h1')).map((h) => h.textContent!.trim())).toEqual(['admin.title']);
    });
  });

  describe('empty lists', () => {
    it('loads all four feeds on init and shows the empty states', async () => {
      const f = await mount();
      for (const rpc of ['list_users_for_admin', 'list_allowed_emails', 'pending_access_requests', 'list_reports_for_admin']) {
        expect(called(rpc).length).toBe(1);
      }
      expect(el(f).textContent).toContain('admin.requests.empty');
      expect(el(f).querySelector('table')).toBeNull();
      expect(el(f).querySelector('.err')).toBeNull();
      expect(f.componentInstance.people()).toEqual([]);
    });
  });

  it('lists every account when there are more than one answer holds', async () => {
    const all = Array.from({ length: 1003 }, (_, i) => user('u' + i, `u${i}@example.com`, 'viewer'));
    world.override['list_users_for_admin'] = (call) => {
      const [from, to] = call.chain.find(([m]) => m === 'range')![1] as [number, number];
      return { data: all.slice(from, to + 1) };
    };
    const f = await mount();
    expect(f.componentInstance.users().length).toBe(1003);
  });

  describe('sortable headers', () => {
    it('are real buttons inside the th, with aria-sort on the th', async () => {
      world.users = [user(ME, 'me@example.com', 'admin')];
      const f = await mount();
      const ths = Array.from(el(f).querySelectorAll<HTMLElement>('thead th.sortable'));
      expect(ths.length).toBe(6);
      for (const th of ths) {
        const btn = th.querySelector('button.th-sort');
        expect(btn).toBeTruthy();
        expect(th.hasAttribute('aria-sort')).toBe(true);
        expect(btn!.hasAttribute('aria-sort')).toBe(false);
        expect(th.hasAttribute('tabindex')).toBe(false);
      }
      // "Since" is the default sort (newest first).
      expect(ths[4].getAttribute('aria-sort')).toBe('descending');
      expect(ths[0].getAttribute('aria-sort')).toBe('none');
    });

    it('a click on the button re-sorts and flips aria-sort', async () => {
      world.users = [user(ME, 'me@example.com', 'admin')];
      const f = await mount();
      const ths = () => Array.from(el(f).querySelectorAll<HTMLElement>('thead th.sortable'));
      ths()[0].querySelector<HTMLButtonElement>('button.th-sort')!.click();
      await settle(f);
      expect(ths()[0].getAttribute('aria-sort')).toBe('ascending');
      expect(ths()[4].getAttribute('aria-sort')).toBe('none');
      ths()[0].querySelector<HTMLButtonElement>('button.th-sort')!.click();
      await settle(f);
      expect(ths()[0].getAttribute('aria-sort')).toBe('descending');
    });
  });

  describe('role lock matrix', () => {
    it('locks demoting and deleting the last admin, with the last-admin tip', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'viewer@example.com', 'viewer')];
      const f = await mount();
      const mine = row(f, 'me@example.com');
      expect(menuItem(f, 'me@example.com', 'role:viewer').disabled).toBe(true);
      expect(menuItem(f, 'me@example.com', 'role:collaborator').disabled).toBe(true);
      expect(menuItem(f, 'me@example.com', 'delete').disabled).toBe(true);

      const admin = f.componentInstance;
      const me = admin.users().find((u) => u.id === ME)!;
      expect(admin.roleLockReason(me, 'viewer')).toBe('admin.lastAdminTip');
      expect(admin.deleteLockReason(me)).toBe('admin.lastAdminTip');
      expect(admin.deleteLocked(me)).toBe(true);
      expect(mine.textContent).toContain('admin.lastAdmin');
    });

    it('lets other roles change freely while the last admin stays locked', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'viewer@example.com', 'viewer')];
      const f = await mount();
      const other = row(f, 'viewer@example.com');
      // The next step stays on the row, the rest sits in the menu.
      expect(button(other, 'admin.actions.promoteCollab').disabled).toBe(false);
      expect(button(other, 'admin.actions.promoteAdmin')).toBeUndefined();
      expect(menuItem(f, 'viewer@example.com', 'role:admin').disabled).toBeFalsy();
      expect(menuItem(f, 'viewer@example.com', 'delete').disabled).toBeFalsy();
    });

    it('unlocks the demotion once a second admin exists', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'second@example.com', 'admin')];
      const f = await mount();
      const mine = row(f, 'me@example.com');
      expect(menuItem(f, 'me@example.com', 'role:viewer').disabled).toBeFalsy();
      expect(menuItem(f, 'me@example.com', 'delete').disabled).toBeFalsy();
      expect(mine.textContent).not.toContain('admin.lastAdmin');
    });

    it('locks every change on a protected account, even with several admins', async () => {
      world.users = [
        user(ME, 'me@example.com', 'admin'),
        user('u2', 'founder@example.com', 'admin', { protected: true }),
      ];
      const f = await mount();
      const founder = row(f, 'founder@example.com');
      expect(founder).toBeTruthy();
      expect(menuItem(f, 'founder@example.com', 'role:viewer').disabled).toBe(true);
      expect(menuItem(f, 'founder@example.com', 'delete').disabled).toBe(true);
      const u = f.componentInstance.users().find((x) => x.id === 'u2')!;
      expect(f.componentInstance.roleLockReason(u, 'viewer')).toBe('admin.protectedTip');
      expect(f.componentInstance.deleteLockReason(u)).toBe('admin.protectedTip');
    });
  });

  describe('setRole', () => {
    it('sends the RPC for someone else without refreshing the own role', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'viewer@example.com', 'viewer')];
      const f = await mount();
      button(row(f, 'viewer@example.com'), 'admin.actions.promoteCollab').click();
      await settle(f);
      const rpc = called('set_user_role');
      expect(rpc.length).toBe(1);
      expect(rpc[0].args).toEqual({ target_id: 'u2', new_role: 'collaborator' });
      expect(refreshRole).not.toHaveBeenCalled();
      expect(called('list_users_for_admin').length).toBe(2);
    });

    it('asks first and does not write when the role confirm is declined', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'viewer@example.com', 'viewer')];
      const f = await mount();
      confirm.mockResolvedValue(false);
      button(row(f, 'viewer@example.com'), 'admin.actions.promoteCollab').click();
      await settle(f);
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(vi.mocked(confirm).mock.lastCall![0]).toEqual(
        expect.objectContaining({ messageKey: 'admin.role.confirm', params: expect.objectContaining({ email: 'viewer@example.com' }) }),
      );
      expect(called('set_user_role').length).toBe(0);
    });

    it('flashes the result after a confirmed role change', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'viewer@example.com', 'viewer')];
      const f = await mount();
      button(row(f, 'viewer@example.com'), 'admin.actions.promoteCollab').click();
      await settle(f);
      expect(el(f).querySelector('.invite-msg.success')?.textContent).toContain('admin.role.done');
    });

    it('refreshes the own role after changing it', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'second@example.com', 'admin')];
      const f = await mount();
      act(f, 'me@example.com', 'role:viewer');
      await settle(f);
      expect(called('set_user_role')[0].args).toEqual({ target_id: ME, new_role: 'viewer' });
      expect(refreshRole).toHaveBeenCalledTimes(1);
    });

    it('shows the mapped error and skips the reload when the RPC refuses', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'viewer@example.com', 'viewer')];
      const f = await mount();
      world.override['set_user_role'] = () => ({ error: { message: 'protected_admin: founder' } });
      act(f, 'viewer@example.com', 'role:admin');
      await settle(f);
      expect(el(f).querySelector('.err')?.textContent).toContain('admin.delete.err.protected_admin');
      expect(called('list_users_for_admin').length).toBe(1);
      expect(refreshRole).not.toHaveBeenCalled();
    });
  });

  describe('deleteUser', () => {
    it('does not call the edge function when the confirm is declined', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'viewer@example.com', 'viewer')];
      const f = await mount();
      confirm.mockResolvedValue(false);
      act(f, 'viewer@example.com', 'delete');
      await settle(f);
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(called('delete-user').length).toBe(0);
    });

    it('deletes another user with the confirm params and reloads the list', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'viewer@example.com', 'viewer')];
      const f = await mount();
      act(f, 'viewer@example.com', 'delete');
      await settle(f);
      expect(vi.mocked(confirm).mock.lastCall![0]).toEqual(
        expect.objectContaining({
          messageKey: 'admin.delete.confirmOther',
          params: { email: 'viewer@example.com' },
          tone: 'danger',
        }),
      );
      expect(called('delete-user')[0].args).toEqual({ body: { userId: 'u2' } });
      expect(signOut).not.toHaveBeenCalled();
      expect(called('list_users_for_admin').length).toBe(2);
    });

    it('signs out after the account deleted itself', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'second@example.com', 'admin')];
      const f = await mount();
      world.override['delete-user'] = () => ({ data: { ok: true, deletedSelf: true } });
      act(f, 'me@example.com', 'delete');
      await settle(f);
      expect(vi.mocked(confirm).mock.lastCall![0]).toEqual(
        expect.objectContaining({ messageKey: 'admin.delete.confirmSelf', confirmKey: 'admin.actions.leaveSelf' }),
      );
      expect(called('delete-user')[0].args).toEqual({ body: { userId: ME } });
      expect(signOut).toHaveBeenCalledTimes(1);
    });

    it('shows the mapped error for a refusal from the edge function', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'viewer@example.com', 'viewer')];
      const f = await mount();
      world.override['delete-user'] = () => ({ data: { error: 'user_not_found' } });
      act(f, 'viewer@example.com', 'delete');
      await settle(f);
      expect(el(f).querySelector('.err')?.textContent).toContain('admin.delete.err.user_not_found');
      expect(signOut).not.toHaveBeenCalled();
      expect(called('list_users_for_admin').length).toBe(1);
    });
  });

  describe('list errors', () => {
    it('shows an error card with a key when the users RPC fails', async () => {
      world.override['list_users_for_admin'] = () => ({ error: { message: 'forbidden: admin role required' } });
      const f = await mount();
      expect(f.componentInstance.errorMsg()).toBe('errors.forbidden');
      expect(el(f).querySelector('.err')?.textContent).toContain('errors.forbidden');
      expect(el(f).querySelector('.err')?.textContent).toContain('admin.errorTitle');
    });

    it('shows the allowlist error without hiding the accounts', async () => {
      world.users = [user(ME, 'me@example.com', 'admin')];
      world.override['list_allowed_emails'] = () => ({ error: { message: 'boom', code: 'XX000' } });
      const f = await mount();
      expect(f.componentInstance.allowlistErrorMsg()).toBe('errors.server');
      expect(row(f, 'me@example.com')).toBeTruthy();
    });
  });

  describe('access requests', () => {
    const request = (extra: object = {}) => ({
      id: 'req-1',
      email: 'applicant@example.com',
      handle: 'pilot',
      message: 'Let me in',
      created_at: T0,
      allowlisted: false,
      joined: false,
      ...extra,
    });
    const requestRow = (f: ComponentFixture<AdminComponent>) => el(f).querySelector('.req') as HTMLElement;

    it('collapses to one idle row when there are no open requests', async () => {
      world.requests = [];
      const f = await mount();
      const card = el(f).querySelector('.access-card') as HTMLElement;
      expect(card.classList).toContain('is-idle');
      expect(card.querySelector('.access-none')?.textContent?.trim()).toBe('admin.requests.empty');
      // The + (and share) actions stay; the long how-to paragraph and the empty block are gone.
      expect(card.querySelector('.invite-toggle')).toBeTruthy();
      expect(card.querySelector('.hint')).toBeNull();
      expect(card.querySelector('.empty')).toBeNull();
    });

    it('keeps the full card while a request is open', async () => {
      world.requests = [request()];
      const f = await mount();
      const card = el(f).querySelector('.access-card') as HTMLElement;
      expect(card.classList).not.toContain('is-idle');
      expect(card.querySelector('.access-none')).toBeNull();
    });

    it('lists the pending request', async () => {
      world.requests = [request()];
      const f = await mount();
      expect(requestRow(f).textContent).toContain('applicant@example.com');
      expect(requestRow(f).textContent).toContain('Let me in');
    });

    it('accept invites with a mail, then decides, then reloads the queue', async () => {
      world.requests = [request()];
      const f = await mount();
      button(requestRow(f), 'admin.requests.accept').click();
      await settle(f);
      const order = calls.filter((c) => c.op === 'invoke' || c.target === 'decide_access_request').map((c) => c.target);
      expect(order).toEqual(['invite-user', 'decide_access_request']);
      expect(called('invite-user')[0].args).toEqual({
        body: { email: 'applicant@example.com', role: 'viewer', sendInvite: true },
      });
      expect(called('decide_access_request')[0].args).toEqual({ request_id: 'req-1', accept: true });
      expect(f.componentInstance.accessMsg()).toEqual(
        expect.objectContaining({ kind: 'success', key: 'admin.requests.accepted' }),
      );
      expect(called('pending_access_requests').length).toBe(2);
    });

    it('accept does not mail an applicant who already has an account', async () => {
      world.requests = [request({ joined: true })];
      world.users = [user('u9', 'applicant@example.com', 'viewer')];
      const f = await mount();
      button(requestRow(f), 'admin.requests.accept').click();
      await settle(f);
      expect((called('invite-user')[0].args as { body: { sendInvite: boolean } }).body.sendInvite).toBe(false);
      expect(f.componentInstance.accessMsg()?.key).toBe('admin.requests.acceptedNoMail');
    });

    it('accept keeps the role an approved account already has, unless another one is picked', async () => {
      world.requests = [request({ joined: true })];
      world.users = [user('u9', 'APPLICANT@example.com', 'collaborator', { is_approved: true })];
      const f = await mount();
      const [r] = f.componentInstance.accessRequests();
      expect(f.componentInstance.requestRole(r)).toBe('collaborator');
      await f.componentInstance.acceptRequest(r);
      expect((called('invite-user')[0].args as { body: { role: string } }).body.role).toBe('collaborator');
      f.componentInstance.setRequestRole(r.id, 'viewer');
      expect(f.componentInstance.requestRole(r)).toBe('viewer');
    });

    it('accept suggests the role the address was registered with beforehand', async () => {
      world.requests = [request({ allowlisted: true })];
      world.allowed = [{ email: 'Applicant@example.com', role: 'collaborator', note: null, created_at: T0, consumed_at: null, joined: false }];
      const f = await mount();
      button(requestRow(f), 'admin.requests.accept').click();
      await settle(f);
      expect((called('invite-user')[0].args as { body: { role: string } }).body.role).toBe('collaborator');
    });

    it.each([
      ['an account', { joined: true }, 'list_users_for_admin'],
      ['an allowlist entry', { allowlisted: true }, 'list_allowed_emails'],
    ])('accept waits while the role of %s is not known', async (_what, extra, rpc) => {
      world.requests = [request(extra)];
      world.override[rpc] = () => ({ error: { message: 'boom', code: 'XX000' } });
      const f = await mount();
      expect(button(requestRow(f), 'admin.requests.accept').disabled).toBe(true);
      await f.componentInstance.acceptRequest(f.componentInstance.accessRequests()[0]);
      expect(called('invite-user').length).toBe(0);
    });

    it('says so when an account keeps its role although another one was picked', async () => {
      world.requests = [request({ joined: true })];
      world.users = [user('u9', 'applicant@example.com', 'viewer')];
      world.override['invite-user'] = () => ({ data: { status: 'approved_existing', role: 'admin' } });
      const f = await mount();
      const c = f.componentInstance;
      c.inviteEmail.set('boss@example.com');
      c.inviteRole.set('collaborator');
      await c.onRegisterSubmit(new Event('submit'));
      expect(c.inviteMsg()?.key).toBe('admin.register.status.role_kept');
      await c.acceptRequest(c.accessRequests()[0]);
      expect(c.accessMsg()?.key).toBe('admin.register.status.role_kept');
      c.inviteEmail.set('boss@example.com');
      c.inviteRole.set('admin');
      await c.onRegisterSubmit(new Event('submit'));
      expect(c.inviteMsg()?.key).toBe('admin.register.status.approved_existing');
    });

    it('accept gives an account nobody has approved yet the plain viewer role', async () => {
      world.requests = [request({ joined: true })];
      world.users = [user('u9', 'applicant@example.com', 'admin', { is_approved: false })];
      const f = await mount();
      expect(f.componentInstance.requestRole(f.componentInstance.accessRequests()[0])).toBe('viewer');
    });

    it('accept does NOT decide the request when the invite fails', async () => {
      world.requests = [request()];
      const f = await mount();
      world.override['invite-user'] = () => ({ data: { error: 'invite_failed' } });
      button(requestRow(f), 'admin.requests.accept').click();
      await settle(f);
      expect(called('invite-user').length).toBe(1);
      expect(called('decide_access_request').length).toBe(0);
      expect(f.componentInstance.accessMsg()).toEqual({ kind: 'error', key: 'admin.register.err.invite_failed' });
      // The request stays in the queue, and the accept button is usable again.
      expect(requestRow(f)).toBeTruthy();
      expect(button(requestRow(f), 'admin.requests.accept').disabled).toBe(false);
    });

    it('accept reports an error from the decide RPC and keeps the row', async () => {
      world.requests = [request()];
      const f = await mount();
      world.override['decide_access_request'] = () => ({ error: { message: 'forbidden: admin role required' } });
      button(requestRow(f), 'admin.requests.accept').click();
      await settle(f);
      expect(f.componentInstance.accessMsg()).toEqual({ kind: 'error', key: 'errors.forbidden' });
      expect(called('pending_access_requests').length).toBe(1);
    });

    it('decline asks first and does nothing when declined', async () => {
      world.requests = [request()];
      const f = await mount();
      confirm.mockResolvedValue(false);
      button(requestRow(f), 'admin.requests.decline').click();
      await settle(f);
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(called('decide_access_request').length).toBe(0);
    });

    it('decline stamps the request rejected after a confirm', async () => {
      world.requests = [request()];
      const f = await mount();
      button(requestRow(f), 'admin.requests.decline').click();
      await settle(f);
      expect(called('decide_access_request')[0].args).toEqual({ request_id: 'req-1', accept: false });
      expect(called('invite-user').length).toBe(0);
      expect(f.componentInstance.accessMsg()?.key).toBe('admin.requests.declined');
    });
  });

  describe('moderation errors', () => {
    const refuse = () => ({ error: { message: 'boom' } });

    it('a failed "reviewed" says so in the card although no form is open', async () => {
      world.users = [user('u2', 'flagged@example.com', 'viewer', { report_count: 2 })];
      world.override['resolve_reports_for_user'] = refuse;
      const f = await mount();
      button(el(f).querySelector('#reports')!, 'admin.moderation.markReviewed').click();
      await settle(f);
      expect(el(f).querySelector('#reports [role=alert]')?.textContent).toContain('admin.moderation.error');
    });

    it('a failed lift from the row menu says so when there is no such card', async () => {
      world.users = [user('u2', 'gone@example.com', 'viewer', { suspended_at: T0 })];
      world.override['unsuspend_user'] = refuse;
      const f = await mount();
      act(f, 'gone@example.com', 'unsuspend');
      await settle(f);
      expect(el(f).querySelector('#people [role=alert]')?.textContent).toContain('admin.moderation.error');
    });
  });

  describe('open invitations', () => {
    const invite = {
      email: 'invited@example.com',
      role: 'collaborator',
      note: null,
      created_at: T0,
      consumed_at: null,
      joined: false,
    };

    it('withdraw asks first and does nothing when declined', async () => {
      world.allowed = [invite];
      const f = await mount();
      confirm.mockResolvedValue(false);
      button(row(f, 'invited@example.com'), 'admin.people.withdraw').click();
      await settle(f);
      expect(called('remove_allowed_email').length).toBe(0);
    });

    it('withdraw removes the allowlist entry and reloads the allowlist', async () => {
      world.allowed = [invite];
      const f = await mount();
      button(row(f, 'invited@example.com'), 'admin.people.withdraw').click();
      await settle(f);
      expect(called('remove_allowed_email')[0].args).toEqual({ target_email: 'invited@example.com' });
      expect(called('list_allowed_emails').length).toBe(2);
    });
  });
  describe('copyShareLink', () => {
    const stubClipboard = (writeText: () => Promise<void>) =>
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    afterEach(() => {
      vi.useRealTimers();
      // The stub is an own property shadowing Navigator.prototype.clipboard; drop it so later specs see the real one.
      delete (navigator as { clipboard?: unknown }).clipboard;
    });

    it('confirms, then clears the message after 3 s', async () => {
      stubClipboard(() => Promise.resolve());
      const f = await mount();
      vi.useFakeTimers();
      await f.componentInstance.copyShareLink();
      expect(f.componentInstance.shareMsg()?.kind).toBe('success');
      vi.advanceTimersByTime(3000);
      expect(f.componentInstance.shareMsg()).toBeNull();
    });

    it('arms no timer when the page was destroyed while the clipboard was pending', async () => {
      let release!: () => void;
      stubClipboard(() => new Promise<void>((res) => (release = res)));
      const f = await mount();
      vi.useFakeTimers();
      const pending = f.componentInstance.copyShareLink();
      f.destroy();
      release();
      await pending;
      expect(vi.getTimerCount()).toBe(0);
      expect(f.componentInstance.shareMsg()).toBeNull();
    });
  });

  describe('people helpers', () => {
    const pick = (f: ComponentFixture<AdminComponent>, email: string) => f.componentInstance.users().find((u) => u.email === email)!;

    it('nextRole steps viewer to collaborator to admin and stops at admin', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'v@example.com', 'viewer'), user('u3', 'c@example.com', 'collaborator')];
      const f = await mount();
      expect(f.componentInstance.nextRole(pick(f, 'v@example.com'))).toBe('collaborator');
      expect(f.componentInstance.nextRole(pick(f, 'c@example.com'))).toBe('admin');
      expect(f.componentInstance.nextRole(pick(f, 'me@example.com'))).toBeNull();
    });

    it('isUserSuspended is true only for a confirmed suspension', async () => {
      world.users = [
        user(ME, 'me@example.com', 'admin'),
        user('u2', 'on@example.com', 'viewer', { suspended: true }),
        user('u3', 'off@example.com', 'viewer', { suspended: false }),
      ];
      const f = await mount();
      expect(f.componentInstance.isUserSuspended(pick(f, 'on@example.com'))).toBe(true);
      expect(f.componentInstance.isUserSuspended(pick(f, 'off@example.com'))).toBe(false);
      expect(f.componentInstance.isUserSuspended(pick(f, 'me@example.com'))).toBe(false);
    });

    it('toggleSort flips the direction on the same key and resets it on a new one', async () => {
      const f = await mount();
      const c = f.componentInstance;
      expect(c.ariaSort('joined')).toBe('descending');
      c.toggleSort('joined');
      expect(c.ariaSort('joined')).toBe('ascending');
      c.toggleSort('email');
      expect(c.ariaSort('email')).toBe('ascending');
      expect(c.ariaSort('joined')).toBe('none');
      c.toggleSort('lastSeen');
      expect(c.ariaSort('lastSeen')).toBe('descending');
    });

    it('roleLocked is false for a free change and true for the last admin', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'v@example.com', 'viewer')];
      const f = await mount();
      expect(f.componentInstance.roleLocked(pick(f, 'v@example.com'), 'collaborator')).toBe(false);
      expect(f.componentInstance.roleLocked(pick(f, 'me@example.com'), 'viewer')).toBe(true);
      expect(f.componentInstance.roleLocked(pick(f, 'me@example.com'), 'admin')).toBe(false);
    });

    it('changeRole on yourself asks with the danger tone and the self message', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'second@example.com', 'admin')];
      const f = await mount();
      await f.componentInstance.changeRole(pick(f, 'me@example.com'), 'collaborator');
      expect(vi.mocked(confirm).mock.lastCall![0]).toEqual(expect.objectContaining({ messageKey: 'admin.role.confirmSelf', tone: 'danger' }));
      expect(called('set_user_role').length).toBe(1);
    });

    it('changeRole neither asks nor writes for a locked change', async () => {
      world.users = [user(ME, 'me@example.com', 'admin')];
      const f = await mount();
      await f.componentInstance.changeRole(pick(f, 'me@example.com'), 'viewer');
      expect(confirm).not.toHaveBeenCalled();
      expect(called('set_user_role').length).toBe(0);
    });

    it('changeRole does nothing while another action is busy', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'v@example.com', 'viewer')];
      const f = await mount();
      f.componentInstance.busy.set(true);
      await f.componentInstance.changeRole(pick(f, 'v@example.com'), 'collaborator');
      expect(confirm).not.toHaveBeenCalled();
      expect(called('set_user_role').length).toBe(0);
    });

    it('approveAccount invites as viewer without a mail, then reloads', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'new@example.com', 'viewer', { is_approved: false })];
      world.override['invite-user'] = () => ({ data: { status: 'approved_existing' } });
      const f = await mount();
      await f.componentInstance.approveAccount(pick(f, 'new@example.com'));
      expect(called('invite-user')[0].args).toEqual({ body: { email: 'new@example.com', role: 'viewer', sendInvite: false } });
      expect(called('list_users_for_admin').length).toBe(2);
      expect(f.componentInstance.busy()).toBe(false);
    });

    it('approveAccount does nothing when the confirm is declined', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'new@example.com', 'viewer', { is_approved: false })];
      const f = await mount();
      confirm.mockResolvedValue(false);
      await f.componentInstance.approveAccount(pick(f, 'new@example.com'));
      expect(called('invite-user').length).toBe(0);
    });

    it('approveAccount keeps the list and frees the button when the invite is not approved_existing', async () => {
      world.users = [user(ME, 'me@example.com', 'admin'), user('u2', 'new@example.com', 'viewer', { is_approved: false })];
      const f = await mount();
      await f.componentInstance.approveAccount(pick(f, 'new@example.com'));
      expect(called('list_users_for_admin').length).toBe(1);
      expect(f.componentInstance.busy()).toBe(false);
    });
  });
});
