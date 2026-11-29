import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { SupabaseClientProvider } from '../core/supabase.client';
import { setNumberLocale } from './codex-format';
import { CodexMissionRow, MissionDetailComponent } from './mission-detail.component';

function row(over: Partial<CodexMissionRow> = {}): CodexMissionRow {
  return {
    class_name: 'm1',
    title: 'Haul cargo',
    title_raw: null,
    type_name: 'Delivery',
    giver_name: null,
    location_name: null,
    reward_amount: 12500,
    reward_currency: 'UEC',
    lawful: null,
    category: null,
    description: null,
    variants: 1,
    patch_version: null,
    ...over,
  };
}

describe('MissionDetailComponent', () => {
  async function setup(rpc: () => Promise<{ data: unknown; error: unknown }>) {
    TestBed.configureTestingModule({
      imports: [MissionDetailComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        { provide: SupabaseClientProvider, useValue: { client: { rpc } } },
        { provide: ActivatedRoute, useValue: { paramMap: { pipe: () => ({ subscribe: (fn: (p: unknown) => void) => fn(convertToParamMap({ className: 'm1' })) }) } } },
      ],
    });
    const fixture = TestBed.createComponent(MissionDetailComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => {
    setNumberLocale('en');
    TestBed.resetTestingModule();
  });

  it('groups the reward by the app language, not the browser locale', async () => {
    setNumberLocale('de');
    const fixture = await setup(async () => ({ data: [row()], error: null }));
    expect(fixture.nativeElement.textContent).toContain('12.500 aUEC');
  });

  it('shows the retry as a scAction button on a load error', async () => {
    const fixture = await setup(async () => ({ data: null, error: new Error('boom') }));
    const retry: HTMLElement | null = fixture.nativeElement.querySelector('button.retry');
    expect(retry?.classList.contains('sc-action')).toBe(true);
  });
});
