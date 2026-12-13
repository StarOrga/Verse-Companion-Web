import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FeedbackAttachmentSignerService } from '../../../feedback/feedback-attachment-signer.service';
import { LocaleService } from '../../../core/locale/locale.service';
import { ScActionDirective } from '../../../shared/action/sc-action.directive';
import { ScTooltipDirective } from '../../../shared/tooltip/sc-tooltip.directive';
import { isPlainLeftClick } from '../../../core/modified-click.util';
import { AttachmentChip, FeedbackAttachmentsComponent } from '../feedback-attachments.component';
import {
  DECLINE_REASONS,
  DeclineReasonId,
  FeedbackRow,
  declineReasonLabelKey,
  declineReasonTextKey,
  displayTitle,
  plainText,
  topicNumber,
} from '../feedback.types';
import { relativeFromNow } from '../routine-heartbeat.service';
import { AdminTurnService } from './admin-turn.service';
import { TurnItem, splitRoute, walkReviews } from './admin-turn.logic';
import { sameRoutePath } from '../../../feedback/am-ort/dock-pins';

/**
 * The admin "Wartet auf dich" rows of the Feedback am Ort dock's "Alle Themen" sheet
 * (selector `sc-feedback-admin-turn`, no inputs; it reads {@link AdminTurnService} itself).
 *
 * Three kinds of row, all admin-only, so the surface carries `--sc-accent-hot` (Freigabe) and no
 * visible "Nur Admin" text:
 *  - Freigabe of a plain-user topic with the routine's assessment (Freigeben / Ablehnen + the
 *    board's canned decline reasons),
 *  - the routine's drafted Rueckfrage with its answer buttons and one click "An Nutzer senden",
 *  - Abnahme with Vorher/Nachher, "Passt" / "Nachbessern" and "Naechste Abnahme" through all
 *    pending reviews ("2 von 5"). Reviews are walked one at a time; the others stay folded.
 *
 * Input `route`: the sheet's "Diese Seite" scope. Set, only the items whose topic hangs on that
 * page are listed (the same rule as the sheet's own groups and its counters); null = everywhere.
 * Outputs: none. The sheet counts the same items through the dock's admin pins.
 */
@Component({
  selector: 'sc-feedback-admin-turn',
  imports: [ScActionDirective, ScTooltipDirective, RouterLink, TranslatePipe, FeedbackAttachmentsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (turn.errorKey(); as key) {
      <p class="sc-turn-error" role="alert">
        {{ key | translate }}
        <button type="button" scAction tier="secondary" (click)="turn.refresh()">{{ 'adminFeedback.amOrt.retry' | translate }}</button>
      </p>
    }
    @if (turn.loaded() && scopedItems().length === 0 && !turn.errorKey()) {
      <p class="sc-turn-empty">{{ 'adminFeedback.amOrt.empty' | translate }}</p>
    }
    @for (item of visibleItems(); track item.kind + item.row.id) {
      <article class="sc-turn-card" [class.is-release]="item.kind === 'release'" [class.is-question]="item.kind === 'question'"
        [attr.aria-label]="ariaOf(item)">
        <header class="sc-turn-head">
          <span class="sc-turn-dot" aria-hidden="true"></span>
          @if (number(item.row); as n) { <span class="sc-turn-no">#{{ n }}</span> }
          <span class="sc-turn-title">{{ title(item.row) }}</span>
          @if (spot(item.row); as s) {
            <a scAction tier="secondary" class="sc-turn-link" [routerLink]="s.path" [queryParams]="s.query">{{ 'adminFeedback.amOrt.toSpot' | translate }}</a>
          }
        </header>
        <div class="sc-turn-meta">
          <span class="sc-turn-baton" [class.is-hot]="item.kind === 'release'" [class.is-q]="item.kind === 'question'">
            {{ batonKey(item) | translate }}
          </span>
          @if (item.kind === 'release') {
            <span class="sc-sr-only">{{ 'adminFeedback.amOrt.adminOnly' | translate }}</span>
          }
          @if (since(item); as s) { <span>{{ s }}</span> }
        </div>

        @switch (item.kind) {
          @case ('release') {
            @if (assessment(item.row); as a) {
              <p class="sc-turn-assess"><b>{{ 'adminFeedback.amOrt.assessment' | translate }}</b> {{ a }}</p>
            } @else {
              <p class="sc-turn-assess is-none">{{ 'adminFeedback.amOrt.noAssessment' | translate }}</p>
            }
            @if (declining() === item.row.id) {
              <div class="sc-turn-decline">
                <div class="sc-turn-reasons" role="group" [attr.aria-label]="'adminFeedback.decline.reasonsLabel' | translate">
                  @for (r of reasons; track r) {
                    <button type="button" class="sc-turn-reason" [attr.aria-pressed]="reason() === r" (click)="pickReason(r)">
                      {{ declineLabel(r) | translate }}
                    </button>
                  }
                </div>
                <textarea class="sc-turn-note" rows="3" [value]="note()" (input)="note.set($any($event.target).value)"
                  (keydown)="onNoteKeydown($event, item.row, 'decline')"
                  [attr.aria-label]="'adminFeedback.decline.placeholder' | translate"
                  [attr.placeholder]="'adminFeedback.decline.placeholder' | translate"></textarea>
                <div class="sc-turn-actions">
                  <button type="button" scAction tier="secondary" (click)="cancelDecline()">{{ 'adminFeedback.decline.cancel' | translate }}</button>
                  <button type="button" scAction tier="secondary" tone="danger" [busy]="busy(item.row.id)" [disabled]="!note().trim()" (click)="confirmDecline(item.row)">
                    {{ 'adminFeedback.decline.confirm' | translate }}
                  </button>
                </div>
              </div>
            } @else {
              <div class="sc-turn-actions">
                <button type="button" scAction tier="secondary" (click)="startDecline(item.row)">{{ 'adminFeedback.amOrt.decline' | translate }}</button>
                <button type="button" scAction tier="secondary" tone="hot" [busy]="busy(item.row.id)" (click)="turn.release(item.row)">
                  {{ 'adminFeedback.amOrt.release' | translate }}
                </button>
              </div>
            }
          }
          @case ('question') {
            <p class="sc-turn-q">{{ item.draft!.body }}</p>
            @if (item.draft!.options.length > 0) {
              <ul class="sc-turn-options" [attr.aria-label]="'adminFeedback.amOrt.options' | translate">
                @for (o of item.draft!.options; track o) { <li>{{ o }}</li> }
              </ul>
            }
            <div class="sc-turn-actions">
              <button type="button" scAction tier="secondary" [disabled]="busy(item.draft!.id)" (click)="turn.dismissDraft(item.draft!)">
                {{ 'adminFeedback.amOrt.dismissQuestion' | translate }}
              </button>
              <button type="button" scAction tier="secondary" [busy]="busy(item.draft!.id)" (click)="turn.publishQuestion(item.draft!)">
                {{ 'adminFeedback.amOrt.sendQuestion' | translate }}
              </button>
            </div>
          }
          @case ('review') {
            <div class="sc-turn-count" aria-live="polite">
              {{ 'adminFeedback.amOrt.reviewOf' | translate: { n: walk().position, total: walk().total } }}
            </div>
            <!-- What the ship changed comes first, readable without the thread (#467): the routine's
                 "Geändert: …" sentence, else the topic summary. Clamped, the full text one click away. -->
            @if (changeText(item); as c) {
              <p class="sc-turn-change" [class.is-open]="expanded() === item.row.id" [id]="'sc-turn-change-' + item.row.id">
                <b>{{ (item.changed ? 'adminFeedback.amOrt.changed' : 'adminFeedback.amOrt.request') | translate }}</b> {{ c }}
              </p>
              @if (c.length > changeClampChars) {
                <button type="button" scAction tier="secondary" class="sc-turn-more"
                  [attr.aria-expanded]="expanded() === item.row.id" [attr.aria-controls]="'sc-turn-change-' + item.row.id"
                  (click)="toggleExpanded(item.row.id)">
                  {{ (expanded() === item.row.id ? 'adminFeedback.amOrt.showLess' : 'adminFeedback.amOrt.showMore') | translate }}
                </button>
              }
            }
            @if (reopening() === item.row.id) {
              <div class="sc-turn-decline">
                <textarea class="sc-turn-note" rows="3" [value]="note()" (input)="note.set($any($event.target).value)"
                  (keydown)="onNoteKeydown($event, item.row, 'reopen')"
                  [attr.aria-label]="'adminFeedback.amOrt.reopenPlaceholder' | translate"
                  [attr.placeholder]="'adminFeedback.amOrt.reopenPlaceholder' | translate"></textarea>
                <div class="sc-turn-actions">
                  <button type="button" scAction tier="secondary" (click)="cancelReopen()">{{ 'adminFeedback.decline.cancel' | translate }}</button>
                  <button type="button" scAction tier="secondary" [busy]="busy(item.row.id)" [disabled]="!note().trim()" (click)="confirmReopen(item.row)">
                    {{ 'adminFeedback.amOrt.reopenSend' | translate }}
                  </button>
                </div>
              </div>
            } @else {
              <div class="sc-turn-actions">
                <button type="button" scAction tier="primary" [busy]="busy(item.row.id)" (click)="accept(item.row)">
                  {{ 'adminFeedback.amOrt.accept' | translate }}
                </button>
                <button type="button" scAction tier="secondary" (click)="startReopen(item.row)">{{ 'adminFeedback.amOrt.reopen' | translate }}</button>
                @if (walk().nextId) {
                  <button type="button" scAction tier="secondary" (click)="nextReview()">{{ 'adminFeedback.amOrt.nextReview' | translate }}</button>
                }
              </div>
            }
            <!-- The images are secondary (#467): small thumbnails under the decision, a click enlarges them. -->
            @if (item.row.review_before_url || item.row.review_after_url) {
              <div class="sc-turn-ba">
                <figure>
                  <figcaption>{{ 'adminFeedback.amOrt.before' | translate }}</figcaption>
                  @if (imageUrl(item.row.review_before_url); as src) {
                    <!-- A real anchor to the full image (Ctrl/middle click: new tab); the plain left click enlarges it in place (#464). -->
                    <a class="sc-turn-zoom" [href]="src" target="_blank" rel="noopener noreferrer" (click)="zoom($event, 'before')"
                       [attr.aria-label]="'adminFeedback.amOrt.enlargeBefore' | translate"
                       [scTooltip]="'adminFeedback.amOrt.enlargeBefore' | translate" scTooltipTier="label">
                      <img [src]="src" [alt]="'adminFeedback.amOrt.beforeAlt' | translate" loading="lazy" />
                    </a>
                  } @else {
                    <span class="sc-turn-noimg">{{ noImageKey(item.row.review_before_url) | translate }}</span>
                  }
                </figure>
                <figure class="is-now">
                  <figcaption>{{ 'adminFeedback.amOrt.after' | translate }}</figcaption>
                  @if (imageUrl(item.row.review_after_url); as src) {
                    <a class="sc-turn-zoom" [href]="src" target="_blank" rel="noopener noreferrer" (click)="zoom($event, 'after')"
                       [attr.aria-label]="'adminFeedback.amOrt.enlargeAfter' | translate"
                       [scTooltip]="'adminFeedback.amOrt.enlargeAfter' | translate" scTooltipTier="label">
                      <img [src]="src" [alt]="'adminFeedback.amOrt.afterAlt' | translate" loading="lazy" />
                    </a>
                  } @else {
                    <span class="sc-turn-noimg">{{ noImageKey(item.row.review_after_url) | translate }}</span>
                  }
                </figure>
              </div>
              <!-- The enlarged view is the feedback panel's own image lightbox (scrim click, Escape, ‹ › between the two). -->
              <sc-feedback-attachments #zoomView [images]="zoomImages()" [rowHidden]="true" />
            } @else {
              <!-- No capture at all (a topic filed without a spot, or a behaviour change a still cannot show): one muted line. -->
              <p class="sc-turn-assess is-none is-small">{{ (item.row.route ? 'adminFeedback.amOrt.noImages' : 'adminFeedback.amOrt.noImagesNoSpot') | translate }}</p>
            }
          }
        }
      </article>
    }
  `,
  styles: [
    `
      :host { display: flex; flex-direction: column; gap: 8px; }
      /* ds-new: "turn card" - one waiting item (release / question / review) with state-coloured border, StarUI candidate "task card". */
      .sc-turn-card { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-surface-1, transparent); }
      .sc-turn-card.is-release { border-color: color-mix(in srgb, var(--sc-accent-hot) 45%, var(--sc-border)); }
      .sc-turn-card.is-question { border-color: color-mix(in srgb, var(--sc-warning) 45%, var(--sc-border)); }
      .sc-turn-head { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
      .sc-turn-dot { flex: none; align-self: center; width: 8px; height: 8px; border-radius: 999px; background: var(--sc-accent); }
      .is-release .sc-turn-dot { background: var(--sc-accent-hot); }
      .is-question .sc-turn-dot { background: var(--sc-warning); }
      .sc-turn-no { color: var(--sc-fg-2, inherit); font-variant-numeric: tabular-nums; }
      /* The title wraps in full (#467): a cut title left the admin guessing what the topic was. */
      .sc-turn-title { flex: 1; min-width: 0; overflow-wrap: anywhere; font-weight: 600; }
      .sc-turn-link { flex: none; align-self: flex-start; }
      .sc-turn-meta { display: flex; flex-wrap: wrap; gap: 8px; font-size: 13px; color: var(--sc-fg-2, inherit); }
      .sc-turn-baton { color: var(--sc-accent); }
      .sc-turn-baton.is-hot { color: var(--sc-accent-hot); }
      .sc-turn-baton.is-q { color: var(--sc-warning); }
      .sc-turn-assess, .sc-turn-q { margin: 0; font-size: 14px; }
      .sc-turn-assess.is-none { color: var(--sc-fg-2, inherit); }
      .sc-turn-options { display: flex; flex-wrap: wrap; gap: 4px; margin: 0; padding: 0; list-style: none; }
      /* ds-ok: answer-option pills are read-only echoes of the author buttons, not controls. */
      .sc-turn-options li { padding: 4px 12px; border: 1px solid var(--sc-border); border-radius: 999px; font-size: 13px; }
      .sc-turn-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
      .sc-turn-count { font-size: 13px; color: var(--sc-fg-2, inherit); font-variant-numeric: tabular-nums; }
      /* ds-new: before/after review grid, StarUI candidate "compare pair". Thumbnails since #467: the
         change text and the decision come first, a click opens the image large. */
      .sc-turn-ba { display: flex; flex-wrap: wrap; gap: 8px; }
      .sc-turn-ba figure { margin: 0; display: flex; flex-direction: column; gap: 4px; width: 128px; min-width: 0; }
      .sc-turn-ba figcaption { font-size: 13px; color: var(--sc-fg-2, inherit); }
      .sc-turn-ba .is-now figcaption { color: var(--sc-accent); }
      .sc-turn-ba img { display: block; width: 100%; aspect-ratio: 16 / 10; object-fit: cover; object-position: top; border: 1px solid var(--sc-border); border-radius: 4px; }
      .sc-turn-zoom { display: block; border-radius: 4px; cursor: zoom-in; }
      .sc-turn-zoom:hover img { border-color: var(--sc-accent); }
      .sc-turn-zoom:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
      .sc-turn-change { margin: 0; font-size: 14px; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; line-clamp: 4; overflow: hidden; overflow-wrap: anywhere; }
      .sc-turn-change.is-open { display: block; -webkit-line-clamp: unset; line-clamp: none; }
      .sc-turn-more { align-self: flex-start; }
      .sc-turn-assess.is-small { font-size: 13px; }
      .sc-turn-noimg { display: grid; place-items: center; aspect-ratio: 16 / 10; padding: 8px; border: 1px dashed var(--sc-border); border-radius: 4px; font-size: 13px; text-align: center; color: var(--sc-fg-2, inherit); }
      .sc-turn-decline { display: flex; flex-direction: column; gap: 8px; }
      .sc-turn-reasons { display: flex; flex-wrap: wrap; gap: 4px; }
      .sc-turn-reason { padding: 4px 12px; border: 1px solid var(--sc-border); border-radius: 999px; background: transparent; color: inherit; font: inherit; font-size: 13px; cursor: pointer; }
      .sc-turn-reason[aria-pressed='true'] { border-color: var(--sc-accent-hot); color: var(--sc-accent-hot); }
      .sc-turn-note { width: 100%; box-sizing: border-box; padding: 8px; border: 1px solid var(--sc-border); border-radius: 4px; background: transparent; color: inherit; font: inherit; font-size: 14px; resize: vertical; }
      .sc-turn-error, .sc-turn-empty { margin: 0; font-size: 14px; }
      .sc-turn-error { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--sc-danger); }
    `,
  ],
})
export class FeedbackAdminTurnComponent {
  protected readonly turn = inject(AdminTurnService);
  private readonly signer = inject(FeedbackAttachmentSignerService);
  private readonly locale = inject(LocaleService);
  private readonly translate = inject(TranslateService);

  protected readonly reasons = DECLINE_REASONS;
  protected readonly declining = signal<string | null>(null);
  protected readonly reopening = signal<string | null>(null);
  protected readonly note = signal('');
  protected readonly reason = signal<DeclineReasonId | null>(null);
  /** The review whose change text is unfolded past its clamp. */
  protected readonly expanded = signal<string | null>(null);
  /** Above this many characters the change text may pass its four-line clamp: offer "Ganz lesen". */
  protected readonly changeClampChars = 160;

  private readonly currentReview = signal<string | null>(null);
  private lastReviewIndex = 0;

  /** The sheet's "Diese Seite" route; null = every page. */
  readonly route = input<string | null>(null);

  /** The items in the sheet's scope: what this list shows and what the sheet counts. */
  protected readonly scopedItems = computed<TurnItem[]>(() => {
    const route = this.route();
    const all = this.turn.items();
    return route ? all.filter((i) => sameRoutePath(i.row.route, route)) : all;
  });

  protected readonly walk = computed(() => {
    const ids = this.scopedItems().filter((i) => i.kind === 'review').map((i) => i.row.id);
    const w = walkReviews(ids, this.currentReview(), this.lastReviewIndex);
    this.lastReviewIndex = Math.max(0, w.index);
    return w;
  });

  /** Release and question rows in full; of the reviews only the one the walk stands on. */
  protected readonly visibleItems = computed<TurnItem[]>(() => {
    const cur = this.walk().currentId;
    return this.scopedItems().filter((i) => i.kind !== 'review' || i.row.id === cur);
  });

  constructor() {
    this.turn.hold(inject(DestroyRef));
  }

  protected busy(id: string): boolean {
    return this.turn.busyId() === id;
  }

  protected number(row: FeedbackRow): number | null {
    return topicNumber(row);
  }

  protected title(row: FeedbackRow): string {
    return displayTitle(row);
  }

  protected spot(row: FeedbackRow) {
    return splitRoute(row.route);
  }

  protected assessment(row: FeedbackRow): string {
    return plainText(row.summary ?? '');
  }

  /** What the Abnahme card says changed: the routine's "Geändert: …" sentence, else the summary (#467). */
  protected changeText(item: TurnItem): string {
    return item.changed ?? plainText(item.row.summary ?? '');
  }

  protected toggleExpanded(id: string): void {
    this.expanded.update((cur) => (cur === id ? null : id));
  }

  protected batonKey(item: TurnItem): string {
    return `adminFeedback.amOrt.baton.${item.kind}`;
  }

  protected ariaOf(item: TurnItem): string {
    return `${this.translate.instant(this.batonKey(item))}: ${this.title(item.row)}`;
  }

  protected since(item: TurnItem): string | null {
    const iso = item.kind === 'review' ? (item.row.shipped_at ?? item.row.updated_at) : item.row.created_at;
    return relativeFromNow(iso, Date.now(), this.locale.intlLocale());
  }

  protected declineLabel(id: DeclineReasonId): string {
    return declineReasonLabelKey(id);
  }

  protected imageUrl(ref: string | null | undefined): string | null {
    return ref ? this.signer.urlFor(ref) : null;
  }

  private readonly zoomView = viewChild<FeedbackAttachmentsComponent>('zoomView');

  /** The review on screen's images, in order, for the enlarged view: Vorher, then Nachher (#464). */
  protected readonly zoomImages = computed<AttachmentChip[]>(() => {
    const cur = this.walk().currentId;
    const row = this.scopedItems().find((i) => i.kind === 'review' && i.row.id === cur)?.row;
    if (!row) return [];
    const out: AttachmentChip[] = [];
    if (row.review_before_url) out.push({ src: row.review_before_url, alt: this.translate.instant('adminFeedback.amOrt.before') });
    if (row.review_after_url) out.push({ src: row.review_after_url, alt: this.translate.instant('adminFeedback.amOrt.after') });
    return out;
  });

  /** Plain left click on a review image: enlarge it in place; a modified click opens the anchor as usual. */
  protected zoom(ev: MouseEvent, which: 'before' | 'after'): void {
    if (!isPlainLeftClick(ev)) return;
    const view = this.zoomView();
    if (!view) return;
    ev.preventDefault();
    view.open(which === 'after' ? Math.max(0, this.zoomImages().length - 1) : 0);
  }

  protected noImageKey(ref: string | null | undefined): string {
    if (!ref) return 'adminFeedback.amOrt.noImage';
    return this.signer.failed(ref) ? 'adminFeedback.amOrt.imageFailed' : 'adminFeedback.amOrt.imageLoading';
  }

  /**
   * Ctrl/Cmd+Enter sends a note, as in every composer of the board and the dock
   * (feedback #458: the "Nachbessern" note under the Abnahme images was a plain
   * textarea and ignored it). Plain Enter keeps breaking the line here: these
   * notes are short instructions, not chat, and the send is a state change.
   */
  protected onNoteKeydown(e: KeyboardEvent, row: FeedbackRow, kind: 'decline' | 'reopen'): void {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing) return;
    e.preventDefault();
    if (!this.note().trim() || this.busy(row.id)) return;
    void (kind === 'decline' ? this.confirmDecline(row) : this.confirmReopen(row));
  }

  // ---- Freigabe: decline form ---------------------------------------------------------------

  protected startDecline(row: FeedbackRow): void {
    this.note.set('');
    this.reason.set(null);
    this.declining.set(row.id);
  }

  protected pickReason(id: DeclineReasonId): void {
    this.reason.set(id);
    this.note.set(this.translate.instant(declineReasonTextKey(id)));
  }

  protected cancelDecline(): void {
    this.declining.set(null);
  }

  protected async confirmDecline(row: FeedbackRow): Promise<void> {
    if (await this.turn.decline(row, this.note())) this.declining.set(null);
  }

  // ---- Abnahme --------------------------------------------------------------------------------

  protected nextReview(): void {
    const id = this.walk().nextId;
    if (id) this.currentReview.set(id);
  }

  protected async accept(row: FeedbackRow): Promise<void> {
    await this.turn.acceptReview(row);
    this.currentReview.set(null);
  }

  protected startReopen(row: FeedbackRow): void {
    this.note.set('');
    this.reopening.set(row.id);
  }

  protected cancelReopen(): void {
    this.reopening.set(null);
  }

  protected async confirmReopen(row: FeedbackRow): Promise<void> {
    if (await this.turn.reopenReview(row, this.note())) {
      this.reopening.set(null);
      this.currentReview.set(null);
    }
  }
}
