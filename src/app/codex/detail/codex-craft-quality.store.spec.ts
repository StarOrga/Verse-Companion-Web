import { TestBed } from '@angular/core/testing';
import { CraftQualityStore, craftKey } from './codex-craft-quality.store';

const SHIP = 'spec_craft_ship';
const KEY = `sc.craftQuality.${SHIP}`;

describe('CraftQualityStore', () => {
  afterEach(() => localStorage.removeItem(KEY));

  function open(stored: Record<string, number[]>): CraftQualityStore {
    localStorage.setItem(KEY, JSON.stringify(stored));
    const store = TestBed.inject(CraftQualityStore);
    store.openShip(SHIP);
    return store;
  }
  const stored = () => JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number[]>;

  it('keys an item by its hardpoint and class; a carried item already is', () => {
    expect(craftKey('wing', 'GUN_A')).toBe('wing>GUN_A');
    expect(craftKey('wing>GUN_A', 'GUN_A')).toBe('wing>GUN_A');
  });

  it('gives a value saved per port to the item named for it, and keeps what nobody claims', () => {
    const store = open({ wing: [900], nose: [700], 'wing>KID': [300] });
    store.assignPortKeys((port) => (port === 'wing' ? 'GUN_A' : null));
    const after = { 'wing>GUN_A': [900], nose: [700], 'wing>KID': [300] };
    expect(Object.fromEntries(store.qualities())).toEqual(after);
    expect(stored()).toEqual(after);
  });

  it('never overwrites a value set for that item since', () => {
    const store = open({ wing: [900], 'wing>GUN_A': [400] });
    store.assignPortKeys(() => 'GUN_A');
    expect(stored()).toEqual({ 'wing>GUN_A': [400] });
  });
});
