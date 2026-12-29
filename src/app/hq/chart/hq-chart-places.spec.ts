import type { EinsatzStep } from '../data/hq-einsatz.service';
import { type ChartSources, buildPlaces, placeKey, stopsOf } from './hq-chart-places';
import { horizonOf } from './hq-horizon.component';

const NOW = Date.parse('2026-12-26T12:00:00Z');
const row = (location: string, name: string, qty = 1) => ({ location, name, class_name: name, qty, unit: 'pcs' as const });
const step = (location: string | null, label: string) => ({ ord: 1, kind: 'buy', label, location, system: 'Stanton', state: 'todo' }) as unknown as EinsatzStep;
const src = (o: Partial<ChartSources>): ChartSources => ({ items: [], snapshots: [], steps: [], refinery: [], here: null, now: NOW, ...o });

describe('HQ star chart: places', () => {
  it('one place, however its name is written', () => {
    expect(placeKey('Area 18')).toBe(placeKey('Area18'));
  });

  it('joins stock, stops and the player at one place, on its planet', () => {
    const { places, stops } = buildPlaces(src({
      items: [row('Area18', 'Gold', 2), row('Area18', 'Iron', 9)],
      steps: [step('Area18', 'a'), step('New Babbage', 'b')],
      here: { name: 'Area18', system: 'Stanton', path: ['ArcCorp'], live: true },
    }));
    expect(places).toHaveLength(2);
    const [first, second] = places;
    expect(first.here).toBe('live');
    expect(first.body?.name).toBe('ArcCorp');
    expect(first.items.map((i) => i.name)).toEqual(['Iron', 'Gold']);
    expect(first.stops[0].n).toBe(1);
    expect(second.body?.name).toBe('microTech');
    expect(second.location).toBeNull();
    expect(stops).toHaveLength(2);
  });

  it('a place nobody can locate is still listed, without a planet', () => {
    const [p] = buildPlaces(src({ items: [row('Somewhere odd', 'Gold')] })).places;
    expect(p.body).toBeNull();
    expect(p.items).toHaveLength(1);
  });

  it('places named in another script stay apart and can be selected', () => {
    const { places } = buildPlaces(src({ items: [row('Мой склад', 'Gold'), row('仓库', 'Iron')] }));
    expect(places).toHaveLength(2);
    expect(places.every((p) => p.key !== '')).toBe(true);
  });

  it('a place only the game can locate gets its planet and its system, so the chart draws it', () => {
    const [p] = buildPlaces(src({ items: [row('Somewhere odd', 'Gold')], here: { name: 'Somewhere odd', system: null, path: ['Stanton', 'ArcCorp'], live: true } })).places;
    expect(p.body?.name).toBe('ArcCorp');
    expect(p.system).toBe('Stanton');
  });

  it('an unknown place in Pyro is not put on its first planet', () => {
    const [p] = buildPlaces(src({ items: [row('Pyro_JumpPoint', 'Gold')] })).places;
    expect(p.body).toBeNull();
    expect(p.system).toBe('Pyro');
  });

  it('steps at one place in a row are one stop; coming back is a new one', () => {
    expect(stopsOf([step('Area18', 'a'), step('Area18', 'b'), step('Lorville', 'c'), step('Area18', 'd')]).map((s) => [s.n, s.steps.length])).toEqual([[1, 2], [2, 1], [3, 1]]);
  });

  it('an old count marks its place', () => {
    const [p] = buildPlaces(src({ items: [row('Area18', 'Gold')], snapshots: [{ location: 'Area18', taken_at: '2026-11-01T00:00:00Z' }] })).places;
    expect(p.stale).toBe(true);
  });
});

describe('HQ star chart: horizon', () => {
  const ev = (id: string, kind: 'quantum' | 'refinery' | 'einsatz', min: number) => ({ id, kind, at: NOW + min * 60_000, name: id, link: [] }) as unknown as Parameters<typeof horizonOf>[0][number];
  it('soonest first; a passed jump leaves, a ready refinery order waits, a planned Einsatz stays for an hour', () => {
    const list = horizonOf([ev('late', 'einsatz', 90), ev('gone', 'quantum', -1), ev('ready', 'refinery', -300), ev('now', 'einsatz', -30), ev('old', 'einsatz', -90)], NOW);
    expect(list.map((e) => e.id)).toEqual(['ready', 'now', 'late']);
  });
});
