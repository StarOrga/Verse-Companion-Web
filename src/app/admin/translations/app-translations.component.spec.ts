import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import type { Mock } from 'vitest';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { AppStringsService } from './app-strings.service';
import { AppTranslationsComponent } from './app-translations.component';
import type { AppProduct, AppTranslationRow } from './app-translations.logic';
import { TranslationsService } from './translations.service';

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
}

const ROW: Record<string, AppTranslationRow> = {
  web: { lang: 'de', key: 'w', source_en: 'Web', text: 'Web-de' },
  uploader: { lang: 'de', key: 'u', source_en: 'Up', text: 'Up-de' },
};
const ANSWER = { accepted: 1, rejected: [], usd: 0.5 };

describe('AppTranslationsComponent: switching the product during a run (#522)', () => {
  let svc: Record<'listAppTranslations' | 'getSettings' | 'monthSpend' | 'appTranslate', Mock>;
  let load: Mock;
  let confirm: Mock;
  let f: ComponentFixture<AppTranslationsComponent>;

  async function settle() {
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
  }
  async function show(product: AppProduct) {
    f.componentRef.setInput('product', product);
    await settle();
  }
  const de = () => f.componentInstance.coverage().find((c) => c.lang === 'de')!;

  beforeEach(async () => {
    svc = {
      listAppTranslations: vi.fn().mockResolvedValue([]),
      getSettings: vi.fn().mockResolvedValue({ enabled: true, monthly_cap_usd: 10 }),
      monthSpend: vi.fn().mockResolvedValue(0),
      appTranslate: vi.fn().mockResolvedValue(ANSWER),
    };
    // Web's strings are { w }, the uploader's { u }; no language ships any.
    load = vi.fn((product: string, lang: string) =>
      Promise.resolve(lang !== 'en' ? null : product === 'web' ? { w: 'Web' } : { u: 'Up' }));
    confirm = vi.fn().mockResolvedValue(true);
    TestBed.configureTestingModule({
      imports: [AppTranslationsComponent],
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: TranslationsService, useValue: svc },
        { provide: AppStringsService, useValue: { load } },
        { provide: ScConfirmService, useValue: { confirm } },
      ],
    });
    f = TestBed.createComponent(AppTranslationsComponent);
    await show('web');
  });

  it('shows the result and the new rows while the product stays in view', async () => {
    svc.listAppTranslations.mockResolvedValue([ROW['web']]);
    await f.componentInstance.translate(de());
    expect(svc.appTranslate).toHaveBeenCalledWith('web', 'de', [{ k: 'w', en: 'Web' }]);
    expect(f.componentInstance.flash()?.key).toBe('admin.translations.apps.runDone');
    expect(de()).toEqual(expect.objectContaining({ pending: 1, missing: 0 }));
    expect(f.componentInstance.run()).toBeNull();
  });

  it.each([
    ['ends well', (d: ReturnType<typeof deferred<typeof ANSWER>>) => d.resolve(ANSWER)],
    ['fails', (d: ReturnType<typeof deferred<typeof ANSWER>>) => d.reject(Object.assign(new Error('x'), { code: 'translate.month_cap' }))],
  ])('a run of web that %s after the switch leaves the uploader page alone', async (_how, end) => {
    const answer = deferred<typeof ANSWER>();
    svc.appTranslate.mockReturnValue(answer.promise);
    svc.listAppTranslations.mockImplementation((p: string) => Promise.resolve([ROW[p]]));
    const running = f.componentInstance.translate(de());
    await settle();
    expect(f.componentInstance.run()?.lang).toBe('de');

    await show('uploader');
    expect(f.componentInstance.run()).toBeNull();
    end(answer);
    await running;
    await settle();

    expect(f.componentInstance.flash()).toBeNull();
    expect(de()).toEqual(expect.objectContaining({ total: 1, pending: 1, missing: 0 }));
  });

  it('shows a running run again after switching away and back', async () => {
    const answer = deferred<typeof ANSWER>();
    svc.appTranslate.mockReturnValue(answer.promise);
    const running = f.componentInstance.translate(de());
    await settle();
    await show('uploader');
    await show('web');
    expect(f.componentInstance.run()).toEqual({ lang: 'de', done: 0, total: 1 });
    answer.resolve(ANSWER);
    await running;
    expect(f.componentInstance.run()).toBeNull();
    expect(f.componentInstance.flash()?.kind).toBe('ok');
  });

  it('sends nothing when the product changed behind the confirm dialog', async () => {
    const answer = deferred<boolean>();
    confirm.mockReturnValue(answer.promise);
    const running = f.componentInstance.translate(de());
    await show('uploader');
    answer.resolve(true);
    await running;
    expect(svc.appTranslate).not.toHaveBeenCalled();
  });

  it('a load that fails after the switch puts no error on the new page', async () => {
    const slow = deferred<AppTranslationRow[]>();
    svc.listAppTranslations.mockImplementation((p: string) => (p === 'web' ? slow.promise : Promise.resolve([])));
    void f.componentInstance.load();
    f.componentRef.setInput('product', 'uploader');
    f.detectChanges();
    slow.reject(new Error('late'));
    await settle();
    expect(f.componentInstance.loadError()).toBeNull();
    expect(f.componentInstance.loading()).toBe(false);
    expect(de().missingKeys).toEqual(['u']);
  });

  it('downloads under the name of the repo file', async () => {
    svc.listAppTranslations.mockResolvedValue([{ ...ROW['web'], lang: 'zh-Hans' }]);
    load.mockImplementation((_p: string, lang: string) => Promise.resolve(lang === 'en' ? { strings: { w: 'Web' } } : null));
    await show('app');
    let name = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    f.componentInstance.download('zh-Hans');
    click.mockRestore();
    expect(name).toBe('zh-CN.json');
  });
});
