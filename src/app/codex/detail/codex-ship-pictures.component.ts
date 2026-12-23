import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { LightboxComponent, type LightboxImage } from '../../shared/lightbox/lightbox.component';
import { firstLoading, type ShipPicture } from './ship-pictures';

/**
 * The ship's pictures in the shared lightbox (#544), opened by a click on the classic hero picture.
 * It starts on the file the page already shows, so it is never blank, and swaps in the large one
 * when that has loaded. The other pictures join the paging once a small file of theirs has loaded:
 * RSI lists files it never rendered, and a dead one must not become an empty page.
 */
@Component({
  selector: 'sc-codex-ship-pictures',
  standalone: true,
  imports: [LightboxComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (image(); as img) {
      <sc-lightbox [image]="img" [pager]="shown().length > 1" (step)="step($event)" (closed)="closed.emit()" />
    }
  `,
})
export class CodexShipPicturesComponent {
  /** The ship's own picture first (`shipPictures`). */
  readonly pictures = input.required<readonly ShipPicture[]>();
  /** The file of the first picture that is on the page. */
  readonly startUrl = input.required<string>();
  readonly closed = output<void>();

  /** Picture id → the small file that loaded. */
  private readonly quick = signal<ReadonlyMap<string, string>>(new Map());
  /** Picture id → the large file that loaded. */
  private readonly large = signal<ReadonlyMap<string, string>>(new Map());
  private readonly asked = new Set<string>();
  private readonly currentId = signal<string | null>(null);

  /** The pictures that exist, in order; the first one is on the page already. */
  protected readonly shown = computed(() => this.pictures().filter((p, i) => i === 0 || this.quick().has(p.id)));

  private readonly current = computed<ShipPicture | null>(() => {
    const shown = this.shown();
    return shown.find((p) => p.id === this.currentId()) ?? shown[0] ?? null;
  });

  protected readonly image = computed<LightboxImage | null>(() => {
    const p = this.current();
    if (!p) return null;
    const url = this.large().get(p.id) ?? this.quick().get(p.id) ?? this.startUrl();
    return { title: p.title, sourceUrl: url, previewUrl: url, originalUrl: p.original };
  });

  constructor() {
    // The list can grow while the lightbox is open (paints and siblings are late reads).
    effect(() => {
      for (const p of this.pictures().slice(1)) this.ask(`quick ${p.id}`, p.quick, p.id, this.quick);
    });
    effect(() => {
      const p = this.current();
      if (p) this.ask(`large ${p.id}`, p.large, p.id, this.large);
    });
  }

  /** Round and round, so the control under the pointer never disappears. */
  protected step(by: -1 | 1): void {
    const shown = this.shown();
    const at = shown.findIndex((p) => p.id === this.current()?.id);
    this.currentId.set(shown[(at + by + shown.length) % shown.length]?.id ?? null);
  }

  private ask(key: string, urls: readonly string[], id: string, into: typeof this.quick): void {
    if (this.asked.has(key)) return;
    this.asked.add(key);
    void firstLoading(urls).then((url) => {
      if (url) untracked(() => into.update((m) => new Map(m).set(id, url)));
    });
  }
}
