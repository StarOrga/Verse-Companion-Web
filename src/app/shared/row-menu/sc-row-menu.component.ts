import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  TemplateRef,
  ViewContainerRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ConnectedPosition, Overlay, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import { ScActionDirective } from '../action/sc-action.directive';
import { ScTooltipDirective } from '../tooltip/sc-tooltip.directive';

/** One entry of a row menu. `hint` is shown under a disabled entry (why it is locked) so a phone reads it too. */
export interface ScRowMenuItem {
  id: string;
  label: string;
  /** `hot` = admin-only access, `collab` = admin + collaborator access, `danger` = destructive. */
  tone?: 'default' | 'hot' | 'collab' | 'danger';
  disabled?: boolean;
  hint?: string;
}

const PANEL_POSITIONS: ConnectedPosition[] = [
  { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 4 },
  { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -4 },
];

/**
 * Kebab menu for the secondary actions of a table row. The panel is portaled
 * into the overlay container, so a scrolling table card never clips it.
 * Keyboard: Enter/Space/ArrowDown on the trigger opens, Arrow keys / Home / End
 * move, Escape or Tab closes and returns focus to the trigger. Touch: the
 * entries are 44px tall and locked ones explain themselves in text.
 */
@Component({
  selector: 'sc-row-menu',
  imports: [ScActionDirective, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button #trigger type="button" scAction tier="tertiary"
            aria-haspopup="menu"
            [attr.aria-expanded]="open()"
            [attr.aria-label]="label()"
            [scTooltip]="label()" scTooltipTier="label"
            [disabled]="disabled()"
            (click)="toggle()"
            (keydown.arrowdown)="$event.preventDefault(); openMenu()">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
        <circle cx="12" cy="5.5" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="12" cy="18.5" r="1.5" />
      </svg>
    </button>
    <ng-template #panel>
      <ul class="rm-panel" role="menu" tabindex="-1" [attr.aria-label]="label()" (keydown)="onKeydown($event)">
        @for (it of items(); track it.id) {
          <li role="none">
            <button type="button" role="menuitem" class="rm-item"
                    [class.rm-hot]="it.tone === 'hot'"
                    [class.rm-collab]="it.tone === 'collab'"
                    [class.rm-danger]="it.tone === 'danger'"
                    [attr.aria-disabled]="it.disabled ? 'true' : null"
                    tabindex="-1"
                    (click)="pick(it)">
              <span>{{ it.label }}</span>
              @if (it.disabled && it.hint) { <small>{{ it.hint }}</small> }
            </button>
          </li>
        }
      </ul>
    </ng-template>
  `,
  styles: [`
    :host { display: inline-flex; }
    .rm-panel {
      margin: 0; padding: 4px; list-style: none; min-width: 200px; max-width: min(320px, calc(100vw - 24px));
      background: var(--sc-bg-1); border: 1px solid var(--sc-border); border-radius: 8px;
      box-shadow: var(--sc-float-shadow);
    }
    .rm-item {
      display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px;
      width: 100%; min-block-size: 44px; padding: 8px 12px; box-sizing: border-box;
      border: 0; border-radius: 4px; background: transparent; color: var(--sc-fg-0);
      font: inherit; text-align: start; cursor: pointer;
    }
    .rm-item small { color: var(--sc-fg-2); font-size: max(13px, var(--sc-fs-floor)); }
    .rm-item:hover:not([aria-disabled='true']), .rm-item:focus-visible { background: color-mix(in srgb, var(--sc-accent) 12%, transparent); }
    .rm-item:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring-inset); }
    .rm-item.rm-hot { color: var(--sc-accent-hot); }
    .rm-item.rm-collab { color: var(--sc-accent-collab); }
    .rm-item.rm-danger { color: var(--sc-danger); }
    .rm-item[aria-disabled='true'] { opacity: 0.55; cursor: not-allowed; }
  `],
})
export class ScRowMenuComponent {
  readonly items = input.required<readonly ScRowMenuItem[]>();
  /** Translated name of the trigger (also its tooltip). */
  readonly label = input.required<string>();
  readonly disabled = input(false);
  readonly picked = output<string>();

  private readonly overlay = inject(Overlay);
  private readonly vcr = inject(ViewContainerRef);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild.required<TemplateRef<unknown>>('panel');
  readonly open = signal(false);
  private ref: OverlayRef | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.ref?.dispose());
  }

  toggle(): void {
    if (this.open()) this.close(true);
    else this.openMenu();
  }

  openMenu(): void {
    if (this.open() || this.disabled()) return;
    const ref = this.overlay.create({
      positionStrategy: this.overlay.position().flexibleConnectedTo(this.trigger().nativeElement).withPositions(PANEL_POSITIONS).withPush(true),
      scrollStrategy: this.overlay.scrollStrategies.close(),
      hasBackdrop: true,
      backdropClass: 'cdk-overlay-transparent-backdrop',
    });
    ref.backdropClick().subscribe(() => this.close(false));
    ref.detachments().subscribe(() => {
      this.open.set(false);
      // The scroll strategy only detaches; without this every such close leaves an empty overlay behind.
      if (this.ref === ref) this.ref = null;
      ref.dispose();
      // A scroll closes the menu too and takes the focused entry with it: the keyboard goes back to the row.
      if (document.activeElement === document.body) this.trigger().nativeElement.focus({ preventScroll: true });
    });
    ref.attach(new TemplatePortal(this.panel(), this.vcr));
    this.ref = ref;
    this.open.set(true);
    queueMicrotask(() => this.menuItems()[0]?.focus({ preventScroll: true }));
  }

  private close(refocus: boolean): void {
    this.ref?.dispose();
    this.ref = null;
    this.open.set(false);
    if (refocus) this.trigger().nativeElement.focus();
  }

  protected pick(it: ScRowMenuItem): void {
    if (it.disabled) return;
    // Focus goes back to the trigger first, so the confirm dialog that follows returns it there.
    this.close(true);
    this.picked.emit(it.id);
  }

  private menuItems(): HTMLElement[] {
    return Array.from(this.ref?.overlayElement.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
  }

  protected onKeydown(ev: KeyboardEvent): void {
    const items = this.menuItems();
    const at = items.indexOf(document.activeElement as HTMLElement);
    switch (ev.key) {
      case 'Escape':
        ev.preventDefault();
        ev.stopPropagation();
        this.close(true);
        return;
      case 'Tab':
        this.close(true);
        return;
      case 'ArrowDown':
        ev.preventDefault();
        items[(at + 1) % items.length]?.focus();
        return;
      case 'ArrowUp':
        ev.preventDefault();
        items[(at - 1 + items.length) % items.length]?.focus();
        return;
      case 'Home':
        ev.preventDefault();
        items[0]?.focus();
        return;
      case 'End':
        ev.preventDefault();
        items[items.length - 1]?.focus();
        return;
    }
  }
}
