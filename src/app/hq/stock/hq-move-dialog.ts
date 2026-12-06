import { Injectable, inject } from '@angular/core';
import { Overlay } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { HqMoveDialogComponent, type MoveEntry } from './hq-move-dialog.component';

/** Opens the "Move" dialog (HQ redesign C1) in a CDK overlay; resolves `true` when at least one entry moved. */
@Injectable({ providedIn: 'root' })
export class HqMoveDialog {
  private readonly overlay = inject(Overlay);
  private isOpen = false;

  open(entries: readonly MoveEntry[], places: readonly string[]): Promise<boolean> {
    if (this.isOpen || entries.length === 0) return Promise.resolve(false);
    this.isOpen = true;
    const overlayRef = this.overlay.create({
      hasBackdrop: false,
      panelClass: 'sc-dialog-pane',
      positionStrategy: this.overlay.position().global(),
      scrollStrategy: this.overlay.scrollStrategies.block(),
      disposeOnNavigation: true,
    });
    const ref = overlayRef.attach(new ComponentPortal(HqMoveDialogComponent));
    ref.setInput('entries', entries);
    ref.setInput('places', places);
    ref.changeDetectorRef.detectChanges();
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (value: boolean) => {
        if (settled) return;
        settled = true;
        this.isOpen = false;
        closedSub.unsubscribe();
        detachSub.unsubscribe();
        overlayRef.dispose();
        resolve(value);
      };
      const closedSub = ref.instance.closed.subscribe((v) => finish(v));
      const detachSub = overlayRef.detachments().subscribe(() => finish(false));
    });
  }
}
