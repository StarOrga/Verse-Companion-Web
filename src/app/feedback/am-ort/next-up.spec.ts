import type { FeedbackMessage, FeedbackRow } from '../../admin/feedback/feedback.types';
import { WorkSpan, lookAgain, nextUp, remainingMs, workSpans, workStart } from './next-up';
import { boardTopics } from './panel-topics';

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.parse('2026-12-30T12:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();

function row(id: string, over: Partial<FeedbackRow> = {}): FeedbackRow {
  return {
    id, seq: 1, author_id: 'a', origin: 'human', source: 'admin', body: id, summary: id, status: 'open', ship_ref: null, processing_note: null,
    created_at: iso(NOW - HOUR), updated_at: iso(NOW - HOUR), shipped_at: null, processed_at: null,
    author: { display_name: null, username: id, role: 'admin' }, ...over,
  } as FeedbackRow;
}
const say = (at: number, system = false): FeedbackMessage => ({ id: `m${at}`, feedback_id: 'x', author_id: null, is_system: system, body: 'x', created_at: iso(at), author: null });
/** Finished topics of one kind that took this many hours each. */
const took = (hours: number[], complex = false): WorkSpan[] => hours.map((h) => ({ complex, ms: h * HOUR }));

describe('next-up (#558)', () => {
  describe('how long topics take', () => {
    it('counts from the last word of a person, so a topic sent back later is not weeks slow', () => {
      const back = row('r', { status: 'shipped', created_at: iso(NOW - 400 * HOUR), shipped_at: iso(NOW - 2 * HOUR) });
      const thread = [say(NOW - 390 * HOUR, true), say(NOW - 5 * HOUR), say(NOW - 4 * HOUR, true), say(NOW - HOUR)];
      expect(workSpans([back], new Map([['r', thread]]), NOW)).toEqual([{ complex: false, ms: 3 * HOUR }]);
      expect(workStart(back, thread)).toBe(NOW - HOUR);
    });

    it('leaves out what never shipped, shipped more than 30 days ago or has no usable stamps', () => {
      const day = 24 * HOUR;
      const rows = [
        row('open'), row('old', { created_at: iso(NOW - 32 * day), shipped_at: iso(NOW - 31 * day) }),
        row('odd', { created_at: iso(NOW - HOUR), shipped_at: iso(NOW - 2 * HOUR) }), row('ok', { complex: true, shipped_at: iso(NOW) }),
      ];
      expect(workSpans(rows, new Map(), NOW)).toEqual([{ complex: true, ms: HOUR }]);
    });
  });

  describe('how much longer', () => {
    const normal = took([1, 2, 2, 3, 3, 4, 6, 9]);

    it('is the median for a fresh topic and shrinks with the time it already took', () => {
      expect(remainingMs(0, false, normal)).toBe(3 * HOUR);
      // Longer than 3.5 h took 4, 6 and 9 hours: likely 6, so 2.5 more.
      expect(remainingMs(3.5 * HOUR, false, normal)).toBe(2.5 * HOUR);
    });

    it('never lies in the past, also for a topic that outlasts all others', () => {
      expect(remainingMs(500 * HOUR, false, normal)).toBe(1.5 * HOUR);
      expect(remainingMs(500 * HOUR, false, took(Array(8).fill(0.2)))).toBe(30 * MIN);
    });

    it('keeps to the kind of topic, takes all when that kind is rare, and says nothing with too few', () => {
      const complex = took(Array(8).fill(10), true);
      expect(remainingMs(0, true, [...normal, ...complex])).toBe(10 * HOUR);
      expect(remainingMs(0, true, [...normal, ...complex.slice(0, 1)])).toBe(3 * HOUR);
      expect(remainingMs(0, false, normal.slice(1))).toBeNull();
      expect(remainingMs(0, false, [])).toBeNull();
    });
  });

  describe('what is on its way', () => {
    const viewer = { author_id: 'v', source: 'user', triaged: true, author: { display_name: null, username: 'v', role: 'viewer' } } as Partial<FeedbackRow>;
    const rows = [
      row('queued', { created_at: iso(NOW - 2 * HOUR) }), row('working', { status: 'in_progress' }),
      row('theirs', { ...viewer, status: 'in_progress' }), row('asked', { ...viewer, status: 'needs_input_author' }),
      row('done', { status: 'shipped', reviewed_at: iso(NOW), shipped_at: iso(NOW) }),
    ];
    const topics = boardTopics(rows, new Map(), []);
    const spans = took(Array(8).fill(3));
    const of = (group: string | null) => {
      const up = nextUp(topics, new Map(), spans, group, NOW);
      return { ...up, topics: up.topics.map((t) => t.id) };
    };

    it('counts work, queue and questions, the ones in work first, and takes the first arrival', () => {
      expect(of(null)).toEqual({ working: 2, queued: 1, asked: 1, topics: ['working', 'theirs', 'queued'], remaining: HOUR });
    });

    it('keeps to the group the tab is narrowed to', () => {
      expect(of('viewer')).toEqual({ working: 1, queued: 0, asked: 1, topics: ['theirs'], remaining: 2 * HOUR });
      expect(of('admin:nobody')).toEqual({ working: 0, queued: 0, asked: 0, topics: [], remaining: null });
    });

    it('expects a shipped topic whose delivery is being checked within minutes', () => {
      const shipped = boardTopics([row('s', { status: 'shipped', shipped_at: iso(NOW), review_reply_pending: true })], new Map(), []);
      expect(nextUp(shipped, new Map(), [], null, NOW).remaining).toBe(15 * MIN);
    });
  });

  describe('when to look again', () => {
    // Local times on purpose: the answer is in the reader's own time zone.
    const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);
    const look = (now: Date, hours: number) => lookAgain(now.getTime(), hours * HOUR);

    it('rounds up to the next half hour and always lies ahead', () => {
      expect(look(at(30, 14, 10), 2)).toEqual({ at: at(30, 16, 30), say: 'clock', part: 'afternoon' });
      expect(look(at(30, 14, 0), 2).at).toEqual(at(30, 16));
      expect(look(at(30, 14, 25), 0).at).toEqual(at(30, 15));
    });

    it('says only the part of the day when it is further away', () => {
      expect(look(at(30, 9), 10)).toEqual({ at: at(30, 19), say: 'today', part: 'evening' });
      expect(look(at(30, 14), 24)).toEqual({ at: at(31, 14), say: 'tomorrow', part: 'afternoon' });
      expect(look(at(28, 14), 48).say).toBe('later');
    });

    it('skips the night, but not for someone who is up anyway', () => {
      expect(look(at(30, 20), 5)).toEqual({ at: at(31, 9), say: 'tomorrow', part: 'morning' });
      expect(look(at(30, 2), 3)).toEqual({ at: at(30, 9), say: 'today', part: 'morning' });
      expect(look(at(30, 23), 1.5)).toEqual({ at: at(31, 0, 30), say: 'clock', part: 'morning' });
    });
  });
});
