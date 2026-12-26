import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { SupabaseClientProvider } from '../core/supabase.client';
import { AccountStatusService } from './account-status.service';
import { FriendsService } from './friends.service';
import { LoadoutSharePanelComponent } from './loadout-share-panel.component';
import { clearAccountStatus } from './moderation.types';
import { SocialInviteBoxComponent } from './social-invite-box.component';
import { SocialTeamsComponent } from './social-teams.component';
import { SocialComponent } from './social.component';
import { TeamsService } from './teams.service';

type Handler = (args?: Record<string, unknown>) => unknown;

function setup(handlers: Record<string, Handler>, extra: unknown[] = []) {
  const rpc = vi.fn().mockName('rpc').mockImplementation(async (fn: string, args?: Record<string, unknown>) => {
    try {
      return { data: handlers[fn] ? await handlers[fn](args) : null, error: null };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message } };
    }
  });
  const client = { rpc };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideTranslateService({}),
      { provide: SupabaseClientProvider, useValue: { client, realClient: client } },
      ...(extra as never[]),
    ],
  });
  return rpc;
}

const fail = (message: string): Handler => () => { throw new Error(message); };
const friend = (id: string) => ({ kind: 'friend', request_id: null, user_id: id, display_name: null, username: 'pilot_' + id, since: '2026-09-01T10:00:00Z' });

async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
  for (let i = 0; i < 4; i++) {
    fixture.detectChanges();
    await fixture.whenStable();
  }
}

async function mount<T>(type: new () => T, inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(type);
  for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
  await settle(fixture);
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

const count = (rpc: { mock: { calls: unknown[][] } }, fn: string) => rpc.mock.calls.filter((c) => c[0] === fn).length;
const submit = new Event('submit');

describe('the friend graph', () => {
  it('a background refresh brings a new request, a failed one keeps the screen', async () => {
    let edges: unknown[] = [friend('a')];
    const handlers: Record<string, Handler> = { list_my_friend_edges: () => edges };
    setup(handlers);
    const svc = TestBed.inject(FriendsService);
    await svc.load();
    edges = [friend('a'), { ...friend('b'), kind: 'incoming', request_id: 'r' }];
    await svc.refresh();
    expect(svc.incomingCount()).toBe(1);
    handlers['list_my_friend_edges'] = fail('boom');
    await svc.refresh();
    expect(svc.incomingCount()).toBe(1);
    expect(svc.loadError()).toBeNull();
  });

  it('an older answer never replaces a newer one', async () => {
    const answers: ((v: unknown) => void)[] = [];
    setup({ list_my_friend_edges: () => new Promise((r) => answers.push(r)) });
    const svc = TestBed.inject(FriendsService);
    const old = svc.refresh();
    const now = svc.load();
    await vi.waitFor(() => expect(answers.length).toBe(2));
    answers[1]([]);
    await now;
    answers[0]([friend('a')]);
    await old;
    expect(svc.friendCount()).toBe(0);
  });

  it('a friendship that ended reloads what the Social page shows from it', async () => {
    let edges = [friend('a'), friend('b')];
    const rpc = setup({ list_my_friend_edges: () => edges });
    const { fixture } = await mount(SocialComponent);
    const before = count(rpc, 'list_friend_compare');
    await TestBed.inject(FriendsService).load();
    await settle(fixture);
    expect(count(rpc, 'list_friend_compare')).toBe(before);
    edges = [friend('a')];
    await TestBed.inject(FriendsService).load();
    await settle(fixture);
    expect(count(rpc, 'list_friend_compare')).toBeGreaterThan(before);
  });
});

describe('the invite box', () => {
  it('a failed lookup is an error, never "no such account"', async () => {
    setup({ find_user_by_username: fail('boom') });
    const { fixture, el } = await mount(SocialInviteBoxComponent);
    fixture.componentInstance.handleInput.set('pilot_ok');
    await fixture.componentInstance.lookup(submit);
    await settle(fixture);
    expect(el.textContent).toContain('friends.error.generic');
    expect(el.textContent).not.toContain('friends.add.notFound');
  });

  it('an answer for a name changed meanwhile is dropped', async () => {
    let answer: (v: unknown) => void = () => undefined;
    setup({ find_user_by_username: () => new Promise((r) => (answer = r)) });
    const { fixture } = await mount(SocialInviteBoxComponent);
    const c = fixture.componentInstance;
    c.handleInput.set('pilot_a');
    const run = c.lookup(submit);
    c.handleInput.set('pilot_b');
    answer([{ user_id: 'a', display_name: null, username: 'pilot_a' }]);
    await run;
    expect(c.found()).toBeNull();
    expect(c.searched()).toBe(false);
  });

  it('an unread link offers a retry, not a new link', async () => {
    setup({ my_friend_invite: fail('boom') });
    const { el } = await mount(SocialInviteBoxComponent);
    expect(el.querySelector('.load-error button')?.textContent).toContain('errors.retry');
    expect(el.querySelector('.create')).toBeNull();
  });
});

describe('the set share panel', () => {
  const inputs = { loadoutId: 'l1' };

  it('an unread share list is an error with retry, never "shared with nobody"', async () => {
    const handlers: Record<string, Handler> = { list_my_friend_edges: () => [friend('a')], list_loadout_shares: fail('boom') };
    setup(handlers);
    const { fixture, el } = await mount(LoadoutSharePanelComponent, inputs);
    expect(el.querySelectorAll('.flash.error').length).toBe(1);
    expect(el.textContent).not.toContain('share.friends.empty');
    expect(el.textContent).not.toContain('share.link.create');
    handlers['list_loadout_shares'] = () => [];
    el.querySelector<HTMLButtonElement>('.load-error button')?.click();
    await settle(fixture);
    expect(el.querySelector('.load-error')).toBeNull();
    expect(el.textContent).toContain('share.friends.empty');
  });

  it('unread friends are not "no friends"', async () => {
    setup({ list_my_friend_edges: fail('boom'), list_loadout_shares: () => [] });
    const { el } = await mount(LoadoutSharePanelComponent, inputs);
    expect(el.querySelector('.load-error')).not.toBeNull();
    expect(el.textContent).not.toContain('share.friends.noFriends');
  });

  it('a failed group share says why', async () => {
    setup({ list_my_friend_edges: () => [friend('a')], list_loadout_shares: () => [], share_loadout_with_group: fail('group_not_found') });
    const { fixture, el } = await mount(LoadoutSharePanelComponent, inputs);
    fixture.componentInstance.pickedGroup.set('g1');
    await fixture.componentInstance.shareWithGroup();
    await settle(fixture);
    expect(el.querySelector('.flash.error')?.textContent).toContain('social.error.groupNotFound');
  });
});

describe('real groups', () => {
  it('"wrong code" goes away with the next code typed', async () => {
    setup({ list_my_groups: () => [] });
    const { fixture, el } = await mount(SocialTeamsComponent);
    TestBed.inject(TeamsService).invalidCode.set(true);
    await settle(fixture);
    expect(el.textContent).toContain('social.teams.invalidCode');
    const input = el.querySelectorAll('input')[1];
    input.value = 'AB';
    input.dispatchEvent(new Event('input'));
    await settle(fixture);
    expect(el.textContent).not.toContain('social.teams.invalidCode');
  });

  it('a group deleted meanwhile leaves the list', async () => {
    const rpc = setup({ list_my_groups: () => [], leave_group: fail('group_not_found') });
    const svc = TestBed.inject(TeamsService);
    expect(await svc.leave('g1')).toBe(false);
    expect(count(rpc, 'list_my_groups')).toBe(1);
    expect(svc.error()).toBe('social.error.groupNotFound');
  });
});

describe('account status', () => {
  it('a switch of the account drops the status and reads the new one', async () => {
    const realUser = signal<{ id: string } | null>({ id: 'a' });
    const answers: ((v: unknown) => void)[] = [];
    setup({ my_account_status: () => new Promise((r) => answers.push(r)) }, [
      { provide: AuthService, useValue: { realUser, ready: signal(true), user: realUser } },
    ]);
    const svc = TestBed.inject(AccountStatusService);
    TestBed.tick();
    answers[0]([{ ...clearAccountStatus(), warning_id: 'w' }]);
    await vi.waitFor(() => expect(svc.warning()).not.toBeNull());
    void svc.refresh(); // still on its way when the account changes
    realUser.set({ id: 'b' });
    TestBed.tick();
    expect(svc.warning()).toBeNull();
    await vi.waitFor(() => expect(answers.length).toBe(3));
    answers[2]([{ ...clearAccountStatus(), warning_id: 'w2' }]);
    await vi.waitFor(() => expect(svc.warning()?.id).toBe('w2'));
    realUser.set(null);
    TestBed.tick();
  });
});
