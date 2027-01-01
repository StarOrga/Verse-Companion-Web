import { ChangeDetectionStrategy, Component, DOCUMENT, DestroyRef, ElementRef, NgZone, ViewEncapsulation, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { BriefingPlanetComponent } from '../../verse/pages/briefing/briefing-planet.component';
import { BriefingStationComponent } from '../../verse/pages/briefing/briefing-station.component';
import { BriefingHqBaseComponent } from '../../verse/pages/briefing/briefing-hq-base.component';
import { BriefingSkyComponent } from '../../verse/pages/briefing/briefing-sky.component';
import { explorerLit } from '../../verse/pages/briefing/briefing.model';
import { VerseApiService } from '../../verse/data/verse-api.service';
import { STARS_PER_PATCH, defaultPatch } from '../../verse/starmap/starmap.model';
import { ShellChromeService, introBeatCss } from '../fusion-bar/shell-chrome.service';
import { SceneBodiesComponent } from './scene-bodies.component';
import { SceneFireworksComponent } from './fireworks/scene-fireworks.component';
import { isNewYearShow } from './fireworks/new-year';
import { PosterKind, pagePosterSlot, posterUrl } from '../../verse/pages/briefing/bodies/body-posters';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationSkipped, NavigationStart, Router } from '@angular/router';
import { BetaService } from '../../core/beta.service';
import { ScreenSpanService } from '../../core/screen-span';
import { SlowMotionService } from '../../core/slow-motion.service';
import { AmbientMotionService } from '../../core/ambient-motion.service';
import {
  CameraPose,
  POSES,
  SCENE_COVER_VEIL,
  SCENE_EXIT_MS,
  SCENE_FADE_OUT_SHARE,
  SCENE_FLIGHT_MS,
  SCENE_OBJECTS,
  SCENE_PUSH_MS,
  SCENE_PUSH_VEIL,
  SCENE_PUSH_ZOOM,
  ScenePoseId,
  doorRects,
  sceneFrame,
  exitsHq,
  isHqPose,
  sceneTargetOf,
  starmapCarry,
  zoomAbout,
} from './scene.model';
import { SceneCameraService } from './scene-camera.service';
import { SPARKLE_COUNT, StarSparkle } from './star-sparkle';
import { DeferErrorComponent } from '../../shared/defer-error/defer-error.component';

/** How long the scene's ignite from black runs on a full entrance (sky 0–0.9 s, world 0.2–1.6 s, mock d5-pb-main-fadein). */
const IGNITE_MS = 1700;

/**
 * Longest the door pieces stay empty while their posters load; past it they show their CSS art
 * (the poster still replaces it once decoded). A cold load decodes all three in ~100-300 ms.
 */
export const SCENE_POSTER_CAP_MS = 1500;

/**
 * The door pieces' planets, as scene-bodies.component's SCENE_BODY_OF (not imported from there:
 * that file is in the deferred layer and has to stay out of the main bundle).
 */
const POSTER_OF: Readonly<Record<'news' | 'patches' | 'gallery', PosterKind>> = { news: 'crusader', patches: 'arccorp', gallery: 'microtech' };

/** How often an open page looks whether New Year's has begun or ended. */
const NEW_YEAR_CHECK_MS = 60_000;

/** Marker on `<html>` while the scene is on: the VERSE FLIGHT styles keep it out of every View Transition snapshot. */
export const SCENE_HTML_ATTR = 'data-sc-scene';

/**
 * `<sc-shell-scene>` — the app's background (beta `shell` only; renders
 * nothing otherwise): one world, one camera (`SceneCameraService`). Every
 * route is a pose (`sceneTargetOf`); a navigation flies the camera on a
 * straight path from wherever it stands — 1100 ms between named poses, a
 * 700 ms push-in towards the clicked element for a page below its pose's page
 * (back pulls out again), a retarget from the current pose when the user
 * clicks on mid-flight. The flight starts on NavigationStart, so the camera is
 * already moving while the page loads; a cancelled navigation flies back.
 * Objects that do not belong to the target pose fade during the flight.
 * Reduced motion: a 420 ms crossfade instead of any flight.
 */
@Component({
  selector: 'sc-shell-scene',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DeferErrorComponent, BriefingPlanetComponent, BriefingStationComponent, BriefingHqBaseComponent, BriefingSkyComponent, SceneBodiesComponent, SceneFireworksComponent],
  templateUrl: './shell-scene.component.html',
  styleUrl: './shell-scene.component.scss',
  // Global on purpose: it has to clear body's background (see the stylesheet); every rule is scoped by the host class.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'sc-shell-scene', 'aria-hidden': 'true' },
})
export class ShellSceneComponent {
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  readonly on = inject(BetaService).isEnabled('shell');
  private readonly verseApi = inject(VerseApiService);
  /** The Sternkarte piece: the current patch's real constellation, as the hub draws it (read only: the scene loads nothing). */
  readonly starFig = computed(() => {
    const st = this.verseApi.explorer();
    const p = st ? defaultPatch(st) : null;
    if (!p?.constellation?.points) return null;
    return { points: p.constellation.points, lit: Math.min(STARS_PER_PATCH, p.starCount ?? 0), litSet: explorerLit(p) };
  });
  readonly cam = inject(SceneCameraService);
  private readonly skyEl = viewChild<ElementRef<HTMLElement>>('sky');
  private readonly worldEl = viewChild<ElementRef<HTMLElement>>('world');
  private readonly motion = inject(AmbientMotionService);
  private readonly slow = inject(SlowMotionService);
  private readonly span = inject(ScreenSpanService);
  private readonly zone = inject(NgZone);
  private readonly chrome = inject(ShellChromeService);
  private sparkle: StarSparkle | null = null;

  /**
   * The full entrance of a bare-domain visit (the shell announced it at boot): the camera stands at
   * `POSES.entrance` from the very first frame and the scene ignites from black (stars, then the
   * world) — the hub dollies it in from there, so nothing ever shows the final pose first (D3).
   */
  readonly igniting = signal(false);
  /** The last flight left a pose that already showed the HQ outpost (HQ, the hub itself). */
  private readonly fromOutpost = signal(false);
  /**
   * The HQ outpost joins the hub's staged build (#371) instead of standing there with the world:
   * on the full entrance it arrives with its beacon (briefing-beacons, 4.45 s; 'hold' = announced,
   * not started yet, it stands at its hidden first frame like the main header), on a menu switch
   * with the beacons and Patches ('nav', at the hub's `outpostAtMs`). Coming from a pose that
   * showed it already, it stays. null = no staged build.
   */
  readonly intro = computed<'hold' | 'play' | 'nav' | null>(() => {
    const h = this.chrome.heroIntro();
    if (h?.full) return h.hold ? 'hold' : 'play';
    return h?.outpostAtMs !== undefined && !this.fromOutpost() ? 'nav' : null;
  });
  /** Menu switch: when the outpost starts its fade, as a CSS delay. */
  readonly outpostAt = computed(() => introBeatCss(this.chrome.heroIntro()?.outpostAtMs));
  /** A reload of the hub: the outpost waits for the hub's calm fade-in ('wait') and fades in with it ('in'). */
  readonly calm = computed(() => this.chrome.hubCalm());
  /** The pieces' body canvases show until the engine drew each once (scene-bodies.component). */
  readonly warming = signal(true);

  /**
   * The door pieces' posters (body-posters.ts): the engine's own first frame of each planet, so the
   * live planet takes over without a visible change. 'wait' = still decoding (the pieces stay empty,
   * up to SCENE_POSTER_CAP_MS), 'ready' = the posters show, 'art' = none came in time or they failed
   * (the CSS art shows, the posters still replace it once decoded).
   */
  readonly posters = signal<'wait' | 'ready' | 'art'>('wait');
  /** This page's poster per piece, as CSS urls. */
  private readonly posterVars: Readonly<Record<string, string>> = (() => {
    const slot = pagePosterSlot();
    const out: Record<string, string> = {};
    for (const [door, kind] of Object.entries(POSTER_OF)) out[`--poster-${door}`] = `url(${posterUrl(kind, slot)})`;
    return out;
  })();

  /** Where the camera stands for the current URL (pose + push depth). */
  private at = sceneTargetOf(this.router.url);
  /** Last pointer-down in vw (the push-in aims there); null = centre of the view. */
  private pointer: { x: number; y: number } | null = null;

  /** The doors' pieces ride along with the camera while it leaves the hub (G1: one object, a camera move). */
  readonly carry = signal(false);
  private carryToken = 0;

  /**
   * The live planet parks while the pose hides it (admin, the Verse sub-pages): once the fade-out
   * flight is over, so the planet keeps riding the camera while it is still visible; it wakes at
   * once when a pose shows it again. Under the HQ star chart it stays in view as a still picture: it
   * parks when the camera stands and wakes with the next flight, so it rides every move.
   */
  readonly planetParked = signal(false);
  private readonly chartOver = computed(() => this.cam.covered() && isHqPose(this.cam.target()));
  private readonly planetRests = computed(
    () => !(POSES[this.cam.target()].show.planet ?? 0) || (this.chartOver() && !this.cam.flying() && this.cam.planetState() !== 'pending'),
  );
  private parkTimer: ReturnType<typeof setTimeout> | null = null;

  /** New Year's fireworks over the big planet (easter egg, fireworks/new-year.ts); never under reduced motion. */
  readonly newYear = signal(isNewYearShow(new Date()) && !this.cam.reducedMotion());
  /** They play on the hub only, and wait for its entrance to be over. */
  readonly fireworksPlay = computed(() => this.cam.target() === 'verse' && !this.cam.covered() && !this.igniting() && !this.chrome.heroIntro()?.full);

  /** The live planet reports in (G1): the CSS planet steps back, the hub's entrance may go on. */
  onPlanet(state: 'drawn' | 'failed'): void {
    this.cam.planetState.set(state);
  }

  /** Object opacities and veil as custom properties (the stylesheet transitions them over the flight). */
  readonly vars = computed(() => {
    const def = POSES[this.cam.target()];
    const move = this.cam.moveMs();
    const veil = this.chartOver() ? Math.max(def.veil, SCENE_COVER_VEIL) : def.veil;
    const out: Record<string, string | number> = {
      '--scene-veil': Math.min(0.8, veil + (this.cam.pushed() ? SCENE_PUSH_VEIL : 0)),
      '--scene-move': `${move}ms`,
      ...this.posterVars,
    };
    // What the target pose shows fades in over the whole flight; everything else is gone by mid-flight (D7).
    for (const o of SCENE_OBJECTS) {
      const v = def.show[o] ?? 0;
      out[`--o-${o}`] = v;
      out[`--f-${o}`] = `${v > 0 ? move : Math.round(move * SCENE_FADE_OUT_SHARE)}ms`;
    }
    // The doors' pieces stand under the hub's doors (its lent layout).
    const doors = doorRects(this.cam.verseAnchors());
    for (const [d, r] of Object.entries(doors)) {
      out[`--r-${d}-x`] = `${r[0].toFixed(3)}vw`;
      out[`--r-${d}-y`] = `${r[1].toFixed(3)}vw`;
      out[`--r-${d}-s`] = `${r[2].toFixed(3)}vw`;
    }
    const map = starmapCarry(this.cam.verseAnchors());
    out['--carry-map-at'] = `${map.x.toFixed(3)}vw ${map.y.toFixed(3)}vw`;
    out['--carry-map-s'] = map.s.toFixed(3);
    return out;
  });

  constructor() {
    const root = this.document.documentElement;
    effect(() => {
      const hidden = this.planetRests();
      const ms = this.cam.moveMs();
      untracked(() => {
        if (this.parkTimer !== null) clearTimeout(this.parkTimer);
        this.parkTimer = null;
        if (!hidden) {
          this.planetParked.set(false);
          return;
        }
        this.zone.runOutsideAngular(() => {
          this.parkTimer = setTimeout(() => {
            this.parkTimer = null;
            this.zone.run(() => this.planetParked.set(true));
          }, ms + 120);
        });
      });
    });
    // The entrance ended without its dolly (skipped before it started, or no hub took the announced
    // entrance over): the camera leaves the depth for the hub's pose instead of staying out there.
    effect(() => {
      const intro = this.chrome.heroIntro();
      untracked(() => {
        if (!intro?.full && this.cam.isHeld() && this.cam.target() === 'verse') void this.cam.flyTo('verse', { durationMs: 600 });
      });
    });
    // A wide window: the picture keeps its shape (SceneFrame). Read before the scene first stands.
    const measureFrame = (): void => {
      const v = this.document.defaultView;
      if (v) this.cam.setFrame(sceneFrame(v.innerWidth, v.innerHeight, this.span.insets()));
    };
    measureFrame();
    this.zone.runOutsideAngular(() => this.document.defaultView?.addEventListener('resize', measureFrame));
    const subs = this.router.events.subscribe((e) => {
      if (e instanceof NavigationStart) this.go(e.url);
      else if (e instanceof NavigationCancel || e instanceof NavigationError || e instanceof NavigationSkipped) this.go(this.router.url);
      else if (e instanceof NavigationEnd) this.go(e.urlAfterRedirects);
    });
    const onDown = (e: PointerEvent) => {
      const w = this.document.defaultView?.innerWidth || 1;
      this.pointer = { x: (e.clientX / w) * 100, y: (e.clientY / w) * 100 };
    };
    this.zone.runOutsideAngular(() => this.document.addEventListener('pointerdown', onDown, { capture: true, passive: true }));
    // Once, when the scene first shows (the shell beta may be switched on later in the session).
    let postersAsked = false;
    effect(() => {
      if (!this.on() || postersAsked) return;
      postersAsked = true;
      untracked(() => this.loadPosters());
    });
    const newYearTimer = this.zone.runOutsideAngular(() =>
      setInterval(() => {
        const on = isNewYearShow(new Date()) && !this.cam.reducedMotion();
        if (on !== this.newYear()) this.zone.run(() => this.newYear.set(on));
      }, NEW_YEAR_CHECK_MS),
    );
    const stopMotion = this.motion.onChange((running) => (running ? this.sparkle?.resume() : this.sparkle?.pause()));
    const stopSlow = this.cam.reducedMotion() ? null : this.slow.start();
    let detach: (() => void) | null = null;
    inject(DestroyRef).onDestroy(() => {
      if (this.parkTimer !== null) clearTimeout(this.parkTimer);
      clearInterval(newYearTimer);
      subs.unsubscribe();
      this.document.removeEventListener('pointerdown', onDown, { capture: true });
      this.document.defaultView?.removeEventListener('resize', measureFrame);
      stopMotion();
      stopSlow?.();
      this.sparkle?.stop();
      detach?.();
      root.removeAttribute(SCENE_HTML_ATTR);
    });
    effect(() => {
      const sky = this.skyEl()?.nativeElement;
      const world = this.worldEl()?.nativeElement;
      untracked(() => {
        detach?.();
        detach = null;
        this.sparkle?.stop();
        this.sparkle = null;
        if (!sky || !world) {
          root.removeAttribute(SCENE_HTML_ATTR);
          return;
        }
        root.setAttribute(SCENE_HTML_ATTR, '');
        const entrance = this.at.pose === 'verse' && this.at.depth === 0 && this.chrome.heroIntro()?.full === true && !this.cam.reducedMotion();
        detach = this.cam.attach(world, sky, this.at.pose, entrance ? this.cam.camOf('entrance') : undefined);
        if (entrance) this.ignite();
        this.cam.pushed.set(this.at.depth > 0);
        if (this.cam.reducedMotion() || typeof sky.animate !== 'function') return;
        this.sparkle = this.zone.runOutsideAngular(() => new StarSparkle(sky, SPARKLE_COUNT, Math.random, (a) => this.slow.adopt(a)));
        if (!this.motion.running()) this.sparkle.pause();
      });
    });
  }

  /** Decodes the three posters off the main thread; the pieces show them only once all are decoded. */
  private loadPosters(): void {
    const view = this.document.defaultView;
    if (!view || typeof view.Image !== 'function') return this.posters.set('art');
    const slot = pagePosterSlot();
    const decode = (kind: PosterKind): Promise<void> => {
      const img = new view.Image();
      img.decoding = 'async';
      img.src = posterUrl(kind, slot);
      return img.decode();
    };
    this.zone.runOutsideAngular(() => {
      const cap = setTimeout(() => this.zone.run(() => this.posters.update((s) => (s === 'wait' ? 'art' : s))), SCENE_POSTER_CAP_MS);
      Promise.all(Object.values(POSTER_OF).map(decode)).then(
        () => this.zone.run(() => this.posters.set('ready')),
        () => this.zone.run(() => this.posters.set('art')),
      ).finally(() => clearTimeout(cap));
    });
  }

  private ignite(): void {
    this.igniting.set(true);
    this.zone.runOutsideAngular(() => setTimeout(() => this.zone.run(() => this.igniting.set(false)), IGNITE_MS));
  }

  /** One navigation step: fly to the URL's pose (exposed for the spec). */
  go(url: string): void {
    const next = sceneTargetOf(url);
    const prev = this.at;
    if (next.pose === prev.pose && next.depth === prev.depth) return;
    this.at = next;
    this.fromOutpost.set((POSES[prev.pose].show.hqst ?? 0) > 0);
    const base = this.cam.camOf(next.pose);
    // Deeper than before: push in towards the click; shallower or a new pose: the pose itself (pull-out).
    const pushIn = next.depth > 0 && (next.pose !== prev.pose || next.depth > prev.depth);
    const dest: CameraPose = next.depth > 0 ? (pushIn ? this.pushPose(base) : this.cam.current()) : base;
    // Out of the HQ: first off the surface, then across; a new click on the way out keeps going out first.
    const via = exitsHq(prev.pose, next.pose) || (this.cam.outbound() && exitsHq('hq', next.pose)) ? this.cam.camOf('verse') : undefined;
    const ms = via ? SCENE_EXIT_MS : next.pose !== prev.pose ? SCENE_FLIGHT_MS : SCENE_PUSH_MS;
    this.pointer = null;
    // Leaving the hub: its doors go with the page, the scene's pieces under them carry on with the camera.
    const token = ++this.carryToken;
    const carry = prev.pose === 'verse' && next.pose !== 'verse' && !this.cam.reducedMotion();
    const apply = (): void => {
      this.cam.pushed.set(next.depth > 0);
      this.carry.set(carry);
    };
    const flight = this.flyNamed(next.pose, dest, ms, next.depth > 0 && next.pose === prev.pose && !pushIn, apply, via);
    void flight.then(() => {
      if (token === this.carryToken) this.carry.set(false);
    });
  }

  private flyNamed(pose: ScenePoseId, dest: CameraPose, ms: number, stay: boolean, apply: () => void, via?: CameraPose): Promise<void> {
    if (stay) {
      // Sideways between two detail pages: the camera stays pushed in.
      this.cam.target.set(pose);
      apply();
      return Promise.resolve();
    }
    return this.cam.flyTo(dest, {
      durationMs: ms,
      via,
      apply: () => {
        this.cam.target.set(pose);
        apply();
      },
    });
  }

  private pushPose(base: CameraPose): CameraPose {
    const w = this.document.defaultView;
    const px = this.pointer?.x ?? 50;
    const py = this.pointer?.y ?? (w ? ((w.innerHeight / (w.innerWidth || 1)) * 100) / 2 : 28);
    return zoomAbout(base, SCENE_PUSH_ZOOM, px, py);
  }
}
