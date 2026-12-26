import { HqNextStepInput, hqNextStep, hqRecountAction } from './hq-next-step';

const base: HqNextStepInput = {
  live: false,
  place: null,
  system: null,
  ship: null,
  contracts: [],
  settled: true,
  failed: false,
  storageEmpty: false,
  staleDays: 0,
  unplaced: 0,
  operationWithoutEinsaetze: null,
};

describe('hqNextStep (fixed order Now, Storage, Plan, all set)', () => {
  it('never says all set about something that could not be read', () => {
    expect(hqNextStep({ ...base, failed: true })).toEqual({ kind: 'failed' });
    expect(hqNextStep({ ...base, failed: true, staleDays: 9 })).toEqual({ kind: 'stale', days: 9 });
  });

  it('leads with Now while the game sends live data, whatever else is open', () => {
    const step = hqNextStep({
      ...base,
      live: true,
      place: 'New Babbage',
      system: 'Stanton',
      ship: 'Cutlass Black',
      contracts: ['Bounty', 'Delivery'],
      staleDays: 22,
      unplaced: 3,
      operationWithoutEinsaetze: { id: 'n1', name: 'Op' },
    });
    expect(step).toEqual({ kind: 'now', place: 'New Babbage', system: 'Stanton', ship: 'Cutlass Black', contract: 'Bounty', contracts: 2 });
  });

  it('Now needs no settled storage: live data wins while the rest still loads', () => {
    expect(hqNextStep({ ...base, live: true, settled: false }).kind).toBe('now');
  });

  it('claims nothing while storage and planning have not answered', () => {
    expect(hqNextStep({ ...base, settled: false, staleDays: 9 })).toEqual({ kind: 'loading' });
  });

  it('without live data Storage comes first: a stale count before Plan', () => {
    expect(hqNextStep({ ...base, staleDays: 22, unplaced: 2, operationWithoutEinsaetze: { id: 'n1', name: 'Op' } })).toEqual({ kind: 'stale', days: 22 });
  });

  it('entries without a place are the Storage step when no count is stale', () => {
    expect(hqNextStep({ ...base, unplaced: 2, operationWithoutEinsaetze: { id: 'n1', name: 'Op' } })).toEqual({ kind: 'unplaced', count: 2 });
  });

  it('an empty storage is a Storage step of its own, before stale and Plan', () => {
    expect(hqNextStep({ ...base, storageEmpty: true, staleDays: 4, operationWithoutEinsaetze: { id: 'n1', name: 'Op' } })).toEqual({ kind: 'empty' });
  });

  it('then Plan: an Operation without Einsätze', () => {
    expect(hqNextStep({ ...base, operationWithoutEinsaetze: { id: 'n1', name: 'Hull C run' } })).toEqual({ kind: 'plan', id: 'n1', name: 'Hull C run' });
  });

  it('else the calm all-set state', () => {
    expect(hqNextStep(base)).toEqual({ kind: 'clear' });
  });
});

describe('hqRecountAction', () => {
  it('starts or downloads the app where the device can run it', () => {
    expect(hqRecountAction('launch', true, false)).toBe('launch');
    expect(hqRecountAction('download', true, false)).toBe('download');
  });

  it('leads to the manual recount on a phone, without an installable app, or when the app already runs', () => {
    expect(hqRecountAction('launch', true, true)).toBe('manual');
    expect(hqRecountAction('launch', false, false)).toBe('manual');
    expect(hqRecountAction(null, true, false)).toBe('manual');
  });
});
