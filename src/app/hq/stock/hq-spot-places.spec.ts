import { describe, expect, it } from 'vitest';
import { groupPlaces, placeInfo } from './hq-stock-places';
import { formatLocationName } from '../now/hq-live.util';
import { isKnownSpotPlace, registerSpotPlaces, setGoneSpotLabel, spotIdOf, spotPlaceId, spotPlaceOf, spotToPlace } from './hq-spot-places';

const spot = (id: string, name: string, system_code: string | null = 'STANTON', parent_body: string | null = 'Hurston') => ({ id, name, system_code, parent_body });

describe('hq spot places', () => {
  it('maps a spot id to a location string and back', () => {
    expect(spotPlaceId('abc')).toBe('spot:abc');
    expect(spotIdOf('spot:abc')).toBe('abc');
    expect(spotIdOf(' spot:abc ')).toBe('abc');
    expect(spotIdOf('spot:')).toBeNull();
    expect(spotIdOf('Area18')).toBeNull();
    expect(spotIdOf(null)).toBeNull();
  });

  it('turns a spot into a place with a cased system and its parent body', () => {
    expect(spotToPlace(spot('a', ' Cave 7 '))).toEqual({ id: 'spot:a', name: 'Cave 7', system: 'Stanton', body: 'Hurston' });
    expect(spotToPlace(spot('b', '', null, null))).toEqual({ id: 'spot:b', name: 'b', system: null, body: null });
  });

  it('names a registered spot everywhere a place is named, and a deleted one by its id', () => {
    registerSpotPlaces([spot('a', 'Wreck Alpha')]);
    expect(placeInfo('spot:a')).toEqual({ id: 'spot:a', name: 'Wreck Alpha', system: 'Stanton', body: 'Hurston' });
    expect(formatLocationName('spot:a')).toBe('Wreck Alpha');
    expect(isKnownSpotPlace('spot:a')).toBe(true);
    expect(isKnownSpotPlace('spot:gone')).toBe(false);
    expect(spotPlaceOf('spot:gone')?.name).toBe('gone');
    expect(spotPlaceOf('Area18')).toBeNull();
    // A rename relabels the stock without rewriting it: the location string is the id.
    registerSpotPlaces([spot('a', 'Wreck Beta')]);
    expect(formatLocationName('spot:a')).toBe('Wreck Beta');
  });

  it('names the stock of a deleted spot in the UI language once the label is known, never by its raw id', () => {
    registerSpotPlaces([]);
    setGoneSpotLabel('Gelöschter Spot');
    expect(formatLocationName('spot:9f1c')).toBe('Gelöschter Spot');
    expect(placeInfo('spot:9f1c').id).toBe('spot:9f1c');
    setGoneSpotLabel('');
    expect(spotPlaceOf('spot:9f1c')?.name).toBe('9f1c');
  });

  it('groups spots with the catalogue under their system and body, filterable by their id', () => {
    registerSpotPlaces([spot('a', 'Wreck Alpha'), spot('b', 'Area18', 'STANTON', 'ArcCorp')]);
    const groups = groupPlaces(['spot:a', 'spot:b'], new Map([['spot:a', 3]]));
    const stanton = groups.find((g) => g.system === 'Stanton')!;
    const hurston = stanton.bodies.find((b) => b.body === 'Hurston')!.places;
    expect(hurston.find((p) => p.id === 'spot:a')).toMatchObject({ name: 'Wreck Alpha', amount: 3 });
    // A spot named like a catalogue place stays its own entry next to the catalogue one.
    const arc = stanton.bodies.find((b) => b.body === 'ArcCorp')!.places.filter((p) => p.name === 'Area18');
    expect(arc.map((p) => p.id).sort()).toEqual(['Area18', 'spot:b']);
    expect(groupPlaces(['spot:a'], new Map(), 'wreck').flatMap((g) => g.bodies.flatMap((b) => b.places)).map((p) => p.id)).toEqual(['spot:a']);
  });
});
