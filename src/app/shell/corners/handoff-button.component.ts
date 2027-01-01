import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnDestroy, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import qrcode from 'qrcode-generator';
import { HandoffConnection, HandoffService, handoffTargetPath } from '../../core/handoff/handoff.service';
import { TranslatePipe } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScPopupComponent } from '../../shared/popup/sc-popup.component';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { HandoffQrComponent, qrModules } from './handoff-qr.component';

/**
 * "Auf dem Handy weitermachen" (spec §11): round button bottom-left, hidden on
 * phones; the popup grows out of it with three steps, left to right.
 *
 * SHELL ONLY. The backend (`HandoffService`: code in the URL fragment,
 * explicit confirm on the phone, `listConnected()`, revoke) is reworked on
 * another branch. Until it is wired, the QR / status area is the
 * `[handoffStatus]` content slot (default: a clearly named placeholder), and
 * `step` says which of the three steps is current.
 */
@Component({
  selector: 'sc-handoff-button',
  standalone: true,
  imports: [TranslatePipe, ScPopupComponent, ScActionDirective, ScTooltipDirective, HandoffQrComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <button type="button" class="round" [attr.aria-expanded]="open()" aria-haspopup="dialog"
              [attr.aria-label]="'handoff.button' | translate"
              [scTooltip]="'handoff.button' | translate" scTooltipTier="label"
              (click)="toggle()">
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor"
             stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="7" y="2.5" width="10" height="19" rx="2.2" /><path d="M11 18.5h2" />
        </svg>
      </button>
      @if (open()) {
        <div class="popup">
          <sc-popup kind="panel" [title]="'handoff.title' | translate" [backClose]="false" (closed)="close()">
          <ol class="steps">
            @for (n of steps; track n) {
              <li [class.current]="step() === n">
                <span class="num" aria-hidden="true">{{ n }}</span>
                <span class="txt">{{ ('handoff.step' + n) | translate }}</span>
              </li>
            }
          </ol>
          <div class="status" aria-live="polite">
            @if (errorKey(); as key) {
              <p class="err" role="alert">{{ key | translate }}</p>
              <button type="button" scAction (click)="start()">{{ 'handoff.retry' | translate }}</button>
            } @else if (svc.status() === 'connected' && !creating()) {
              <p class="ok">{{ 'handoff.connected' | translate }}@if (svc.device(); as d) { <span class="dev">· {{ d }}</span>}</p>
              <p class="hint">{{ 'handoff.revokeNote' | translate }}</p>
              <button type="button" scAction (click)="revoke(null)">{{ 'handoff.revoke' | translate }}</button>
            } @else if ((svc.status() === 'expired' || svc.status() === 'revoked') && !creating()) {
              <p class="hint">{{ (svc.status() === 'expired' ? 'handoff.expired' : 'handoff.revoked') | translate }}</p>
              <button type="button" scAction (click)="start()">{{ 'handoff.retry' | translate }}</button>
            } @else {
              <!-- The QR field stands from the first frame: the forge animation while the code is made, then the code. -->
              <sc-handoff-qr [modules]="creating() || svc.status() !== 'pending' ? null : qr()" />
              <p class="hint">{{ 'handoff.expires' | translate }}</p>
            }
            @if (doneNote()) { <p class="hint">{{ 'handoff.revokeDone' | translate }}</p> }
          </div>
          <!-- Always there with a fixed height, so the popout never jumps when the list arrives. -->
          <div class="phones">
            <p class="sub">{{ 'handoff.devices' | translate }}</p>
            <div class="phone-list">
              @for (ph of phones(); track ph.id) {
                <div class="phone">
                  <span>{{ ph.device ?? ('handoff.noDevice' | translate) }}</span>
                  <button type="button" scAction (click)="revoke(ph.id)">{{ 'handoff.revoke' | translate }}</button>
                </div>
              } @empty {
                @if (phonesLoaded()) { <p class="hint">{{ 'handoff.noDevices' | translate }}</p> }
              }
            </div>
          </div>
          </sc-popup>
        </div>
      }
    </div>
  `,
  styles: [`
    :host { display: contents; }
    /* The feedback launcher's twin on the left: same size, same height above the
       bottom edge (--sc-fab-size / --sc-fab-inset); the footer's badge starts
       after this lane, so it stays free. */
    .wrap {
      position: fixed; z-index: 44;
      left: calc(max(var(--sc-fab-inset), env(safe-area-inset-left)) + var(--sc-span-l, 0px));
      bottom: var(--sc-fab-inset);
    }
    .round {
      width: var(--sc-fab-size); height: var(--sc-fab-size); display: grid; place-items: center; cursor: pointer;
      color: var(--sc-accent); border-radius: 50%; padding: 0;
      background: color-mix(in srgb, var(--sc-bg-1) 95%, transparent);
      border: 1px solid var(--sc-border);
      box-shadow: 0 6px 22px rgba(0, 0, 0, 0.35);
    }
    .round:hover { border-color: var(--sc-accent); }
    .round:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    /* Position only (grows out of the round button); frame, width, head and ✕ come from <sc-popup kind="panel">. */
    .popup { position: absolute; left: 0; bottom: calc(100% + var(--sc-space-2)); transform-origin: bottom left;
      /* It starts above the round button, so its height cap is the room above it (on a short window the body scrolls). */
      --sc-popup-max-h: calc(100vh - var(--sc-fab-inset) - var(--sc-fab-size) - var(--sc-space-2) - var(--sc-rand, 16px));
      --sc-popup-max-h: calc(100dvh - var(--sc-fab-inset) - var(--sc-fab-size) - var(--sc-space-2) - var(--sc-rand, 16px)); }
    .steps { list-style: none; margin: 0 0 var(--sc-space-3); padding: 0; display: flex; gap: var(--sc-space-3); }
    .steps li { flex: 1 1 0; display: flex; flex-direction: column; gap: var(--sc-space-1);
      font-size: max(0.74rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .steps li.current { color: var(--sc-fg-1); }
    .num { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center;
      border: 1px solid var(--sc-border); font-size: max(0.7rem, var(--sc-fs-floor)); }
    .current .num { border-color: var(--sc-accent); color: var(--sc-accent); }
    /* One size for every state (admin feedback #504): the QR field (192) + two hint lines + padding.
       A min, not a fixed height, so a larger text size still grows it instead of clipping. */
    .status { min-block-size: 264px; box-sizing: border-box; display: grid; place-items: center; text-align: center;
      border: 1px dashed var(--sc-border); border-radius: 8px; padding: var(--sc-space-3);
      color: var(--sc-fg-2); font-size: max(0.78rem, var(--sc-fs-floor)); }
    .status { gap: var(--sc-space-2); align-content: center; justify-items: center; }
    .status .hint { min-block-size: 2lh; }
    .status p { margin: 0; }
    .ok { color: var(--sc-accent); font-weight: 600; }
    .err { color: var(--sc-danger); }
    .hint, .dev { color: var(--sc-fg-2); }
    .phones { margin-top: var(--sc-space-3); }
    /* Two rows of room; a third phone scrolls inside the list instead of growing the popout. */
    .phone-list { block-size: 80px; overflow-y: auto; display: grid; align-content: start; gap: var(--sc-space-1); }
    .phone-list > .hint { margin: 0; font-size: max(0.78rem, var(--sc-fs-floor)); }
    .sub { margin: 0 0 var(--sc-space-1); color: var(--sc-fg-2); font-size: max(0.72rem, var(--sc-fs-floor)); }
    .phone { display: flex; align-items: center; justify-content: space-between; gap: var(--sc-space-3);
      font-size: max(0.78rem, var(--sc-fs-floor)); }
    /* Phones (the bar's breakpoint): the bar sits at the bottom, the QR hand-off is for the desk. */
    @media (max-width: 720px) { .wrap { display: none; } }
    /* A touch screen has no use for "continue on your phone" (it covered the first ship metric, H5): a phone on its side and every tablet drop it too. */
    @media (pointer: coarse), (orientation: landscape) and (max-height: 500px) { .wrap { display: none; } }
  `],
})
export class HandoffButtonComponent implements OnDestroy {
  protected readonly svc = inject(HandoffService);
  private readonly router = inject(Router);
  private readonly host = inject(ElementRef<HTMLElement>);

  protected readonly steps = [1, 2, 3] as const;
  protected readonly open = signal(false);
  protected readonly errorKey = signal<string | null>(null);
  protected readonly phones = signal<HandoffConnection[]>([]);
  protected readonly doneNote = signal(false);
  /** A code is being asked for: the QR field shows the forge, never the previous code. */
  protected readonly creating = signal(false);
  protected readonly phonesLoaded = signal(false);
  /** 1 scan, 2 confirm (happens on the phone, not observable), 3 connected. */
  protected readonly step = computed(() => (this.svc.status() === 'connected' ? 3 : 1));
  /** The current code's URL as QR modules (the code lives in the fragment); `<sc-handoff-qr>` draws them. */
  protected readonly qr = computed(() => {
    const cur = this.svc.current();
    if (!cur) return null;
    const q = qrcode(0, 'M');
    q.addData(cur.url);
    q.make();
    return qrModules(q);
  });

  protected toggle(): void {
    if (this.open()) this.close();
    else {
      this.open.set(true);
      void this.start();
    }
  }

  protected close(): void {
    this.open.set(false);
    this.svc.stopWatching();
  }

  protected async start(): Promise<void> {
    this.errorKey.set(null);
    this.doneNote.set(false);
    void this.refreshPhones();
    this.creating.set(true);
    try {
      await this.svc.create(handoffTargetPath(this.router.url));
    } catch (err) {
      this.errorKey.set(await this.svc.errorKey('create', err));
    } finally {
      this.creating.set(false);
    }
  }

  protected async revoke(id: string | null): Promise<void> {
    try {
      await this.svc.revoke(id ?? undefined);
      this.doneNote.set(true);
      this.errorKey.set(null);
      await this.refreshPhones();
    } catch (err) {
      this.errorKey.set(await this.svc.errorKey('revoke', err));
    }
  }

  private async refreshPhones(): Promise<void> {
    try {
      this.phones.set(await this.svc.listConnected());
    } catch {
      this.phones.set([]);
    }
    this.phonesLoaded.set(true);
  }

  ngOnDestroy(): void {
    this.svc.stopWatching();
  }

  @HostListener('document:pointerdown', ['$event'])
  onOutside(ev: Event): void {
    if (!this.open()) return;
    const wrap = (this.host.nativeElement as HTMLElement).querySelector('.wrap');
    if (wrap && !wrap.contains(ev.target as Node)) this.close();
  }
}
