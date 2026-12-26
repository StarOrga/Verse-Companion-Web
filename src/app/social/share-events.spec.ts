import { TestBed } from '@angular/core/testing';
import { AnalyticsService } from '../core/analytics.service';
import { SupabaseClientProvider } from '../core/supabase.client';
import { LoadoutShareService } from './loadout-share.service';
import { SocialService } from './social.service';
import { TeamsService } from './teams.service';

function setup(error: { message: string } | null, data: unknown = null) {
  const client = { rpc: async () => ({ data, error }) };
  const track = vi.fn().mockName('track');
  TestBed.configureTestingModule({
    providers: [
      { provide: SupabaseClientProvider, useValue: { client, realClient: client } },
      { provide: AnalyticsService, useValue: { track } },
    ],
  });
  return track;
}

const revokeAll = async () => {
  await TestBed.inject(SocialService).revokeShare('s1', 'einsatz');
  await TestBed.inject(SocialService).revokeShare('s2', 'ship_config');
  await TestBed.inject(TeamsService).unshareEinsatz('e1', 'g1');
  await TestBed.inject(LoadoutShareService).revoke('s3');
};

describe('share events', () => {
  it('every way to take a share back sends social:share_revoke with its kind', async () => {
    const track = setup(null);
    await revokeAll();
    expect(track.mock.calls).toEqual(
      ['einsatz', 'ship_config', 'einsatz', 'loadout'].map((kind) => ['social:share_revoke', { kind }]),
    );
  });

  it('a failed revoke sends nothing', async () => {
    const track = setup({ message: 'share_not_found' });
    await revokeAll();
    expect(track).not.toHaveBeenCalled();
  });

  it('a set shared with one friend or as a link counts like one shared with a group', async () => {
    const track = setup(null, 'created');
    await TestBed.inject(LoadoutShareService).shareWithFriend('l1', 'f1');
    await TestBed.inject(LoadoutShareService).createLink('l1');
    expect(track.mock.calls).toEqual([1, 2].map(() => ['social:share_create', { kind: 'loadout' }]));
  });
});
