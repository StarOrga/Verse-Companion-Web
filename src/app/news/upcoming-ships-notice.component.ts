import { patchLabel } from '../core/patch-label';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { UpcomingShip, UpcomingShipsService, thumbnailCandidates, upcomingRoleLabel } from '../codex/upcoming-ships.service';
import { CodexCategoryIconComponent } from '../codex/codex-category-icon.component';
import { manufacturerCode } from '../codex/holo-manufacturer';
import { AnalyticsService } from '../core/analytics.service';
import { PATH_ICONS } from '../shared/item-path/path-icons';
import { NewsNoticeComponent } from './news-notice.component';
import { PatchNewShipsService } from './patch-new-ships.service';
import { SHIP_TILE_LIMIT, makerAccent, rankAnnounced, withoutPatchShips } from './ship-notice';

type TileSource = 'patch' | 'wished' | 'added';

/** One ship card of the notice, Codex-style: artwork or silhouette, maker, name, role, a tag. */
interface ShipTile {
  readonly key: string;
  readonly source: TileSource;
  readonly name: string;
  readonly maker: string | null;
  readonly role: string | null;
  /** Router link: the Codex page of a ship in the game, the upcoming detail of an announced one. */
  readonly route: readonly string[];
  /** Current artwork candidate, '' when none is (left) → silhouette. */
  readonly src: string;
  /** Manufacturer accent `r, g, b`, null → the app accent. */
  readonly accent: string | null;
  readonly tagKey: string;
  readonly tagParams: Record<string, string | number>;
  readonly wished: boolean;
}

/**
 * Verse News notice for new ships, in two parts:
 *
 *  1. the ships and ground vehicles the LIVE patch brought into the game data
 *     (admin feedback #510, `PatchNewShipsService`) — tiles link to their Codex
 *     page; dismissed per patch;
 *  2. the Codex "Upcoming Ships" list delta (feedback d3fbc023): which ships
 *     appeared on RSI's ship matrix since the user last looked, plus wished
 *     ships whose RSI production status moved (e.g. in-concept → flight-ready).
 *     A ship of part 1 is never repeated here (the matrix feed is cached for
 *     hours and still lists a hull right after the patch brought it).
 *
 * Admin feedback #513: a dismissible notice of the same family as the events one
 * (`sc-news-notice`), with Codex-like ship tiles (RSI artwork or the Codex ship
 * silhouette, manufacturer accent, maker, role) instead of name chips. Order: the
 * patch's ships, then wished ships with a new status, then the newly announced
 * ones ({@link rankAnnounced}); beyond {@link SHIP_TILE_LIMIT} one "+N" tile.
 *
 * The baseline lives in `UpcomingShipsService` (localStorage, preference
 * category). A device that has never loaded the list is seeded silently, so the
 * notice only ever reports real deltas. Dismissing, or visiting the upcoming
 * list, acknowledges it. Renders nothing when there is no delta — no empty box.
 */
@Component({
  selector: 'sc-upcoming-ships-notice',
  standalone: true,
  imports: [RouterLink, TranslatePipe, NewsNoticeComponent, CodexCategoryIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (count() > 0) {
      <sc-news-notice class="notice" kind="ships" [heading]="titleKey() | translate" [sub]="sub()"
                      [link]="'/codex/upcoming'" [dismissLabel]="'news.upcomingShips.dismiss' | translate"
                      (dismissed)="dismiss()">
        <ul class="tiles">
          @for (t of shown(); track t.key) {
            <li class="tile" [attr.data-source]="t.source" [class.wish]="t.wished" [style.--mfr-c]="t.accent ? 'rgb(' + t.accent + ')' : null">
              <a class="tile-a" [routerLink]="t.route" (click)="opened(t)" (auxclick)="opened(t)">
                <span class="art">
                  @if (t.src) {
                    <img [src]="t.src" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" (error)="artFailed(t)" />
                  } @else {
                    <span class="sil" aria-hidden="true"><sc-codex-icon kind="ship" /></span>
                  }
                  <span class="tag">{{ t.tagKey | translate: t.tagParams }}</span>
                </span>
                <span class="txt">
                  @if (t.maker) { <span class="maker">{{ t.maker }}</span> }
                  <span class="nm">
                    @if (t.wished) { <svg class="wish-ico" viewBox="0 0 24 24" aria-hidden="true">@for (d of wishPath; track $index) { <path [attr.d]="d" /> }</svg> }
                    {{ t.name }}
                  </span>
                  @if (t.role) { <span class="role">{{ t.role }}</span> }
                </span>
              </a>
            </li>
          }
          @if (rest() > 0) {
            <li class="tile more"><a class="tile-a more-a" routerLink="/codex/upcoming">{{ 'news.upcomingShips.more' | translate: { count: rest() } }}</a></li>
          }
        </ul>
        @if (patch(); as p) {
          @if (p.editions > 0) {
            <p class="line sub">{{ 'news.upcomingShips.patchEditions' | translate: { count: p.editions } }}</p>
          }
        }
        <a class="cta" routerLink="/codex/upcoming">{{ 'news.upcomingShips.open' | translate }} →</a>
      </sc-news-notice>
    }
  `,
  styles: [`
    :host { display: block; }
    .tiles {
      list-style: none; margin: 0; padding: 0;
      display: grid; gap: 12px;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 180px), 1fr));
    }
    .tile { --mfr-c: var(--sc-accent); min-width: 0; }
    .tile-a {
      position: relative; display: flex; flex-direction: column; height: 100%; box-sizing: border-box; overflow: hidden;
      border: 1px solid var(--sc-border); border-radius: 8px;
      background: color-mix(in srgb, var(--sc-bg-1) 85%, transparent);
      color: var(--sc-fg-0); text-decoration: none;
      transition: border-color 0.18s, transform 0.18s;
    }
    /* ds-ok: the manufacturer accent of the Codex hologram, as the tile's top edge and hover frame. */
    .tile-a::before { content: ''; position: absolute; inset: 0 0 auto 0; height: 2px; z-index: 1; background: var(--mfr-c); opacity: 0.85; }
    .tile-a:hover { border-color: color-mix(in srgb, var(--mfr-c) 60%, var(--sc-border)); }
    .tile-a:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
    .art {
      position: relative; display: grid; place-items: center; aspect-ratio: 16 / 9; overflow: hidden;
      background:
        radial-gradient(80% 90% at 50% 110%, color-mix(in srgb, var(--mfr-c) 22%, transparent), transparent 70%),
        linear-gradient(180deg, var(--sc-bg-0), color-mix(in srgb, var(--sc-bg-1) 70%, var(--sc-bg-0)));
    }
    .art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    /* ds-ok: the Codex ship silhouette as the art fallback, as on the Codex cards. */
    .sil { width: 44%; max-width: 88px; color: color-mix(in srgb, var(--mfr-c) 70%, var(--sc-fg-1)); opacity: 0.8; }
    .sil sc-codex-icon { display: block; width: 100%; }
    .tag {
      position: absolute; top: 8px; left: 8px; z-index: 1; max-width: calc(100% - 16px);
      padding: 2px 8px; border-radius: 999px;
      border: 1px solid color-mix(in srgb, var(--sc-accent) 55%, transparent);
      background: color-mix(in srgb, var(--sc-bg-0) 78%, transparent); backdrop-filter: blur(4px);
      font-family: var(--sc-font-display); font-size: max(0.72rem, var(--sc-fs-floor));
      letter-spacing: 0.08em; text-transform: uppercase; color: var(--sc-accent);
      overflow-wrap: anywhere;
    }
    .tile[data-source='patch'] .tag { border-color: color-mix(in srgb, var(--sc-success) 55%, transparent); color: var(--sc-success); }
    .txt { display: flex; flex-direction: column; gap: 2px; padding: 8px 12px 12px; min-width: 0; }
    .maker {
      font-family: var(--sc-font-display); font-size: max(0.72rem, var(--sc-fs-floor));
      letter-spacing: 0.12em; text-transform: uppercase; color: var(--mfr-c); overflow-wrap: anywhere;
    }
    .nm { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
    .role { font-size: max(0.78rem, var(--sc-fs-floor)); color: var(--sc-fg-2); overflow-wrap: anywhere; }
    .wish-ico { width: 14px; height: 14px; flex: none; fill: color-mix(in srgb, var(--sc-accent) 28%, transparent); stroke: var(--sc-accent); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .tile.wish .tile-a { border-color: color-mix(in srgb, var(--sc-accent) 44%, var(--sc-border)); }
    .more-a {
      align-items: center; justify-content: center; min-height: 88px; padding: 12px;
      border-style: dashed; color: var(--sc-fg-1); font-size: max(0.82rem, var(--sc-fs-floor));
    }
    .more-a::before { display: none; }
    .line { margin: 0; font-size: max(0.82rem, var(--sc-fs-floor)); color: var(--sc-fg-1); }
    .line.sub { color: var(--sc-fg-2); }
    .cta { align-self: flex-start; color: var(--sc-accent); text-decoration: none;
      font-family: var(--sc-font-display); font-size: max(0.72rem, var(--sc-fs-floor)); letter-spacing: 0.06em; text-transform: uppercase; }
    .cta:hover { text-decoration: underline; }
    @media (prefers-reduced-motion: reduce) { .tile-a { transition: none; } }
  `],
})
export class UpcomingShipsNoticeComponent implements OnInit {
  private readonly svc = inject(UpcomingShipsService);
  private readonly patchSvc = inject(PatchNewShipsService);
  private readonly translate = inject(TranslateService);
  private readonly analytics = inject(AnalyticsService);
  private readonly lang = toSignal(this.translate.onLangChange, { initialValue: null });

  /** The LIVE patch's new ships and vehicles, null once dismissed for this patch. */
  readonly patch = this.patchSvc.unseen;
  private readonly patchShips = computed(() => this.patch()?.ships ?? this.patchSvc.data()?.ships ?? []);
  /** Matrix delta minus the ships the patch itself brought (#510: no double report), best first (#513). */
  readonly added = computed(() => {
    const wished = new Set((this.svc.diff().added ?? []).filter((s) => this.svc.isWished(s.id)).map((s) => s.id));
    return rankAnnounced(withoutPatchShips(this.svc.diff().added ?? [], this.patchShips()), wished);
  });
  /** Wished ships whose status moved — minus a patch ship the cached feed still lists (#513). */
  readonly wishedUpdates = computed(() => withoutPatchShips(this.svc.diff().wishedUpdates ?? [], this.patchShips()));
  protected readonly wishPath = PATH_ICONS.wish;
  readonly count = computed(() => (this.patch()?.ships.length ?? 0) + this.added().length + this.wishedUpdates().length);
  /** "New ships & vehicles" while the patch part shows; the upcoming list's name otherwise. */
  readonly titleKey = computed(() => (this.patch() ? 'news.upcomingShips.titlePatch' : 'news.upcomingShips.title'));

  /** Artwork candidates that failed to load, per tile key → index of the next one to try. */
  private readonly artStep = signal<Readonly<Record<string, number>>>({});

  readonly tiles = computed<readonly ShipTile[]>(() => {
    this.lang();
    const step = this.artStep();
    const out: ShipTile[] = [];
    const p = this.patch();
    for (const s of p?.ships ?? []) {
      const key = `p:${s.className}`;
      const art = this.svc.artFor(s.name);
      out.push({
        key, source: 'patch', name: s.name, maker: null, role: null,
        route: ['/codex/ship', s.className], src: art[step[key] ?? 0] ?? '',
        accent: makerAccent(manufacturerCode(s.className)),
        tagKey: 'news.upcomingShips.tagPatch', tagParams: { patch: patchLabel(p!.patch) }, wished: false,
      });
    }
    for (const s of this.wishedUpdates()) out.push(this.announced(s, 'wished', step));
    for (const s of this.added()) out.push(this.announced(s, 'added', step));
    return out;
  });
  readonly shown = computed(() => this.tiles().slice(0, SHIP_TILE_LIMIT));
  readonly rest = computed(() => Math.max(0, this.tiles().length - SHIP_TILE_LIMIT));

  /** The summary beside the head: "Neu mit Alpha 4.5: 5 Schiffe · 2 neue Schiffe in der Schiffsmatrix". */
  readonly sub = computed(() => {
    this.lang();
    const parts: string[] = [];
    const p = this.patch();
    if (p) parts.push(this.translate.instant(p.ships.length === 1 ? 'news.upcomingShips.patchOne' : 'news.upcomingShips.patchMany', { count: p.ships.length, patch: patchLabel(p.patch) }));
    const n = this.added().length;
    if (n) parts.push(this.translate.instant(n === 1 ? 'news.upcomingShips.addedOne' : 'news.upcomingShips.addedMany', { count: n }));
    const w = this.wishedUpdates().length;
    if (w) parts.push(this.translate.instant('news.upcomingShips.wishedUpdated', { count: w }));
    return parts.join(' · ');
  });

  ngOnInit(): void {
    // Silent: the notice is a side dish on the news page, never a spinner. The feed also carries
    // the RSI artwork of the patch's ships, so it loads even without a matrix delta.
    if (!this.svc.feed()) void this.svc.refresh(true);
    void this.patchSvc.ensureLoaded();
  }

  dismiss(): void {
    this.analytics.track('news:notice_close', { notice: 'ships', count: this.count() });
    this.svc.acknowledge();
    this.patchSvc.acknowledge();
  }

  opened(t: ShipTile): void {
    this.analytics.track('news:notice_ship_open', { source: t.source });
  }

  /** The candidate failed (RSI lists derivatives it never rendered): try the next, then the silhouette. */
  artFailed(t: ShipTile): void {
    this.artStep.update((m) => ({ ...m, [t.key]: (m[t.key] ?? 0) + 1 }));
  }

  statusLabel(ship: Pick<UpcomingShip, 'productionStatus'>): string {
    const s = (ship.productionStatus ?? '').toLowerCase();
    if (s === 'in-concept' || s === 'in concept') return 'codex.upcoming.status.concept';
    if (s === 'flight-ready' || s === 'flight ready') return 'codex.upcoming.status.flightReady';
    return ship.productionStatus ?? '';
  }

  private announced(s: UpcomingShip, source: 'wished' | 'added', step: Readonly<Record<string, number>>): ShipTile {
    const key = `${source[0]}:${s.id}`;
    const art = thumbnailCandidates(s);
    const roleRaw = s.focus || s.type;
    const status = source === 'wished' && s.productionStatus ? this.statusLabel(s) : '';
    return {
      key, source, name: s.name, maker: s.manufacturer,
      role: roleRaw ? upcomingRoleLabel(roleRaw, (k) => this.translate.instant(k)) : null,
      route: ['/codex/upcoming', s.id], src: art[step[key] ?? 0] ?? '',
      accent: makerAccent(s.manufacturerCode),
      tagKey: status || 'news.upcomingShips.tagAdded', tagParams: {}, wished: this.svc.isWished(s.id),
    };
  }
}
