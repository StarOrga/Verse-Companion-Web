import { Component, signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { AnalyticsService } from '../../core/analytics.service';
import { RouteLoadRecoveryService } from '../../core/route-load-recovery.service';
import { DeferErrorComponent } from './defer-error.component';

@Component({ selector: 'sc-probe-viewer', standalone: true, template: '<p class="viewer">viewer</p>' })
class ProbeViewerComponent {}

@Component({
  standalone: true,
  imports: [ProbeViewerComponent, DeferErrorComponent],
  template: `
    @defer (on immediate) {
      <sc-probe-viewer />
    } @placeholder {
      <div class="ph"></div>
    } @error {
      <sc-defer-error [source]="source()" [quiet]="quiet()" (failed)="failures = failures + 1" />
    }
  `,
})
class HostComponent {
  readonly quiet = signal(false);
  readonly source = signal('probe');
  failures = 0;
}

/**
 * #367: a `@defer` block whose chunk did not load renders its `@error` branch —
 * the shared hint with a reload action — and hands the failure to the
 * one-shot stale-chunk recovery, instead of NG0750 and a placeholder forever.
 */
describe('DeferErrorComponent', () => {
  let recover: ReturnType<typeof vi.fn>;
  let reload: ReturnType<typeof vi.fn>;
  let track: ReturnType<typeof vi.fn>;
  let captureException: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    recover = vi.fn().mockReturnValue('hint');
    reload = vi.fn();
    track = vi.fn();
    captureException = vi.fn();
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideTranslateService(), { provide: RouteLoadRecoveryService, useValue: { recoverFromStaleChunk: recover, reload } },
        { provide: AnalyticsService, useValue: { track, captureException } },
      ],
      deferBlockBehavior: DeferBlockBehavior.Manual,
    });
  });

  async function renderError(quiet: boolean, source = 'probe') {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.quiet.set(quiet);
    fixture.componentInstance.source.set(source);
    fixture.detectChanges();
    const [block] = await fixture.getDeferBlocks();
    await block.render(DeferBlockState.Error);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('renders the hint with a reload action in the @error branch', async () => {
    const fixture = await renderError(false);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.viewer')).toBeNull();
    expect(el.querySelector('sc-defer-error .msg')?.textContent).toContain('common.deferError.message');
    const button = el.querySelector<HTMLButtonElement>('sc-defer-error button');
    expect(button).not.toBeNull();
    button!.click();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('hands the failure to the recovery once and tells the host', async () => {
    const fixture = await renderError(false);
    expect(recover).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.failures).toBe(1);
  });

  it('quiet renders nothing visible but still recovers', async () => {
    const fixture = await renderError(true);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('sc-defer-error .msg')).toBeNull();
    expect(el.querySelector('sc-defer-error button')).toBeNull();
    expect(recover).toHaveBeenCalledTimes(1);
  });

  // #465: a quiet block's failure is recovered without the reader noticing —
  // a catalogue event, not a `$exception` that Error Tracking files as a bug.
  it('quiet reports app:defer_chunk_fail with the recovery outcome, no $exception', async () => {
    recover.mockReturnValue('reloading');
    await renderError(true, 'probe.quiet');
    expect(captureException).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('app:defer_chunk_fail', {
      source: 'probe.quiet',
      outcome: 'reloading',
      release: expect.any(String),
    });
  });

  it('a visible block still reports a handled $exception, once per source', async () => {
    await renderError(false, 'probe.visible');
    await renderError(false, 'probe.visible');
    expect(track).not.toHaveBeenCalled();
    expect(captureException).toHaveBeenCalledTimes(1);
    const [err, props] = captureException.mock.calls[0];
    expect((err as Error).name).toBe('DeferLoadError');
    expect(props).toEqual({ handled: true, defer_source: 'probe.visible' });
  });
});
