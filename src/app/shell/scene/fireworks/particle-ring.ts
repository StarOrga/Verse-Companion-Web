import type { Vec3 } from '../../../verse/pages/briefing/planet/planet-world';
import type { Emit } from './firework-shells';

/** Floats per particle: place, speed, up (3 each), birth, life, drag, fall, size, then two packed colours. */
export const FLOATS = 16;
/** Added to a particle's kind when it stands with the outpost instead of turning with the planet. */
const PINNED = 128;

/** One launch: how many particles it wrote, and when the last of them goes out. */
interface Stretch {
  readonly n: number;
  end: number;
}

/**
 * Everything that is in the air, oldest first, in a ring that grows with the crowd. A particle that
 * still burns is never written over: the ring doubles instead, up to `max`, and gives the memory
 * back once the sky has emptied. Who launches asks for `room` first and waits when there is none.
 */
export class ParticleRing {
  data: Float32Array;
  private bytes: Uint8Array;
  private tail = 0;
  private count = 0;
  private alive: Stretch[] = [];
  /** Parts of `data` written since the last upload. */
  dirty: [number, number][] = [];
  /** `data` was replaced: the whole buffer has to go up again. */
  replaced = false;

  constructor(private readonly base: number, private max: number) {
    this.data = new Float32Array(base * FLOATS);
    this.bytes = new Uint8Array(this.data.buffer);
  }

  get capacity(): number {
    return this.data.length / FLOATS;
  }
  /** Particles in the air (with those that wait for an older launch to end). */
  get used(): number {
    return this.count;
  }
  /** Particles that still fit without touching one that burns. */
  get room(): number {
    return this.max - this.count;
  }

  /** Writes one launch. `place` turns a direction into the frame the particles are kept in. */
  write(clock: number, pinned: boolean, place: (v: Vec3) => Vec3, fill: (emit: Emit) => void): void {
    let n = 0, end = 0;
    const before = this.count;
    fill((q) => {
      if (this.count >= this.capacity && !this.resize(Math.min(this.max, this.capacity * 2))) return;
      const i = (this.tail + this.count) % this.capacity, o = i * FLOATS, f = this.data, b = this.bytes;
      f.set(place(q.p), o);
      f.set(place(q.v), o + 3);
      f.set(place(q.up), o + 6);
      f[o + 9] = clock + q.at;
      f[o + 10] = q.life;
      f[o + 11] = q.k;
      f[o + 12] = q.vt;
      f[o + 13] = q.size;
      const c = (o + 14) * 4;
      for (let j = 0; j < 3; j++) {
        b[c + j] = q.c1[j] * 255;
        b[c + 4 + j] = q.c2[j] * 255;
      }
      b[c + 3] = q.kind + (pinned ? PINNED : 0);
      b[c + 7] = (i * 73) & 255;
      end = Math.max(end, clock + q.at + q.life);
      this.count++;
      n++;
    });
    if (!n) return;
    this.alive.push({ n, end });
    if (this.replaced) return;
    // Launches of one frame lie side by side: they go up as one stretch.
    for (const s of this.spans(before, n)) {
      const last = this.dirty.at(-1);
      if (last && last[1] === s[0]) last[1] = s[1];
      else this.dirty.push(s);
    }
  }

  /** Lets go of the launches that have burnt out, and of the extra memory once hardly anything is left. */
  settle(clock: number): void {
    let gone = 0;
    while (gone < this.alive.length && this.alive[gone].end <= clock) {
      this.tail = (this.tail + this.alive[gone].n) % this.capacity;
      this.count -= this.alive[gone++].n;
    }
    if (gone) this.alive.splice(0, gone);
    if (this.capacity > this.base && this.count < this.base / 2) this.resize(this.base);
  }

  /** Where the living particles stand in `data`: one stretch, or two when they reach over its end. */
  living(): [number, number][] {
    return this.spans(0, this.count);
  }

  /** Sets the clock back by `by` seconds. */
  rebase(by: number): void {
    for (let i = 9; i < this.data.length; i += FLOATS) this.data[i] -= by;
    for (const a of this.alive) a.end -= by;
    this.dirty = [[0, this.capacity]];
  }

  /** The graphics card has no memory for this many: start over, and never grow this far again. */
  retreat(): void {
    this.max = Math.max(this.base, this.capacity / 2);
    this.tail = this.count = 0;
    this.alive = [];
    this.data = new Float32Array(this.base * FLOATS);
    this.bytes = new Uint8Array(this.data.buffer);
    this.dirty = [];
    this.replaced = true;
  }

  /** [from, to) pairs of the `n` particles that start `offset` after the oldest. */
  private spans(offset: number, n: number): [number, number][] {
    if (!n) return [];
    const from = (this.tail + offset) % this.capacity, over = from + n - this.capacity;
    return over > 0 ? [[from, this.capacity], [0, over]] : [[from, from + n]];
  }

  private resize(capacity: number): boolean {
    if (capacity === this.capacity) return false;
    let data: Float32Array;
    try {
      data = new Float32Array(capacity * FLOATS);
    } catch {
      this.max = this.capacity; // no memory for more: from here on launches wait for room
      return false;
    }
    let at = 0;
    for (const [a, b] of this.living()) {
      data.set(this.data.subarray(a * FLOATS, b * FLOATS), at);
      at += (b - a) * FLOATS;
    }
    this.data = data;
    this.bytes = new Uint8Array(data.buffer);
    this.tail = 0;
    this.dirty = [];
    this.replaced = true;
    return true;
  }
}
