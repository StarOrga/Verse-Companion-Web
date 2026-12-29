import { toErrorKey } from '../../core/describe-error';
import { logWarn } from '../../core/log';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import { ScPopupComponent } from '../../shared/popup/sc-popup.component';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { PageCrumb } from '../../shared/page-header/nav-origin.service';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { ApiTokenRow, ApiTokensService, CreatedToken } from './api-tokens.service';
import {
  API_SCOPE_CATEGORIES,
  API_TOKEN_DEFAULT_EXPIRY_DAYS,
  API_TOKEN_EXPIRY_DAYS,
  API_TOKEN_SCOPES,
  API_TOKEN_TEMPLATES,
  ApiScopeCategory,
  ApiTokenExpiry,
  ApiTokenScope,
  ApiTokenTemplate,
  isTokenExpired,
  matchingTemplate,
  templateTokenName,
} from './api-token-scopes';
import { useAutoRefresh } from '../../core/auto-refresh';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';

interface FlashMessage {
  kind: 'success' | 'error';
  text: string;
}

/** sc-select value for "no expiry" (an option value is a string). */
const NEVER = 'never';

/** Public API documentation (readme.io). One-line change if the host moves. */
const README_IO_URL = 'https://star-citizen-companion.readme.io';

/** Refusals of a create the person can act on; every other failure gets the general `errors.*` sentence. */
const CREATE_ERROR_KEYS: Readonly<Record<string, string>> = {
  duplicate_name: 'admin.tokens.dialog.error.duplicateName',
  expiry_not_applied: 'admin.tokens.dialog.error.expiryNotApplied',
  expiry_not_applied_active: 'admin.tokens.dialog.error.expiryNotAppliedActive',
};

@Component({
  selector: 'sc-api-tokens',
  standalone: true,
  imports: [ScDatePipe, TranslatePipe, ScPopupComponent, ScActionDirective, PageHeaderComponent, ScSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <!-- The admin pages' one header (admin feedback #422): hub crumb, hub group as eyebrow. -->
      <sc-page-header
        [crumbs]="crumbs"
        [eyebrow]="'adminHub.groups.people' | translate"
        [title]="'admin.tokens.title' | translate"
        [subtitle]="'admin.tokens.subtitle' | translate" />

      <!--
        App connections. There is NO link between this account and the desktop
        app yet (no table, no handshake, nothing to read a status from), so this
        block is deliberately a labelled placeholder: it shows the slot and a
        "coming soon" pill instead of faking a green "connected" state.
        Admin feedback 85477aaa.
      -->
      <section class="block">
        <h2 class="block-title">{{ 'admin.tokens.connections.title' | translate }}</h2>
        <div class="sc-card conn-card">
          <div class="conn-text">
            <span class="conn-name">{{ 'admin.tokens.connections.scApp.name' | translate }}</span>
            <span class="conn-desc">{{ 'admin.tokens.connections.scApp.desc' | translate }}</span>
          </div>
          <span class="status-pill soon">{{ 'admin.tokens.connections.comingSoon' | translate }}</span>
        </div>
        <p class="hint mock-note">{{ 'admin.tokens.connections.mockNote' | translate }}</p>
      </section>

      <section class="block">
        <div class="block-head">
          <div>
            <h2 class="block-title">{{ 'admin.tokens.sectionTitle' | translate }}</h2>
            <p class="hint">{{ 'admin.tokens.sectionHint' | translate }}</p>
            <p class="hint">{{ 'admin.tokens.thirdPartyHint' | translate }}</p>
            <a class="docs-link" [href]="readmeUrl" target="_blank" rel="noopener noreferrer">
              {{ 'admin.tokens.docsLink' | translate }}
            </a>
          </div>
          <div class="head-actions">
            <button
              #newTokenBtn
              scAction tier="primary"
              (click)="openCreateDialog()"
              [disabled]="busy() || dialogOpen() || revealedToken() !== null">
              {{ 'admin.tokens.newToken' | translate }}
            </button>
          </div>
        </div>

      @if (flash(); as f) {
        <div class="flash" [class.error]="f.kind === 'error'" [class.success]="f.kind === 'success'">
          {{ f.text }}
        </div>
      }

      @if (loadError(); as e) {
        <div class="err">
          <strong>{{ 'admin.tokens.errorTitle' | translate }}:</strong> {{ e | translate }}
          <button type="button" scAction tier="secondary" [busy]="busy()" (click)="refresh()">{{ 'admin.tokens.retry' | translate }}</button>
        </div>
      }

      @if (busy() && tokens().length === 0 && !loadError()) {
        <div class="sc-card empty">{{ 'admin.tokens.loading' | translate }}</div>
      } @else if (tokens().length === 0 && !busy() && !loadError()) {
        <div class="sc-card empty">{{ 'admin.tokens.empty' | translate }}</div>
      } @else if (tokens().length > 0) {
        <div class="sc-card table-card sc-table-scroll">
        <table class="table">
          <thead>
            <tr>
              <th>{{ 'admin.tokens.col.name' | translate }}</th>
              <th>{{ 'admin.tokens.col.prefix' | translate }}</th>
              <th>{{ 'admin.tokens.col.scopes' | translate }}</th>
              <th>{{ 'admin.tokens.col.lastUsed' | translate }}</th>
              <th>{{ 'admin.tokens.col.expires' | translate }}</th>
              <th>{{ 'admin.tokens.col.created' | translate }}</th>
              <th>{{ 'admin.tokens.col.actions' | translate }}</th>
            </tr>
          </thead>
          <tbody>
            @for (t of tokens(); track t.id) {
              <tr>
                <td class="name">{{ t.name }}</td>
                <td class="mono">{{ t.prefix }}…</td>
                <td>
                  <div class="scopes">
                    @for (s of t.scopes; track s) {
                      <span class="scope-pill">{{ s }}</span>
                    }
                  </div>
                </td>
                <td>
                  {{ t.last_used_at ? (t.last_used_at | scDate: 'datetime') : ('admin.tokens.neverUsed' | translate) }}
                </td>
                <td class="expires">
                  @if (expired(t)) {
                    <span class="status-pill expired">{{ 'admin.tokens.expired' | translate }}</span>
                  } @else if (t.expires_at) {
                    {{ t.expires_at | scDate: 'date' }}
                  } @else {
                    {{ 'admin.tokens.expiry.never' | translate }}
                  }
                </td>
                <td>{{ t.created_at | scDate: 'datetime' }}</td>
                <td>
                  <div class="actions">
                  <button
                    scAction tier="secondary" tone="danger"
                    (click)="revoke(t)"
                    [disabled]="busy() || revokingId() === t.id">
                    {{ (revokingId() === t.id ? 'admin.tokens.revoking' : 'admin.tokens.revoke') | translate }}
                  </button>
                  </div>
                </td>
              </tr>
            }
          </tbody>
        </table>
        </div>
      }
      </section>
    </section>

    @if (dialogOpen()) {
      <sc-popup kind="dialog" access="admin" [returnFocus]="newTokenBtn"
                [eyebrow]="'admin.tokens.eyebrow' | translate" [title]="'admin.tokens.dialog.title' | translate"
                (closed)="onCreateEscape()">
        <p class="hint">{{ 'admin.tokens.dialog.subtitle' | translate }}</p>

        <form id="tok-create-form" (submit)="onCreateSubmit($event)">
          <label class="sc-float-field field">
            <input
              class="sc-input"
              type="text"
              [value]="newName()"
              (input)="newName.set(asInput($event))"
              placeholder=" "
              [disabled]="creating()"
              maxlength="80"
              required>
            <span class="sc-float-label">{{ 'admin.tokens.dialog.nameLabel' | translate }}</span>
          </label>

          <div class="field" role="group" aria-labelledby="tok-tpl-label">
            <span class="field-label" id="tok-tpl-label">{{ 'admin.tokens.dialog.templatesLabel' | translate }}</span>
            <!-- ds-ok: template picker — a choice between prefills (aria-pressed), not an action, so no scAction -->
            <div class="templates">
              @for (tpl of templates; track tpl.id) {
                <button type="button" class="tpl" [attr.data-template]="tpl.id"
                        [class.active]="activeTemplate()?.id === tpl.id"
                        [attr.aria-pressed]="activeTemplate()?.id === tpl.id"
                        [disabled]="creating()"
                        (click)="applyTemplate(tpl)">
                  <span class="tpl-title">{{ ('admin.tokens.template.' + tpl.id + '.title') | translate }}</span>
                  <span class="tpl-desc">{{ ('admin.tokens.template.' + tpl.id + '.desc') | translate }}</span>
                </button>
              }
            </div>
            @if (selectedScopes().length > 0 && !activeTemplate()) {
              <span class="hint tpl-custom">{{ 'admin.tokens.dialog.templateCustom' | translate }}</span>
            }
          </div>

          <p class="hint least">{{ 'admin.tokens.dialog.leastPrivilege' | translate }}</p>

          @for (cat of categories; track cat.id) {
            <fieldset class="field scopes-field" [attr.data-category]="cat.id">
              <legend>{{ ('admin.tokens.category.' + cat.id + '.title') | translate }}</legend>
              <label class="scope-row cat-row">
                <input
                  type="checkbox"
                  class="cat-toggle"
                  [checked]="categoryFull(cat)"
                  (change)="toggleCategory(cat, asChecked($event))"
                  [disabled]="creating()">
                <span class="scope-desc">{{ ('admin.tokens.category.' + cat.id + '.desc') | translate }}</span>
              </label>
              @for (scope of cat.scopes; track scope) {
                <label class="scope-row">
                  <input
                    type="checkbox"
                    class="scope-toggle"
                    [attr.data-scope]="scope"
                    [checked]="selectedScopes().includes(scope)"
                    (change)="toggleScope(scope, asChecked($event))"
                    [disabled]="creating()">
                  <span class="scope-code">{{ scope }}</span>
                  <span class="scope-desc">{{ ('admin.tokens.scopeDescriptions.' + scope) | translate }}</span>
                </label>
              }
            </fieldset>
          }

          <div class="field">
            <span class="field-label" id="tok-exp-label">{{ 'admin.tokens.dialog.expiryLabel' | translate }}</span>
            <sc-select
              class="expiry-select"
              [options]="expiryOptions"
              [allowEmpty]="false"
              [value]="expiryValue()"
              (valueChange)="setExpiry($event)"
              [ariaLabel]="'admin.tokens.dialog.expiryLabel' | translate"
              [disabled]="creating()" />
            @if (expiry() === null) {
              <span class="hint never-warn">{{ 'admin.tokens.dialog.neverWarning' | translate }}</span>
            }
          </div>

          @if (createError(); as e) {
            <div class="err">
              <strong>{{ 'admin.tokens.dialog.errorTitle' | translate }}:</strong> {{ e | translate }}
            </div>
          }

        </form>
        <ng-container popupActions>
          <button type="submit" form="tok-create-form" scAction tier="primary" [busy]="creating()"
                  [disabled]="creating() || !canSubmit()">
            {{ (creating() ? 'admin.tokens.dialog.creating' : 'admin.tokens.dialog.create') | translate }}
          </button>
          <button type="button" scAction tier="secondary" (click)="closeCreateDialog()" [disabled]="creating()">
            {{ 'common.dialog.cancel' | translate }}
          </button>
        </ng-container>
      </sc-popup>
    }

    @if (revealedToken(); as r) {
      <sc-popup kind="dialog" access="admin" [returnFocus]="newTokenBtn"
                [eyebrow]="'admin.tokens.eyebrow' | translate" [title]="'admin.tokens.reveal.title' | translate"
                (closed)="onRevealEscape()">
        <div class="reveal-warning">
          <strong>!</strong>
          <span>{{ 'admin.tokens.reveal.warning' | translate }}</span>
        </div>

        <div class="field" role="group" aria-labelledby="tok-reveal-label">
          <span class="field-label" id="tok-reveal-label">{{ 'admin.tokens.reveal.tokenLabel' | translate }}</span>
          <div class="reveal-token-row">
            <code class="reveal-token mono">{{ r.plaintext }}</code>
            <button type="button" scAction (click)="copyToClipboard(r.plaintext)">
              {{ (copied() ? 'admin.tokens.reveal.copied' : 'admin.tokens.reveal.copy') | translate }}
            </button>
          </div>
        </div>

        <p class="hint reveal-meta">
          @if (r.token.expires_at) {
            {{ 'admin.tokens.reveal.validUntil' | translate: { date: (r.token.expires_at | scDate: 'date') } }}
          } @else {
            {{ 'admin.tokens.reveal.noExpiry' | translate }}
          }
        </p>

        <ng-container popupActions>
          <button type="button" scAction tier="primary" (click)="acknowledgeReveal()">
            {{ 'admin.tokens.reveal.ack' | translate }}
          </button>
        </ng-container>
      </sc-popup>
    }
  `,
  styles: [`
    :host { display: block; }
    .page { display: flex; flex-direction: column; gap: 20px; }
    .head-actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .hint { color: var(--sc-fg-2); margin: 4px 0 0; max-width: 70ch; }

    .block { display: flex; flex-direction: column; gap: 12px; }
    .block-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
      flex-wrap: wrap;
    }
    .block-title {
      margin: 0;
      font-family: var(--sc-font-display);
      font-size: 0.82rem;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--sc-fg-2);
    }

    .conn-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      padding: 16px 18px;
    }
    .conn-text { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .conn-name { font-weight: 600; color: var(--sc-fg-0); }
    .conn-desc { color: var(--sc-fg-2); font-size: 0.86rem; max-width: 62ch; }
    .status-pill {
      flex: 0 0 auto;
      padding: 4px 12px;
      border-radius: 999px;
      font-family: var(--sc-font-display);
      font-size: max(0.68rem, var(--sc-fs-floor));
      letter-spacing: 0.1em;
      text-transform: uppercase;
      white-space: nowrap;
    }
    /* Neutral, not green — nothing is connected, and the pill must not read as
       a success state at a glance. */
    .status-pill.soon {
      background: color-mix(in srgb, var(--sc-fg-2) 14%, transparent);
      border: 1px dashed var(--sc-border);
      color: var(--sc-fg-2);
    }
    .mock-note { font-size: 0.8rem; margin: 0; }
    .docs-link {
      display: inline-block;
      margin-top: 8px;
      color: var(--sc-accent);
      font-family: var(--sc-font-display);
      font-size: max(0.78rem, var(--sc-fs-floor));
      letter-spacing: 0.06em;
      text-decoration: none;
    }
    .docs-link:hover { text-decoration: underline; }

    .flash {
      padding: 10px 14px;
      border-radius: 4px;
      font-size: 0.88rem;
    }
    .flash.success {
      background: rgba(74, 222, 128, 0.1);
      border: 1px solid var(--sc-success);
      color: var(--sc-success);
    }
    .flash.error {
      background: rgba(248, 113, 113, 0.1);
      border: 1px solid var(--sc-danger);
      color: var(--sc-danger);
    }
    .err {
      padding: 10px 14px;
      background: rgba(248, 113, 113, 0.1);
      border: 1px solid var(--sc-danger);
      color: var(--sc-danger);
      border-radius: 4px;
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    }
    .empty { text-align: center; color: var(--sc-fg-2); padding: 40px; }

    /* The card draws the frame; the table inside it is a real table and the
       card scrolls it sideways on a narrow screen (.sc-table-scroll). */
    .table-card { padding: 0; }
    .table { width: 100%; border-collapse: collapse; }
    .table th, .table td {
      padding: 10px 14px;
      text-align: left;
      border-bottom: 1px solid var(--sc-border);
      font-size: 0.88rem;
      vertical-align: middle;
    }
    .table thead th {
      background: var(--sc-bg-2);
      font-family: var(--sc-font-display);
      font-size: max(0.72rem, var(--sc-fs-floor));
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--sc-fg-2);
    }
    .table tbody tr:hover { background: rgba(0, 212, 255, 0.04); }
    .name { font-weight: 600; }
    .mono { font-family: 'Fira Code', Consolas, monospace; font-size: 0.82rem; color: var(--sc-fg-1); }

    .scopes { display: flex; gap: 4px; flex-wrap: wrap; }
    .scope-pill {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: max(0.7rem, var(--sc-fs-floor));
      font-weight: 600;
      background: rgba(0, 212, 255, 0.12);
      color: var(--sc-accent);
      letter-spacing: 0.02em;
      font-family: 'Fira Code', Consolas, monospace;
    }

    .actions { display: flex; gap: 6px; flex-wrap: wrap; }

    /* Dialog frame, head, ✕, footer and width come from <sc-popup kind="dialog">. */
    .field {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 16px;
    }
    .field-label {
      font-size: max(0.78rem, var(--sc-fs-floor));
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--sc-fg-2);
      font-family: var(--sc-font-display);
    }

    /* ds-ok: template cards — local picker look on StarUI tokens (radius 8, 4px steps) */
    .templates {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 8px;
    }
    .tpl {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
      padding: 12px;
      text-align: left;
      background: var(--sc-bg-1);
      border: 1px solid var(--sc-border);
      border-radius: 8px;
      color: var(--sc-fg-1);
      font: inherit;
      cursor: pointer;
    }
    .tpl:hover:not(:disabled) { border-color: var(--sc-accent); }
    .tpl:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    .tpl.active {
      border-color: var(--sc-accent);
      background: color-mix(in srgb, var(--sc-accent) 10%, var(--sc-bg-1));
    }
    .tpl:disabled { cursor: default; opacity: 0.6; }
    .tpl-title { font-weight: 600; color: var(--sc-fg-0); font-size: 0.88rem; }
    .tpl-desc { color: var(--sc-fg-2); font-size: max(0.82rem, var(--sc-fs-floor)); }
    .tpl-custom, .never-warn { margin: 0; font-size: max(0.82rem, var(--sc-fs-floor)); }
    .never-warn { color: var(--sc-warning); }
    .least { margin-top: 12px; font-size: max(0.82rem, var(--sc-fs-floor)); }
    .cat-row { grid-template-columns: auto 1fr; }
    .reveal-meta { margin-top: 12px; }
    .status-pill.expired {
      background: color-mix(in srgb, var(--sc-warning) 14%, transparent);
      border: 1px solid var(--sc-warning);
      color: var(--sc-warning);
    }

    .scopes-field {
      border: 1px solid var(--sc-border);
      border-radius: 6px;
      padding: 12px 14px;
      gap: 8px;
    }
    .scopes-field legend {
      font-size: max(0.78rem, var(--sc-fs-floor));
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--sc-fg-2);
      font-family: var(--sc-font-display);
      padding: 0 6px;
    }
    .scope-row {
      display: grid;
      grid-template-columns: auto auto 1fr;
      align-items: center;
      gap: 8px;
      padding: 4px 0;
      font-size: 0.86rem;
      cursor: pointer;
    }
    .scope-code {
      font-family: 'Fira Code', Consolas, monospace;
      font-size: 0.82rem;
      color: var(--sc-accent);
      min-width: 130px;
    }
    .scope-desc { color: var(--sc-fg-2); font-size: 0.82rem; }

    .reveal-warning {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 14px;
      background: rgba(251, 191, 36, 0.1);
      border: 1px solid var(--sc-warning);
      border-radius: 6px;
      margin: var(--sc-space-4) 0 0;
      color: var(--sc-warning);
      font-weight: 600;
      font-size: 0.92rem;
    }
    .reveal-warning strong {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: var(--sc-warning);
      color: var(--sc-bg-0);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 1rem;
      flex-shrink: 0;
    }
    .reveal-token-row {
      display: flex;
      gap: 8px;
      align-items: stretch;
    }
    .reveal-token {
      flex: 1;
      padding: 10px 14px;
      background: var(--sc-bg-0);
      border: 1px solid var(--sc-accent);
      border-radius: 6px;
      color: var(--sc-accent);
      font-size: 0.86rem;
      word-break: break-all;
      user-select: all;
    }

    @media (max-width: 640px) {
      .head-actions .sc-action { flex: 1; justify-content: center; }
      /* Checkbox in its own column, code and description stacked beside it:
         one row per scope instead of three. */
      .scope-row { grid-template-columns: auto minmax(0, 1fr); column-gap: 10px; row-gap: 0; padding: 4px 0; }
      .scope-row input { grid-row: span 2; }
      .scope-desc { grid-column: 2; }
      .scope-code { min-width: 0; }
      .reveal-token-row { flex-direction: column; }
      /* The token table scrolls inside its card instead of the page. */
      .table { min-width: 620px; }
    }
  `],
})
export class ApiTokensComponent implements OnInit {
  readonly crumbs: PageCrumb[] = [{ labelKey: 'adminHub.title', link: '/admin/hub' }];
  private readonly svc = inject(ApiTokensService);
  private readonly translate = inject(TranslateService);
  private readonly dialog = inject(ScConfirmService);

  constructor() {
    useAutoRefresh(() => this.refresh(), { enabled: () => !this.busy() });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.copiedTimer));
  }

  private copiedTimer: ReturnType<typeof setTimeout> | undefined;

  readonly categories = API_SCOPE_CATEGORIES;
  readonly templates = API_TOKEN_TEMPLATES;
  readonly readmeUrl = README_IO_URL;
  readonly expiryOptions: readonly ScSelectOption[] = [
    ...API_TOKEN_EXPIRY_DAYS.map((days) => ({
      value: String(days),
      labelKey: 'admin.tokens.expiry.days',
      labelParams: { days },
    })),
    { value: NEVER, labelKey: 'admin.tokens.expiry.never' },
  ];

  readonly tokens = signal<ApiTokenRow[]>([]);
  readonly busy = signal(false);
  /** i18n key, never raw text. */
  readonly loadError = signal<string | null>(null);
  readonly flash = signal<FlashMessage | null>(null);
  readonly revokingId = signal<string | null>(null);

  readonly dialogOpen = signal(false);
  readonly newName = signal('');
  readonly selectedScopes = signal<ApiTokenScope[]>([]);
  readonly expiry = signal<ApiTokenExpiry>(API_TOKEN_DEFAULT_EXPIRY_DAYS);
  readonly expiryValue = computed(() => (this.expiry() === null ? NEVER : String(this.expiry())));
  /** The template the current selection equals, or null for a custom pick. */
  readonly activeTemplate = computed(() => matchingTemplate(this.selectedScopes()));
  readonly creating = signal(false);
  /** i18n key, never raw text. */
  readonly createError = signal<string | null>(null);

  readonly revealedToken = signal<CreatedToken | null>(null);
  readonly copied = signal(false);
  /** Sticky "was copied at least once" for the revealed token; `copied` only drives the 2.5 s label. */
  private readonly tokenCopied = signal(false);

  readonly canSubmit = computed(
    () => this.newName().trim().length > 0 && this.selectedScopes().length > 0,
  );

  asInput(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }
  asChecked(e: Event): boolean {
    return (e.target as HTMLInputElement).checked;
  }

  async ngOnInit() {
    await this.refresh();
  }

  async refresh() {
    this.busy.set(true);
    this.loadError.set(null);
    try {
      const rows = await this.svc.list();
      this.tokens.set(rows);
    } catch (err) {
      this.loadError.set(toErrorKey('api-tokens', 'list', err));
    } finally {
      this.busy.set(false);
    }
  }

  openCreateDialog() {
    this.newName.set('');
    // Least privilege: nothing is pre-ticked; a template or a scope is a deliberate pick.
    this.selectedScopes.set([]);
    this.expiry.set(API_TOKEN_DEFAULT_EXPIRY_DAYS);
    this.createError.set(null);
    this.dialogOpen.set(true);
  }

  closeCreateDialog() {
    if (this.creating()) return;
    this.dialogOpen.set(false);
  }

  /** Escape in the create dialog — blocked while creating, like "Cancel". */
  onCreateEscape() {
    if (!this.creating()) this.closeCreateDialog();
  }

  /**
   * Escape in the reveal dialog closes only once the token has been copied.
   * The token is shown exactly once and the backdrop deliberately does not
   * close this dialog, so a stray Escape before copying must not discard it
   * either — a deliberate deviation from the AUD-068 fix text in favour of
   * protecting against token loss.
   */
  onRevealEscape() {
    if (this.tokenCopied()) this.acknowledgeReveal();
  }

  toggleScope(scope: ApiTokenScope, on: boolean) {
    const next = new Set(this.selectedScopes());
    if (on) next.add(scope);
    else next.delete(scope);
    this.selectedScopes.set(ordered(next));
  }

  categoryFull(cat: ApiScopeCategory): boolean {
    const sel = this.selectedScopes();
    return cat.scopes.every((s) => sel.includes(s));
  }

  toggleCategory(cat: ApiScopeCategory, on: boolean) {
    const next = new Set(this.selectedScopes());
    for (const s of cat.scopes) {
      if (on) next.add(s);
      else next.delete(s);
    }
    this.selectedScopes.set(ordered(next));
  }

  /** Prefill scopes and lifetime; the name only when the field is still empty. */
  applyTemplate(tpl: ApiTokenTemplate) {
    this.selectedScopes.set(ordered(new Set(tpl.scopes)));
    this.expiry.set(tpl.expiryDays);
    if (!this.newName().trim()) this.newName.set(templateTokenName(tpl));
  }

  setExpiry(value: string | null) {
    if (value === NEVER) {
      this.expiry.set(null);
      return;
    }
    const days = Number(value);
    const known = API_TOKEN_EXPIRY_DAYS.find((d) => d === days);
    if (known !== undefined) this.expiry.set(known);
  }

  expired(t: ApiTokenRow): boolean {
    return isTokenExpired(t.expires_at);
  }

  async onCreateSubmit(e: Event) {
    e.preventDefault();
    if (!this.canSubmit()) return;
    this.creating.set(true);
    this.createError.set(null);
    try {
      const created = await this.svc.create(this.newName().trim(), this.selectedScopes(), this.expiry());
      this.dialogOpen.set(false);
      this.revealedToken.set(created);
      this.copied.set(false);
      this.tokenCopied.set(false);
      await this.refresh();
    } catch (err) {
      const code = (err as { code?: string } | null)?.code ?? '';
      const generic = toErrorKey('api-tokens', 'create', err);
      this.createError.set(CREATE_ERROR_KEYS[code] ?? generic);
      // The token exists although it may not be used: the list has to show it.
      if (code === 'expiry_not_applied_active') await this.refresh();
    } finally {
      this.creating.set(false);
    }
  }

  async revoke(t: ApiTokenRow) {
    const ok = await this.dialog.confirm({
      titleKey: 'admin.tokens.revokeTitle',
      messageKey: 'admin.tokens.revokeConfirm',
      params: { name: t.name },
      confirmKey: 'admin.tokens.revoke',
      tone: 'danger',
    });
    if (!ok) return;
    this.revokingId.set(t.id);
    this.flash.set(null);
    try {
      await this.svc.revoke(t.id);
      this.flash.set({
        kind: 'success',
        text: this.translate.instant('admin.tokens.revokeSuccess'),
      });
      await this.refresh();
    } catch (err) {
      this.flash.set({
        kind: 'error',
        text: `${this.translate.instant('admin.tokens.revokeError')}: ${this.translate.instant(toErrorKey('api-tokens', 'revoke', err, { tokenId: t.id }))}`,
      });
    } finally {
      this.revokingId.set(null);
    }
  }

  async copyToClipboard(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      this.tokenCopied.set(true);
      clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => this.copied.set(false), 2500);
    } catch (err) {
      logWarn('api-tokens', 'clipboard write failed, text selected for manual copy', { err: String(err) });
      // Fallback: select the text so the user can ctrl+c manually
      const sel = window.getSelection();
      const el = document.querySelector('.reveal-token');
      if (sel && el) {
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
  }

  acknowledgeReveal() {
    this.revealedToken.set(null);
    this.copied.set(false);
    this.tokenCopied.set(false);
  }
}

/** Scopes in catalogue order, so the request and the table never depend on click order. */
function ordered(set: ReadonlySet<ApiTokenScope>): ApiTokenScope[] {
  return API_TOKEN_SCOPES.filter((s) => set.has(s));
}
