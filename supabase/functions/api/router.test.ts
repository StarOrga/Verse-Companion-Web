// Tests for the shared error text of the public API (_router.ts). The file imports
// the Supabase client only as a type, which Node's type stripping erases, so this
// runs under Node 24's built-in test runner:
//   node --test router.test.ts
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { dbFailureMessage } from './_router.ts';

const GENERIC = 'The request could not be completed. Try again shortly.';

test('dbFailureMessage hands the client a generic text and logs the real error', () => {
  const log = mock.method(console, 'error', () => undefined);
  try {
    const msg = dbFailureMessage('news_db_error', { message: 'relation "x" violates constraint y' });
    assert.equal(msg, GENERIC);
    assert.deepEqual(log.mock.calls[0].arguments, ['news_db_error', { err: 'relation "x" violates constraint y' }]);
  } finally {
    log.mock.restore();
  }
});

test('dbFailureMessage never leaks the database message into the text', () => {
  const log = mock.method(console, 'error', () => undefined);
  try {
    assert.ok(!dbFailureMessage('a', { message: 'column secret_col does not exist' }).includes('secret_col'));
  } finally {
    log.mock.restore();
  }
});

test('dbFailureMessage copes with a missing error object', () => {
  const log = mock.method(console, 'error', () => undefined);
  try {
    assert.equal(dbFailureMessage('b', null), GENERIC);
    assert.equal(dbFailureMessage('c', undefined), GENERIC);
    assert.deepEqual(log.mock.calls[1].arguments, ['c', { err: undefined }]);
  } finally {
    log.mock.restore();
  }
});
