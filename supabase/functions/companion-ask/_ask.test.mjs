// node --test supabase/functions/companion-ask/_ask.test.mjs
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_MONTHLY_USD, MAX_ANSWER, MAX_QUESTION, monthStart, monthlyBudget, parseAnswer, parsePlan, parseRequest, userMessage } from './_ask.ts';

describe('parseRequest', () => {
  it('takes a question, cuts it, and falls back to English for an odd locale', () => {
    const r = parseRequest({ stage: 'plan', question: `  a​\n${'x'.repeat(500)}`, locale: '"><b>' });
    assert.equal(r.question.length, MAX_QUESTION);
    assert.ok(!/[\n​]/.test(r.question));
    assert.equal(r.locale, 'en');
    assert.deepEqual(r.facts, []);
  });
  it('refuses an unknown stage, no question, no object', () => {
    for (const b of [null, 'x', {}, { stage: 'run', question: 'abc' }, { stage: 'plan', question: ' ' }, { stage: 'plan', question: 7 }]) assert.equal(parseRequest(b), null);
  });
  it('keeps at most four facts and drops empty ones', () => {
    const f = { command: 'gladius', text: 'crew 1' };
    assert.equal(parseRequest({ stage: 'answer', question: 'abc', facts: [f, f, f, f, f, f] }).facts.length, 4);
    assert.equal(parseRequest({ stage: 'answer', question: 'abc', facts: [{ command: '', text: 'x' }, null, f] }).facts.length, 1);
  });
});

describe('replies', () => {
  it('a plan is bounded and only holds strings', () => {
    assert.deepEqual(parsePlan('{"lookups":["a","b","c","d","e",3],"actions":["x","y","z"]}'), { lookups: ['a', 'b', 'c', 'd'], actions: ['x', 'y'] });
    assert.equal(parsePlan('no json'), null);
    assert.deepEqual(parsePlan('{"lookups":"rm"}'), { lookups: [], actions: [] });
  });
  it('an answer is one bounded line, or null', () => {
    assert.equal(parseAnswer('{"answer":" Nimm die\\nProspector. "}'), 'Nimm die Prospector.');
    assert.equal(parseAnswer(JSON.stringify({ answer: 'x'.repeat(5000) })).length, MAX_ANSWER);
    assert.equal(parseAnswer('{"answer":""}'), null);
    assert.equal(parseAnswer(''), null);
  });
});

describe('budget', () => {
  it('counts from the first of the month, UTC', () => {
    assert.equal(monthStart(new Date('2026-12-31T23:59:59Z')), '2026-12-01T00:00:00.000Z');
  });
  it('an unreadable cap is the default, zero is zero', () => {
    for (const v of [undefined, '', 'abc', '-1']) assert.equal(monthlyBudget(v), DEFAULT_MONTHLY_USD);
    assert.equal(monthlyBudget('0'), 0);
    assert.equal(monthlyBudget('5.5'), 5.5);
  });
});

it('facts only travel in the answer stage', () => {
  const facts = [{ command: 'gladius', text: 'crew 1' }];
  assert.ok(!userMessage({ stage: 'plan', question: 'q?', locale: 'de', facts, history: [], commands: [], offered: null }).includes('crew'));
  assert.ok(userMessage({ stage: 'answer', question: 'q?', locale: 'de', facts, history: [], commands: [], offered: null }).includes('crew 1'));
});

describe('memory of the conversation', () => {
  it('keeps the last four exchanges, bounded, and drops empty ones', () => {
    const t = (n) => ({ question: `q${n}`, answer: 'a'.repeat(900) });
    const r = parseRequest({ stage: 'plan', question: 'abc', history: [t(1), t(2), t(3), t(4), t(5), null], commands: ['a', 7, 'b'] });
    assert.deepEqual(r.history.map((h) => h.question), ['q3', 'q4', 'q5']);
    assert.equal(r.history[0].answer.length, 300);
    assert.deepEqual(r.commands, ['a', 'b']);
  });
  it('an older app sends neither', () => {
    const r = parseRequest({ stage: 'plan', question: 'abc' });
    assert.deepEqual([r.history, r.commands], [[], []]);
    assert.ok(!userMessage(r).includes('earlier'));
  });
  it('the own commands only matter for the plan', () => {
    const body = { question: 'losschlurfen', history: [{ question: 'x', answer: 'y' }], commands: ['bereit zum start'] };
    assert.ok(userMessage(parseRequest({ ...body, stage: 'plan' })).includes('bereit zum start'));
    const answer = userMessage(parseRequest({ ...body, stage: 'answer' }));
    assert.ok(!answer.includes('bereit zum start') && answer.includes('<earlier>'));
  });
});

it('the answer knows which commands stand below it, and an older app that does not say is no empty list', () => {
  const ask = (b) => userMessage(parseRequest({ stage: 'answer', question: 'abc', ...b }));
  assert.ok(ask({ offered: ['forget abc', 7, 'x', 'y'] }).includes('<offered>["forget abc","x"]</offered>'));
  assert.ok(ask({ offered: [] }).includes('<offered>[]</offered>'));
  assert.ok(!ask({}).includes('<offered>'));
  assert.ok(!userMessage(parseRequest({ stage: 'plan', question: 'abc', offered: ['x'] })).includes('<offered>'));
});
