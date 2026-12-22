import { Provider, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { FeedbackFabPrefsService } from '../core/feedback-fab-prefs.service';
import { FeedbackComposerSeedService } from '../feedback/feedback-composer-seed.service';
import { draftScopes } from '../feedback/feedback-draft.types';
import { FeedbackDockGate } from '../feedback/am-ort/dock-gate';
import { FeedbackDockService } from '../feedback/am-ort/feedback-dock.service';
import { FakeCall, FakeResult, chainArgs, fakeSupabase } from '../testing/fake-supabase';
import { TelemetryStatsComponent } from './telemetry-stats.component';
import { CLAUDE_BILLING_URL, indexTopics, mergeRefresh, seenAge, sortCards, sparkPoints, topicOfFinding, type Overview, type OverviewCard, type OverviewItem } from './telemetry-overview';

const P = 'https://eu.posthog.com/project/7';
const FB = (title: string) => ({ title, body: `${title}\n\nProblem\n\nPostHog: ${P}/x` });

/** Screen r2-d1-s1 „Mit Handlungsbedarf“ as the server answers it (order: error, warn, ok). */
const ATTENTION: Overview = {
  generatedAt: '2026-11-15T01:40:00.000Z',
  lastVisitAt: '2026-11-10T20:40:00.000Z',
  posthogReachable: true,
  attention: 3,
  quotas: [],
  cards: [
    {
      id: 'errors', level: 'error', kpi: { value: 4, display: '4', unitKey: 'newErrors' }, boardWaiting: 1, calmKey: 'errorsCalm',
      top: [
        { label: 'TypeError in Hangar-Schiffsseite', value: '9×', badge: 'web', level: 'warn', url: `${P}/error_tracking/a`, feedback: FB('Fehler: TypeError') },
        { label: 'patch-teaser: Claude überlastet', value: '12×', badge: 'server', level: 'warn', url: `${P}/error_tracking/b`, feedback: FB('Fehler: patch-teaser') },
        { label: 'Uploader: zstd-Fehler', value: '5×', badge: 'desktop', level: 'warn', url: `${P}/error_tracking/c`, feedback: FB('Fehler: zstd') },
      ],
      links: [{ labelKey: 'errorTracking', url: `${P}/error_tracking` }],
    },
    {
      id: 'quota', level: 'warn', kpi: { value: 84, display: '84 %', unitKey: 'quotaPct' }, forecast: { display: '168 %', pct: 168 },
      bar: { pct: 84, monthPct: 50 }, calmKey: 'quotaCalm', upgradeUrl: 'https://eu.posthog.com/organization/billing',
      feedbackCta: FB('PostHog-Kontingent: Ereignisse sparen'),
      top: [{ label: 'Ereignisse', value: '84 % · Prognose 168 %', level: 'warn', url: 'https://eu.posthog.com/organization/billing', feedback: FB('PostHog-Kontingent: Ereignisse') }],
      links: [{ labelKey: 'billing', url: 'https://eu.posthog.com/organization/billing' }],
    },
    {
      id: 'services', level: 'warn', kpi: { value: 1, display: '1/8', unitKey: 'servicesDown' }, calmKey: 'servicesCalm',
      top: [{ label: 'uex', value: '25 % Fehler', level: 'warn', badge: 'server', feedback: FB('Dienst uex: auffällig') }],
      links: [{ labelKey: 'serviceHealth', url: `${P}/error_tracking` }],
    },
    {
      id: 'usage', level: 'ok', kpi: { value: 142, display: '142', unitKey: 'activeUsers' }, delta: { value: 12, unit: 'pct', better: 'up' },
      spark: [10, 12, 11, 15, 16, 18, 20], calmKey: 'usageCalm',
      top: [{ label: '/codex', value: '+18', badge: 'web' }],
      links: [{ labelKey: 'webAnalytics', url: `${P}/web` }, { labelKey: 'dashboards', url: `${P}/dashboard` }],
    },
    { id: 'ai', level: 'ok', kpi: { value: 6.4, display: '$6.40', unitKey: 'aiCostUsd' }, forecast: { display: '$11.20' }, calmKey: 'aiCalm', top: [{ label: 'patch-teaser', value: '$0.62', badge: 'server' }], links: [{ labelKey: 'llmObservability', url: `${P}/llm-observability` }] },
    { id: 'desktop', level: 'ok', kpi: { value: 38, display: '38', unitKey: 'desktopInstalls' }, calmKey: 'desktopCalm', top: [], links: [{ labelKey: 'desktopEvents', url: `${P}/activity/explore` }] },
  ],
};

/** Screen r2-d1-s2 „Alles ruhig“: every card ok, no findings. */
const CALM: Overview = {
  ...ATTENTION,
  attention: 0,
  cards: ATTENTION.cards.map((c) => ({ ...c, level: 'ok' as const, top: [], feedbackCta: undefined, boardWaiting: 0, kpi: { ...c.kpi } })),
};

describe('TelemetryStatsComponent', () => {
  async function mount(answer: (call: FakeCall) => FakeResult | Promise<FakeResult>, extra: Provider[] = []) {
    const fake = fakeSupabase({ answer });
    TestBed.configureTestingModule({
      providers: [...extra, fake.provider, provideRouter([{ path: '', component: TelemetryStatsComponent }]), provideTranslateService({ fallbackLang: 'en' })],
    });
    const harness = await RouterTestingHarness.create('/');
    await settle(harness);
    return { harness, fake, el: harness.routeNativeElement as HTMLElement };
  }

  async function settle(harness: RouterTestingHarness) {
    harness.detectChanges();
    await harness.fixture.whenStable();
    for (let i = 0; i < 40; i++) await Promise.resolve();
    harness.detectChanges();
  }

  const invokes = (calls: FakeCall[]) => calls.filter((c) => c.op === 'invoke' && c.target === 'telemetry-overview');
  const answerWith = (o: Overview) => (call: FakeCall): FakeResult => (call.op === 'invoke' && (call.args as { method?: string }).method === 'POST' ? { data: { ok: true } } : { data: o });

  afterEach(() => TestBed.resetTestingModule());

  it('renders the six cards in the order the server sent them', async () => {
    const { el, fake } = await mount(answerWith(ATTENTION));
    const ids = Array.from(el.querySelectorAll('[data-card]')).map((c) => c.getAttribute('data-card'));
    expect(ids).toEqual(['errors', 'quota', 'services', 'usage', 'ai', 'desktop']);
    expect((invokes(fake.calls)[0].args as { method: string }).method).toBe('GET');
  });

  it('uses the singular sentence when exactly one card needs attention', async () => {
    const { el } = await mount(answerWith({ ...ATTENTION, attention: 1 }));
    const status = el.querySelector('[data-status]')!;
    expect(status.textContent).toContain('telemetry.status.attentionOne');
  });

  it('shows the attention strip with the since-line, level icon and a text alternative', async () => {
    const { el } = await mount(answerWith(ATTENTION));
    const status = el.querySelector('[data-status]')!;
    expect(status.className).toContain('st-attention');
    expect(status.textContent).toContain('telemetry.status.attention');
    expect(status.textContent).toContain('telemetry.status.since');
    const quota = el.querySelector('[data-card="quota"]')!;
    expect(quota.querySelector('.tick')!.textContent!.trim()).toBe('!');
    expect(quota.querySelector('.sc-sr-only')!.textContent).toContain('telemetry.level.warn');
    expect(el.querySelector('[data-card="errors"] .tick')!.textContent!.trim()).toBe('×');
  });

  it('draws the quota bar with the month marker, and the usage spark inline', async () => {
    const { el } = await mount(answerWith(ATTENTION));
    const bar = el.querySelector('[data-card="quota"] .bar')!;
    expect((bar.querySelector('span') as HTMLElement).style.width).toBe('84%');
    expect((bar.querySelector('i') as HTMLElement).style.left).toBe('50%');
    expect(el.querySelector('[data-card="usage"] svg.spark polyline')!.getAttribute('points')).toBe(sparkPoints(ATTENTION.cards[3].spark!));
    expect(el.querySelector('[data-card="usage"] .delta')!.textContent).toBe('+12 %');
  });

  it('renders the AI card without a budget line when the server sent none (#421)', async () => {
    const { el } = await mount(answerWith(ATTENTION));
    expect(el.querySelector('[data-card="ai"] [data-budget]')).toBeNull();
    expect(el.querySelector('[data-card="ai"] .bar')).toBeNull();
  });

  it('links the Claude billing page on the AI card only, as a new-tab anchor (#421)', async () => {
    const { el } = await mount(answerWith(ATTENTION));
    const a = el.querySelector(`[data-card="ai"] .cta a[href="${CLAUDE_BILLING_URL}"]`) as HTMLAnchorElement;
    expect(a).not.toBeNull();
    expect(a.textContent).toContain('telemetry.link.claudeBilling');
    expect(a.target).toBe('_blank');
    expect(a.rel).toBe('noopener noreferrer');
    expect(el.querySelectorAll(`a[href="${CLAUDE_BILLING_URL}"]`).length).toBe(1);
    expect(el.querySelector('[data-card="ai"] .cta a[href$="/llm-observability"]')).not.toBeNull();
  });

  it('shows what is left of the AI budget, the forecast warning and the used bar (#421)', async () => {
    const withBudget: Overview = { ...ATTENTION, cards: ATTENTION.cards.map((c) => (c.id === 'ai' ? { ...c, level: 'warn', forecast: { display: '$11.20', pct: 112 }, bar: { pct: 64, monthPct: 50 }, budget: { limitUsd: 10, remainingUsd: 3.6, limit: '$10.00', remaining: '$3.60', over: false, forecastOver: true } } : c)) };
    const { el } = await mount(answerWith(withBudget));
    const line = el.querySelector('[data-card="ai"] [data-budget]')!;
    expect(line.textContent).toContain('telemetry.budget.left');
    expect(line.textContent).toContain('telemetry.budget.forecastOver');
    expect(line.classList).toContain('worse');
    expect((el.querySelector('[data-card="ai"] .bar span') as HTMLElement).style.width).toBe('64%');
  });

  it('lists the top three with badges and PostHog links as new-tab anchors', async () => {
    const { el } = await mount(answerWith(ATTENTION));
    const rows = el.querySelectorAll('[data-card="errors"] .list li');
    expect(rows.length).toBe(3);
    expect(Array.from(rows).map((r) => r.querySelector('.badge')!.textContent!.trim())).toEqual(['telemetry.badge.web', 'telemetry.badge.server', 'telemetry.badge.desktop']);
    const a = rows[0].querySelector('a.item-link') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe(`${P}/error_tracking/a`);
    expect(a.target).toBe('_blank');
    expect(a.rel).toBe('noopener noreferrer');
    expect(el.querySelector('[data-card="errors"] .badge.board')!.textContent).toContain('telemetry.boardWaitingOne');
  });

  it('shows when a finding first appeared next to its count, the exact times in a tooltip (#420)', async () => {
    const withSeen: Overview = {
      ...ATTENTION,
      cards: ATTENTION.cards.map((c) => c.id !== 'errors' ? c : {
        ...c, top: c.top.map((it, i) => (i === 0 ? { ...it, firstSeen: '2026-11-13T01:00:00.000Z', lastSeen: '2026-11-15T01:00:00.000Z' } : it)),
      }),
    };
    const { el } = await mount(answerWith(withSeen));
    const rows = el.querySelectorAll('[data-card="errors"] .list li');
    const seen = rows[0].querySelector('[data-seen]') as HTMLElement;
    expect(rows[0].querySelector('.val')!.textContent!.trim()).toBe('9×');
    expect(seen.textContent).toContain('telemetry.seen.d');
    expect(seen.tabIndex).toBe(0);
    // An older answer without the times keeps the plain count.
    expect(rows[1].querySelector('[data-seen]')).toBeNull();
  });

  it('seeds the admin composer with the finding text when a top item becomes feedback', async () => {
    const { el, harness } = await mount(answerWith(ATTENTION));
    const seeds = TestBed.inject(FeedbackComposerSeedService);
    (el.querySelector('[data-card="errors"] .list li:nth-child(3) .to-fb') as HTMLButtonElement).click();
    await settle(harness);
    const seed = seeds.take(draftScopes.adminNew)!;
    expect(seed.body).toBe(FB('Fehler: zstd').body);
    expect(seed.body).toContain(`PostHog: ${P}`);
    expect(seed.area).toBe('desktop');
  });

  it('lists every external service with its state and counts the healthy ones (#419)', async () => {
    const services: OverviewCard = {
      ...ATTENTION.cards[2],
      kpi: { value: 2, display: '2/3', unitKey: 'servicesOk' },
      services: [{ service: 'uex', level: 'warn', note: '25 % Fehler' }, { service: 'rsi', level: 'unknown', note: 'nicht konfiguriert' }, { service: 'claude', level: 'ok' }],
    };
    const { el } = await mount(answerWith({ ...ATTENTION, cards: ATTENTION.cards.map((c) => (c.id === 'services' ? services : c)) }));
    const card = el.querySelector('[data-card="services"]')!;
    expect(card.querySelector('.kpi-val')!.textContent!.trim()).toBe('2/3');
    expect(card.querySelector('.kpi small')!.textContent).toContain('telemetry.unit.servicesOk');
    const rows = Array.from(card.querySelectorAll('.list li'));
    expect(rows.map((r) => r.getAttribute('data-level'))).toEqual(['warn', 'unknown', 'ok']);
    expect(rows.map((r) => r.querySelector('.tick')!.textContent!.trim())).toEqual(['!', '?', '✓']);
    expect(rows[0].querySelector('.to-fb')).toBeTruthy();
    expect(rows[0].querySelector('.val')!.textContent).toContain('25 % Fehler');
    expect(rows[2].querySelector('.to-fb')).toBeNull();
    expect(rows[2].querySelector('.val')!.textContent).toContain('telemetry.level.ok');
    expect(card.querySelector('.badge')).toBeNull();
  });

  it('shows a checked speech bubble linking the topic a finding already became, and opens it in the panel', async () => {
    const topics = [
      { id: 'other', seq: 3, body: 'Something else' },
      { id: 'zstd-topic', seq: 358, body: `${FB('Fehler: zstd').body}\n\n[sc-view:holo]` },
    ];
    const { el, harness } = await mount((call) =>
      call.op === 'from' && call.target === 'admin_feedback' ? { data: topics } : answerWith(ATTENTION)(call));
    TestBed.inject(FeedbackFabPrefsService).setShow(true);
    const seeds = TestBed.inject(FeedbackComposerSeedService);
    const rows = el.querySelectorAll('[data-card="errors"] .list li');
    expect(rows[0].querySelector('button.to-fb')).not.toBeNull();
    const link = rows[2].querySelector('a.to-fb.done') as HTMLAnchorElement;
    expect(link).not.toBeNull();
    expect(rows[2].querySelector('button.to-fb')).toBeNull();
    expect(link.getAttribute('href')).toBe('/admin/feedback?topic=zstd-topic');
    expect(link.getAttribute('aria-label')).toBe('telemetry.openFeedback · #358');
    link.click();
    await settle(harness);
    expect(seeds.takeTopic()).toBe('zstd-topic');
    expect(seeds.take(draftScopes.adminNew)).toBeNull();
  });

  describe('with "Feedback am Ort" (beta) on (#487)', () => {
    function dockStub(topicIds: string[] = []) {
      return {
        pick: vi.fn(() => Promise.resolve()),
        openTopic: vi.fn(),
        topics: signal(topicIds.map((id) => ({ id }))),
      };
    }
    const providersFor = (dock: ReturnType<typeof dockStub>): Provider[] => [
      { provide: FeedbackDockGate, useValue: { active: signal(true) } },
      { provide: FeedbackDockService, useValue: dock },
    ];

    it('opens the dock bubble at the finding with its text instead of seeding the unmounted panel', async () => {
      const dock = dockStub();
      const { el, harness } = await mount(answerWith(ATTENTION), providersFor(dock));
      TestBed.inject(FeedbackFabPrefsService).setShow(true);
      const row = el.querySelectorAll('[data-card="errors"] .list li')[2];
      const btn = row.querySelector('button.to-fb') as HTMLButtonElement;
      btn.click();
      await settle(harness);
      expect(dock.pick).toHaveBeenCalledTimes(1);
      expect(dock.pick).toHaveBeenCalledWith(row, 'Fehler: zstd', 'finding', btn, { body: FB('Fehler: zstd').body, area: 'desktop', complex: false });
      expect(TestBed.inject(FeedbackComposerSeedService).take(draftScopes.adminNew)).toBeNull();
    });

    it('opens the quota saving proposal in the dock bubble too', async () => {
      const dock = dockStub();
      const { el, harness } = await mount(answerWith(ATTENTION), providersFor(dock));
      (el.querySelector('[data-card="quota"] .cta-fb') as HTMLButtonElement).click();
      await settle(harness);
      expect(dock.pick).toHaveBeenCalledWith(
        el.querySelector('[data-card="quota"]'), 'PostHog-Kontingent: Ereignisse sparen', 'finding', expect.any(HTMLButtonElement),
        { body: FB('PostHog-Kontingent: Ereignisse sparen').body, area: null, complex: false });
    });

    it('opens an existing topic as a card in the dock', async () => {
      const dock = dockStub(['zstd-topic']);
      const topics = [{ id: 'zstd-topic', seq: 358, body: FB('Fehler: zstd').body }];
      const { el, harness } = await mount((call) =>
        call.op === 'from' && call.target === 'admin_feedback' ? { data: topics } : answerWith(ATTENTION)(call), providersFor(dock));
      TestBed.inject(FeedbackFabPrefsService).setShow(true);
      (el.querySelector('[data-card="errors"] a.to-fb.done') as HTMLAnchorElement).click();
      await settle(harness);
      expect(dock.openTopic).toHaveBeenCalledWith('zstd-topic');
      expect(TestBed.inject(FeedbackComposerSeedService).takeTopic()).toBeNull();
    });
  });

  it('links the topic the PostHog watcher filed about an error or a service instead of offering a second one (#533)', async () => {
    const topics = [
      { id: 'watcher', seq: 528, status: 'in_progress', origin: 'posthog', external_ref: 'posthog:a', body: 'Neue Fehlergruppe: ["TypeError"]\n\nIn den letzten 24 Stunden …' },
      { id: 'uex-down', seq: 529, status: 'open', origin: 'service', external_ref: 'uex', body: 'Dienst uex ist ausgefallen' },
    ];
    const { el, fake } = await mount((call) =>
      call.op === 'from' && call.target === 'admin_feedback' ? { data: topics } : answerWith(ATTENTION)(call));
    const rows = el.querySelectorAll('[data-card="errors"] .list li');
    expect(rows[0].querySelector('button.to-fb')).toBeNull();
    expect(rows[0].querySelector('a.to-fb.done')!.getAttribute('href')).toBe('/admin/feedback?topic=watcher');
    expect(rows[1].querySelector('button.to-fb')).not.toBeNull();
    expect(el.querySelector('[data-card="services"] a.to-fb.done')!.getAttribute('href')).toBe('/admin/feedback?topic=uex-down');
    // An open topic counts however old it is, a finished one only for the look-back window.
    const read = fake.calls.find((c) => c.op === 'from' && c.target === 'admin_feedback')!;
    expect(chainArgs(read, 'or')![0]).toMatch(/^created_at\.gte\.[^,]+,status\.in\.\(open,in_progress,needs_input,needs_input_author\)$/);
  });

  it('looks for linked topics again once a board wrote a new one', async () => {
    let topics: { id: string; seq: number; body: string }[] = [];
    const { el, harness } = await mount((call) =>
      call.op === 'from' && call.target === 'admin_feedback' ? { data: topics } : answerWith(ATTENTION)(call));
    expect(el.querySelector('[data-card="errors"] a.to-fb.done')).toBeNull();
    topics = [{ id: 't1', seq: 1, body: FB('Fehler: TypeError').body }];
    TestBed.inject(FeedbackComposerSeedService).noteCreated();
    await settle(harness);
    expect(el.querySelector('[data-card="errors"] .list li:nth-child(1) a.to-fb.done')).not.toBeNull();
  });

  it('offers the quota card both CTAs: saving proposal as feedback and the plan link', async () => {
    const { el, harness } = await mount(answerWith(ATTENTION));
    const seeds = TestBed.inject(FeedbackComposerSeedService);
    const cta = el.querySelector('[data-card="quota"] .cta')!;
    const plan = cta.querySelector('a[href="https://eu.posthog.com/organization/billing"]') as HTMLAnchorElement;
    expect(plan.target).toBe('_blank');
    expect(cta.querySelectorAll('a[href="https://eu.posthog.com/organization/billing"]').length).toBe(1);
    (cta.querySelector('.cta-fb') as HTMLButtonElement).click();
    await settle(harness);
    expect(seeds.take(draftScopes.adminNew)!.body).toBe(FB('PostHog-Kontingent: Ereignisse sparen').body);
  });

  it('shows a calm card and the all-quiet strip when nothing needs attention', async () => {
    const { el } = await mount(answerWith(CALM));
    expect(el.querySelector('[data-status]')!.className).toContain('st-calm');
    expect(el.querySelector('[data-status]')!.textContent).toContain('telemetry.status.calm');
    expect(el.querySelector('[data-card="errors"] .calm')!.textContent).toContain('telemetry.calm.errorsCalm');
    expect(el.querySelector('[data-notice]')).toBeNull();
  });

  it('never shows the all-quiet strip when PostHog is unreachable, but a visible notice', async () => {
    const down: Overview = { ...CALM, posthogReachable: false, cards: CALM.cards.map((c) => (c.id === 'quota' || c.id === 'errors' ? { ...c, level: 'unknown' as const } : c)) };
    const { el } = await mount(answerWith(down));
    expect(el.querySelector('[data-notice="unreachable"]')!.textContent).toContain('telemetry.unavailable');
    expect(el.querySelector('[data-status]')!.className).toContain('st-blind');
    expect(el.querySelector('[data-status]')!.textContent).not.toContain('telemetry.status.calm');
    expect(el.querySelector('[data-card="quota"] .calm')!.textContent).toContain('telemetry.cardUnavailable');
  });

  it('shows an error state with retry, never the cards or an empty state, and recovers on retry', async () => {
    let fail = true;
    const { el, harness } = await mount((call) => (call.op === 'invoke' && (call.args as { method?: string }).method === 'POST' ? { data: { ok: true } } : fail ? { error: { message: 'x', status: 500 } } : { data: ATTENTION }));
    expect(el.querySelector('.state.err')!.textContent).toContain('telemetry.errorTitle');
    expect(el.querySelector('.state.err')!.textContent).toContain('errors.');
    expect(el.querySelector('[data-card]')).toBeNull();
    fail = false;
    (el.querySelector('.state.err button') as HTMLButtonElement).click();
    await settle(harness);
    expect(el.querySelector('.state.err')).toBeNull();
    expect(el.querySelectorAll('[data-card]').length).toBe(6);
  });

  it('posts seen once, after the cards were rendered', async () => {
    const { fake, harness } = await mount(answerWith(ATTENTION));
    await settle(harness);
    const posts = invokes(fake.calls).filter((c) => (c.args as { method: string }).method === 'POST');
    expect(posts.length).toBe(1);
    expect((posts[0].args as { body: unknown }).body).toEqual({ seen: true });
    expect(fake.calls.indexOf(posts[0])).toBeGreaterThan(fake.calls.indexOf(invokes(fake.calls)[0]));
  });

  it('does not call the removed stats rpc', async () => {
    const { fake } = await mount(answerWith(ATTENTION));
    expect(fake.calls.some((c) => c.op === 'rpc')).toBe(false);
  });
});

describe('telemetry overview helpers', () => {
  it('keeps the errors card of the first load when a refresh answers after the seen mark', () => {
    const fresh: Overview = { ...CALM, lastVisitAt: '2026-11-15T02:00:00.000Z' };
    const merged = mergeRefresh(ATTENTION, fresh);
    expect(merged.cards.find((c) => c.id === 'errors')!.level).toBe('error');
    expect(merged.lastVisitAt).toBe(ATTENTION.lastVisitAt);
    expect(merged.attention).toBe(1);
    expect(merged.cards[0].id).toBe('errors');
  });

  it('sorts error, warn, ok, unknown and the design order inside a level', () => {
    const cards = ['desktop', 'ai', 'usage', 'services', 'errors', 'quota'].map((id, i) => ({ id, level: i === 3 ? 'warn' : 'ok' }) as OverviewCard);
    expect(sortCards(cards).map((c) => c.id)).toEqual(['services', 'quota', 'errors', 'usage', 'ai', 'desktop']);
  });

  describe('topicOfFinding', () => {
    const finding = (title: string, more: Partial<OverviewItem> = {}): OverviewItem => ({ label: title, feedback: FB(title), ...more });
    const issue = (id: string, title = 'Fehler: TypeError') => finding(title, { url: `${P}/error_tracking/${id}` });

    it('links a topic by its first line, the newest one when a title was written twice', () => {
      const index = indexTopics([
        { id: 'new', seq: 9, body: 'Fehler: A\n\nedited text' },
        { id: 'old', seq: 2, body: 'Fehler: A\n\nProblem' },
        { id: 'inside', seq: 3, body: 'Intro\nFehler: B' },
        { id: 'marked', seq: 4, body: '\n## **Fehler:  C**\nText' },
      ]);
      expect(topicOfFinding(index, 'errors', finding('Fehler: A'))).toEqual({ id: 'new', seq: 9 });
      expect(topicOfFinding(index, 'errors', finding('Fehler: B'))).toBeNull();
      expect(topicOfFinding(index, 'errors', finding('Fehler: C'))!.id).toBe('marked');
      expect(topicOfFinding(index, 'errors', { label: 'no feedback text' })).toBeNull();
    });

    it('links an error group by the watcher key or by its link in the text, whatever the title says', () => {
      const index = indexTopics([
        { id: 'watcher', external_ref: 'posthog:01a1-f5', origin: 'posthog', body: 'Neue Fehlergruppe: X' },
        { id: 'rewritten', body: `My own words\n\nPostHog: ${P}/error_tracking/02b2?x=1` },
      ]);
      expect(topicOfFinding(index, 'errors', issue('01a1-f5'))!.id).toBe('watcher');
      expect(topicOfFinding(index, 'errors', issue('02b2'))!.id).toBe('rewritten');
      expect(topicOfFinding(index, 'errors', issue('03c3'))).toBeNull();
    });

    it('keeps two error groups of the same type apart', () => {
      const index = indexTopics([{ id: 'one', body: `Fehler: TypeError\n\nPostHog: ${P}/error_tracking/one` }]);
      expect(topicOfFinding(index, 'errors', issue('one'))!.id).toBe('one');
      expect(topicOfFinding(index, 'errors', issue('two'))).toBeNull();
    });

    it('links a job diagnosis converted earlier, by its title or by its log under a new signature', () => {
      const log = (sig: string) => `https://acc.r2.cloudflarestorage.com/logs/diag/2026-12-20/0123456789abcdef0123456789abcdef.log?X-Amz-Signature=${sig}`;
      const title = 'Desktop-Diagnose: skin finished (ok) with 30 warning(s), 0 error(s)';
      const diag = (t: string) => finding(t, { feedback: { title: t, body: `${t}\n\nLog (24 h gültig): ${log('new')}\n\nPostHog: ${P}/activity/explore` } });
      const converted = indexTopics([{ id: 'd534', seq: 534, external_ref: null, body: `${title}\n\nJob-Diagnose. Log (24 h gültig): https://gone.example/x.log\n\nPostHog: ${P}/activity/explore\n\n![shot](https://x/y.png)` }]);
      expect(topicOfFinding(converted, 'desktop', diag(title))).toEqual({ id: 'd534', seq: 534 });
      expect(topicOfFinding(converted, 'desktop', diag('Desktop-Diagnose: extract finished (ok) with 2 warning(s), 0 error(s)'))).toBeNull();
      const rewritten = indexTopics([{ id: 'own', body: `Skins warnen\n\n${log('old')}` }]);
      expect(topicOfFinding(rewritten, 'desktop', diag(title))!.id).toBe('own');
    });

    it('counts a service topic only while it is open', () => {
      const row = { id: 's', origin: 'service', external_ref: 'uex', body: 'Dienst uex ist ausgefallen' };
      const uex = finding('Dienst uex: auffällig', { label: 'uex' });
      expect(topicOfFinding(indexTopics([{ ...row, status: 'in_progress' }]), 'services', uex)!.id).toBe('s');
      expect(topicOfFinding(indexTopics([{ ...row, status: 'shipped' }]), 'services', uex)).toBeNull();
    });
  });

  it('measures the age of a finding against the answer time in the largest whole unit', () => {
    const now = '2026-11-29T12:00:00.000Z';
    expect(seenAge(undefined, now)).toBeNull();
    expect(seenAge('junk', now)).toBeNull();
    expect(seenAge('2026-11-29T13:00:00.000Z', now)).toBeNull();
    expect(seenAge('2026-11-29T11:59:50.000Z', now)).toEqual({ unit: 'm', n: 1 });
    expect(seenAge('2026-11-29T11:15:00.000Z', now)).toEqual({ unit: 'm', n: 45 });
    expect(seenAge('2026-11-29T07:00:00.000Z', now)).toEqual({ unit: 'h', n: 5 });
    expect(seenAge('2026-11-27T09:00:00.000Z', now)).toEqual({ unit: 'd', n: 2 });
  });

  it('draws a flat series as a centred line', () => {
    expect(sparkPoints([5, 5, 5])).toBe('0,13 60,13 120,13');
  });
});
