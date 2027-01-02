import { Provider, signal } from '@angular/core';
import { PatchTimeline } from '../shared/data-age/data-age';
import { PatchTimelineService } from '../shared/data-age/patch-timeline.service';

/** The LIVE patches a data-age line reads, without the live table: 5.0 since 2026-12-18, 4.10 (dated by 4.10.3) before. */
export const PATCH_DATES: PatchTimeline = {
  patches: [
    { line: '5.0', at: Date.parse('2026-12-18T00:00:00Z'), first: true },
    { line: '4.10', at: Date.parse('2026-11-12T00:00:00Z'), first: false },
  ],
  readAt: Date.parse('2100-01-01T00:00:00Z'),
};

/** For every spec that renders `<sc-data-age>`: the real service asks the cloud project. */
export function providePatchDates(timeline: PatchTimeline | null = PATCH_DATES): Provider {
  return {
    provide: PatchTimelineService,
    useValue: { timeline: signal(timeline), live: signal(timeline?.patches[0]?.line ?? null), ensureLoaded: () => undefined },
  };
}
