import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { RoleService } from '../../auth/role.service';
import { AnalyticsService } from '../../core/analytics.service';
import { TranslationCardsComponent } from './translation-cards.component';
import { TranslationsService } from './translations.service';

const GOAL = { done: 0, target: 10, full: false, bonus_taken: false };

/** The state behind the stage only: the drawing has its own specs, so the template is left out. */
describe('TranslationCardsComponent, the veto list', () => {
  const card = (id: string) => ({ id });
  let waiting: string[];
  let held: Promise<void> | null;

  async function mount() {
    const svc = {
      cardBoard: () => new Promise(() => undefined), // no board: every language but German is a veto list
      vetoList: async () => {
        const v = { lang: 'de', total: waiting.length, unsure: 0, items: waiting.slice(0, 2).map(card) };
        await held;
        return v;
      },
      undoCard: async (id: string) => {
        waiting = [id, ...waiting];
        return { card: card(id), goal: GOAL };
      },
    };
    TestBed.overrideComponent(TranslationCardsComponent, { set: { template: '', imports: [] } });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTranslateService(),
        { provide: TranslationsService, useValue: svc },
        { provide: RoleService, useValue: {} },
        { provide: AnalyticsService, useValue: { track: () => undefined } },
      ],
    });
    const c = TestBed.createComponent(TranslationCardsComponent).componentInstance;
    Object.defineProperty(c, 'vetoMode', { value: () => true });
    await c.loadLang('it', true);
    return c;
  }
  const ids = (c: TranslationCardsComponent) => c.veto()?.items.map((x) => x.id);

  beforeEach(() => {
    waiting = ['k1', 'k2', 'k3', 'k4'];
    held = null;
  });

  it('undo of the last decision of a page brings the card back after the next page has loaded', async () => {
    const c = await mount();
    waiting = ['k3', 'k4']; // k1 and k2 are decided, the next page is on screen
    await c.loadLang('it', true);
    expect(ids(c)).toEqual(['k3', 'k4']);
    await c.undo('k2', 'key');
    expect(ids(c)).toEqual(['k2', 'k3']);
    expect(c.veto()?.total).toBe(3);
    expect(c.currentVeto()?.id).toBe('k2');
    expect(c.busy()).toBe(false);
  });

  it('also while that page is still on its way', async () => {
    const c = await mount();
    waiting = ['k3', 'k4'];
    let release!: () => void;
    held = new Promise((r) => (release = r));
    const next = c.loadLang('it', true);
    held = null;
    await c.undo('k2', 'key');
    release();
    await next;
    expect(ids(c)).toEqual(['k2', 'k3']);
    expect(c.loading()).toBe(false);
  });

  it('a card still on the page is put back without a new read', async () => {
    const c = await mount();
    c.pos.set(1);
    waiting = ['k2', 'k3', 'k4'];
    await c.undo('k1', 'key');
    expect(ids(c)).toEqual(['k1', 'k2']);
    expect(c.pos()).toBe(0);
  });
});
