import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { SupabaseClientProvider } from '../core/supabase.client';
import { HqEinsatzService } from '../hq/data/hq-einsatz.service';
import { SocialEinsatzComponent } from './social-einsatz.component';
import { EinsatzCrew } from './social.types';

type Handler = (args?: Record<string, unknown>) => unknown;

const crew = (over: Partial<EinsatzCrew> = {}): EinsatzCrew => ({
  slots: [
    { id: 's1', ord: 0, label: 'Pilot', taken: true, mine: false, taker: { user_id: 'f1', display_name: 'Ana', username: 'ana_test' } },
    { id: 's2', ord: 1, label: 'Gunner', taken: false, mine: false, taker: null },
  ],
  counts: { yes: 1, maybe: 0, no: 1 },
  my_answer: null,
  my_slot: null,
  rsvps: [
    { user_id: 'f1', display_name: 'Ana', username: 'ana_test', answer: 'yes', slot_id: 's1', answered_at: '2026-11-07T10:00:00Z' },
    { user_id: 'f2', display_name: null, username: 'bo_test', answer: 'no', slot_id: null, answered_at: '2026-11-07T11:00:00Z' },
  ],
  ...over,
});

function setup(handlers: Record<string, Handler>, items: { id: string; title: string; status: string }[]) {
  const rpc = vi.fn().mockName('rpc').mockImplementation(async (fn: string, args?: Record<string, unknown>) => {
    const h = handlers[fn];
    try {
      return { data: h ? await h(args) : null, error: null };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message } };
    }
  });
  const client = { rpc };
  TestBed.configureTestingModule({
    providers: [
      provideTranslateService({}),
      { provide: SupabaseClientProvider, useValue: { client, realClient: client } },
      { provide: HqEinsatzService, useValue: { items: signal(items) } },
    ],
  });
  return rpc;
}

async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
  for (let i = 0; i < 3; i++) {
    fixture.detectChanges();
    await fixture.whenStable();
  }
}

async function mount() {
  const fixture = TestBed.createComponent(SocialEinsatzComponent);
  await settle(fixture);
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

const compare = () => ({
  me: {},
  friends: [{ user_id: 'f1', display_name: 'Ana', username: 'ana_test', stats: null }],
});

describe('SocialEinsatzComponent', () => {
  it('invites the picked friend into the picked Einsatz through share_einsatz and shows the crew', async () => {
    const rpc = setup(
      {
        list_friend_compare: compare,
        list_einsaetze_shared_with_me: () => [],
        share_einsatz: () => 'created',
        get_einsatz_crew: () => crew(),
      },
      [{ id: 'e1', title: 'Mining run', status: 'planned' }],
    );
    const { fixture, el } = await mount();
    const invite = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('social.einsatz.invite'));
    invite?.click();
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    expect(rpc).toHaveBeenCalledWith('share_einsatz', { p_einsatz: 'e1', p_friend: 'f1', p_group: null });
    expect(el.textContent).toContain('social.einsatz.invited');
    // S2: who accepted, who declined, which slots are open
    const rows = Array.from(el.querySelectorAll('.rsvps li')).map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
    expect(rows).toEqual(['Anasocial.rsvp.yes', 'bo_testsocial.rsvp.no']);
    const slots = Array.from(el.querySelectorAll('.crew .slots li')).map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
    expect(slots).toEqual(['PilotAna', 'Gunnersocial.einsatz.open']);
  });

  describe('the crew of the shown Einsatz', () => {
    const items = [
      { id: 'a', title: 'Run A', status: 'planned' },
      { id: 'b', title: 'Run B', status: 'planned' },
    ];
    const named = (label: string) => crew({ rsvps: [], slots: [{ id: label, ord: 0, label, taken: false, mine: false, taker: null }] });

    it('loads for the preselected Einsatz without a pick', async () => {
      const rpc = setup({ list_friend_compare: compare, get_einsatz_crew: () => named('Pilot of A') }, items);
      const { el } = await mount();
      expect(rpc).toHaveBeenCalledWith('get_einsatz_crew', { p_einsatz: 'a' });
      expect(el.querySelector('.crew .slots')?.textContent).toContain('Pilot of A');
    });

    it('a slow answer for A never lands on B', async () => {
      let answerA: (v: unknown) => void = () => undefined;
      setup({
        list_friend_compare: compare,
        get_einsatz_crew: (args) => (args?.['p_einsatz'] === 'a' ? new Promise((r) => (answerA = r)) : named('Pilot of B')),
      }, items);
      const fixture = TestBed.createComponent(SocialEinsatzComponent);
      const flush = async () => {
        for (let i = 0; i < 4; i++) {
          fixture.detectChanges();
          await new Promise((r) => setTimeout(r));
        }
      };
      await flush();
      fixture.componentInstance.pickEinsatz('b');
      await flush();
      answerA(named('Pilot of A'));
      await flush();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('.crew .slots')?.textContent).toContain('Pilot of B');
      expect(el.textContent).not.toContain('Pilot of A');
    });

    it('removing a slot sends the ids of the others, so nobody changes seats', async () => {
      const slot = (id: string, ord: number, label: string) => ({ id, ord, label, taken: true, mine: false, taker: null });
      const full = crew({ rsvps: [], slots: [slot('s1', 0, 'Pilot'), slot('s2', 1, 'Gunner'), slot('s3', 2, 'Medic')] });
      const rpc = setup({
        list_friend_compare: compare,
        get_einsatz_crew: () => full,
        save_einsatz_slots: () => crew({ rsvps: [], slots: [slot('s1', 0, 'Pilot'), slot('s3', 1, 'Medic')] }),
      }, items);
      const { fixture, el } = await mount();
      const editor = el.querySelector('sc-social-einsatz-slots') as HTMLElement;
      const inputs = () => Array.from(editor.querySelectorAll('input'));
      expect(inputs().map((i) => i.value)).toEqual(['Pilot', 'Gunner', 'Medic']);
      editor.querySelectorAll<HTMLButtonElement>('li button')[1].click();
      editor.querySelector<HTMLButtonElement>('.add')!.click();
      await settle(fixture);
      inputs()[2].value = ' Scout ';
      inputs()[2].dispatchEvent(new Event('input'));
      editor.querySelector<HTMLButtonElement>('.add')!.click(); // left empty: not sent
      await settle(fixture);
      editor.querySelector<HTMLButtonElement>('.save')!.click();
      await settle(fixture);
      expect(rpc).toHaveBeenCalledWith('save_einsatz_slots', {
        p_einsatz: 'a',
        p_slots: [{ id: 's1', label: 'Pilot' }, { id: 's3', label: 'Medic' }, { id: null, label: 'Scout' }],
      });
      expect(inputs().map((i) => i.value)).toEqual(['Pilot', 'Medic']);
    });

    it('shows a failed crew read with retry and keeps a failed invite visible', async () => {
      const rpc = setup({
        list_friend_compare: compare,
        get_einsatz_crew: () => { throw new Error('einsatz_not_found'); },
        share_einsatz: () => { throw new Error('not_friends'); },
      }, items);
      const { fixture, el } = await mount();
      expect(el.querySelector('.load-error')?.textContent).toContain('social.error.einsatzNotFound');
      await fixture.componentInstance.invite();
      await settle(fixture);
      expect(rpc).toHaveBeenCalledWith('share_einsatz', expect.anything());
      expect(el.querySelector('.err')?.textContent).toContain('social.error.notFriends');
    });
  });

  it('an invitee sees who answered what by name, with the same list the owner sees', async () => {
    const shared = {
      einsatz_id: 'e9', title: 'Raid', activity: null, status: 'planned', planned_at: null, start_location: null,
      updated_at: '', owner_id: 'o', owner_name: 'Owner', owner_handle: null, shared_at: '', steps: [],
      crew: crew(),
    };
    setup({ list_friend_compare: compare, list_einsaetze_shared_with_me: () => [shared] }, []);
    const { el } = await mount();
    const rows = Array.from(el.querySelectorAll('.shared-row .rsvps li')).map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
    expect(rows).toEqual(['Anasocial.rsvp.yes', 'bo_testsocial.rsvp.no']);
    expect(el.querySelector('.shared-row .slots')?.textContent).toContain('Ana');
  });

  it('a friend sees counts and open slots of a shared Einsatz and can answer', async () => {
    const shared = {
      einsatz_id: 'e9', title: 'Raid', activity: null, status: 'planned', planned_at: null, start_location: null,
      updated_at: '', owner_id: 'o', owner_name: 'Owner', owner_handle: null, shared_at: '', steps: [],
      crew: crew({ rsvps: null }),
    };
    const rpc = setup(
      {
        list_friend_compare: compare,
        list_einsaetze_shared_with_me: () => [shared],
        respond_einsatz: () => crew({ rsvps: null, my_answer: 'yes' }),
      },
      [],
    );
    const { fixture, el } = await mount();
    expect(el.textContent).toContain('Raid');
    expect(el.textContent).toContain('social.einsatz.open');
    const yes = Array.from(el.querySelectorAll<HTMLButtonElement>('.answers button'))[0];
    yes.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(rpc).toHaveBeenCalledWith('respond_einsatz', { p_einsatz: 'e9', p_answer: 'yes', p_slot: null });
  });

  it('says what to do first when there is no Einsatz yet', async () => {
    setup({ list_friend_compare: compare, list_einsaetze_shared_with_me: () => [] }, []);
    const { el } = await mount();
    expect(el.textContent).toContain('social.einsatz.noneOwn');
    expect(el.textContent).toContain('social.einsatz.noneShared');
  });

  it('a failed list of shared Einsätze is an error with retry, not "nothing shared"', async () => {
    let broken = true;
    setup({
      list_friend_compare: compare,
      list_einsaetze_shared_with_me: () => {
        if (broken) throw new Error('boom');
        return [];
      },
    }, []);
    const { fixture, el } = await mount();
    expect(el.textContent).not.toContain('social.einsatz.noneShared');
    broken = false;
    el.querySelector<HTMLButtonElement>('.load-error button')!.click();
    await settle(fixture);
    expect(el.querySelector('.load-error')).toBeNull();
    expect(el.textContent).toContain('social.einsatz.noneShared');
  });

  it('friends that could not be loaded are not "no friends"', async () => {
    setup({ list_friend_compare: () => { throw new Error('boom'); }, list_einsaetze_shared_with_me: () => [] }, [
      { id: 'e1', title: 'Mining run', status: 'planned' },
    ]);
    const { el } = await mount();
    expect(el.querySelector('.load-error')).not.toBeNull();
    expect(el.textContent).not.toContain('social.einsatz.noFriends');
  });

  const team = { id: 'g1', name: 'Crew', role: 'owner', member_count: 3, joined_at: '', invite_code: null, invite_expires_at: null };

  it('invites a real group through the same invite button when there are no friends', async () => {
    const rpc = setup(
      {
        list_friend_compare: () => ({ me: {}, friends: [] }),
        list_my_groups: () => [team],
        list_einsaetze_shared_with_me: () => [],
        share_einsatz_with_group: () => 'created',
        get_einsatz_crew: () => crew(),
      },
      [{ id: 'e1', title: 'Mining run', status: 'planned' }],
    );
    const { fixture, el } = await mount();
    expect(el.textContent).not.toContain('social.einsatz.noFriends');
    expect(el.textContent).not.toContain('social.einsatz.pickAudience');
    Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('social.einsatz.invite'))?.click();
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    expect(rpc).toHaveBeenCalledWith('share_einsatz_with_group', { p_einsatz: 'e1', p_group: 'g1' });
    expect(rpc).not.toHaveBeenCalledWith('share_einsatz', expect.anything());
  });

  it('offers the audience switch when both friends and groups exist, defaulting to a friend', async () => {
    const rpc = setup(
      {
        list_friend_compare: compare,
        list_my_groups: () => [team],
        list_einsaetze_shared_with_me: () => [],
        share_einsatz: () => 'created',
        get_einsatz_crew: () => crew(),
      },
      [{ id: 'e1', title: 'Mining run', status: 'planned' }],
    );
    const { fixture, el } = await mount();
    expect(el.querySelector('[aria-label="social.einsatz.pickAudience"], sc-select')).not.toBeNull();
    Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('social.einsatz.invite'))?.click();
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    expect(rpc).toHaveBeenCalledWith('share_einsatz', { p_einsatz: 'e1', p_friend: 'f1', p_group: null });
  });
});
