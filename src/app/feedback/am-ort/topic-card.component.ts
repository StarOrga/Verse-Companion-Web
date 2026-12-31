import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, linkedSignal, signal, untracked, viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AdminTurnService } from '../../admin/feedback/am-ort/admin-turn.service';
import { ComposerPayload, FeedbackComposerComponent } from '../../admin/feedback/feedback-composer.component';
import { renderFeedbackBody } from '../../admin/feedback/markdown.util';
import { DECLINE_REASONS, DeclineReasonId, declineReasonLabelKey, declineReasonTextKey } from '../../admin/feedback/feedback.types';
import { AuthService } from '../../auth/auth.service';
import { isPlainLeftClick } from '../../core/modified-click.util';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { draftScopes, memoScope } from '../feedback-draft.types';
import { UserFeedbackService } from '../user-feedback.service';
import { AuthorFeedbackMessage, rowUserStatus } from '../user-feedback.types';
import { pinTone } from './dock-pins';
import { feedbackErrorKey } from './dock-errors';
import { CardNote, FeedbackDockService } from './feedback-dock.service';
import { FeedbackStatusPathComponent } from './feedback-status-path.component';
import { PanelIconComponent } from './panel-icons.component';
import { PanelTopic, isOwnCut, placeOf } from './panel-topics';
import { TopicPictureComponent } from './topic-picture.component';
import { TopicPageComponent, TopicSincePipe, topicAuthor, topicKindKey } from './topic-text';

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
 * One topic as a card of the feedback panel: the picture of its spot (a Vorher / Jetzt live wipe on
 * a review), what it is about, the way to its page, and the step that waits on the reader.
 *
 * The steps: an admin signs a review off or sends it back, releases or declines a topic, sends or
 * drops the routine's question to the author, answers the routine's own; an author answers a question or withdraws a topic. A topic that
 * waits on nobody here is read-only. Writing a reason or an answer takes the space of the cards
 * below (`is-writing`), the card itself keeps its place.
 */
@Component({
  selector: 'sc-topic-card',
  imports: [
    NgTemplateOutlet, RouterLink, TranslatePipe, ScActionDirective, ScTooltipDirective, FeedbackComposerComponent, FeedbackStatusPathComponent,
    PanelIconComponent, TopicPictureComponent, TopicPageComponent, TopicSincePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'article',
    '[attr.aria-label]': 'label()',
    '[class.is-large]': 'dock.large()',
    '[class.is-spot]': 'atSpot()',
    '[class.is-backdrop]': 'backdrop()',
    '[class.is-ask]': "topic().state === 'waiting'",
    '[class.is-writing]': '!!form() || !!question()',
  },
  template: `
    @let t = topic();
    <div class="pic" #pic [class.is-off]="atSpot() && !t.before">
      <!-- At its pin the page itself is the picture; only a comparison says more. -->
      @if (!atSpot() || t.before) {
      <sc-topic-picture [image]="t.image" [before]="t.before" [spot]="t.spot" [tone]="tone()" [zoom]="dock.large() ? 1.6 : 2.2"
                        [room]="backdrop() ? picHeight() : null" [whole]="ownCut()"
                        [mark]="t.state === 'waiting' ? 'ring' : 'drop'" [corrected]="!!t.row?.target" [caption]="t.state === 'review'" />
      }
      @if (!atSpot() && (t.image || dock.large())) {
        <button type="button" class="grow" (click)="dock.toggleLarge()"
                [attr.aria-label]="(dock.large() ? 'feedbackDock.panel.shrink' : 'feedbackDock.panel.grow') | translate"
                [scTooltip]="(dock.large() ? 'feedbackDock.panel.shrink' : 'feedbackDock.panel.grow') | translate" scTooltipTier="label">
          <sc-panel-icon [name]="dock.large() ? 'shrink' : 'grow'" />
        </button>
      }
    </div>
    <div class="body">
      <div class="meta">
        <!-- #516: the way back sits in the meta line, it no longer takes a row of its own below the text. -->
        @if (t.station !== 'turn' && !atSpot()) {
          @let back = 'feedbackDock.panel.toList' | translate;
          <button type="button" scAction tier="tertiary" class="back" (click)="dock.detailId.set(null)"
                  [attr.aria-label]="back" [scTooltip]="back" scTooltipTier="label"><sc-panel-icon name="prev" /></button>
        }
        <b [class]="'t-' + tone()">{{ kindKey() | translate }}</b>
        @if (t.number) { <span>#{{ t.number }}</span> }
        <span class="when">{{ t.at | topicSince }}</span>
        @if (author(); as a) {
          <span class="by">
            @if (a.line) { {{ a.line | translate }} } @else { {{ 'feedbackDock.panel.by' | translate: { name: a.name || (a.nameKey! | translate) } }} }
            @if (filedApart()) { · {{ 'feedbackDock.panel.filed' | translate: { when: (t.row!.created_at | topicSince) } }} }
          </span>
        }
      </div>
      <div class="txt">
        @if (t.item?.draft; as draft) {
          <blockquote>{{ t.text || t.title }}</blockquote>
          <h4 class="ask"><ng-container [ngTemplateOutlet]="head" [ngTemplateOutletContext]="{ $implicit: draft.body }" /></h4>
          <ng-container [ngTemplateOutlet]="way" />
          @if (draft.options.length) {
            <ul class="opts" [attr.aria-label]="'adminFeedback.amOrt.options' | translate">
              @for (o of draft.options; track o) { <li>{{ o }}</li> }
            </ul>
          }
        } @else if (question(); as q) {
          <blockquote>{{ t.text || t.title }}</blockquote>
          <h4 class="ask"><ng-container [ngTemplateOutlet]="head" [ngTemplateOutletContext]="{ $implicit: q.body }" /></h4>
          <ng-container [ngTemplateOutlet]="way" />
        } @else if (ask()) {
          <h4><ng-container [ngTemplateOutlet]="head" [ngTemplateOutletContext]="{ $implicit: t.title || ('feedbackDock.pin.untitled' | translate) }" /></h4>
          <ng-container [ngTemplateOutlet]="way" />
          @if (askHtml(); as html) { <div class="md" [innerHTML]="html"></div> }
        } @else {
          <h4><ng-container [ngTemplateOutlet]="head" [ngTemplateOutletContext]="{ $implicit: t.title || ('feedbackDock.pin.untitled' | translate) }" /></h4>
          <ng-container [ngTemplateOutlet]="way" />
          @if (noteHtml(); as html) { <div class="md" [innerHTML]="html"></div> } @else if (t.text) { <p [class.is-quote]="t.quote">{{ t.text }}</p> }
          @if (t.state === 'approval' && !t.row?.summary) { <p class="mute">{{ 'adminFeedback.amOrt.noAssessment' | translate }}</p> }
          @if (t.own; as own) { <sc-feedback-status-path [status]="ownStatus()" variant="short" /> }
        }
      </div>
      @if (error(); as key) { <p class="err" role="alert">{{ key | translate }}</p> }

      @if (question(); as q) {
        @if (q.answer_options?.length) {
          <div class="acts">
            @for (o of q.answer_options; track o) {
              <button type="button" scAction tier="secondary" [busy]="answering() === o" [disabled]="!!answering()" (click)="answer(o)">{{ o }}</button>
            }
          </div>
        }
        <sc-feedback-composer [draftScope]="replyScope()" [frameless]="true" [compact]="true" [onSubmit]="submitAnswer"
                              placeholder="feedbackDock.bubble.ownAnswer" sendLabel="feedbackDock.bubble.answer" />
      } @else if (form() === 'answer') {
        <div class="form">
          <sc-feedback-composer (keydown.escape)="closeForm($event)" [draftScope]="reopenScope()" [frameless]="true" [compact]="true" [focusOnOpen]="true"
                                [allowFiles]="true" [busy]="busy()" [onSubmit]="submitRoutineAnswer"
                                placeholder="feedbackDock.bubble.ownAnswer" sendLabel="feedbackDock.bubble.answer" />
          <div class="acts">
            <button type="button" scAction tier="secondary" (click)="form.set(null)">{{ 'adminFeedback.decline.cancel' | translate }}</button>
          </div>
        </div>
      } @else if (form() === 'reopen') {
        <!-- #498: "Nachbessern" writes in the shared composer, like a new topic: dictation, images and
             files, and the topic's "Komplex" flag starting from what it carries now. "Wieder öffnen" on a
             finished Live topic (#525) uses the same form. -->
        <div class="form">
          <sc-feedback-composer (keydown.escape)="closeForm($event)" [draftScope]="reopenScope()" [frameless]="true" [compact]="true" [focusOnOpen]="true"
                                [allowFiles]="true" [complexToggle]="true" [complexStart]="!!t.row?.complex" [busy]="busy()"
                                [onSubmit]="submitReopen" placeholder="adminFeedback.amOrt.reopenPlaceholder"
                                sendLabel="adminFeedback.amOrt.reopenSend" />
          <div class="acts">
            <button type="button" scAction tier="secondary" (click)="form.set(null)">{{ 'adminFeedback.decline.cancel' | translate }}</button>
          </div>
        </div>
      } @else if (form() === 'comment') {
        <!-- #515: a received topic takes a comment into its thread before the routine starts on it. -->
        <div class="form">
          <sc-feedback-composer (keydown.escape)="closeForm($event)" [draftScope]="reopenScope()" [frameless]="true" [compact]="true" [focusOnOpen]="true"
                                [allowFiles]="true" [busy]="busy()" [onSubmit]="submitComment"
                                placeholder="feedbackDock.panel.commentPlaceholder" sendLabel="feedbackDock.panel.commentSend" />
          <div class="acts">
            <button type="button" scAction tier="secondary" (click)="form.set(null)">{{ 'adminFeedback.decline.cancel' | translate }}</button>
          </div>
        </div>
      } @else if (form(); as f) {
        <div class="form">
          @if (f === 'decline') {
            <div class="reasons" role="group" [attr.aria-label]="'adminFeedback.decline.reasonsLabel' | translate">
              @for (r of reasons; track r) {
                <button type="button" [attr.aria-pressed]="reason() === r" (click)="pickReason(r)">{{ reasonKey(r) | translate }}</button>
              }
            </div>
          }
          @let hint = 'adminFeedback.decline.placeholder' | translate;
          <textarea rows="3" #note [value]="text()" (input)="text.set(note.value)" (keydown)="onNoteKey($event)"
                    [attr.aria-label]="hint" [attr.placeholder]="hint"></textarea>
          <div class="acts">
            <button type="button" scAction tier="primary" class="go" tone="danger" [busy]="busy()"
                    [disabled]="!text().trim()" (click)="sendNote()">
              {{ 'adminFeedback.decline.confirm' | translate }}
            </button>
            <button type="button" scAction tier="secondary" (click)="form.set(null)">{{ 'adminFeedback.decline.cancel' | translate }}</button>
          </div>
        </div>
      } @else {
        <div class="acts">
          @switch (t.item?.kind) {
            @case ('review') {
              <button type="button" scAction tier="primary" class="go" [busy]="busy()" (click)="board.acceptReview(t.row!)">
                <sc-panel-icon name="check" />{{ 'feedbackDock.panel.accept' | translate }}
              </button>
              <button type="button" scAction tier="secondary" (click)="open('reopen')">{{ 'feedbackDock.panel.reopen' | translate }}</button>
            }
            @case ('release') {
              <button type="button" scAction tier="primary" class="go" [busy]="busy()" (click)="board.release(t.row!)">
                <sc-panel-icon name="check" />{{ 'adminFeedback.amOrt.release' | translate }}
              </button>
              <button type="button" scAction tier="secondary" (click)="open('decline')">{{ 'adminFeedback.amOrt.decline' | translate }}</button>
            }
            @case ('question') {
              <button type="button" scAction tier="primary" class="go" [busy]="busy()" (click)="board.publishQuestion(t.item!.draft!)">
                <sc-panel-icon name="check" />{{ 'feedbackDock.bubble.send' | translate }}
              </button>
              <button type="button" scAction tier="secondary" [disabled]="busy()" (click)="board.dismissDraft(t.item!.draft!)">
                {{ 'adminFeedback.amOrt.dismissQuestion' | translate }}
              </button>
            }
            @case ('answer') {
              <!-- The routine's message runs long, so the text box opens on demand and leaves it the room. -->
              @for (o of ask()?.options; track o) {
                <button type="button" scAction tier="secondary" [busy]="answering() === o" [disabled]="!!answering() || busy()" (click)="answerRoutine(o)">{{ o }}</button>
              }
              <button type="button" scAction tier="secondary" [disabled]="busy()" (click)="open('answer')">{{ 'feedbackDock.bubble.answer' | translate }}</button>
            }
            @default {
              @if (canComment()) {
                <button type="button" scAction tier="secondary" (click)="open('comment')">{{ 'feedbackDock.panel.comment' | translate }}</button>
              }
              @if (canReopen()) {
                <button type="button" scAction tier="secondary" (click)="open('reopen')">{{ 'feedbackDock.panel.reopenTopic' | translate }}</button>
              }
              @if (t.own?.can_delete) {
                <button type="button" scAction tier="secondary" tone="danger" (click)="withdraw()">{{ 'feedbackDock.panel.withdraw' | translate }}</button>
              }
            }
          }
          @if (t.station === 'turn' && !atSpot() && dock.behind().length) {
            <button type="button" class="quiet" (click)="dock.nextCard()">{{ 'feedbackDock.panel.later' | translate }}<sc-panel-icon name="next" /></button>
          }
        </div>
      }
    </div>

    <!-- #549: the heading itself leads to the place too, wherever there is one. -->
    <ng-template #head let-text>
      @if (!atSpot() && link(); as l) {
        <a class="lead" [routerLink]="l.path" [queryParams]="l.query" (click)="visit($event)" [scTooltip]="linkHint() | translate">{{ text }}</a>
      } @else {
        <ng-container>{{ text }}</ng-container>
      }
    </ng-template>

    <!-- #549: the way to the place the topic is about, right under its title. In the bubble at its pin (#554) the reader is there. -->
    <ng-template #way>
      @if (atSpot()) {
        <span class="lost" role="status">@if (dock.lostSpot() === topic().id) { {{ 'feedbackDock.pin.gone' | translate }} }</span>
      } @else if (link(); as l) {
        <div class="way">
          <a class="page" [routerLink]="l.path" [queryParams]="l.query" (click)="visit($event)"
             [scTooltip]="linkHint() | translate">
            <b>{{ 'feedbackDock.panel.goTo' | translate }}</b><sc-topic-page [route]="place()" [panel]="!!topic().panel" /><sc-panel-icon name="go" />
          </a>
          <span class="lost" role="status">@if (dock.lostSpot() === topic().id) { {{ 'feedbackDock.pin.gone' | translate }} }</span>
        </div>
      }
    </ng-template>
  `,
  styles: [`
    /* ds-new: topic card — picture of the spot on top, text and the one step below; StarUI candidate "task card". */
    :host { box-sizing: border-box; display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--sc-dock-line); border-radius: 8px;
      background: var(--sc-bg-0); color: var(--sc-fg-0); box-shadow: 0 10px 18px -4px rgba(0, 0, 0, 0.6); font-size: max(14px, var(--sc-fs-floor)); line-height: 1.5; }
    .pic { position: relative; flex: 1 1 0; min-height: 96px; }
    :host(.is-ask) .pic, :host(.is-writing) .pic { min-height: 64px; }
    .pic sc-topic-picture { position: absolute; inset: 0; }
    .grow { position: absolute; top: 8px; right: 8px; display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 4px;
      background: color-mix(in srgb, var(--sc-bg-0) 88%, transparent); color: var(--sc-fg-0); cursor: pointer; transition: background 0.16s ease, color 0.16s ease; }
    .grow:hover { background: var(--sc-accent); color: var(--sc-bg-0); }
    .body { flex: 0 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 8px; padding: 12px 16px 16px; }
    .meta { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; min-width: 0; font-size: max(13px, var(--sc-fs-floor)); color: var(--sc-fg-2); white-space: nowrap; }
    /* ds-ok: the tertiary back control overhangs the 20px meta line, so the line keeps its height. */
    .back { flex: none; margin: -6px 0 -6px -8px; --icon: 18px; }
    .meta b { font-weight: 600; }
    .when { overflow: hidden; text-overflow: ellipsis; }
    .t-accent { color: var(--sc-accent); } .t-hot { color: var(--sc-accent-hot); } .t-warning { color: var(--sc-warning); } .t-muted { color: var(--sc-fg-1); }
    .way { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 0 12px; min-width: 0; font-size: max(14px, var(--sc-fs-floor)); }
    .page { display: inline-flex; align-items: center; gap: 4px; min-width: 0; border-radius: 4px; color: var(--sc-accent); text-decoration: none; white-space: nowrap; --icon: 16px; }
    .page b { font-weight: 600; text-decoration: underline; text-underline-offset: 4px; }
    .lost { flex: none; font-size: max(13px, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .lost:empty { display: none; }
    .page sc-topic-page { overflow: hidden; text-overflow: ellipsis; }
    .page:hover :is(b, sc-topic-page) { text-decoration: underline; text-underline-offset: 4px; }
    .txt { flex: 0 1 auto; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 8px; scrollbar-width: thin; }
    h4, p, blockquote { flex: none; margin: 0; overflow-wrap: anywhere; }
    h4 { font: 600 18px / 1.35 var(--sc-font-body); letter-spacing: 0; text-transform: none; color: var(--sc-fg-0); text-wrap: balance; }
    h4.ask { color: var(--sc-warning); }
    .lead { border-radius: 4px; color: inherit; text-decoration: underline 1px color-mix(in srgb, var(--sc-accent) 60%, transparent); text-underline-offset: 4px; }
    .lead:hover { color: var(--sc-accent); text-decoration-color: currentColor; }
    p { color: var(--sc-fg-1); text-wrap: pretty; }
    blockquote { padding: 0; border: 0; font-size: 15px; color: var(--sc-fg-1); }
    blockquote::before, .is-quote::before { content: '„'; } blockquote::after, .is-quote::after { content: '“'; }
    .mute { color: var(--sc-fg-2); }
    /* A message of the routine or the team is rendered markdown, so its elements carry no scope attribute. */
    .md { flex: none; color: var(--sc-fg-1); overflow-wrap: anywhere; }
    .md ::ng-deep :is(p, ul, ol) { margin: 0 0 8px; }
    .md ::ng-deep :is(ul, ol) { padding-left: 20px; }
    .md ::ng-deep a { color: var(--sc-accent); }
    .err { color: var(--sc-danger); }
    .opts { flex: none; display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
    /* ds-ok: read-only echoes of the author's answer buttons, not controls. */
    .opts li { padding: 4px 12px; border: 1px solid var(--sc-dock-line); border-radius: 999px; }
    .acts { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 4px; }
    .acts:empty { display: none; }
    /* ds-ok: the primary sits level with the 36px pill beside it, 40px read as too large on this small card (concept round 3). */
    .go.sc-action--primary { min-height: 36px; padding: 4px 12px; gap: 8px; --icon: 16px; --icon-stroke: 2.2; }
    /* ds-ok: "Später" steps through the cards like a stepper, it is no action on the topic. */
    .quiet { display: inline-flex; align-items: center; gap: 4px; min-height: 36px; margin-left: auto; padding: 0 4px 0 8px; border: 0; border-radius: 4px; background: none;
      color: var(--sc-fg-1); font: inherit; cursor: pointer; --icon: 16px; }
    .quiet:hover { color: var(--sc-accent); }
    .form { flex: none; display: flex; flex-direction: column; gap: 8px; }
    .reasons { display: flex; flex-wrap: wrap; gap: 4px; }
    .reasons button { padding: 4px 12px; border: 1px solid var(--sc-dock-line); border-radius: 999px; background: none; color: var(--sc-fg-1); font: inherit; font-size: max(13px, var(--sc-fs-floor)); cursor: pointer; }
    .reasons button:hover { border-color: var(--sc-accent); }
    .reasons button[aria-pressed='true'] { border-color: var(--sc-accent-hot); color: var(--sc-accent-hot); }
    textarea { box-sizing: border-box; width: 100%; min-height: 72px; padding: 8px; border: 1px solid var(--sc-dock-line); border-radius: 4px; background: transparent; color: inherit;
      font: inherit; font-size: max(14px, var(--sc-fs-input, 0px)); resize: none; }
    textarea:focus { outline: none; border-color: var(--sc-accent); }
    :is(.grow, .page, .lead, .quiet, .reasons button, textarea):focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    /* ds-new: picture card (#516) — the topic's picture fills the whole card, a scrim of the canvas colour under the text
       darkens it so the text stays readable (92% canvas keeps --sc-fg-2 above 4.5:1 even over a white shot). StarUI candidate "picture card". */
    :host(.is-backdrop) { position: relative; --card-scrim: color-mix(in srgb, var(--sc-bg-0) 92%, transparent); }
    :host(.is-backdrop) .pic { position: static; }
    :host(.is-backdrop) .pic sc-topic-picture { z-index: 0; }
    :host(.is-backdrop) .grow { z-index: 2; }
    :host(.is-backdrop) .body { position: relative; z-index: 1; background: var(--card-scrim); }
    :host(.is-backdrop) .body::before { content: ''; position: absolute; left: 0; right: 0; bottom: 100%; height: 48px; pointer-events: none;
      background: linear-gradient(to bottom, transparent, var(--card-scrim)); }
    /* In the bubble at its pin (#554): the bubble is the frame, a long text scrolls and leaves the step in view. */
    :host(.is-spot) { flex: none; border: 0; border-radius: 0; background: none; box-shadow: none; }
    :host(.is-spot) .pic { flex: none; height: 160px; }
    :host(.is-spot) .pic.is-off { display: none; }
    :host(.is-spot) .txt { max-height: 30vh; max-height: 30dvh; }
    /* The bubble's own controls stand at the end of this line. */
    :host(.is-spot) .meta { min-height: 32px; padding-right: 72px; }
    /* Large: the picture takes the stage, the text stands beside it. */
    :host(.is-large) { flex-direction: row; }
    :host(.is-large) .body { flex: 0 0 336px; box-sizing: border-box; padding: 20px; border-left: 1px solid var(--sc-dock-line); }
    :host(.is-large) .meta { flex-wrap: wrap; }
    :host(.is-large) .txt { flex: 1 1 auto; }
    @media (max-width: 720px) {
      .body { padding: 12px; }
      .acts { gap: 4px; }
      .acts .sc-action { min-height: 44px; padding: 4px 8px; letter-spacing: 0; }
      .go sc-panel-icon { display: none; }
      .quiet { min-height: 44px; }
      .back { margin-left: -4px; }
      /* The link keeps its full-size target without spreading the line. */
      .page { margin-block: calc((var(--sc-tap-min) - 24px) / -2); }
      /* One swipeable line, so the text box and its button stay in view. */
      .reasons { flex-wrap: nowrap; margin: 0 -12px; padding: 0 12px; overflow-x: auto; scrollbar-width: none; }
      .reasons button { flex: none; white-space: nowrap; }
      .grow { width: 44px; height: 44px; }
      :host(.is-spot) .pic { height: 96px; }
      :host(.is-spot) .txt { max-height: 24vh; max-height: 24dvh; }
      :host(.is-large) { flex-direction: column; }
      :host(.is-large) .body { flex: 0 1 auto; padding: 16px; border-left: 0; border-top: 1px solid var(--sc-dock-line); }
    }
    @media (pointer: coarse) { .back { margin-block: -14px; } :host(.is-spot) .meta { padding-right: 96px; } }
  `],
})
export class TopicCardComponent {
  protected readonly dock = inject(FeedbackDockService);
  protected readonly board = inject(AdminTurnService);
  private readonly feedback = inject(UserFeedbackService);
  private readonly confirm = inject(ScConfirmService);
  private readonly translate = inject(TranslateService);
  private readonly auth = inject(AuthService);

  readonly topic = input.required<PanelTopic>();
  /** The card stands in the bubble at its own pin (#554): without picture, link and stack controls. */
  readonly atSpot = input(false);

  protected readonly reasons = DECLINE_REASONS;
  protected readonly reasonKey = declineReasonLabelKey;
  private readonly topicId = computed(() => this.topic().id);
  /** The open note form; another topic starts without one. */
  readonly form = linkedSignal<string, 'decline' | 'reopen' | 'comment' | 'answer' | null>({ source: this.topicId, computation: (id) => this.noteOf(id)?.form ?? null });
  protected readonly text = linkedSignal({ source: this.topicId, computation: (id) => this.noteOf(id)?.text ?? '' });
  protected readonly reason = linkedSignal<string, DeclineReasonId | null>({ source: this.topicId, computation: (id) => this.noteOf(id)?.reason ?? null });
  protected readonly answering = signal<string | null>(null);
  private readonly replyScopes = new Map<string, string>();
  private readonly reopenScopes = new Map<string, string>();

  protected readonly tone = computed(() => pinTone(this.topic().state));
  protected readonly kindKey = computed(() => topicKindKey(this.topic()));
  protected readonly label = computed(() => `${this.translate.instant(this.kindKey())}: ${this.topic().title}`);
  /** Who filed the topic (feedback #485); only board topics carry it. */
  protected readonly author = computed(() => topicAuthor(this.topic().row, this.auth.user()?.id ?? null));
  protected readonly link = computed(() => this.dock.linkOf(this.topic()));
  protected readonly place = computed(() => placeOf(this.topic()));
  protected readonly linkHint = computed(() => (this.topic().panel ? 'feedbackDock.panel.toPanel' : 'feedbackDock.panel.toSpot'));
  /** "eingereicht vor …" only when the line's time is another moment than the filing (#516). */
  protected readonly filedApart = computed(() => {
    const t = this.topic();
    return !!t.row && t.row.created_at !== t.at;
  });
  /**
   * The picture fills the whole card behind the text (#516). Not for a Vorher / Jetzt comparison (its
   * cut and tags need the open picture), not for the author's own cut (#530: the text would cover part of
   * it) and not in the large view, where picture and text stand side by side.
   */
  readonly backdrop = computed(() => {
    const t = this.topic();
    return !!t.image && !t.before && !this.ownCut() && !this.dock.large() && !this.atSpot();
  });
  protected readonly ownCut = computed(() => isOwnCut(this.topic()));
  /** Height of the picture band above the text: the spot is centred there. */
  protected readonly picHeight = signal(0);
  private readonly picBox = viewChild.required<ElementRef<HTMLElement>>('pic');
  protected readonly ownStatus = computed(() => (this.topic().own ? rowUserStatus(this.topic().own!) : 'received'));
  /** The team's question to the reader, who wrote this topic. */
  readonly question = computed(() => {
    const t = this.topic();
    return t.own && t.state === 'waiting' ? openQuestion(this.feedback.messagesFor(t.id)) : null;
  });
  /** The routine's question to the admin, or a finished PR it holds for their word. */
  readonly ask = computed(() => this.topic().item?.ask ?? null);
  protected readonly askHtml = computed(() => {
    const body = this.ask()?.body;
    return body ? renderFeedbackBody(body).html : null;
  });
  /** Why the author's own topic was declined: written by the team, rendered like its messages. */
  protected readonly noteHtml = computed(() => {
    const t = this.topic();
    const note = t.state === 'declined' ? t.own?.decision_note : null;
    return note ? renderFeedbackBody(note).html : null;
  });
  protected readonly busy = computed(() => {
    const t = this.topic();
    return this.board.busyId() === (t.item?.draft?.id ?? t.id);
  });
  protected readonly error = computed(() => {
    // The panel already says it above the card when it shows the author's own topics.
    const err = this.topic().own && !this.dock.error() ? this.feedback.error() : null;
    return err ? feedbackErrorKey(err) : null;
  });
  /**
   * A received board topic takes a comment (#515). Only the admin's board rows: the author channel
   * accepts a non-admin's message only while a question waits on them (`feedback_awaits_author`).
   */
  readonly canComment = computed(() => {
    const t = this.topic();
    return !!t.row && !t.item && t.station === 'received';
  });
  /**
   * A finished board topic in the Live list (shipped and signed off, issue created, declined) can be
   * reopened by the admin (#525): the same note-then-`open` as "Nachbessern" and the board's reply
   * into an archived topic.
   */
  readonly canReopen = computed(() => {
    const t = this.topic();
    return !!t.row && !t.item && t.station === 'live';
  });
  protected readonly replyScope = computed(() => memoScope(this.replyScopes, this.topicId(), draftScopes.userReply));
  /** "Nachbessern" and "Kommentieren" write into the admin <-> routine thread, the board's reply scope for that thread. */
  protected readonly reopenScope = computed(() => memoScope(this.reopenScopes, this.topicId(), draftScopes.adminThread));

  private readonly noteBox = viewChild<ElementRef<HTMLTextAreaElement>>('note');

  constructor() {
    // A form that opens is there to be written in.
    effect(() => this.noteBox()?.nativeElement.focus({ preventScroll: true }));
    const read = () => this.picHeight.set(this.picBox().nativeElement.clientHeight);
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(read) : null;
    afterNextRender(() => {
      read();
      watch?.observe(this.picBox().nativeElement);
      // Taken over: opened again later, the card starts without it.
      if (this.form() && this.noteOf(this.topicId()) && [this.text(), this.reason()]) this.dock.note.set(null);
    });
    inject(DestroyRef).onDestroy(() => watch?.disconnect());
  }

  /** A plain click goes to the page and opens this topic at its pin there (#554); every other click is the browser's. */
  protected visit(ev: MouseEvent): void {
    if (!isPlainLeftClick(ev)) return;
    // About the panel itself (#561): this very card stays, and what is written in it.
    if (!this.topic().panel) this.handOver();
    this.dock.goToSpot(this.topic().id);
  }

  /** The topic opens in its other place: a note being written goes along (a composer keeps its own text). */
  handOver(): void {
    const form = this.form();
    this.dock.note.set(form && { topicId: this.topicId(), form, text: this.text(), reason: this.reason() });
  }

  private noteOf(id: string): CardNote | null {
    const note = untracked(this.dock.note);
    return note?.topicId === id ? note : null;
  }

  protected open(form: 'decline' | 'reopen' | 'comment' | 'answer'): void {
    this.text.set('');
    this.reason.set(null);
    this.form.set(form);
  }

  protected pickReason(id: DeclineReasonId): void {
    this.reason.set(id);
    this.text.set(this.translate.instant(declineReasonTextKey(id)) as string);
  }

  /** Ctrl/Cmd+Enter sends, as in every composer (#458); Enter alone breaks the line. */
  protected onNoteKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      this.form.set(null);
    } else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.isComposing) {
      ev.preventDefault();
      void this.sendNote();
    }
  }

  /** Escape closes the form, as the note box does; the composer keeps the text as a draft. */
  protected closeForm(ev: Event): void {
    ev.preventDefault();
    ev.stopPropagation();
    this.form.set(null);
  }

  protected async sendNote(): Promise<void> {
    const { row, id } = this.topic();
    if (!row || !this.text().trim() || this.busy()) return;
    const ok = await this.board.decline(row, this.text());
    if (ok && this.topicId() === id) this.form.set(null);
  }

  /** The composer's "Zurück an die Routine": text, attachments and the Komplex flag in one go (#498); a Live topic reopens (#525). */
  protected readonly submitReopen = async (payload: ComposerPayload): Promise<boolean> => {
    const { row, id } = this.topic();
    if (!row) return false;
    const ok = this.topic().item?.kind === 'review' ? await this.board.reopenReview(row, payload) : await this.board.reopenTopic(row, payload);
    if (ok && this.topicId() === id) this.form.set(null);
    return ok;
  };

  /** "Kommentieren" on a received topic: the message lands in its thread, the status stays (#515). */
  protected readonly submitComment = async (payload: ComposerPayload): Promise<boolean> => {
    const { row, id } = this.topic();
    if (!row) return false;
    const ok = await this.board.comment(row, payload);
    if (ok && this.topicId() === id) this.form.set(null);
    return ok;
  };

  protected async answer(option: string): Promise<void> {
    this.answering.set(option);
    try {
      await this.feedback.answerQuestion(this.topicId(), option, 'option');
    } finally {
      this.answering.set(null);
    }
  }

  /** One tap on an answer the routine offered: the option's own words go into the thread. */
  protected async answerRoutine(option: string): Promise<void> {
    const { row } = this.topic();
    if (!row || this.answering()) return;
    this.answering.set(option);
    try {
      await this.board.answer(row, { text: option, images: [] }, 'option');
    } finally {
      this.answering.set(null);
    }
  }

  protected readonly submitRoutineAnswer = async (payload: ComposerPayload): Promise<boolean> => {
    const { row, id } = this.topic();
    if (!row) return false;
    const ok = await this.board.answer(row, payload, 'text');
    if (ok && this.topicId() === id) this.form.set(null);
    return ok;
  };

  protected readonly submitAnswer = (payload: ComposerPayload): Promise<boolean> =>
    this.feedback.answerQuestion(this.topicId(), payload.text, 'text');

  protected async withdraw(): Promise<void> {
    const id = this.topicId();
    const ok = await this.confirm.confirm({
      titleKey: 'feedbackDock.panel.withdraw',
      messageKey: 'userFeedback.withdraw.question',
      confirmKey: 'userFeedback.withdraw.confirm',
      tone: 'danger',
    });
    if (ok) await this.feedback.withdraw(id);
  }
}
