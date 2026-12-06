import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { RoleService } from '../../auth/role.service';
import { PHONE_QUERY } from '../../core/viewport-mode';
import { FeedbackComposerComponent, ComposerPayload } from '../../admin/feedback/feedback-composer.component';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScDialogDirective } from '../../shared/dialog/sc-dialog.directive';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { FeedbackAreaService } from '../feedback-area.service';
import { captureFeedbackContext } from '../feedback-context';
import { draftScopes, memoScope } from '../feedback-draft.types';
import { UserFeedbackService } from '../user-feedback.service';
import { AuthorFeedbackMessage, rowUserStatus } from '../user-feedback.types';
import { pinTone } from './dock-pins';
import { feedbackErrorKey } from './dock-errors';
import { FeedbackDockService, OpenBubble } from './feedback-dock.service';
import { FeedbackStatusPathComponent } from './feedback-status-path.component';
import { BubblePlacement, DOCK_UI, placeBubble, rectOf } from './pin-placement';

/** Overlays that belong to the bubble's own work (confirm dialog, lightbox, annotate, tooltips). */
const OWN_OVERLAYS = `${DOCK_UI}, .cdk-overlay-container, .sc-dialog, sc-confirm-dialog, sc-tooltip`;

/** The open question on a topic: the newest team message flagged as a question. */
export function openQuestion(messages: readonly AuthorFeedbackMessage[]): AuthorFeedbackMessage | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.from_admin && m.is_question) return m;
    if (!m.from_admin) return null;
  }
  return null;
}

/**
 * The bubble at the spot (A1–A3, A5, A7, A11; R4/R5 for an own topic).
 *
 * Desktop: anchored at the element, below it or flipped above, clamped into the
 * viewport with its height capped, so it is never clipped (pin-placement.ts).
 * Phone: a bottom sheet. It is non-modal: a click beside it folds a draft into
 * its pin instead of losing it (A7) — nothing typed goes away, so the "input
 * dialogs never close on a click beside them" rule's reason does not apply.
 */
@Component({
  selector: 'sc-feedback-bubble',
  standalone: true,
  imports: [
    TranslatePipe,
    FeedbackComposerComponent,
    FeedbackStatusPathComponent,
    ScActionDirective,
    ScDialogDirective,
    ScTooltipDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (bubble(); as b) {
      @if (phone()) { <div class="scrim" animate.enter="fade-in" animate.leave="fade-out" aria-hidden="true"></div> }
      <section #box class="bub" animate.enter="bub-in" animate.leave="bub-out" [class.sheet]="phone()" [class.above]="place()?.side === 'above'"
               role="dialog" aria-modal="false" [attr.aria-label]="titleKey() | translate"
               scDialog [scDialogModal]="false" (scDialogEscape)="dock.collapse()"
               [style.top.px]="phone() ? null : place()?.top" [style.left.px]="phone() ? null : place()?.left"
               [style.max-height.px]="phone() ? null : place()?.maxHeight"
               [style.--tail-x]="(place()?.tailX ?? 40) + 'px'">
        @if (phone()) { <span class="grab" aria-hidden="true"></span> }
        <header class="bh">
          @if (topic(); as t) {
            <span class="bt"><span class="pd" [class]="'pd t-' + tone()" aria-hidden="true"></span>{{ title() }}</span>
          } @else {
            <span class="bt">{{ titleKey() | translate }}</span>
          }
          <button type="button" scAction tier="tertiary" (click)="dock.collapse()"
                  [attr.aria-label]="(b.scope ? 'feedbackDock.bubble.closeDraft' : 'feedbackDock.bubble.close') | translate"
                  [scTooltip]="(b.scope ? 'feedbackDock.bubble.closeDraft' : 'feedbackDock.bubble.close') | translate">
            <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </header>

        @if (b.scope) {
          <!-- A2/A3: the shared composer — text, drafts, limit, dictation, several images, paste, drop,
               admins also files; the page screenshot is seeded as its first attachment and removable there. -->
          <sc-feedback-composer
            [draftScope]="b.scope"
            [frameless]="true"
            [compact]="true"
            [allowFiles]="roles.isAdmin()"
            [focusOnOpen]="true"
            placeholder="feedbackDock.bubble.placeholder"
            sendLabel="feedbackDock.bubble.send"
            [onSubmit]="submitDraft" />
          @if (dock.capturing()) {
            <p class="note" role="status">{{ 'feedbackDock.aim.capturing' | translate }}</p>
          }
          <!-- A5: collapsed context line, expandable. -->
          <button type="button" class="ctx" [attr.aria-expanded]="ctxOpen()" (click)="ctxOpen.set(!ctxOpen())">
            <span>{{ 'feedbackDock.bubble.context' | translate: { spot: b.spot?.label || ('feedbackDock.bubble.wholePage' | translate) } }}</span>
            <span class="chev" [class.open]="ctxOpen()" aria-hidden="true">▸</span>
          </button>
          @if (ctxOpen()) {
            <dl class="ctx-list">
              <dt>{{ 'feedbackDock.ctx.page' | translate }}</dt><dd>{{ context().route }}</dd>
              @if (context().view) { <dt>{{ 'feedbackDock.ctx.view' | translate }}</dt><dd>{{ context().view }}</dd> }
              <dt>{{ 'feedbackDock.ctx.device' | translate }}</dt>
              <dd>{{ context().device.browser }} · {{ context().device.viewport.w }}×{{ context().device.viewport.h }}
                · {{ (context().device.isPhone ? 'feedbackDock.ctx.phone' : 'feedbackDock.ctx.desktop') | translate }}</dd>
              <dt>{{ 'feedbackDock.ctx.version' | translate }}</dt><dd>{{ context().appVersion }}</dd>
              <dt>{{ 'feedbackDock.ctx.spot' | translate }}</dt><dd>{{ b.spot?.label || ('feedbackDock.bubble.wholePage' | translate) }}</dd>
            </dl>
          }
          @if (feedback.error(); as err) {
            <p class="err" role="alert">{{ errorKey(err) | translate }}</p>
          }
        } @else if (topic(); as t) {
          <sc-feedback-status-path [status]="status()" [variant]="phone() ? 'short' : 'full'" />
          @if (status() === 'declined' && t.decision_note) {
            <p class="note"><strong>{{ 'feedbackDock.bubble.declined' | translate }}</strong> {{ t.decision_note }}</p>
          }
          @if (question(); as q) {
            <div class="q">
              <span class="qk">{{ 'feedbackDock.bubble.question' | translate }}</span>
              <p class="qb">{{ q.body }}</p>
            </div>
            @if (q.answer_options?.length) {
              <div class="ans">
                @for (opt of q.answer_options; track opt) {
                  <button type="button" scAction tier="secondary" [busy]="answering() === opt"
                          [disabled]="!!answering()" (click)="answer(t.id, opt)">{{ opt }}</button>
                }
              </div>
            }
            <sc-feedback-composer
              [draftScope]="replyScope(t.id)"
              [frameless]="true"
              [compact]="true"
              placeholder="feedbackDock.bubble.ownAnswer"
              sendLabel="feedbackDock.bubble.answer"
              [onSubmit]="submitAnswer" />
          }
          @if (feedback.error(); as err) {
            <p class="err" role="alert">{{ errorKey(err) | translate }}</p>
          }
          @if (t.can_delete) {
            <div class="foot">
              <button type="button" scAction tier="secondary" tone="danger" (click)="withdraw(t.id)">
                {{ 'feedbackDock.overview.withdraw' | translate }}
              </button>
            </div>
          }
        }
      </section>
    }
  `,
  styles: [`
    .scrim { position: fixed; inset: 0; z-index: 1401; background: rgba(3, 10, 16, 0.55); }
    /* ds-new: speech bubble anchored at a spot (tail toward the anchor), StarUI candidate "spot bubble". */
    .bub { position: fixed; z-index: 1390; width: 392px; max-width: calc(100vw - 16px); box-sizing: border-box;
      display: flex; flex-direction: column; gap: 12px; padding: 12px; overflow: auto;
      background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1));
      border: 1px solid color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); border-radius: 8px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55), var(--sc-glow); font-size: max(0.86rem, var(--sc-fs-floor)); line-height: 1.4; }
    /* Pops out of its anchor: grows from the tail's side (below the element, or above it when flipped). */
    .bub { transform-origin: var(--tail-x, 40px) 0; }
    .bub.above { transform-origin: var(--tail-x, 40px) 100%; }
    .bub-in { animation: bub-in 240ms cubic-bezier(0.22, 1, 0.36, 1); }
    .bub-out { animation: bub-out 140ms ease-in forwards; pointer-events: none; }
    .bub.sheet.bub-in { animation-name: sheet-up; animation-duration: 300ms; }
    .bub.sheet.bub-out { animation-name: sheet-down; animation-duration: 200ms; }
    .fade-in { animation: fade 200ms ease; }
    .fade-out { animation: fade 160ms ease reverse forwards; }
    @keyframes bub-in { from { opacity: 0; transform: translateY(var(--bub-dy, -6px)) scale(0.94); } }
    @keyframes bub-out { to { opacity: 0; transform: scale(0.96); } }
    @keyframes sheet-up { from { transform: translateY(100%); } }
    @keyframes sheet-down { to { transform: translateY(100%); } }
    @keyframes fade { from { opacity: 0; } }
    .bub.above { --bub-dy: 6px; }
    .bub:not(.sheet)::before { content: ''; position: absolute; top: -7px; left: calc(var(--tail-x, 40px) - 6px); width: 12px; height: 12px;
      background: var(--sc-bg-2); border-left: 1px solid color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border));
      border-top: 1px solid color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); transform: rotate(45deg); }
    .bub.above:not(.sheet)::before { top: auto; bottom: -7px; transform: rotate(225deg); background: var(--sc-bg-1); }
    .bub:focus-visible { outline: none; box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55), var(--sc-focus-ring); }
    .bh { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .bt { display: inline-flex; align-items: center; gap: 8px; min-width: 0; font-family: var(--sc-font-display);
      font-size: max(0.82rem, var(--sc-fs-floor)); letter-spacing: 0.08em; text-transform: uppercase; font-weight: 600; color: var(--sc-fg-0); }
    .pd { flex: none; width: 10px; height: 10px; border-radius: 50% 50% 50% 2px; background: var(--sc-accent); }
    .pd.t-warning { background: var(--sc-warning); }
    .pd.t-muted { background: var(--sc-fg-2); }
    .pd.t-hot { background: var(--sc-accent-hot); }
    .ctx { display: flex; justify-content: space-between; align-items: center; gap: 8px; width: 100%; padding: 6px 8px;
      border: 1px dashed var(--sc-border); border-radius: 4px; background: transparent; font: inherit;
      font-size: max(0.78rem, var(--sc-fs-floor)); color: var(--sc-fg-2); text-align: left; cursor: pointer; }
    .ctx:hover { border-color: var(--sc-accent); color: var(--sc-fg-1); }
    .ctx:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    .chev { transition: transform 120ms ease-out; }
    .chev.open { transform: rotate(90deg); }
    .ctx-list { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0; font-size: max(0.78rem, var(--sc-fs-floor)); }
    .ctx-list dt { color: var(--sc-fg-2); }
    .ctx-list dd { margin: 0; min-width: 0; overflow-wrap: anywhere; color: var(--sc-fg-1); }
    .note { margin: 0; font-size: max(0.8rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .err { margin: 0; color: var(--sc-danger); font-size: max(0.8rem, var(--sc-fs-floor)); }
    .q { display: flex; flex-direction: column; gap: 6px; padding: 8px 12px; border-left: 2px solid var(--sc-warning);
      border-radius: 0 4px 4px 0; background: color-mix(in srgb, var(--sc-warning) 7%, transparent); }
    .qk { font-size: max(0.76rem, var(--sc-fs-floor)); letter-spacing: 0.06em; color: var(--sc-warning); }
    .qb { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .ans { display: flex; flex-wrap: wrap; gap: 8px; }
    .foot { display: flex; justify-content: flex-end; }
    /* A11: phones get a bottom sheet over a scrim, height in dvh so the URL bar never cuts it. */
    .bub.sheet { z-index: 1402; left: 0; right: 0; bottom: 0; top: auto; width: 100%; max-width: none; border-radius: 8px 8px 0 0;
      border-width: 1px 0 0; padding: 8px 16px calc(16px + env(safe-area-inset-bottom, 0px));
      max-height: 85vh; max-height: 85dvh; box-shadow: 0 -18px 40px rgba(0, 0, 0, 0.5); }
    .grab { align-self: center; width: 40px; height: 4px; border-radius: 999px; background: var(--sc-bg-3); }
    @media (prefers-reduced-motion: reduce) { .chev { transition: none; } .bub-in, .bub-out, .fade-in, .fade-out { animation: none; } }
  `],
})
export class FeedbackBubbleComponent {
  readonly dock = inject(FeedbackDockService);
  readonly feedback = inject(UserFeedbackService);
  readonly roles = inject(RoleService);
  private readonly areas = inject(FeedbackAreaService);
  private readonly confirm = inject(ScConfirmService);
  private readonly translate = inject(TranslateService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');

  readonly bubble = this.dock.bubble;
  readonly ctxOpen = signal(false);
  readonly answering = signal<string | null>(null);
  readonly place = signal<BubblePlacement | null>(null);
  readonly phone = signal(typeof matchMedia === 'function' ? matchMedia(PHONE_QUERY).matches : false);
  private readonly tick = signal(0);
  private readonly replyScopes = new Map<string, string>();

  readonly topic = computed(() => {
    const id = this.bubble()?.topicId;
    return id ? (this.feedback.topics().find((t) => t.id === id) ?? null) : null;
  });
  readonly status = computed(() => {
    const t = this.topic();
    return t ? rowUserStatus(t) : 'received';
  });
  readonly tone = computed(() => pinTone(this.status()));
  readonly title = computed(() => this.dock.pin(this.bubble()?.pinId ?? '')?.title || this.translate.instant('feedbackDock.pin.untitled'));
  readonly question = computed(() => {
    const t = this.topic();
    if (!t || this.status() !== 'waiting') return null;
    return openQuestion(this.feedback.messagesFor(t.id));
  });
  readonly titleKey = computed(() => {
    const b = this.bubble();
    if (!b) return '';
    if (!b.scope) return 'feedbackDock.bubble.topic';
    return b.fresh ? 'feedbackDock.bubble.new' : 'feedbackDock.bubble.draft';
  });
  /** A5: what goes with the topic, read live so the expanded list is honest. */
  readonly context = computed(() => {
    this.tick();
    const b = this.bubble();
    return captureFeedbackContext(b?.route ?? '/', { view: this.areas.currentView(), spot: b?.spot ?? null });
  });

  readonly submitDraft = async (payload: ComposerPayload): Promise<boolean> => {
    const b = this.bubble();
    return b ? this.dock.submit(b, payload) : false;
  };

  readonly submitAnswer = async (payload: ComposerPayload): Promise<boolean> => {
    const t = this.topic();
    if (!t) return false;
    return this.feedback.answerQuestion(t.id, payload.text, 'text');
  };

  constructor() {
    const mq = typeof matchMedia === 'function' ? matchMedia(PHONE_QUERY) : null;
    const onMq = () => this.phone.set(!!mq?.matches);
    mq?.addEventListener('change', onMq);

    const reflow = () => this.tick.update((n) => n + 1);
    window.addEventListener('resize', reflow, { passive: true });
    window.addEventListener('scroll', reflow, { capture: true, passive: true });

    // A7: a click beside the bubble folds it into its pin. Pointerdown, so the
    // click that follows still reaches what was clicked.
    const onDown = (e: PointerEvent) => {
      if (!this.bubble()) return;
      const target = e.target as Element | null;
      if (!target || this.host.nativeElement.contains(target) || target.closest(OWN_OVERLAYS)) return;
      this.dock.collapse();
    };
    document.addEventListener('pointerdown', onDown, true);

    inject(DestroyRef).onDestroy(() => {
      mq?.removeEventListener('change', onMq);
      window.removeEventListener('resize', reflow);
      window.removeEventListener('scroll', reflow, true);
      document.removeEventListener('pointerdown', onDown, true);
    });

    afterRenderEffect(() => {
      this.tick();
      const b = this.bubble();
      const el = this.box()?.nativeElement;
      if (!b || !el || this.phone()) return;
      this.place.set(this.measure(b, el));
    });
  }

  private measure(b: OpenBubble, el: HTMLElement): BubblePlacement {
    const vp = { w: window.innerWidth, h: window.innerHeight };
    const anchor = b.anchor && b.anchor.isConnected
      ? rectOf(b.anchor)
      : { x: vp.w / 2 - 1, y: 72, w: 2, h: 2 };
    return placeBubble(anchor, { w: el.offsetWidth, h: el.scrollHeight }, vp);
  }

  replyScope(id: string): string {
    return memoScope(this.replyScopes, id, draftScopes.userReply);
  }

  readonly errorKey = feedbackErrorKey;

  async answer(id: string, option: string): Promise<void> {
    this.answering.set(option);
    try {
      await this.feedback.answerQuestion(id, option, 'option');
    } finally {
      this.answering.set(null);
    }
  }

  async withdraw(id: string): Promise<void> {
    const ok = await this.confirm.confirm({
      titleKey: 'feedbackDock.overview.withdraw',
      messageKey: 'userFeedback.withdraw.question',
      confirmKey: 'userFeedback.withdraw.confirm',
      tone: 'danger',
    });
    if (!ok) return;
    if (await this.feedback.withdraw(id)) this.dock.collapse();
  }
}
