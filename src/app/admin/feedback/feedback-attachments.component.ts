import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnDestroy,
  TemplateRef,
  ViewContainerRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { AnalyticsService } from '../../core/analytics.service';
import { logWarn } from '../../core/log';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { isBesideFrame } from '../../shared/popup/sc-popup.component';
import { UndoToastComponent } from '../../shared/undo-toast/undo-toast.component';
import { UndoToastService } from '../../shared/undo-toast/undo-toast.service';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { FeedbackImage } from './markdown.util';
import { FeedbackAttachmentSignerService } from '../../feedback/feedback-attachment-signer.service';
import {
  ANNOTATION_PALETTE,
  AnnotationPoint,
  AnnotationShape,
  AnnotationTool,
  drawAnnotations,
  drawShape,
  flattenAnnotated,
  loadAnnotatableImage,
  strokeWidthFor,
} from './image-annotation.util';

/**
 * One chip in the attachment row.
 *
 * `kind` is what makes an admin's PDF/log/zip renderable in the very same row
 * as a screenshot instead of needing a second strip: a file chip is the same
 * box, with its extension instead of a picture. Absent means image, so every
 * existing caller (which only ever passes lifted markdown images) is unchanged.
 */
export interface AttachmentChip extends FeedbackImage {
  readonly kind?: 'image' | 'file';
  /** Stable identity of a pending attachment, handed back in {@link AnnotationResult}. */
  readonly id?: string;
  /** The picture without its marks, when `src` is the marked-up version. */
  readonly original?: string;
  /** The marks `src` carries, so they can still be erased or reset. */
  readonly marks?: readonly AnnotationShape[];
}

/** The marks on an image changed: the new bytes, plus the marks as data to reopen it with. */
export interface AnnotationResult {
  readonly index: number;
  readonly id?: string;
  /** Flattened picture; `null` when no mark is left and the original counts again. */
  readonly dataUrl: string | null;
  readonly marks: readonly AnnotationShape[];
}

const NO_MARKS: readonly AnnotationShape[] = [];

/**
 * Screenshots of a feedback message, shown the way a chat shows attachments
 * (feedback a660536a): a wrapping row of small thumbnails *after* the text,
 * not full-width pictures interrupting the flow. Clicking one enlarges it.
 *
 * The images are the ones `renderFeedbackBody()` lifts out of the markdown, so
 * this component is used wherever a feedback body is rendered — the admin
 * board, the workflow view and the non-admin panel alike.
 *
 * `removable` additionally turns the row into the composer's pending-attachment
 * strip (feedback 99723afc), so an image is the same small chip from the moment
 * it is pasted to every later re-read of the thread — one size, one lightbox,
 * one implementation instead of a second, drifting copy in the composer.
 *
 * COMPOSER TILES (admin feedback 312a4acc): in the composer the row also owns
 * the two ways to *add* something — a "+" tile and a "capture this page" tile,
 * both exactly the size and shape of an attached thumbnail and sitting in the
 * same wrapping row. The former mini icon button above the field is gone: the
 * place where attachments live is the place where you add one.
 *
 * ANNOTATION (`editable`): an enlarged composer image IS a drawing surface, pen
 * in hand, no mode to enter first (feedback 83b304f8). The marks stay data
 * while the view is open; the host gets the flattened picture once the undo
 * window of the last action runs out, and at the latest when the view closes,
 * pages on or goes away. So there is nothing to apply and nothing to lose, and
 * no re-encode per stroke. The original travels along on the chip, so a
 * reopened image can still be erased or reset.
 *
 * The enlarged view is portaled to <body> through a CDK overlay rather than
 * rendered in place: feedback bodies live inside fixed, scrollable panels whose
 * stacking and overflow would otherwise clip it. Same mechanism as the news
 * detail view. A message with several screenshots can be paged through in
 * place (arrow keys / the ‹ › controls) instead of closing and reopening.
 */
@Component({
  selector: 'sc-feedback-attachments',
  standalone: true,
  imports: [NgTemplateOutlet, TranslatePipe, ScTooltipDirective, ScActionDirective, UndoToastComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (showRow() && !rowHidden()) {
      <div class="att-row" [class.dense]="dense()" [attr.aria-label]="labelKey() | translate">
        @for (img of images(); track $index) {
          <!-- Chip wrapper, not a nested button: the remove control has to sit
               on top of the thumbnail without living inside its <button>. -->
          <div class="att-chip">
            @if (img.kind === 'file') {
              <!-- A file chip is a navigation (it opens the object), so it is a
                   real anchor when there is something to open, and an inert box
                   while the upload is still in flight or its signed URL is not
                   there yet (the bucket is private, AUD-115). -->
              @if (displaySrc(img); as href) {
                <a
                  class="att-thumb att-file"
                  [href]="href"
                  target="_blank"
                  rel="noopener noreferrer"
                  [scTooltip]="img.alt"
                  scTooltipTier="label"
                  [attr.aria-label]="'feedbackAttachments.openFile' | translate: { name: img.alt }">
                  <span class="af-ext">{{ extOf(img.alt) }}</span>
                  <span class="af-name">{{ img.alt }}</span>
                </a>
              } @else {
                <span class="att-thumb att-file" tabindex="0" [scTooltip]="img.alt" scTooltipTier="label">
                  <span class="af-ext">{{ extOf(img.alt) }}</span>
                  <span class="af-name">{{ img.alt }}</span>
                </span>
              }
            } @else {
              <button
                type="button"
                class="att-thumb"
                (click)="open($index)"
                [attr.aria-label]="
                  img.alt
                    ? ('feedbackAttachments.enlargeNamed' | translate: { name: img.alt })
                    : ('feedbackAttachments.enlarge' | translate)
                ">
                @if (displaySrc(img); as src) {
                  <img
                    [src]="src"
                    [alt]="img.alt || ('feedbackAttachments.image' | translate)"
                    loading="lazy"
                    decoding="async" />
                } @else {
                  <!-- Signed URL still loading (or signing failed): an empty box
                       of the same size instead of a broken image. -->
                  <span
                    class="att-pending"
                    role="img"
                    [attr.aria-busy]="failed(img) ? null : 'true'"
                    [attr.aria-label]="pendingKey(img) | translate"
                    [scTooltip]="pendingKey(img) | translate"
                    scTooltipTier="label"></span>
                }
              </button>
            }
            @if (removable()) {
              <button
                type="button"
                class="att-remove"
                (click)="remove.emit($index)"
                [attr.aria-label]="'feedbackAttachments.remove' | translate"
                [scTooltip]="'feedbackAttachments.remove' | translate">
                ✕
              </button>
            }
          </div>
        }

        <!-- The two "add" tiles close the row: same box, same size, same line —
             so "what is attached" and "attach something" read as one control
             (admin feedback 312a4acc). -->
        @if (addTile()) {
          <button
            type="button"
            class="att-thumb att-add"
            (click)="add.emit()"
            [scTooltip]="addLabelKey() | translate"
            scTooltipTier="label"
            [attr.aria-label]="addLabelKey() | translate">
            <span class="tile-glyph" aria-hidden="true">＋</span>
          </button>
        }
        @if (captureTile()) {
          <button
            type="button"
            class="att-thumb att-capture"
            (click)="capture.emit()"
            [disabled]="capturing()"
            [scTooltip]="'feedbackAttachments.capture' | translate"
            scTooltipTier="label"
            [attr.aria-label]="'feedbackAttachments.capture' | translate">
            @if (capturing()) {
              <span class="tile-glyph spin" aria-hidden="true">◌</span>
            } @else {
              <span class="tile-glyph" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
                  <path
                    d="M4 8h3l1.5-2h7L17 8h3v11H4z"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linejoin="round" />
                  <circle cx="12" cy="13.5" r="3.4" fill="none" stroke="currentColor" stroke-width="1.7" />
                </svg>
              </span>
            }
          </button>
        }
      </div>
    }

    <!-- Enlarged view (CDK overlay, portaled to <body>). -->
    <ng-template #lightboxTpl>
      @if (current(); as img) {
        <div
          class="lb-backdrop"
          [class.editing]="canEdit()"
          (pointerdown)="pressedBackdrop = $event.target === $event.currentTarget"
          (click)="onBackdrop($event)">
          <div
            #frame
            class="lb-frame"
            role="dialog"
            aria-modal="true"
            [attr.aria-label]="img.alt || ('feedbackAttachments.image' | translate)"
            tabindex="-1"
            (click)="$event.stopPropagation()">
            @if (canEdit()) {
              <!-- The bar sits ABOVE the picture: the undo toast comes up below it. -->
              <div class="lb-tools" role="group" [attr.aria-label]="'feedbackAttachments.annotateTools' | translate">
                <div class="lb-group">
                  @for (t of tools; track t) {
                    <button
                      type="button"
                      class="lb-tool"
                      [class.on]="tool() === t"
                      (click)="tool.set(t)"
                      [disabled]="!ready() || (t === 'eraser' && shapes().length === 0)"
                      [attr.aria-pressed]="tool() === t"
                      [scTooltip]="'feedbackAttachments.tool.' + t | translate"
                      scTooltipTier="label"
                      [attr.aria-label]="'feedbackAttachments.tool.' + t | translate">
                      <svg class="lb-icon" viewBox="0 0 24 24" aria-hidden="true">
                        @switch (t) {
                          @case ('pen') { <path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5 4 20zM14.5 6l3.5 3.5" /> }
                          @case ('rect') { <rect x="4" y="6" width="16" height="12" rx="1" /> }
                          @case ('arrow') { <path d="M5 19L19 5M10 5h9v9" /> }
                          @case ('eraser') { <path d="M8.5 19L4 14.5a1.5 1.5 0 0 1 0-2L12.5 4a1.5 1.5 0 0 1 2 0L20 9.5a1.5 1.5 0 0 1 0 2L12.5 19zM8.5 8.5l7 7M8 19h12" /> }
                        }
                      </svg>
                    </button>
                  }
                </div>
                <div class="lb-group">
                  @for (c of palette; track c.key) {
                    <button
                      type="button"
                      class="lb-swatch"
                      [class.on]="color() === c.value"
                      [style.--swatch]="c.value"
                      (click)="pickColor(c.value)"
                      [disabled]="!ready()"
                      [attr.aria-pressed]="color() === c.value"
                      [attr.aria-label]="'feedbackAttachments.color.' + c.key | translate"
                      [scTooltip]="'feedbackAttachments.color.' + c.key | translate"
                      scTooltipTier="label"></button>
                  }
                </div>
                @if (images().length > 1) {
                  <div class="lb-group"><ng-container [ngTemplateOutlet]="pager" /></div>
                }
                <div class="lb-group">
                  <button
                    type="button"
                    scAction
                    tier="tertiary"
                    class="lb-reset"
                    (click)="reset()"
                    [disabled]="shapes().length === 0"
                    [scTooltip]="'feedbackAttachments.reset' | translate"
                    scTooltipTier="label"
                    [attr.aria-label]="'feedbackAttachments.reset' | translate">
                    <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M4 5v5h5M4.5 10a8 8 0 1 1-.3 4" />
                    </svg>
                  </button>
                  <button type="button" scAction tier="secondary" class="lb-done" (click)="close()">
                    {{ 'feedbackAttachments.finish' | translate }}
                  </button>
                </div>
              </div>
              @if (loadFailed()) {
                <p class="lb-err" role="alert">{{ 'feedbackAttachments.annotateUnavailable' | translate }}</p>
              }
            }
            <div class="lb-stage">
              @if (stageSrc(); as src) {
                <img
                  class="lb-img"
                  [src]="src"
                  [alt]="img.alt || ('feedbackAttachments.image' | translate)" />
              } @else {
                <p
                  class="lb-pending"
                  role="status"
                  [attr.aria-busy]="failed(img) ? null : 'true'">
                  {{ pendingKey(img) | translate }}
                </p>
              }
              @if (ready() && stageSrc()) {
                <canvas
                  #draw
                  class="lb-draw"
                  [class.erasing]="tool() === 'eraser'"
                  (pointerdown)="onDrawStart($event)"
                  (pointermove)="onDrawMove($event)"
                  (pointerup)="onDrawEnd($event)"
                  (pointercancel)="onDrawEnd($event)"></canvas>
              }
            </div>
            @if (canEdit()) {
              <sc-undo-toast class="lb-toast" [inOverlay]="true" />
            } @else {
              @if (img.alt) {
                <p class="lb-caption">{{ img.alt }}</p>
              }
              <!-- Several screenshots on one message: page through them here
                   rather than closing the overlay for each one. -->
              @if (images().length > 1) {
                <div class="lb-nav"><ng-container [ngTemplateOutlet]="pager" /></div>
              }
            }
          </div>
        </div>
      }
    </ng-template>

    <ng-template #pager>
      <button
        type="button"
        class="lb-step"
        (click)="step(-1)"
        [attr.aria-label]="'feedbackAttachments.prev' | translate"
        [scTooltip]="'feedbackAttachments.prev' | translate">
        ‹
      </button>
      <span class="lb-count">
        {{ 'feedbackAttachments.counter' | translate: { i: (index() ?? 0) + 1, n: images().length } }}
      </span>
      <button
        type="button"
        class="lb-step"
        (click)="step(1)"
        [attr.aria-label]="'feedbackAttachments.next' | translate"
        [scTooltip]="'feedbackAttachments.next' | translate">
        ›
      </button>
    </ng-template>
  `,
  styles: [`
    :host { display: contents; }

    /* One thumbnail size for every surface an image can show up in — thread
       message, workflow view, author channel and the composer alike. */
    :host { --att-size: 72px; }

    .att-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 8px 0 2px;
    }
    /* Half size, and no band of its own: in the composer's send row the strip
       is a receipt line next to the send button (admin feedback 187574ed). The
       glyphs and the remove badge come down with it, and a file chip drops its
       name — this is a box for the extension, not for a caption.

       The exact number comes from the composer, not from here (admin feedback
       af47232a: "die anhänge buttons … dürfen ruhig so hoch sein wie der main
       action button wie z. B. senden"). The property --sc-composer-action-h
       is the one height every control in that row takes, so the ＋ and the
       capture tile line up with the send button by construction instead of by
       two numbers that happen to be close. The fallback keeps this component standing on
       its own anywhere dense mode is set outside a composer. */
    .att-row.dense {
      --att-size: var(--sc-composer-action-h, 36px);
      gap: 6px;
      margin: 0;
      flex: 1 1 auto;
      min-width: 0;
    }
    .att-row.dense .tile-glyph { font-size: 1.05rem; }
    .att-row.dense .tile-glyph svg { width: 18px; height: 18px; }
    .att-row.dense .att-remove { width: 15px; height: 15px; font-size: 0.6rem; }
    .att-row.dense .af-name { display: none; }
    .att-row.dense .af-ext { font-size: max(0.6rem, var(--sc-fs-floor)); }

    .att-chip { position: relative; line-height: 0; }
    .att-thumb {
      display: block;
      width: var(--att-size);
      height: var(--att-size);
      padding: 0;
      margin: 0;
      border: 1px solid var(--sc-border);
      border-radius: 6px;
      overflow: hidden;
      background: var(--sc-bg-1);
      cursor: zoom-in;
    }
    .att-thumb:hover { border-color: var(--sc-accent); }
    .att-thumb:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .att-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
    /* Placeholder while the signed URL loads: the empty thumbnail box itself. */
    .att-pending { display: block; width: 100%; height: 100%; background: var(--sc-bg-1); }

    /* Non-image attachment (admins only, see the composer): same box, but it
       says what it is instead of showing a picture. */
    .att-file {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      padding: 4px;
      box-sizing: border-box;
      text-decoration: none;
      color: var(--sc-fg-1);
      cursor: pointer;
      line-height: 1.15;
    }
    .af-ext {
      font-size: max(0.68rem, var(--sc-fs-floor));
      font-weight: 700;
      letter-spacing: 0.06em;
      color: var(--sc-accent);
      text-transform: uppercase;
    }
    .af-name {
      width: 100%;
      font-size: max(0.6rem, var(--sc-fs-floor));
      color: var(--sc-fg-2);
      text-align: center;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* "Add" tiles — a pseudo-thumbnail, so the row is one control. */
    .att-add, .att-capture {
      display: flex;
      align-items: center;
      justify-content: center;
      border-style: dashed;
      color: var(--sc-fg-2);
      cursor: pointer;
    }
    .att-add:hover, .att-capture:hover:not(:disabled) { color: var(--sc-accent); border-color: var(--sc-accent); }
    .att-capture:disabled { cursor: progress; opacity: 0.7; }
    .tile-glyph { display: inline-flex; align-items: center; justify-content: center; font-size: 1.6rem; line-height: 1; }
    .tile-glyph.spin { animation: att-spin 1s linear infinite; }
    @keyframes att-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .tile-glyph.spin { animation: none; } }

    /* Composer-only remove badge (removable), sitting on the thumbnail. */
    .att-remove {
      position: absolute;
      top: 2px;
      right: 2px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: rgba(0, 0, 0, 0.6);
      color: #fff;
      font-size: max(0.62rem, var(--sc-fs-floor));
      line-height: 1;
      cursor: pointer;
    }
    .att-remove:hover { background: rgba(0, 0, 0, 0.85); }
    .att-remove:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }

    .lb-backdrop {
      position: fixed; inset: 0; z-index: 1300;
      display: flex; align-items: center; justify-content: center;
      padding: 16px calc(16px + var(--sc-span-r, 0px)) 16px calc(16px + var(--sc-span-l, 0px));
      background: rgba(0, 0, 0, 0.78);
      -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
      cursor: zoom-out;
    }
    .lb-frame {
      position: relative;
      display: flex; flex-direction: column; align-items: center; gap: 8px;
      max-width: 90vw; max-height: 90vh; max-height: 90dvh;
      cursor: default;
    }
    .lb-stage { position: relative; line-height: 0; }
    .lb-pending {
      margin: 0;
      padding: 48px 32px;
      line-height: 1.4;
      color: var(--sc-fg-2);
      text-align: center;
    }
    .lb-img {
      max-width: 90vw;
      max-height: 72vh;
      max-height: 72dvh;
      object-fit: contain;
      border: 1px solid var(--sc-border);
      border-radius: 8px;
      background: var(--sc-bg-1);
    }
    /* The drawing surface sits exactly on the picture; touch-action:none
       is what makes a finger draw instead of scrolling the page under it. */
    .lb-draw {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      border-radius: 8px;
      touch-action: none;
      cursor: crosshair;
    }
    .lb-draw.erasing { cursor: cell; }
    .lb-caption {
      margin: 0;
      color: var(--sc-fg-2);
      font-size: 0.8rem;
      text-align: center;
      max-width: 90vw;
    }
    .lb-err {
      margin: 0;
      color: var(--sc-danger);
      font-size: max(0.78rem, var(--sc-fs-floor));
      text-align: center;
    }
    /* While marking up, the picture gives way to the bar above it and to the
       undo toast below it, so the toast never lies on what is being drawn. */
    .lb-backdrop.editing { --lb-bar: 64px; --lb-toast: 96px; padding-block: 12px var(--lb-toast); cursor: default; }
    .editing .lb-frame { max-height: none; }
    .editing .lb-img {
      max-height: calc(100vh - var(--lb-bar) - var(--lb-toast) - 28px);
      max-height: calc(100dvh - var(--lb-bar) - var(--lb-toast) - 28px);
    }
    .lb-toast { --sc-toast-bottom: max(12px, env(safe-area-inset-bottom, 0px)); --sc-toast-end: 24px; }
    .lb-tools {
      display: flex; align-items: center; justify-content: center;
      flex-wrap: wrap; gap: 4px 12px;
      box-sizing: border-box;
      max-width: calc(100vw - 16px);
      padding: 4px 8px;
      border: 1px solid var(--sc-border); border-radius: 8px;
      background: var(--sc-bg-1);
    }
    .lb-group { display: flex; align-items: center; gap: 4px; }
    .lb-tool {
      display: inline-flex; align-items: center; justify-content: center;
      /* 44px is the touch floor; the mobile gate measures a hair less than the
         declared size when animations overlap, so 48 is what actually passes. */
      width: 48px; height: 48px; padding: 0;
      border: 1px solid transparent; border-radius: 8px;
      background: transparent; color: var(--sc-fg-1); cursor: pointer;
    }
    .lb-icon {
      width: 22px; height: 22px;
      fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round;
    }
    .lb-tool:hover:not(:disabled) { color: var(--sc-accent); }
    .lb-tool.on {
      border-color: var(--sc-accent); color: var(--sc-accent);
      background: color-mix(in srgb, var(--sc-accent) 14%, transparent);
    }
    .lb-tool:disabled, .lb-swatch:disabled { opacity: 0.45; cursor: default; }
    /* A dot in a full-size target: the colour is small, the finger is not. */
    .lb-swatch {
      display: inline-flex; align-items: center; justify-content: center;
      width: 44px; height: 48px; padding: 0;
      border: 0; background: none; cursor: pointer;
    }
    .lb-swatch::before {
      content: ''; width: 22px; height: 22px; border-radius: 999px;
      background: var(--swatch);
    }
    .lb-swatch.on::before { outline: 2px solid var(--sc-fg-0); outline-offset: 2px; }
    .lb-tool:focus-visible, .lb-swatch:focus-visible {
      outline: 1px solid transparent; outline-offset: 0; border-radius: 8px; box-shadow: var(--sc-focus-ring);
    }

    .lb-nav { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: center; }
    .lb-step {
      display: inline-flex; align-items: center; justify-content: center;
      width: 48px; height: 48px; padding: 0;
      border: 1px solid var(--sc-border); border-radius: 50%;
      background: var(--sc-bg-1); color: var(--sc-fg-0);
      font-size: 1rem; line-height: 1; cursor: pointer;
    }
    .lb-step:hover { border-color: var(--sc-accent); color: var(--sc-accent); }
    .lb-count { color: var(--sc-fg-2); font-size: max(0.75rem, var(--sc-fs-floor)); font-variant-numeric: tabular-nums; }

    /* A screenshot is the single most common thing in a feedback thread, so on a
       phone it gets the screen (admin feedback 3bc01a3d). Two things change:
       the 16px backdrop inset shrinks to 8. There is no close button: a click
       outside the picture (or Escape) closes it. */
    @media (max-width: 720px) {
      .lb-backdrop { padding: 8px; }
      .lb-img { max-width: calc(100vw - 16px); max-height: 76vh; max-height: 76dvh; }
      .lb-caption { max-width: calc(100vw - 16px); }
      /* Tools and colours on the first line, paging, reset and done on the second. */
      .lb-backdrop.editing { --lb-bar: 116px; padding-block: 8px var(--lb-toast); }
      .lb-tools { gap: 4px; padding: 4px; }
      .lb-group { gap: 0; }
    }
    /* A phone on its side has no height to spare: the picture takes the toast's lane. */
    @media (max-height: 500px) { .lb-backdrop.editing { --lb-toast: 12px; } }
  `],
})
export class FeedbackAttachmentsComponent implements OnDestroy {
  /** Images lifted out of the message body, in source order. */
  readonly images = input<readonly AttachmentChip[]>([]);
  /** Show a remove badge per thumbnail — the composer's pending strip. */
  readonly removable = input(false);
  /** Translation key for the row's aria-label, so callers can name the strip. */
  readonly labelKey = input('feedbackAttachments.label');
  /** Render the "+" tile that opens the file picker (composer only). */
  readonly addTile = input(false);
  /** i18n key for the "+" tile — it names what may be attached, per role. */
  readonly addLabelKey = input('feedbackAttachments.addImage');
  /** Render the "capture this page" tile next to it (composer only). */
  readonly captureTile = input(false);
  /** A capture is running — the tile spins and refuses a second press. */
  readonly capturing = input(false);
  /** The enlarged view is a drawing surface (composer only). */
  readonly editable = input(false);
  /**
   * Half-size chips (admin feedback 187574ed: "die attachments 50% kleiner").
   *
   * For the composer's send row, where the strip shares one line with the send
   * button instead of owning a band of its own — a queued attachment there is a
   * receipt for something that was just added, not a picture to look at. The
   * full 72px size stays everywhere the image IS the content: thread messages,
   * the author channel, the workflow view.
   */
  readonly dense = input(false);
  /**
   * No thumbnail row: the host shows the images its own way and only borrows the enlarged view
   * through {@link open} (the Abnahme pair in the dock, #464), so every feedback image enlarges
   * the same way.
   */
  readonly rowHidden = input(false);

  /** Index of the thumbnail whose remove badge was pressed. */
  readonly remove = output<number>();
  /** The "+" tile was pressed. */
  readonly add = output<void>();
  /** The capture tile was pressed. */
  readonly capture = output<void>();
  /** The marks on an image changed — see {@link AnnotationResult}. */
  readonly annotate = output<AnnotationResult>();

  private readonly overlay = inject(Overlay);
  private readonly signer = inject(FeedbackAttachmentSignerService);
  private readonly viewContainer = inject(ViewContainerRef);
  private readonly undoToast = inject(UndoToastService);
  private readonly injector = inject(Injector);
  private readonly frame = viewChild<ElementRef<HTMLElement>>('frame');
  private readonly draw = viewChild<ElementRef<HTMLCanvasElement>>('draw');
  private readonly lightboxTpl = viewChild.required<TemplateRef<unknown>>('lightboxTpl');

  readonly tools: readonly AnnotationTool[] = ['pen', 'rect', 'arrow', 'eraser'];
  readonly palette = ANNOTATION_PALETTE;

  /** Index of the enlarged image, or null while the lightbox is closed. */
  readonly index = signal<number | null>(null);
  /** The enlarged image, or null while the lightbox is closed. */
  readonly current = computed<AttachmentChip | null>(() => {
    const i = this.index();
    return i === null ? null : (this.images()[i] ?? null);
  });

  /** The enlarged image can be drawn on: a pending picture, not a sent one and not a file. */
  readonly canEdit = computed(() => this.editable() && !!this.current() && this.current()?.kind !== 'file');
  /** What the enlarged view shows: the picture without its marks while they are still editable. */
  private readonly sourceId = computed(() => {
    const img = this.current();
    return img ? ((this.canEdit() ? img.original : undefined) ?? img.src) : null;
  });
  readonly stageSrc = computed(() => {
    const src = this.sourceId();
    return src ? this.signer.urlFor(src) : null;
  });

  /**
   * The picture the marks are burned into, loaded up front (CORS-clean, see
   * `loadAnnotatableImage`). Drawing waits for it, so every mark that can be
   * made can also be kept, and flattening never has to wait.
   */
  private readonly base = signal<{ id: string; img: HTMLImageElement } | null>(null);
  private readonly failedId = signal<string | null>(null);
  readonly ready = computed(() => this.canEdit() && !!this.base() && this.base()?.id === this.sourceId());
  readonly loadFailed = computed(() => this.canEdit() && this.failedId() === this.sourceId());

  readonly tool = signal<AnnotationTool>('pen');
  readonly color = signal<string>(ANNOTATION_PALETTE[0].value);
  readonly shapes = signal<readonly AnnotationShape[]>(NO_MARKS);

  /** The marks before each action, newest last; undo restores the last list. */
  private history: (readonly AnnotationShape[])[] = [];
  /** The marks the host already has. */
  private committed: readonly AnnotationShape[] = NO_MARKS;
  /** The marks this image was opened with, for the usage event. */
  private opened: readonly AnnotationShape[] = NO_MARKS;
  private working = false;
  /** The press landed on the backdrop itself, not on the picture (a stroke may end out there). */
  protected pressedBackdrop = true;

  private ref: OverlayRef | null = null;
  /** Thumbnail that opened the lightbox — focus goes back there on close. */
  private opener: HTMLElement | null = null;
  /** The mark being drawn right now, and the pointer that draws it. */
  private drafting: (AnnotationShape & { points: AnnotationPoint[] }) | null = null;
  private pointer: number | null = null;

  constructor() {
    effect(() => {
      const id = this.sourceId();
      const url = this.stageSrc();
      if (this.canEdit() && id && url) untracked(() => void this.loadBase(id, url));
    });
    effect(() => {
      this.draw();
      this.shapes();
      untracked(() => this.redraw());
    });
  }

  // Not DestroyRef: outputs are already dead when its callbacks run, and the
  // last marks still have to reach the host.
  ngOnDestroy(): void {
    this.close();
  }

  /** The row exists as soon as there is anything in it — chips or add tiles. */
  readonly showRow = computed(
    () => this.images().length > 0 || this.addTile() || this.captureTile(),
  );

  /** Uppercase extension shown on a file chip; "FILE" when there is none. */
  extOf(name: string): string {
    const dot = (name || '').lastIndexOf('.');
    const ext = dot > 0 ? name.slice(dot + 1) : '';
    return (ext || 'file').slice(0, 5);
  }

  /** Move `delta` images along, wrapping at both ends. */
  step(delta: number): void {
    const count = this.images().length;
    const i = this.index();
    if (count === 0 || i === null) return;
    this.settle();
    this.show((i + delta + count) % count);
  }

  open(index: number): void {
    if (!this.images()[index]) return;
    this.settle();
    this.show(index);
    if (this.ref) return;

    const active = document.activeElement;
    this.opener = active instanceof HTMLElement ? active : null;

    const ref = this.overlay.create({
      positionStrategy: this.overlay.position().global(),
      scrollStrategy: this.overlay.scrollStrategies.block(),
    });
    ref.attach(new TemplatePortal(this.lightboxTpl(), this.viewContainer));
    // ESC via the overlay's keyboard dispatcher rather than a document
    // listener: a board renders one of these per message, and only the
    // top-most open overlay should react.
    ref.keydownEvents().subscribe((e) => this.onKey(e));
    this.ref = ref;

    ref.overlayElement.querySelector<HTMLElement>('.lb-frame')?.focus();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      // Mid-stroke, ESC takes back the stroke; the marks before it are kept either way.
      if (this.drafting) this.dropDraft();
      else this.close();
      return;
    }
    if (this.drafting) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
      if (!this.canEdit()) return;
      e.preventDefault();
      this.undo();
    } else if (e.key === 'ArrowRight') this.step(1);
    else if (e.key === 'ArrowLeft') this.step(-1);
  }

  /**
   * A click beside the picture closes it; nothing is lost, the marks are kept.
   * While marking up, a near miss of the picture and a stroke that ends out
   * there do not count.
   */
  onBackdrop(e: MouseEvent): void {
    const pressed = this.pressedBackdrop;
    this.pressedBackdrop = true;
    if (this.canEdit()) {
      const frame = this.frame()?.nativeElement;
      if (!pressed || (frame && !isBesideFrame(frame.getBoundingClientRect(), e.clientX, e.clientY))) return;
    }
    this.close();
  }

  close(): void {
    this.settle();
    this.index.set(null);
    this.load(NO_MARKS);
    this.ref?.dispose();
    this.ref = null;
    this.opener?.focus();
    this.opener = null;
  }

  // ---- Annotation --------------------------------------------------------

  private show(index: number): void {
    this.index.set(index);
    this.load(this.images()[index]?.marks ?? NO_MARKS);
  }

  private load(marks: readonly AnnotationShape[]): void {
    this.history = [];
    this.committed = this.opened = marks;
    this.shapes.set(marks);
    if (this.tool() === 'eraser') this.tool.set('pen');
  }

  /** Done with this image: finish the stroke, hand the marks over, take the toast down. */
  private settle(): void {
    this.finishDraft();
    this.commit();
    if (this.undoToast.current()?.commit === this.commitWhenIdle) this.undoToast.flush();
    if (this.shapes() !== this.opened) {
      this.injector.get(AnalyticsService).track('feedback:image_update', { marks: this.shapes().length });
      this.opened = this.shapes();
    }
  }

  private async loadBase(id: string, url: string): Promise<void> {
    if (this.base()?.id === id) return;
    try {
      const img = await loadAnnotatableImage(url);
      if (this.sourceId() !== id) return;
      this.failedId.set(null);
      this.base.set({ id, img });
    } catch (err) {
      // Almost always a cross-origin source that refused the CORS request, which
      // is a fact about the image, not something the user did wrong.
      logWarn('feedback.annotate', 'image could not be loaded for marking', err);
      if (this.sourceId() === id) this.failedId.set(id);
    }
  }

  /** Hand the current marks to the host, unless it has them already. */
  private commit(): void {
    const marks = this.shapes();
    const index = this.index();
    const img = this.current();
    const base = this.base();
    if (marks === this.committed || index === null || !img || !base) return;
    try {
      const dataUrl = marks.length > 0 ? flattenAnnotated(base.img, marks) : null;
      this.committed = marks;
      this.annotate.emit({ index, id: img.id, dataUrl, marks });
    } catch (err) {
      logWarn('feedback.annotate', 'marks could not be flattened', err);
    }
  }

  /**
   * The undo window closed. A newer action closes it too, and then the image is
   * still being worked on: its own window hands everything over at once.
   */
  private readonly commitWhenIdle = (): void => {
    if (!this.working) this.commit();
  };

  /** One finished action: remember what was there, apply it, offer to take it back. */
  private act(kind: AnnotationTool | 'reset', next: readonly AnnotationShape[]): void {
    this.history.push(this.shapes());
    this.shapes.set(next);
    if (next.length === 0) this.tool.set('pen');
    this.quietly(() =>
      this.undoToast.offer({
        messageKey: `feedbackAttachments.marked.${kind}`,
        commit: this.commitWhenIdle,
        onUndo: () => this.undo(),
        inOverlay: true,
      }),
    );
  }

  /** Change the toast without its closing window counting as "idle". */
  private quietly(change: () => void): void {
    this.working = true;
    change();
    this.working = false;
  }

  /** Take back the last action, whatever it was. */
  undo(): void {
    const before = this.history.pop();
    if (!before) return;
    this.shapes.set(before);
    if (before.length === 0 && this.tool() === 'eraser') this.tool.set('pen');
    // Ctrl+Z got here before the toast's button: its offer is spent. Closing the
    // view hands the marks over, so taking the toast down need not.
    this.quietly(() => {
      if (this.undoToast.current()?.commit === this.commitWhenIdle) this.undoToast.flush();
    });
    // The toast's button had focus and is gone now.
    this.frame()?.nativeElement.focus({ preventScroll: true });
  }

  /** Back to the unmarked picture. */
  reset(): void {
    if (this.shapes().length > 0) this.act('reset', NO_MARKS);
  }

  /** A colour is for drawing: picking one puts the eraser down. */
  pickColor(value: string): void {
    this.color.set(value);
    if (this.tool() === 'eraser') this.tool.set('pen');
  }

  onDrawStart(e: PointerEvent): void {
    const canvas = this.draw()?.nativeElement;
    // One pointer draws; a second finger or another button is not a new mark.
    if (!canvas || this.drafting || e.button > 0) return;
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone; the stroke then simply ends at the edge.
    }
    this.pointer = e.pointerId;
    const tool = this.tool();
    this.drafting = {
      tool,
      color: this.color(),
      width: strokeWidthFor(canvas.width, canvas.height, tool),
      points: [this.toImagePoint(e, canvas)],
    };
    this.redraw();
  }

  onDrawMove(e: PointerEvent): void {
    const canvas = this.draw()?.nativeElement;
    const mark = this.drafting;
    if (!canvas || !mark || e.pointerId !== this.pointer) return;
    e.preventDefault();
    if (mark.tool === 'pen' || mark.tool === 'eraser') {
      // The browser bundles fast moves into one event; the pen wants them all.
      const moves = e.getCoalescedEvents?.() ?? [];
      for (const m of moves.length > 0 ? moves : [e]) mark.points.push(this.toImagePoint(m, canvas));
    } else {
      // rect/arrow only ever need their two corners.
      mark.points = [mark.points[0], this.toImagePoint(e, canvas)];
    }
    this.redraw();
  }

  onDrawEnd(e: PointerEvent): void {
    if (!this.drafting || e.pointerId !== this.pointer) return;
    e.preventDefault();
    this.finishDraft();
  }

  private finishDraft(): void {
    const mark = this.drafting;
    if (!mark) return;
    this.dropDraft();
    // A stray tap with a two-point tool leaves a zero-size box behind; drop it.
    const a = mark.points[0];
    const b = mark.points[mark.points.length - 1];
    const twoPoint = mark.tool === 'rect' || mark.tool === 'arrow';
    if (twoPoint && Math.hypot(b.x - a.x, b.y - a.y) < 4) return;
    this.act(mark.tool, [...this.shapes(), mark]);
  }

  private dropDraft(): void {
    this.drafting = null;
    this.pointer = null;
    this.redraw();
  }

  /**
   * What to actually load for an attachment: a bucket URL is only an identifier
   * (private bucket, AUD-115), so it maps to its signed URL — or null while
   * that is still being signed. data: URIs and foreign URLs pass through.
   */
  displaySrc(img: FeedbackImage): string | null {
    return img.src ? this.signer.urlFor(img.src) : null;
  }

  /** True when the signed URL for this attachment could not be obtained. */
  failed(img: FeedbackImage): boolean {
    return !!img.src && this.signer.failed(img.src);
  }

  /** Label for the empty box shown instead of an unsigned image. */
  pendingKey(img: FeedbackImage): string {
    return this.failed(img) ? 'feedbackAttachments.unavailable' : 'feedbackAttachments.loading';
  }

  /** Match the canvas to the picture's resolution and paint every mark on it. */
  private redraw(): void {
    const canvas = this.draw()?.nativeElement;
    const img = this.base()?.img;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !img || !ctx) return;
    if (canvas.width !== img.naturalWidth) canvas.width = img.naturalWidth;
    if (canvas.height !== img.naturalHeight) canvas.height = img.naturalHeight;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawAnnotations(ctx, this.shapes());
    if (this.drafting) drawShape(ctx, this.drafting);
  }

  /** Screen coordinates -> image pixels, so the marks survive any zoom level. */
  private toImagePoint(e: PointerEvent, canvas: HTMLCanvasElement): AnnotationPoint {
    const rect = canvas.getBoundingClientRect();
    const sx = rect.width > 0 ? canvas.width / rect.width : 1;
    const sy = rect.height > 0 ? canvas.height / rect.height : 1;
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  }
}
