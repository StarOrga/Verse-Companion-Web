import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { isVerseHome } from './scene/scene.model';
import { AREA_ENTRIES, activeAreaOf } from './fusion-bar/fusion-bar.model';
import { AuthService } from '../auth/auth.service';
import { BetaService } from '../core/beta.service';
import { LayoutService } from '../core/layout/layout.service';
import { ScPopupComponent } from '../shared/popup/sc-popup.component';
import { HandoffButtonComponent } from './corners/handoff-button.component';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import { ReleaseSeenService } from '../release-notes/release-seen.service';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { BRAND_NAME } from '../core/brand';

/**
 * Site-wide footer. Shown on both the public login page and inside the
 * authenticated shell. Carries the "Made by the Community" fan badge and
 * the trademark disclaimer required for a Star Citizen fan site.
 */
@Component({
  selector: 'sc-footer',
  standalone: true,
  imports: [TranslatePipe, RouterLink, ScTooltipDirective, ScPopupComponent, NgTemplateOutlet, HandoffButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:pointerdown)': 'onDocumentPointerdown($event)' },
  template: `
    @if (shellOn()) {
      <footer class="sf" [class.sf-stage]="stage()" [attr.data-footer]="stage() ? 'stage' : 'end'">
        <div class="sf-badge" (mouseenter)="peek()" (mouseleave)="unpeek()" (focusout)="onFocusOut($event)">
          <button type="button" class="sf-badge-btn" aria-haspopup="dialog"
                  [attr.aria-expanded]="bubble() === 'pinned'"
                  [attr.aria-describedby]="bubble() === 'peek' ? 'sf-bubble' : null"
                  (click)="togglePinned()" (focus)="peekOnFocus()" (keydown.escape)="bubble.set('closed')">
            <img src="icons/made-by-community.png" [alt]="'footer.badgeAlt' | translate" width="32" height="32" />
            <span class="sf-word">{{ 'footer.madeByCommunity' | translate }}</span>
          </button>
          @if (bubble() === 'pinned') {
            <div class="sf-bubble sf-pinned" id="sf-bubble">
              <sc-popup kind="panel" [title]="'footer.disclaimerTitle' | translate" [backClose]="false" (closed)="closePinned()">
                <ng-container *ngTemplateOutlet="disclaimerBody" />
              </sc-popup>
            </div>
          } @else if (bubble() === 'peek') {
            <div class="sf-bubble" id="sf-bubble" role="tooltip">
              <ng-container *ngTemplateOutlet="disclaimerBody" />
            </div>
          }
        </div>
        <nav class="sf-areas" [attr.aria-label]="'footer.areaNav' | translate">
          @for (a of areas(); track a.id) {
            <a [routerLink]="a.link" [attr.aria-current]="a.id === activeArea() ? 'page' : null">{{ a.labelKey | translate }}</a>
          }
        </nav>
        <nav class="sf-links" [attr.aria-label]="'footer.legalNav' | translate">
          <a routerLink="/release-notes" class="sf-news">{{ 'footer.links.news' | translate }}@if (seen.unseen()) {<span class="new-dot" aria-hidden="true"></span><span class="sc-sr-only"> ({{ 'footer.links.aboutNew' | translate }})</span>}</a>
          <span aria-hidden="true">·</span>
          <a routerLink="/about">{{ 'footer.links.about' | translate }}</a>
          <span aria-hidden="true">·</span>
          <a routerLink="/legal/privacy">{{ 'footer.links.privacy' | translate }}</a>
          <span aria-hidden="true">·</span>
          <a routerLink="/legal/imprint">{{ 'footer.links.imprint' | translate }}</a>
        </nav>
      </footer>
      <ng-template #disclaimerBody>
        <p>{{ 'footer.disclaimer' | translate }}</p>
        <p class="sf-tm">{{ 'footer.trademarks' | translate }}</p>
        <p><a href="https://robertsspaceindustries.com" target="_blank" rel="noopener noreferrer">{{ 'footer.rsiLink' | translate }}</a></p>
      </ng-template>
      @if (auth.user()) {
        <sc-handoff-button />
      }
    } @else {
    <footer class="site-footer" [class.overlay]="overlay()">
      <div class="inner">
        <div class="badge">
          <img src="icons/made-by-community.png"
               [alt]="'footer.badgeAlt' | translate"
               width="36" height="36" />
          <span class="badge-label">{{ 'footer.madeByCommunity' | translate }}</span>
        </div>

        <div class="meta">
          <p class="brand">{{ brandName }}</p>
          @if (expanded()) {
            <p class="disclaimer">{{ 'footer.disclaimer' | translate }}
              <a href="https://robertsspaceindustries.com" target="_blank" rel="noopener noreferrer">{{ 'footer.rsiLink' | translate }}</a></p>
            <p class="copyright">
              {{ 'footer.trademarks' | translate }}
              <button type="button" class="disclaimer-toggle"
                      (click)="expanded.set(false)"
                      [attr.aria-label]="'footer.disclaimerCollapse' | translate"
                      [scTooltip]="'footer.disclaimerCollapse' | translate"
                      scTooltipTier="label">▲</button>
            </p>
          } @else {
            <p class="disclaimer" [scTooltip]="overlay() ? ('footer.disclaimer' | translate) : ''">{{ disclaimerShort() }}<button
                      type="button" class="disclaimer-toggle"
                      (click)="expanded.set(true)"
                      [attr.aria-label]="'footer.disclaimerExpand' | translate"
                      [scTooltip]="'footer.disclaimerExpand' | translate"
                      scTooltipTier="label">…</button></p>
          }
        </div>

        <div class="whatsnew">
          <nav class="legal-links" [attr.aria-label]="'footer.legalNav' | translate">
            <a routerLink="/about" class="about-link">{{ 'footer.links.about' | translate }}@if (seen.unseen()) {<span class="new-dot" aria-hidden="true"></span><span class="sc-sr-only"> ({{ 'footer.links.aboutNew' | translate }})</span>}</a>
            <span aria-hidden="true">·</span>
            <a routerLink="/legal/privacy">{{ 'footer.links.privacy' | translate }}</a>
            <span aria-hidden="true">·</span>
            <a routerLink="/legal/imprint">{{ 'footer.links.imprint' | translate }}</a>
          </nav>
        </div>
      </div>
    </footer>
    }
  `,
  styles: [`
    :host { display: contents; }
    /* ---- Shell beta footer: no background, no line ---- */
    .sf {
      position: relative; margin-top: auto; box-sizing: border-box;
      display: flex; align-items: center; justify-content: space-between; gap: var(--sc-space-4);
      padding: var(--sc-space-2) var(--sc-page-gutter) calc(var(--sc-space-2) + var(--sc-safe-bottom, 0px));
      min-height: var(--sc-footer-h);
    }
    /* One footer position on every page (Verse is the reference): badge left,
       links right, same paddings. Hub stage: the footer sits on the stage's bottom
       edge (in flow, pulled up over the stage by its own height) and nothing else
       changes - no centring, no absolute badge. */
    /* Desktop: the footer row is one line with the corner launchers (hand-off
       left, feedback right). Its centre sits on their centre line and both ends
       keep the same --sc-space-4 from the launcher lanes, whether a launcher is
       shown or not. --sc-footer-h is the launcher plus its inset (styles.scss),
       so the row (the launcher's height) centres on it.
       Verse / Codex / HQ sit on the viewport's centre line (admin feedback #497):
       a 1fr auto 1fr grid with the same padding on both sides, so the two side
       columns are always equally wide whatever the badge and the links hold.
       Every asymmetry lives inside a side column instead of in the padding: the
       emblem button's own start padding is pulled out (margin), so emblem and
       last link sit equally far out, and the share dock's extra room is the
       links column's own end padding. */
    @media (min-width: 721px) {
      .sf {
        display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
        min-height: calc(var(--sc-footer-h) + var(--sc-safe-bottom, 0px));
        padding-block: 0 calc(var(--sc-fab-inset) + var(--sc-safe-bottom, 0px));
        padding-inline: calc(var(--sc-fab-lane) + var(--sc-space-4));
      }
      .sf-badge { justify-self: start; margin-inline-start: calc(-1 * var(--sc-space-2)); }
      .sf-links { justify-self: stretch; }
      /* A detail page's share button sits beside the feedback launcher: the
         links then end the same distance before it. */
      :host-context(html[data-sc-share-dock]) .sf-links {
        padding-inline-end: max(0px, calc(var(--sc-fab-clear-inline) + max(44px, var(--sc-tap-min)) - var(--sc-fab-lane)));
      }
    }
    .sf-stage { margin-top: calc(-1 * var(--sc-footer-h)); pointer-events: none; z-index: 2; }
    .sf-stage > * { pointer-events: auto; }
    /* Flex, not block: a block around the inline-flex button adds a line box
       whose descender pushed the emblem ~3px off the row's centre line. */
    .sf-badge { position: relative; display: flex; }
    /* The badge sits straight on the page background: no pill, no panel, no blur -
       only the emblem's glow (and a faint text shadow) keep it legible. */
    .sf-badge-btn {
      display: inline-flex; align-items: center; gap: var(--sc-space-2); cursor: pointer;
      min-height: var(--sc-tap-min); padding: 0 var(--sc-space-3) 0 var(--sc-space-2); border: 0; font: inherit;
      color: var(--sc-fg-1); background: none; border-radius: 6px;
    }
    .sf-word { text-shadow: 0 0 10px rgba(0, 212, 255, 0.35); }
    .sf-word {
      font-family: var(--sc-font-display); font-size: max(0.58rem, var(--sc-fs-floor));
      letter-spacing: 0.1em; text-transform: uppercase; line-height: 1.2; max-width: 11ch;
    }
    .sf-badge-btn:hover, .sf-badge-btn:focus-visible { color: var(--sc-fg-1); }
    .sf-badge-btn:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 6px; }
    /* Grows up out of the badge. The pinned bubble is <sc-popup kind="panel"> (frame, width, ✕ from the scaffold);
       only the hover peek is a plain tooltip and keeps a light frame of its own. */
    .sf-bubble { position: absolute; left: 0; bottom: calc(100% + var(--sc-space-2)); z-index: 5; }
    /* Phone: the pinned bubble is a fixed full-screen frame; its wrapper and the stage footer go onto the popup layer. */
    @media (max-width: 720px) {
      .sf-bubble.sf-pinned { z-index: var(--sc-popup-z, 1300); }
      .sf-stage:has(.sf-pinned) { z-index: var(--sc-popup-z, 1300); }
    }
    .sf-bubble:not(.sf-pinned) {
      width: min(var(--sc-ov-s), calc(100vw - 2 * var(--sc-space-4)));
      padding: var(--sc-space-3) var(--sc-space-4);
      background: color-mix(in srgb, var(--sc-bg-1) 96%, transparent);
      border: 1px solid var(--sc-border); border-radius: 12px;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4); backdrop-filter: blur(10px);
      color: var(--sc-fg-2); font-size: max(0.78rem, var(--sc-fs-floor)); line-height: 1.45;
    }
    .sf-bubble:not(.sf-pinned)::after {
      content: ''; position: absolute; left: 22px; bottom: -6px; width: 10px; height: 10px; rotate: 45deg;
      background: inherit; border: 1px solid var(--sc-border); border-top: 0; border-left: 0;
    }
    .sf-bubble p { margin: 0; font-size: max(0.78rem, var(--sc-fs-floor)); line-height: 1.45; }
    .sf-bubble .sf-tm { margin-top: var(--sc-space-2); opacity: 0.8; font-size: max(0.7rem, var(--sc-fs-floor)); }
    /* Verse / Codex / HQ again at the bottom (the header carries the same three). On
       desktop the grid above keeps this nav on the footer's (= the viewport's) centre line. */
    .sf-areas {
      display: flex; flex-wrap: wrap; justify-content: center; gap: var(--sc-space-2) var(--sc-space-4);
      font-family: var(--sc-font-display); letter-spacing: 0.1em; text-transform: uppercase;
      font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-fg-2);
    }
    .sf-areas a {
      color: var(--sc-fg-2); text-decoration: none; display: inline-flex; align-items: center;
      min-height: var(--sc-tap-min); transition: color 0.16s ease;
    }
    .sf-areas a:hover, .sf-areas a[aria-current] { color: var(--sc-accent); }
    .sf-areas a:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 3px; }
    .sf-links {
      display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--sc-space-2);
      font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-fg-2);
    }
    .sf-links a { color: var(--sc-fg-2); text-decoration: none; display: inline-flex; align-items: center; gap: 5px; }
    .sf-links a:hover { color: var(--sc-accent); }
    .sf-links a:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 3px; }
    /* Phone (the bar's breakpoint, <= 720): compact, badge row over the links,
       clear of the bottom bar and the feedback launcher. The wordmark folds away
       (the hub's planet-free strip is ~74px at 375px): the emblem stays, and
       its dialog still carries the disclaimer. */
    @media (max-width: 720px) {
      .sf { flex-direction: column; align-items: flex-start; gap: var(--sc-space-1);
        /* --sc-lane-reserve: the fixed surfaces docked in the phone bottom lane (a tray, a filter button) stand over the page's end. */
        padding-bottom: max(var(--sc-fab-clear-block), calc(var(--sc-bar-stack-h, 0px) + var(--sc-float-bottom) + var(--sc-space-3) + var(--sc-lane-reserve, 0px))); }
      .sf-word { display: none; }
      .sf-badge-btn { padding: 0 var(--sc-space-2); }
    }

    
    .site-footer {
      border-top: 1px solid var(--sc-border);
      background: linear-gradient(0deg, var(--sc-bg-2), transparent);
      padding: 12px var(--sc-page-gutter);
      margin-top: auto;
    }
    /* Phone / tablet portrait: the footer's last line (the legal links) is the
       last thing on every page, i.e. exactly where the fixed feedback launcher
       sits once the page is scrolled to its end. The footer ends above it. */
    @media (max-width: 800px) {
      .site-footer { padding-bottom: max(var(--sc-fab-clear-block), calc(var(--sc-float-bottom) + var(--sc-space-3) + var(--sc-lane-reserve, 0px))); }
    }
    /* The community badge and the disclaimer column need real air between them
       (feedback #79, item 6): at 18px the wrapped "… Community" and the
       "Dies ist eine inoffizielle …" line ran into each other and read as one
       sentence. 34px separates the two blocks without breaking the single row.
       The row shares the page content's edges (styles.scss, "PAGE FRAME"): the
       frame minus its gutters is exactly the content box above it. */
    .inner {
      max-width: calc(var(--sc-page-max) - 2 * var(--sc-page-gutter));
      margin: 0 auto;
      display: flex;
      align-items: center;
      gap: 34px;
      flex-wrap: nowrap;
    }
    .badge {
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .badge-label {
      font-family: var(--sc-font-display);
      font-size: max(0.58rem, var(--sc-fs-floor));
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--sc-fg-2);
      max-width: 9ch;
      line-height: 1.2;
    }
    .meta { flex: 1; min-width: 0; }
    .meta .brand {
      font-family: var(--sc-font-display);
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--sc-fg-1);
      margin: 0 0 2px;
      font-size: 0.8rem;
    }
    .meta .disclaimer {
      color: var(--sc-fg-2);
      font-size: max(0.85rem, 13.5px);
      line-height: 1.4;
      margin: 0;
    }
    .meta .copyright {
      color: var(--sc-fg-2);
      font-size: max(0.85rem, 13.5px);
      line-height: 1.4;
      margin: 2px 0 0;
    }
    .disclaimer-toggle {
      appearance: none;
      background: none;
      border: none;
      padding: 0 0 0 2px;
      margin: 0;
      font: inherit;
      color: var(--sc-accent);
      cursor: pointer;
      vertical-align: baseline;
    }
    .disclaimer-toggle:hover { color: var(--sc-fg-1); }
    .disclaimer-toggle:focus-visible {
      outline: 1px solid transparent; box-shadow: var(--sc-focus-ring);
      outline-offset: 0;
      border-radius: 2px;
    }
    .whatsnew {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 2px;
      flex-shrink: 0;
    }
    .legal-links {
      display: flex;
      gap: 6px;
      font-size: max(0.68rem, var(--sc-fs-floor));
      color: var(--sc-fg-2);
    }
    .legal-links a {
      color: var(--sc-fg-2);
      text-decoration: none;
      transition: color 0.16s ease;
    }
    .legal-links a:hover { color: var(--sc-accent); }
    .about-link { display: inline-flex; align-items: center; gap: 5px; }
    /* "There is something new on the About page" — accent, never the red of
       elevated access. */
    .new-dot {
      width: 6px; height: 6px; border-radius: 50%;
      background: var(--sc-accent);
      box-shadow: 0 0 6px var(--sc-accent);
    }

    /* Verse front page overlay (shell sets [overlay]): a slim frosted strip
       fixed to the bottom, the beta pill sits in its left part, the feedback
       launcher lane stays free on the right. Short or phone-sized viewports
       keep the normal in-flow footer. Height contract: --sc-verse-footer-h on
       the shell host (48px while active). */
    @media (min-width: 641px) and (min-height: 681px) {
      .site-footer.overlay {
        position: fixed; left: 0; right: 0; bottom: 0; z-index: 30;
        margin: 0; box-sizing: border-box;
        padding: 0 var(--sc-fab-clear-inline) var(--sc-safe-bottom, 0px) 190px;
        height: calc(48px + var(--sc-safe-bottom, 0px));
        background: color-mix(in srgb, var(--sc-bg-1) 75%, transparent);
        border-top: 1px solid var(--sc-border);
      }
      .overlay .inner { height: 48px; gap: 18px; max-width: none; margin: 0; }
      .overlay .badge img { width: 24px; height: 24px; }
      .overlay .badge-label, .overlay .copyright, .overlay .disclaimer-toggle { display: none; }
      .overlay .meta { display: flex; align-items: center; gap: 12px; }
      .overlay .meta .brand { margin: 0; white-space: nowrap; }
      .overlay .meta .disclaimer {
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;
      }
      .overlay .legal-links { white-space: nowrap; }
    }
    /* The legal links end before the corner launchers, which are fixed over the end of every page. Up to 800px the
       footer already ends above the feedback launcher, but the dial stands one lane higher; beyond that the links
       share the launcher's line, with a share button beside it on a detail page. */
    @media (min-width: 641px) and (max-width: 800px) {
      .site-footer:not(.overlay) .whatsnew { padding-inline-end: calc(var(--sc-fab-clear-inline) - var(--sc-page-gutter)); }
    }
    @media (min-width: 801px) {
      .site-footer:not(.overlay) .whatsnew {
        padding-inline-end: max(0px, calc(var(--sc-fab-clear-inline) + var(--_share, 0px) - max(0px, (100vw - var(--sc-page-max)) / 2) - var(--sc-page-gutter)));
      }
      :host-context(html[data-sc-share-dock]) .whatsnew { --_share: calc(max(44px, var(--sc-tap-min)) + var(--sc-space-2)); }
    }
    /* Tablet portrait / narrow window: three blocks in one nowrap row squeeze
       the disclaimer into a sliver. The links block wraps under the other two
       instead, and the gap tightens with it. */
    @media (min-width: 641px) and (max-width: 800px) {
      .inner { flex-wrap: wrap; gap: 12px 24px; }
      .meta { flex: 1 1 320px; }
      .whatsnew { flex: 1 1 100%; }
    }
    /* The feedback dial floats over the page's end corner: until the centred frame clears it, the links keep its lane free. */
    @media (min-width: 641px) and (max-width: 1463px) {
      .site-footer:not(.overlay) .whatsnew { padding-inline-end: var(--sc-fab-clear-inline); }
    }
    @media (max-width: 640px) {
      .inner { flex-direction: column; align-items: flex-start; gap: 10px; }
      .badge-label { max-width: none; }
      .whatsnew { align-items: flex-start; }
    }
  `],
})
export class FooterComponent {
  /** Verse front page: render as a fixed overlay strip (set by the shell). */
  readonly overlay = input(false);
  protected readonly seen = inject(ReleaseSeenService);
  protected readonly auth = inject(AuthService);
  private readonly layoutSvc = inject(LayoutService);
  private readonly beta = inject(BetaService);
  protected readonly shellOn = this.beta.isEnabled('shell');
  private readonly router = inject(Router);
  private readonly url = toSignal(this.router.events.pipe(filter((e) => e instanceof NavigationEnd), map(() => this.router.url)), { initialValue: this.router.url });
  /** The header's three public areas, same HQ gating (codex beta); the current one is marked. */
  protected readonly areas = computed(() =>
    AREA_ENTRIES.filter((a) => a.id === 'verse' || a.id === 'codex' || (a.id === 'hq' && this.beta.state().codex)),
  );
  protected readonly activeArea = computed(() => activeAreaOf(this.url(), false));
  /**
   * Hub (cinematic) pages: the footer sits on the stage's bottom edge. The
   * Verse front page is the exception — its content runs on below the stage
   * (the hub columns), so the footer is a real row under it, never over it.
   */
  protected readonly stage = computed(() => this.layoutSvc.layout() === 'cinematic' && !isVerseHome(this.url()));

  /** Disclaimer bubble: hover / focus peeks, a click pins it (then it is a real dialog). */
  protected readonly bubble = signal<'closed' | 'peek' | 'pinned'>('closed');
  protected peek(): void { if (this.bubble() === 'closed') this.bubble.set('peek'); }
  /** Closing the pinned bubble returns focus to the badge: that focus must not open the peek again. */
  private noPeekUntil = 0;
  protected peekOnFocus(): void { if (Date.now() >= this.noPeekUntil) this.peek(); }
  protected closePinned(): void {
    this.noPeekUntil = Date.now() + 400;
    this.bubble.set('closed');
  }
  protected unpeek(): void { if (this.bubble() === 'peek') this.bubble.set('closed'); }
  protected togglePinned(): void { this.bubble.set(this.bubble() === 'pinned' ? 'closed' : 'pinned'); }
  /** A press beside the pinned bubble closes it (a popover rule); a press on the badge is the toggle's own. */
  protected onDocumentPointerdown(ev: PointerEvent): void {
    if (this.bubble() !== 'pinned') return;
    if (ev.target instanceof Element && ev.target.closest('.sf-badge')) return;
    this.bubble.set('closed');
  }
  protected onFocusOut(ev: FocusEvent): void {
    const next = ev.relatedTarget as Node | null;
    if (this.bubble() === 'peek' && !(ev.currentTarget as HTMLElement).contains(next)) this.bubble.set('closed');
  }
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  /** Whether the full legal disclaimer + trademark line is shown. */
  protected readonly brandName = BRAND_NAME;
  readonly expanded = signal(true);

  /** Full, localized disclaimer text — kept in sync with the active language. */
  private readonly disclaimerFull = signal('');

  /** First clause of the disclaimer plus an ellipsis affordance. */
  readonly disclaimerShort = computed(() => {
    const clause = this.disclaimerFull().split(/[,，]/)[0]?.trim() ?? '';
    return clause ? `${clause} ` : '';
  });

  constructor() {
    this.syncDisclaimer();
    this.translate.onLangChange
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncDisclaimer());
  }

  private syncDisclaimer(): void {
    this.translate
      .get('footer.disclaimer')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((text: string) => this.disclaimerFull.set(text));
  }
}
