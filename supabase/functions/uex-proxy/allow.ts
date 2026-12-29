// uex-proxy allow-list — pure, so the narrow-proxy rules have a test
// (allow.test.ts). See index.ts for why the proxy exists.

interface Resource {
  /** The filters our clients send for it (uex-shop.service.ts, shop-catalog.service.ts). All of them are UEX ids. */
  params: readonly string[];
  /** UEX refuses the resource without a filter; such a request is answered here instead of costing a call. */
  needsParam?: true;
}

// Read-only resources this proxy may reach. Everything the "Where to buy"
// feature needs to map an item / a ship → price → terminal → physical
// location. User-specific / write resources (user, data_submit, trades, …)
// are deliberately excluded — they are none of this feature's business.
//
// The filters are listed by name because every distinct upstream URL is its own
// cache entry and its own call on the shared UEX quota: a made-up parameter must
// not turn one cached answer into any number of new ones. A client that needs
// another filter adds it here.
const RESOURCES: Readonly<Record<string, Resource>> = {
  items: { params: ['id_category'], needsParam: true },   // UEX item catalog (match our SC item → UEX id_item)
  items_prices: { params: ['id_item', 'id_terminal'], needsParam: true }, // buy/sell prices per item, references a terminal
  categories: { params: [] },       // item categories (for filtering)
  vehicles: { params: [] },         // UEX ship catalog (match our SC ship → UEX id_vehicle; has the game uuid)
  vehicles_purchases_prices: { params: ['id_vehicle', 'id_terminal'] }, // in-game ship purchase prices per terminal, all of them without a filter (search CTA "Bezugsquelle", #832)
  terminals: { params: [] },        // terminal → location (star system / planet / station)
  cities: { params: [] },
  space_stations: { params: [] },
  outposts: { params: [] },
  planets: { params: [] },
  star_systems: { params: [] },
};

export const ALLOWED_RESOURCES: ReadonlySet<string> = new Set(Object.keys(RESOURCES));

/** A UEX id in its one spelling ("007" and "7" share a cache entry), or null when it is none. */
export function uexId(value: string | null): string | null {
  const v = (value ?? '').trim();
  return /^\d{1,7}$/.test(v) ? String(Number(v)) : null;
}

export type Upstream = { ok: true; url: URL } | { ok: false; error: string };

/**
 * The upstream URL for a request; it is the cache key as well, so two requests that ask for the same get the
 * same one: known filters only, in the order above, the first value of a repeated one. Anything else is ignored.
 */
export function upstreamUrl(base: string, resource: string, params: URLSearchParams): Upstream {
  const spec = ALLOWED_RESOURCES.has(resource) ? RESOURCES[resource] : null;
  if (!spec) return { ok: false, error: `resource "${resource.slice(0, 60)}" is not allowed` };
  const url = new URL(`${base}/${resource}/`);
  for (const key of spec.params) {
    if (!params.has(key)) continue;
    const id = uexId(params.get(key));
    if (id === null) return { ok: false, error: `${key} must be a number` };
    url.searchParams.set(key, id);
  }
  if (spec.needsParam && !url.search) return { ok: false, error: `${resource} needs one of: ${spec.params.join(', ')}` };
  return { ok: true, url };
}
