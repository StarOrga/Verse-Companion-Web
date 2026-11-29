import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * /legal/imprint — site notice ("Impressum").
 *
 * Names the operating community project and reachable contact channels.
 * Deliberately references the GitHub organization instead of inventing
 * personal operator data; completing full legal operator details (if the
 * project's status ever requires them) is an explicit maintainer decision.
 */
@Component({
  selector: 'sc-imprint',
  standalone: true,
  imports: [TranslatePipe, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page sc-card-page">
      <sc-page-header [title]="'legal.imprint.title' | translate" />

      <div class="sc-card">
        <h2>{{ 'legal.imprint.operator.title' | translate }}</h2>
        <p>{{ 'legal.imprint.operator.p1' | translate }}</p>
        <p>{{ 'legal.imprint.operator.p2' | translate }}</p>
      </div>

      <div class="sc-card">
        <h2>{{ 'legal.imprint.contact.title' | translate }}</h2>
        <ul class="link-list">
          <li>
            <a href="https://github.com/StarOrga/Star-Citizen-Companion-Web/issues"
               target="_blank" rel="noopener noreferrer">
              {{ 'legal.imprint.contact.issuesLink' | translate }}
            </a>
          </li>
          <li>
            <a href="https://github.com/StarOrga/Star-Citizen-Companion-Web/security/advisories/new"
               target="_blank" rel="noopener noreferrer">
              {{ 'legal.imprint.contact.securityLink' | translate }}
            </a>
          </li>
        </ul>
      </div>

      <div class="sc-card">
        <h2>{{ 'legal.imprint.liability.title' | translate }}</h2>
        <p>{{ 'legal.imprint.liability.p1' | translate }}</p>
        <p>{{ 'legal.imprint.liability.p2' | translate }}</p>
      </div>

      <div class="sc-card trademark">
        <h2>{{ 'legal.imprint.trademark.title' | translate }}</h2>
        <p>{{ 'footer.disclaimer' | translate }}</p>
        <p class="disclaimer">{{ 'footer.trademarks' | translate }}</p>
        <p class="disclaimer">{{ 'legal.imprint.trademark.youtube' | translate }}</p>
      </div>
    </section>
  `,
  styles: [`
    /* Layout: the shared .sc-card-page (styles.scss) — full page frame, the
       four sections in two columns. */
    h2 {
      margin: 0 0 10px;
      font-size: 1rem;
      font-family: var(--sc-font-display);
      letter-spacing: 0.04em;
    }
    p { line-height: 1.55; margin: 0 0 10px; }
    p:last-child { margin-bottom: 0; }
    a { color: var(--sc-accent); }
    a:hover { color: var(--sc-fg-0); }
    .link-list { margin: 0; padding-left: 20px; }
    .link-list li { margin: 4px 0; }
    /* A list entry that is nothing but a link is a control, not prose — on touch
       it gets the full hit area instead of the ~19px inline text box. */
    @media (pointer: coarse) {
      .link-list li > a { display: flex; align-items: center; min-height: var(--sc-tap-min); }
    }
    .trademark { border-color: var(--sc-accent); }
    .trademark .disclaimer {
      color: var(--sc-fg-2);
      font-size: max(0.78rem, var(--sc-fs-floor));
      border-top: 1px solid var(--sc-border);
      padding-top: 10px;
      margin-top: 12px;
    }
  `],
})
export class ImprintComponent {}
