import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { BetaService } from '../core/beta.service';
import { AppDownloadEntry, AppDownloadPanelComponent } from './app-download-panel.component';
import { DOWNLOAD_RING } from './desktop-access';
import { DesktopReleaseService, ReleaseInfo, hashFingerprint } from './desktop-release.service';
import { ScDatePipe } from '../core/locale/sc-date.pipe';

/**
 * Minimal, viewer-accessible download surface (`/apps/starscape`). Unlike `/apps/uploader`
 * (collaborator+, which also reaches the bundle history), this page shows ONLY
 * the desktop-tool download — always the stable ring. Beta and alpha are picked
 * inside the app after sign-in (`DOWNLOAD_RING`).
 *
 * Renders the shared `sc-app-download-panel` (admin feedback eb9c6ec3), so the
 * download surfaces look alike; `/apps/uploader` carries none since #416 (the
 * header's Apps menu offers the uploader download).
 */
@Component({
  selector: 'sc-download',
  standalone: true,
  imports: [RouterLink, ScDatePipe, TranslatePipe, AppDownloadPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="dl">
      <header class="u-head">
        <h1>{{ 'download.title' | translate }}</h1>
        <p class="hint">{{ 'download.subtitle' | translate }}</p>
      </header>

      @if (errorMsg()) {
        <div class="err" role="alert">{{ errorMsg()! | translate }}</div>
      }

      <sc-app-download-panel
        app="starscape"
        icon="⬆"
        [title]="'desktop.appTitle'"
        desc="desktop.appDesc"
        [version]="release()?.version ?? null"
        [entries]="entries()"
        [busy]="busy()"
        [notes]="notes"
        [releaseNotes]="release()?.notes ?? null" />

      @if (shell()) {
        <!-- Shell beta: the browser extension lives in the download area, not only behind a Codex promo. -->
        <a class="sc-card ext" routerLink="/apps/extension">
          <span class="ext-txt">
            <strong>{{ 'download.extension.title' | translate }}</strong>
            <span>{{ 'download.extension.text' | translate }}</span>
          </span>
          <span class="ext-go">{{ 'download.extension.open' | translate }} <span aria-hidden="true">→</span></span>
        </a>
      }

      @if (release(); as r) {
        <span class="rel-when">
          {{ 'desktop.released' | translate }} · {{ r.created_at | scDate }}
        </span>
      }
    </section>
  `,
  styles: [`
    /* The full page frame (styles.scss, "PAGE FRAME") — no width of its own. */
    .dl { display: flex; flex-direction: column; gap: 14px; }
    .u-head h1 { margin: 0; }
    .u-head .hint { color: var(--sc-fg-2); margin: 4px 0 0; }
    .err {
      padding: 10px 14px;
      background: rgba(248, 113, 113, 0.1);
      border: 1px solid var(--sc-danger);
      color: var(--sc-danger);
      border-radius: 4px;
    }
    .ext { display: flex; align-items: center; justify-content: space-between; gap: var(--sc-space-3, 12px); flex-wrap: wrap;
      padding: var(--sc-space-4, 16px); color: var(--sc-fg-1); text-decoration: none; }
    .ext:hover, .ext:focus-visible { border-color: var(--sc-accent); color: var(--sc-fg-0); outline: none; text-decoration: none; }
    .ext:focus-visible { box-shadow: 0 0 0 2px var(--sc-accent); }
    .ext-txt { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .ext-txt strong { color: var(--sc-fg-0); }
    .ext-txt span { font-size: 0.85rem; color: var(--sc-fg-2); }
    .ext-go { color: var(--sc-accent); white-space: nowrap; }
    .rel-when {
      color: var(--sc-fg-2); font-size: max(0.7rem, var(--sc-fs-floor));
      letter-spacing: 0.06em; text-transform: uppercase;
    }
  `],
})
export class DownloadComponent {
  private readonly releases = inject(DesktopReleaseService);
  readonly shell = inject(BetaService).isEnabled('shell');

  readonly release = signal<ReleaseInfo | null>(null);
  readonly busy = signal(false);
  /** i18n key, never raw text. */
  readonly errorMsg = signal<string | null>(null);
  readonly notes = ['desktop.access.note', 'appMenu.prerelease'] as const;

  readonly entries = computed<AppDownloadEntry[]>(() =>
    Object.entries(this.release()?.platforms ?? {}).map(([key, value]) => ({
      key,
      label: key,
      url: value.url,
      sizeBytes: value.size_bytes,
      hash: hashFingerprint(value),
    })),
  );

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    this.busy.set(true);
    this.errorMsg.set(null);
    const { release, error } = await this.releases.forChannel(DOWNLOAD_RING);
    if (error) this.errorMsg.set(error);
    else this.release.set(release);
    this.busy.set(false);
  }
}
