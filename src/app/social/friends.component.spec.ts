import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { SupabaseClientProvider } from '../core/supabase.client';
import { ScConfirmService } from '../shared/dialog/sc-confirm.service';
import { FriendsComponent } from './friends.component';
import { FriendEdgeRow } from './friends.types';

const edge = (kind: FriendEdgeRow['kind'], id: string): FriendEdgeRow => ({
  kind,
  request_id: kind === 'incoming' || kind === 'outgoing' ? 'req-' + id : null,
  user_id: id,
  display_name: null,
  username: 'pilot_' + id,
  since: '2026-09-01T10:00:00Z',
});

async function mount(edges: FriendEdgeRow[], errors: Record<string, string> = {}) {
  const rpc = vi.fn().mockName('rpc').mockImplementation(async (fn: string) => {
    if (errors[fn]) return { data: null, error: { message: errors[fn] } };
    return { data: fn === 'list_my_friend_edges' ? edges : null, error: null };
  });
  const client = { rpc };
  TestBed.configureTestingModule({
    imports: [FriendsComponent],
    providers: [
      provideRouter([]),
      provideTranslateService({}),
      { provide: SupabaseClientProvider, useValue: { client, realClient: client } },
    ],
  });
  const fixture = TestBed.createComponent(FriendsComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, rpc };
}

async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

function buttonByKey(el: HTMLElement, scope: string, key: string): HTMLButtonElement {
  const btn = Array.from(el.querySelectorAll<HTMLButtonElement>(scope + ' button')).find((b) =>
    b.textContent?.includes(key),
  );
  if (!btn) throw new Error('button not found: ' + key);
  return btn;
}

describe('FriendsComponent (smoke)', () => {
  it('loads on init and lists friends, incoming and outgoing requests by handle', async () => {
    const { el, rpc } = await mount([
      edge('friend', 'a'),
      edge('incoming', 'b'),
      edge('outgoing', 'c'),
      edge('blocked', 'd'),
    ]);
    expect(rpc).toHaveBeenCalledWith('list_my_friend_edges');
    const names = Array.from(el.querySelectorAll('.edge-name')).map((n) => n.textContent?.trim());
    expect(names).toEqual(['pilot_b', 'pilot_a', 'pilot_c', 'pilot_d']);
    expect(el.textContent).not.toContain('friends.list.empty');
  });

  it('an empty graph keeps only the friends card, so the invite box stays close', async () => {
    const { el } = await mount([]);
    expect(el.querySelectorAll('.section').length).toBe(1);
    expect(el.textContent).toContain('friends.list.empty');
    expect(el.textContent).not.toContain('friends.incoming.title');
    expect(el.textContent).not.toContain('friends.outgoing.title');
    expect(el.textContent).not.toContain('friends.blocked.title');
  });

  it('a failed load is an error with retry, never "no friends yet"', async () => {
    const errors: Record<string, string> = { list_my_friend_edges: 'boom' };
    const { fixture, el } = await mount([edge('friend', 'a')], errors);
    expect(el.querySelector('.load-error')?.textContent).toContain('friends.error.generic');
    expect(el.textContent).not.toContain('friends.list.empty');
    delete errors['list_my_friend_edges'];
    buttonByKey(el, '.load-error', 'errors.retry').click();
    await settle(fixture);
    await settle(fixture);
    expect(el.querySelector('.load-error')).toBeNull();
    expect(el.querySelector('.edge-name')?.textContent).toContain('pilot_a');
  });

  it('accepting a request calls respond_friend_request(accept=true), reloads and flashes', async () => {
    const { fixture, el, rpc } = await mount([edge('incoming', 'b')]);
    buttonByKey(el, '.edge', 'friends.actions.accept').click();
    await settle(fixture);
    expect(rpc).toHaveBeenCalledWith('respond_friend_request', { request_id: 'req-b', accept: true });
    expect(vi.mocked(rpc).mock.lastCall![0]).toBe('list_my_friend_edges');
    expect(el.querySelector('.flash.success')?.textContent).toContain('friends.flash.nowFriends');
  });

  it('declining calls respond_friend_request(accept=false)', async () => {
    const { fixture, el, rpc } = await mount([edge('incoming', 'b')]);
    buttonByKey(el, '.edge', 'friends.actions.decline').click();
    await settle(fixture);
    expect(rpc).toHaveBeenCalledWith('respond_friend_request', { request_id: 'req-b', accept: false });
    expect(el.querySelector('.flash.success')?.textContent).toContain('friends.flash.declined');
  });

  it('a failing respond shows the error key in an alert and no success flash', async () => {
    const { fixture, el } = await mount([edge('incoming', 'b')], {
      respond_friend_request: 'request_expired',
    });
    buttonByKey(el, '.edge', 'friends.actions.accept').click();
    await settle(fixture);
    expect(el.querySelector('.flash.error')?.textContent).toContain('friends.error.requestExpired');
    expect(el.querySelector('.flash.success')).toBeNull();
  });

  it('a request that is gone leaves the list, the reason stays', async () => {
    const edges = [edge('incoming', 'b')];
    const { fixture, el } = await mount(edges, { respond_friend_request: 'request_not_found' });
    edges.length = 0;
    buttonByKey(el, '.edge', 'friends.actions.accept').click();
    await settle(fixture);
    await settle(fixture);
    expect(el.querySelector('.edge')).toBeNull();
    expect(el.querySelector('.flash.error')?.textContent).toContain('friends.error.requestNotFound');
  });

  it('removing and blocking a friend ask first; a no changes nothing', async () => {
    const { fixture, rpc } = await mount([edge('friend', 'a')]);
    const confirm = vi.spyOn(TestBed.inject(ScConfirmService), 'confirm').mockResolvedValue(false);
    const c = fixture.componentInstance;
    await c.removeFriend(edge('friend', 'a'));
    await c.block(edge('friend', 'a'));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(rpc).not.toHaveBeenCalledWith('remove_friend', expect.anything());
    expect(rpc).not.toHaveBeenCalledWith('block_user', expect.anything());
    confirm.mockResolvedValue(true);
    await c.removeFriend(edge('friend', 'a'));
    expect(rpc).toHaveBeenCalledWith('remove_friend', { target: 'a' });
  });

  it('the report form takes the focus: it opens below every list', async () => {
    const { fixture, el } = await mount([edge('friend', 'a')]);
    document.body.appendChild(el);
    buttonByKey(el, '.edge', 'friends.actions.report').click();
    await settle(fixture);
    expect(el.querySelector('.report-card')?.contains(document.activeElement)).toBe(true);
    el.remove();
  });

  it('every friend name is a real anchor to /social/<handle>', async () => {
    const { el } = await mount([edge('friend', 'a')]);
    const a = el.querySelector<HTMLAnchorElement>('.edge-name a.edge-link');
    expect(a?.getAttribute('href')).toBe('/social/pilot_a');
  });

  it('falls back to the user id in the path when the account has no handle', async () => {
    const { el } = await mount([{ ...edge('friend', 'a'), username: null }]);
    expect(el.querySelector('.edge-name a')?.getAttribute('href')).toBe('/social/a');
  });

  it('the empty friends state leads to the invite box', async () => {
    const { fixture, el } = await mount([]);
    let asked = 0;
    fixture.componentInstance.inviteRequested.subscribe(() => asked++);
    el.querySelector<HTMLButtonElement>('.empty-state button')?.click();
    expect(asked).toBe(1);
  });
});
