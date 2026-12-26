import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { UexShopService } from './uex-shop.service';

describe('UexShopService', () => {
  let svc: UexShopService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [UexShopService, provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    svc = TestBed.inject(UexShopService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  // A synchronous flush() resolves the fetch's promise, but the service's own
  // `await` continuation only runs on the NEXT microtask — yield the queue
  // (a couple of ticks, since fetchList itself awaits once) before the
  // subsequent HTTP request is expected to exist.
  async function tick(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
  }

  async function flushEnvelope<T>(match: (url: string) => boolean, data: T[]): Promise<void> {
    http.expectOne((r) => match(r.url)).flush({ status: 'ok', http_code: 200, data });
    await tick();
  }

  it('resolves purchase options for an armor piece, sorted by price', async () => {
    const pending = svc.whereToBuy({ name: 'ADP-mk4 Helmet', attachType: 'Char_Armor_Helmet' });
    await tick();

    await flushEnvelope((u) => u.includes('resource=items') && u.includes('id_category=3'), [
      { id: 111, id_category: 3, name: 'ADP-MK4 Helmet' },
    ]);
    await flushEnvelope((u) => u.includes('resource=items_prices') && u.includes('id_item=111'), [
      { id_item: 111, id_terminal: 5, id_star_system: 1, id_planet: null, id_city: null, price_buy: 500, price_buy_avg: 480 },
      { id_item: 111, id_terminal: 6, id_star_system: 1, id_planet: null, id_city: null, price_buy: 300, price_buy_avg: 300, date_modified: 1762500000 },
      { id_item: 111, id_terminal: 7, id_star_system: 1, id_planet: null, id_city: null, price_buy: 0, price_buy_avg: 0 },
    ]);
    await flushEnvelope((u) => u.includes('resource=terminals'), [
      { id: 5, name: 'CentermassA', fullname: 'CentermassA', nickname: null, id_star_system: 1, id_planet: null, id_city: null, id_space_station: 9 },
      { id: 6, name: 'CentermassB', fullname: 'CentermassB', nickname: null, id_star_system: 1, id_planet: null, id_city: null, id_space_station: 9 },
      { id: 7, name: 'CentermassC', fullname: 'CentermassC', nickname: null, id_star_system: 1, id_planet: null, id_city: null, id_space_station: 9 },
    ]);
    await flushEnvelope((u) => u.includes('resource=star_systems'), [{ id: 1, name: 'Stanton' }]);
    await flushEnvelope((u) => u.includes('resource=planets'), []);
    await flushEnvelope((u) => u.includes('resource=cities'), []);
    await flushEnvelope((u) => u.includes('resource=space_stations'), [{ id: 9, name: 'Everus Harbor' }]);

    const result = await pending;
    expect(result.length).toBe(2); // price_buy=0 row is filtered out
    expect(result[0].price).toBe(300);
    expect(result[0].terminal).toBe('CentermassB');
    expect(result[0].location).toContain('Stanton');
    expect(result[0].updatedAt).toBe('2025-11-07T07:20:00.000Z');
    expect(result[1].updatedAt).toBeNull(); // no date from UEX: no age label
  });

  it('returns empty when the entity has no mapped UEX category', async () => {
    const result = await svc.whereToBuy({ name: 'Some Component' });
    expect(result).toEqual([]);
  });

  it('rejects when the upstream call fails, and asks again next time instead of keeping "nothing for sale"', async () => {
    const pending = svc.whereToBuy({ name: 'Whatever Rifle', weaponClass: 'FPS', subType: 'Rifle' });
    const outcome = pending.then(() => 'answered', () => 'failed');
    await tick();
    // FPS weapons search both Personal Weapons (18) and Gadgets (28).
    const reqs = http.match(
      (r) =>
        r.url.includes('resource=items') &&
        (r.url.includes('id_category=18') || r.url.includes('id_category=28')),
    );
    expect(reqs.length).toBe(2);
    reqs.forEach((req) => req.flush({ error: 'upstream error' }, { status: 502, statusText: 'Bad Gateway' }));
    expect(await outcome).toBe('failed');

    const again = svc.whereToBuy({ name: 'Whatever Rifle', weaponClass: 'FPS', subType: 'Rifle' });
    await tick();
    await flushEnvelope((u) => u.includes('resource=items') && u.includes('id_category=18'), []);
    await flushEnvelope((u) => u.includes('resource=items') && u.includes('id_category=28'), []);
    expect(await again).toEqual([]);
  });

  it('a failed ship list is not cached: the next ship lookup reads it again', async () => {
    const first = svc.shipOffers({ name: 'Aegis Gladius' }).then(() => 'answered', () => 'failed');
    await tick();
    http.expectOne((r) => /resource=vehicles(&|$)/.test(r.url)).flush('down', { status: 503, statusText: 'Unavailable' });
    expect(await first).toBe('failed');
    const next = svc.whereToBuyShip({ name: 'Aegis Gladius' });
    await tick();
    await flushEnvelope((u) => /resource=vehicles(&|$)/.test(u), []);
    expect(await next).toEqual([]);
  });

  it('matches a livery variant by token-subset (extra paint word in our name)', async () => {
    // Our name carries an extra livery word ("Hurston") the bare UEX name lacks.
    const pending = svc.whereToBuy({ name: 'Pyro RYT "Hurston" Multi-Tool', weaponClass: 'FPS', subType: 'Gadget' });
    await tick();
    // Personal Weapons (18) holds the base multi-tool; Gadgets (28) is empty here.
    await flushEnvelope((u) => u.includes('resource=items') && u.includes('id_category=18'), [
      { id: 900, id_category: 18, name: 'Pyro RYT Multi-Tool' },
      { id: 901, id_category: 18, name: 'LH86 Pistol' },
    ]);
    await flushEnvelope((u) => u.includes('resource=items') && u.includes('id_category=28'), []);
    await flushEnvelope((u) => u.includes('resource=items_prices') && u.includes('id_item=900'), [
      { id_item: 900, id_terminal: 5, id_star_system: 1, id_planet: null, id_city: null, price_buy: 1200, price_buy_avg: 1200 },
    ]);
    await flushEnvelope((u) => u.includes('resource=terminals'), [
      { id: 5, name: 'T', fullname: 'T', nickname: null, id_star_system: 1, id_planet: null, id_city: null, id_space_station: null },
    ]);
    await flushEnvelope((u) => u.includes('resource=star_systems'), [{ id: 1, name: 'Stanton' }]);
    await flushEnvelope((u) => u.includes('resource=planets'), []);
    await flushEnvelope((u) => u.includes('resource=cities'), []);
    await flushEnvelope((u) => u.includes('resource=space_stations'), []);
    const result = await pending;
    expect(result.length).toBe(1);
    expect(result[0].price).toBe(1200);
  });
  it('a ship is matched by GUID or exact name only: an unlisted variant shows no price', async () => {
    const pending = svc.whereToBuyShip({ guid: null, name: 'Aegis Gladius Pirate' });
    await tick();
    await flushEnvelope((u) => /resource=vehicles(&|$)/.test(u), [
      { id: 1, name: 'Gladius', name_full: 'Aegis Gladius', uuid: '6135a874-4cb1-4f49-9f29-5781e5991f2b' },
      { id: 2, name: 'Gladius Valiant', name_full: 'Aegis Gladius Valiant', uuid: null },
    ]);
    expect(await pending).toEqual([]);

    // The three real matches: the GUID whatever the name, the full name, the name without its maker.
    for (const [query, id] of [
      [{ guid: '4cb14f49-a874-6135-2b1f-99e58157299f', name: 'Renamed' }, 1],
      [{ name: 'AEGIS  Gladius-Valiant' }, 2],
      [{ name: 'Gladius Valiant' }, 2],
    ] as const) {
      const hit = svc.whereToBuyShip(query);
      await tick();
      await flushEnvelope((u) => u.includes('resource=vehicles_purchases_prices') && u.includes(`id_vehicle=${id}`), []);
      expect(await hit).toEqual([]);
    }
  });

  it('package D: reads every ship price in ONE request and answers each ship from it', async () => {
    const vehicles = [
      { id: 1, name: 'Gladius', name_full: 'Aegis Gladius', uuid: null },
      { id: 2, name: 'Arrow', name_full: 'Anvil Arrow', uuid: null },
    ];
    const a = svc.shipOffers({ name: 'Aegis Gladius' });
    await tick();
    await flushEnvelope((u) => /resource=vehicles(&|$)/.test(u), vehicles);
    await flushEnvelope((u) => u.includes('resource=vehicles_purchases_prices'), [
      { id_vehicle: 1, id_terminal: 5, price_buy: 1100, price_buy_avg: null },
      { id_vehicle: 2, id_terminal: 5, price_buy: 900, price_buy_avg: null },
      { id_vehicle: 1, id_terminal: 5, price_buy: 1000, price_buy_avg: null },
    ]);
    await flushEnvelope((u) => u.includes('resource=terminals'), [
      { id: 5, name: 'NDS', fullname: 'New Deal', nickname: null, id_star_system: 1, id_planet: null, id_city: null, id_space_station: null },
    ]);
    await flushEnvelope((u) => u.includes('resource=star_systems'), [{ id: 1, name: 'Stanton' }]);
    await flushEnvelope((u) => u.includes('resource=planets'), []);
    await flushEnvelope((u) => u.includes('resource=cities'), []);
    await flushEnvelope((u) => u.includes('resource=space_stations'), []);
    expect((await a).map((o) => o.price)).toEqual([1000, 1100]);

    const b = await svc.shipOffers({ name: 'Anvil Arrow' });
    http.expectNone((r) => r.url.includes('vehicles_purchases_prices'));
    expect(b.map((o) => o.price)).toEqual([900]);
    expect(b[0].terminal).toBe('New Deal');
  });
});
