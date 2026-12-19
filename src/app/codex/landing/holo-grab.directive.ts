import { DestroyRef, Directive, ElementRef, NgZone, afterNextRender, effect, inject, input, output, untracked } from '@angular/core';
import { OFFSCREEN_ATTR } from '../../shared/pause-offscreen.directive';
import { HoloSpinState, createSpin, dragSpin, releaseSpin, spinYaw, stepSpin } from './holo-spin';
import { HOLO_FIT_BASE, HoloFitCurve, fitZoomAt, orbitRadius } from '../holo-fit';

/** The part of model-viewer this directive drives. */
interface TurntableViewer extends HTMLElement {
  loaded?: boolean;
  cameraOrbit?: string;
  resetTurntableRotation?: (theta?: number) => void;
}

/** Wait after the hull appeared before the turn starts (model-viewer's auto-rotate-delay of the holo view). */
const SPIN_DELAY_MS = 2200;
/** A touch has to travel this far sideways before it turns the hull (px): a tap or a scroll never does. */
const TOUCH_SLOP = 6;
/** A drag across the whole hologram box turns the hull by half a turn / tilts it by a quarter. */
const YAW_PER_BOX = Math.PI;
const PITCH_PER_BOX = Math.PI / 2;
const CLASS_GRABBING = 'sc-grabbing';

/**
 * Hand turntable for the landing's 3D hull (admin feedback #492): a mouse
 * over the hull holds the turn, a drag (mouse, pen or touch) turns and tilts
 * it, and when the pointer is gone the hand-made offset springs home while the
 * axis turn speeds up again ({@link stepSpin}). Touch has no hover: a tap does
 * nothing, a sideways swipe turns the hull and a vertical one still scrolls.
 *
 * Pointer input and the frame loop run outside Angular's zone and touch only
 * the model-viewer element and two classes on the host — no change detection
 * per frame. `held` emits (in the zone) only when the hold flips, so the
 * landing can hold its item rotation meanwhile.
 */
@Directive({ selector: '[scHoloGrab]', standalone: true, host: { '[class.sc-grab]': 'enabled()' } })
export class HoloGrabDirective {
  /** The hull is a 3D model (a flat silhouette has nothing to turn). */
  readonly enabled = input(false, { alias: 'scHoloGrab' });
  /** Reduced motion: no axis turn, a drag still turns, and the release goes home at once. */
  readonly still = input(false, { alias: 'scHoloGrabStill' });
  /**
   * The hull's fit zoom per camera polar angle (the viewer's `holoFitted`): a
   * tilt that would push the hull past the canvas edge backs the camera off
   * just as far, and comes closer again on the way home (admin feedback #499).
   */
  readonly fit = input<HoloFitCurve | null>(null, { alias: 'scHoloGrabFit' });
  readonly held = output<boolean>({ alias: 'scHoloGrabHeld' });

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly state: HoloSpinState = createSpin();

  private viewer: TurntableViewer | null = null;
  private offscreenHost: Element | null = null;
  private raf = 0;
  private last = 0;
  private bornAt = 0;
  private shownYaw = Number.NaN;
  private shownPitch = 0;
  /** Rest camera orbit of the viewer, split once per drag: theta, phi (deg), radius. */
  private restTheta = '';
  private restPhi = 0;
  private restRadius = '';
  /** The rest radius as a number when it is a percentage (NaN otherwise: the fit then leaves it alone). */
  private restRadiusPct = Number.NaN;

  private hover = false;
  private dragId: number | null = null;
  private dragging = false;
  private startX = 0;
  private startY = 0;
  private lastX = 0;
  private lastY = 0;
  private isHeld = false;

  private wired = false;
  /** A model-viewer inside has loaded its hull (until it is gone again). */
  private hasModel = false;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof requestAnimationFrame !== 'function') return;
      this.bornAt = performance.now();
      this.offscreenHost = this.el.closest('[scPauseOffscreen]');
      this.zone.runOutsideAngular(() => {
        const el = this.el;
        el.addEventListener('pointerenter', this.onEnter);
        el.addEventListener('pointerleave', this.onLeave);
        el.addEventListener('pointerdown', this.onDown);
        el.addEventListener('pointermove', this.onMove);
        el.addEventListener('pointerup', this.onUp);
        el.addEventListener('pointercancel', this.onUp);
        el.addEventListener('lostpointercapture', this.onUp);
        // model-viewer's load does not bubble: caught on the way down. Only a loaded hull starts the loop.
        el.addEventListener('load', this.onLoad, true);
      });
      this.wired = true;
      this.syncLoop();
    });
    // The loop runs only while there is a 3D hull to turn.
    effect(() => {
      this.enabled();
      untracked(() => this.syncLoop());
    });
    destroyRef.onDestroy(() => {
      this.wired = false;
      this.syncLoop();
      const el = this.el;
      el.removeEventListener('pointerenter', this.onEnter);
      el.removeEventListener('pointerleave', this.onLeave);
      el.removeEventListener('pointerdown', this.onDown);
      el.removeEventListener('pointermove', this.onMove);
      el.removeEventListener('pointerup', this.onUp);
      el.removeEventListener('pointercancel', this.onUp);
      el.removeEventListener('lostpointercapture', this.onUp);
      el.removeEventListener('load', this.onLoad, true);
    });
  }

  private readonly onLoad = (e: Event): void => {
    if ((e.target as Element | null)?.localName !== 'model-viewer') return;
    this.hasModel = true;
    this.syncLoop();
  };

  private syncLoop(): void {
    const run = this.wired && this.enabled() && this.hasModel;
    if (run && !this.raf) {
      this.last = 0;
      this.zone.runOutsideAngular(() => (this.raf = requestAnimationFrame(this.frame)));
    } else if (!run && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    if (!(this.wired && this.enabled()) && (this.hover || this.dragging)) {
      // The hull turned flat under the pointer: nothing is held any more.
      this.hover = this.dragging = false;
      this.dragId = null;
      this.el.classList.remove(CLASS_GRABBING);
      this.syncHold();
    }
  }

  private readonly onEnter = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse' || !this.enabled()) return;
    this.hover = true;
    this.syncHold();
  };

  private readonly onLeave = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse') return;
    this.hover = false;
    // A drag that left the box keeps the hull until the button comes up.
    if (!this.dragging) this.syncHold();
  };

  private readonly onDown = (e: PointerEvent): void => {
    if (!this.enabled() || this.dragId !== null || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this.dragId = e.pointerId;
    this.startX = this.lastX = e.clientX;
    this.startY = this.lastY = e.clientY;
    // A mouse or pen grabs at once; a touch only once it travels sideways (onMove).
    if (e.pointerType !== 'touch') {
      e.preventDefault();
      this.beginDrag(e.pointerId);
    }
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.dragId) return;
    if (!this.dragging) {
      const dx = e.clientX - this.startX;
      const dy = e.clientY - this.startY;
      if (Math.abs(dx) < TOUCH_SLOP || Math.abs(dx) < Math.abs(dy)) return;
      this.beginDrag(e.pointerId);
    }
    const box = this.el.getBoundingClientRect();
    const w = box.width > 0 ? box.width : 1;
    const h = box.height > 0 ? box.height : 1;
    // Grab the near side: right turns its face to the right, down shows more of the top.
    dragSpin(this.state, ((e.clientX - this.lastX) / w) * YAW_PER_BOX, ((e.clientY - this.lastY) / h) * PITCH_PER_BOX);
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.dragId) return;
    // pointerup releases the capture by itself; its lostpointercapture then finds no drag.
    this.dragId = null;
    if (!this.dragging) return;
    this.dragging = false;
    this.el.classList.remove(CLASS_GRABBING);
    releaseSpin(this.state);
    // Let go outside the box: no pointerleave follows a captured drag in every browser.
    if (e.pointerType === 'mouse') {
      const r = this.el.getBoundingClientRect();
      this.hover = e.type === 'pointerup' && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    }
    this.syncHold();
  };

  private beginDrag(pointerId: number): void {
    this.dragging = true;
    try {
      this.el.setPointerCapture(pointerId);
    } catch {
      // The pointer is already gone (a cancelled touch): the drag ends with its pointerup/cancel.
    }
    this.el.classList.add(CLASS_GRABBING);
    this.readRest();
    this.syncHold();
  }

  /** Emits `held` when hover or drag flip it (into the zone, rare). */
  private syncHold(): void {
    const held = this.hover || this.dragging;
    if (held === this.isHeld) return;
    this.isHeld = held;
    this.zone.run(() => this.held.emit(held));
  }

  /** The viewer's rest orbit ("215deg 75deg 168%"): the tilt is written on top of it. */
  private readRest(): void {
    const v = this.findViewer();
    const parts = (v?.getAttribute('camera-orbit') ?? '').trim().split(/\s+/);
    const phi = parseFloat(parts[1] ?? '');
    if (parts.length !== 3 || !/deg$/.test(parts[1]) || !Number.isFinite(phi)) {
      this.restTheta = '';
      return;
    }
    this.restTheta = parts[0];
    this.restPhi = phi;
    this.restRadius = parts[2];
    this.restRadiusPct = /%$/.test(parts[2]) ? parseFloat(parts[2]) : Number.NaN;
  }

  /**
   * Orbit radius for a tilt to `phiDeg`: the rest radius, or further out when
   * the hull's fit at that angle needs it. Continuous in the tilt, so the zoom
   * moves as gently as the tilt (and model-viewer's interpolation-decay eases
   * it on top); with reduced motion the tilt snaps home and so does the zoom.
   */
  private radiusFor(phiDeg: number): string {
    const rest = this.restRadiusPct;
    const fit = this.fit();
    if (!fit || !Number.isFinite(rest)) return this.restRadius;
    const need = orbitRadius(HOLO_FIT_BASE, fitZoomAt(fit, phiDeg));
    return need > rest ? `${need.toFixed(1)}%` : this.restRadius;
  }

  private findViewer(): TurntableViewer | null {
    if (this.viewer?.isConnected) return this.viewer;
    const v = this.el.querySelector<TurntableViewer>('model-viewer');
    if (v !== this.viewer) {
      this.viewer = v;
      this.shownYaw = Number.NaN;
      this.shownPitch = 0;
    }
    return v;
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    // Out of view: nothing is drawn, so nothing is stepped (and the next frame does not jump).
    if (this.offscreenHost?.hasAttribute(OFFSCREEN_ATTR)) {
      this.last = 0;
      return;
    }
    const v = this.findViewer();
    if (!v) {
      // The hull is gone (a fallback to the silhouette): the loop waits for the next load.
      this.hasModel = false;
      this.syncLoop();
      return;
    }
    if (!v.loaded || typeof v.resetTurntableRotation !== 'function') {
      this.last = 0;
      return;
    }
    const dt = this.last ? (now - this.last) / 1000 : 0;
    this.last = now;
    const still = this.still();
    stepSpin(this.state, dt, this.hover || this.dragging, !still && now - this.bornAt >= SPIN_DELAY_MS, still);
    const yaw = spinYaw(this.state);
    if (yaw !== this.shownYaw) {
      v.resetTurntableRotation(yaw);
      this.shownYaw = yaw;
    }
    this.writePitch(v);
  };

  /**
   * Tilt through the camera's polar angle, backing the camera off where the
   * tilted hull would leave the canvas; only while the tilt differs from the
   * rest orbit, so a steady turn writes nothing.
   */
  private writePitch(v: TurntableViewer): void {
    const pitch = this.state.pitch;
    if (pitch === this.shownPitch) return;
    if (pitch !== 0 && Math.abs(pitch - this.shownPitch) < 0.0005) return;
    this.shownPitch = pitch;
    if (pitch === 0) {
      // Home: the viewer's own orbit attribute again (it follows the zoom).
      const rest = v.getAttribute('camera-orbit');
      if (rest) v.cameraOrbit = rest;
      return;
    }
    if (!this.restTheta) return;
    const phi = this.restPhi - (pitch * 180) / Math.PI;
    v.cameraOrbit = `${this.restTheta} ${phi.toFixed(2)}deg ${this.radiusFor(phi)}`;
  }
}
