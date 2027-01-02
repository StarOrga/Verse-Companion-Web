import { TestBed } from '@angular/core/testing';
import { CargoLoad, CargoLoadService, MAX_LOADS, readLoads } from './cargo-load.service';

const load = (id: string, over: Partial<CargoLoad> = {}): CargoLoad => ({ id, commodity: 'Gold', scu: 40, sizes: [8, 16], from: 'Area 18', to: 'Lorville', ...over });

describe('CargoLoadService', () => {
  beforeEach(() => localStorage.removeItem('sc-cargo-loads'));
  afterEach(() => localStorage.removeItem('sc-cargo-loads'));

  it('keeps loads over a reload, replaces one by id and clears', () => {
    const s = TestBed.inject(CargoLoadService);
    s.put(load('a'));
    s.put(load('b', { to: 'Orison' }));
    s.put(load('a', { scu: 8 }));
    expect(s.loads().map((l) => [l.id, l.scu])).toEqual([['a', 8], ['b', 40]]);
    expect(s.scu()).toBe(48);
    expect(readLoads(localStorage.getItem('sc-cargo-loads'))).toEqual(s.loads());
    s.remove('a');
    expect(s.has('a')).toBe(false);
    s.clear();
    expect(s.loads()).toEqual([]);
  });

  it('stops at the limit', () => {
    const s = TestBed.inject(CargoLoadService);
    for (let i = 0; i < MAX_LOADS + 3; i++) s.put(load(`l${i}`));
    expect(s.loads().length).toBe(MAX_LOADS);
    expect(s.full()).toBe(true);
  });

  it('drops what is malformed', () => {
    expect(readLoads('{')).toEqual([]);
    expect(readLoads('{"a":1}')).toEqual([]);
    expect(readLoads(JSON.stringify([null, { id: 'x' }, { id: 'y', commodity: 'Gold', scu: 0 }, { id: 'z', commodity: 'Gold', scu: 3.7, sizes: [3, 8] }]))).toEqual([
      { id: 'z', commodity: 'Gold', scu: 3, sizes: [8], from: null, to: null },
    ]);
  });
});
