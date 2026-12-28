import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { WeekSummary, excerpt } from './release-week';
import { ReleaseLinkPipe } from './release-link.pipe';

/**
 * The "Diese Woche" notice above the release timeline: the current calendar
 * week's top topics (see release-week.ts). The parent renders it only when the
 * week has entries; the release tally (#524) is its own strip above it.
 */
@Component({
  selector: 'sc-release-week',
  standalone: true,
  imports: [TranslatePipe, RouterLink, ReleaseLinkPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let s = summary();
    <section class="sc-card week" aria-labelledby="rn-week-title">
      <div class="week-head">
        <span class="eyebrow">{{ 'releaseNotes.week.eyebrow' | translate: { week: s.week } }}</span>
        <h2 id="rn-week-title" class="week-title">{{ 'releaseNotes.week.title' | translate }}</h2>
        <span class="week-meta">
          {{ (s.entries === 1 ? 'releaseNotes.week.entriesOne' : 'releaseNotes.week.entries') | translate: { count: s.entries } }}
          ·
          {{ (s.releases === 1 ? 'releaseNotes.week.releasesOne' : 'releaseNotes.week.releases') | translate: { count: s.releases } }}
        </span>
      </div>
      <ol class="top">
        @for (t of s.topics; track t.key; let i = $index) {
          <li class="topic">
            <span class="rank" aria-hidden="true">{{ i + 1 }}</span>
            <div class="topic-body">
              <div class="topic-head">
                <span class="topic-name">
                  @if (t.area) { {{ 'releaseNotes.area.' + t.area | translate }} }
                  @else if (t.topic) { {{ t.topic }} }
                  @else { {{ 'releaseNotes.area.general' | translate }} }
                </span>
                <span class="topic-count">
                  {{ (t.entries === 1 ? 'releaseNotes.week.entriesOne' : 'releaseNotes.week.entries') | translate: { count: t.entries } }}
                </span>
              </div>
              <p class="lead">
                {{ lead(t.lead) }}
                @if (t.link; as link) {
                  <a class="item-link" [routerLink]="link | rnLink"
                     [attr.aria-label]="'releaseNotes.openLinkAria' | translate: { target: link }">{{ 'releaseNotes.openLink' | translate }} <span aria-hidden="true">→</span></a>
                }
              </p>
            </div>
          </li>
        }
      </ol>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .week {
      display: flex; flex-direction: column; gap: var(--sc-space-3);
      border-color: color-mix(in srgb, var(--sc-accent) 35%, var(--sc-border));
    }
    .week-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sc-space-1) var(--sc-space-3); }
    .eyebrow {
      flex-basis: 100%; color: var(--sc-accent); font-family: var(--sc-font-display);
      font-size: 0.8125rem; letter-spacing: 0.09em; text-transform: uppercase;
    }
    .week-title { margin: 0; font-family: var(--sc-font-display); font-size: 1.05rem; font-weight: 600; color: var(--sc-fg-1); letter-spacing: 0.04em; }
    .week-meta { color: var(--sc-fg-2); font-size: 0.8125rem; }
    .top {
      list-style: none; margin: 0; padding: 0;
      display: grid; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); gap: var(--sc-space-3) var(--sc-space-5);
    }
    .topic { display: flex; gap: var(--sc-space-3); min-width: 0; }
    /* ds-new: ranked medal for a top-N list (circle with the rank) — no catalog entry yet */
    .rank {
      flex: none; width: 28px; height: 28px; border-radius: 999px;
      display: grid; place-items: center;
      font-family: var(--sc-font-display); font-size: 0.875rem; color: var(--sc-accent);
      border: 1px solid color-mix(in srgb, var(--sc-accent) 60%, transparent);
      background: color-mix(in srgb, var(--sc-accent) 8%, transparent);
    }
    .topic-body { min-width: 0; display: flex; flex-direction: column; gap: var(--sc-space-1); }
    .topic-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sc-space-2); }
    .topic-name { color: var(--sc-fg-1); font-weight: 600; font-size: 0.95rem; }
    .topic-count { color: var(--sc-fg-2); font-size: 0.8125rem; }
    .lead { margin: 0; color: var(--sc-fg-2); font-size: 0.875rem; line-height: 1.5; overflow-wrap: anywhere; }
    .item-link {
      color: var(--sc-accent); text-decoration: none; white-space: nowrap; border-radius: 4px;
    }
    .item-link:hover { text-decoration: underline; }
    .item-link:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
  `],
})
export class ReleaseWeekComponent {
  readonly summary = input.required<WeekSummary>();

  lead = excerpt;
}
