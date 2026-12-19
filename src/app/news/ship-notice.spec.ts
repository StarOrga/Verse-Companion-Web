import type { UpcomingShip } from '../codex/upcoming-ships.service';
import { makerAccent, rankAnnounced, withoutPatchShips } from './ship-notice';

const ship = (id: string, over: Partial<UpcomingShip> = {}): UpcomingShip => ({
  id, name: id, manufacturer: null, manufacturerCode: null, productionStatus: null,
  type: null, focus: null, rsiUrl: null, thumbnail: null, thumbnails: [], flightReadyButMissing: false, ...over,
});

describe('ships notice selection (admin feedback #513)', () => {
  it('puts wished ships first, then the ones closest to the game, then by name', () => {
    const ships = [
      ship('Zeta', { productionStatus: 'in-concept' }),
      ship('Alpha', { productionStatus: 'in-concept' }),
      ship('Ready', { productionStatus: 'flight-ready' }),
      ship('Building', { productionStatus: 'In Production' }),
      ship('Wished', { productionStatus: 'in-concept' }),
    ];
    expect(rankAnnounced(ships, new Set(['Wished'])).map((s) => s.id)).toEqual(['Wished', 'Ready', 'Building', 'Alpha', 'Zeta']);
  });

  it('drops a ship the patch part already shows, by its bare model name', () => {
    const patch = [{ className: 'ORIG_m60', name: 'Origin M60' }];
    expect(withoutPatchShips([ship('a', { name: 'M60' }), ship('b', { name: 'Arrastra' })], patch).map((s) => s.id)).toEqual(['b']);
    expect(withoutPatchShips([ship('a', { name: 'M60' })], []).map((s) => s.id)).toEqual(['a']);
  });

  it('takes the Codex manufacturer accent, null for an unknown maker', () => {
    expect(makerAccent('MISC')).toBe('64, 224, 196');
    expect(makerAccent('misc')).toBe('64, 224, 196');
    expect(makerAccent('XXXX')).toBeNull();
    expect(makerAccent(null)).toBeNull();
  });
});
