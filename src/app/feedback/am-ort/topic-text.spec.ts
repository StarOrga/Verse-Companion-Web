import type { FeedbackRow } from '../../admin/feedback/feedback.types';
import { POSTHOG_GUARD_PROFILE_ID } from '../feedback.types';
import { topicAuthor } from './topic-text';

function row(over: Partial<FeedbackRow> = {}): FeedbackRow {
  return {
    id: 'a', seq: 7, author_id: 'u', body: 'Text', summary: 'Titel', status: 'open', reviewed_at: null, ship_ref: null, processing_note: null,
    created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-21T10:00:00Z', shipped_at: null, processed_at: null, source: 'user', origin: 'human',
    author: { display_name: 'Nova', username: 'nova' }, ...over,
  } as FeedbackRow;
}

describe('topicAuthor (who filed a topic, feedback #485)', () => {
  it('names a person by their display name', () => {
    expect(topicAuthor(row(), 'me')).toEqual({ name: 'Nova' });
  });

  it('falls back to the @handle without a display name', () => {
    expect(topicAuthor(row({ author: { display_name: '  ', username: 'nova' } }), 'me')).toEqual({ name: '@nova' });
  });

  it('says "you" on the reader\'s own topic', () => {
    expect(topicAuthor(row({ author_id: 'me' }), 'me')).toEqual({ line: 'feedbackDock.panel.byYou' });
  });

  it('names the AI and the guards like the board does', () => {
    expect(topicAuthor(row({ author_id: null, source: 'admin', author: null }), 'me')).toEqual({ nameKey: 'adminFeedback.kind.ai' });
    expect(topicAuthor(row({ author_id: POSTHOG_GUARD_PROFILE_ID, author: null }), 'me')).toEqual({ nameKey: 'adminFeedback.guard.name' });
  });

  it('reads a deleted account as such', () => {
    expect(topicAuthor(row({ author_id: null, author: null }), 'me')).toEqual({ line: 'feedbackDock.panel.byNoAccount' });
    expect(topicAuthor(row({ author: null }), 'me')).toEqual({ line: 'feedbackDock.panel.byNoAccount' });
  });

  it('draws no line without a board row', () => {
    expect(topicAuthor(undefined, 'me')).toBeNull();
  });
});
