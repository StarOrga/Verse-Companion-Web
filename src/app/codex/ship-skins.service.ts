import { logWarn } from '../core/log';
import { Injectable, inject } from '@angular/core';
import { SupabaseClientProvider } from '../core/supabase.client';
import { environment } from '../../environments/environment';

/** A 3D paint livery for a ship — row of public.ship_skins. */
export interface ShipSkin {
  shipId: string;
  skinId: string;
  name: string;
  description: string;
  source: string; // store | event | subscriber | factory | pu_npc
  nameVerified: boolean;
  modelPath: string | null; // ship-skins object path to the .glb (null = no 3D)
  iconPath: string | null; // ship-skins object path to the .webp icon
  modelBytes: number | null;
  sort: number;
}

/** The source tags the extractor writes into ship_skins.source. */
export const KNOWN_SKIN_SOURCES = ['store', 'event', 'subscriber', 'factory', 'pu_npc'] as const;

/**
 * i18n key for a skin's source tag (AUD-188: never show the raw enum);
 * unknown values fall back to "other". Lives here, not in the viewer, so
 * i18n-keys.spec.ts can import it without loading the 3D component.
 */
export function skinSourceKey(source: string): string {
  return (KNOWN_SKIN_SOURCES as readonly string[]).includes(source)
    ? `codex.skins.sourceTag.${source}`
    : 'codex.skins.sourceTag.other';
}

const SUPABASE_PUBLIC =`${environment.supabase.url}/storage/v1/object/public/ship-skins/`;

/**
 * Where ship-skins objects are read from. The R2 Worker serves the same
 * `<ship>/<skin>.<ext>` paths under `ship-skins/` and proxies anything R2 does
 * not hold yet from the Supabase bucket, so flipping this is safe mid-migration.
 */
export function shipSkinsBase(r2BaseUrl: string | null | undefined): string {
  const r2 = (r2BaseUrl ?? '').trim().replace(/\/+$/, '');
  return r2 ? `${r2}/ship-skins/` : SUPABASE_PUBLIC;
}

const BUCKET_PUBLIC = shipSkinsBase(environment.assets?.r2BaseUrl);

/**
 * Loads the per-ship skin catalog from public.ship_skins and resolves
 * ship-skins bucket asset URLs. Assets are produced by the data-uploader
 * sc_extract.hull3d pipeline (100% from Data.p4k).
 */
@Injectable({ providedIn: 'root' })
export class ShipSkinsService {
  private readonly supabase = inject(SupabaseClientProvider);
  /** Catalog answers by ship id, in flight or settled: the page, its stage and the viewer ask for the same ship. */
  private readonly catalogs = new Map<string, Promise<{ skins: ShipSkin[]; error: boolean }>>();

  /** Public URL for a ship-skins object path (glb model or webp icon). */
  assetUrl(path: string | null | undefined): string | null {
    if (!path) return null;
    // Encode each segment so spaces / '#' / '?' / non-ASCII don't break the URL
    // (segments are slugged at ingest, but be defensive against future data).
    const encoded = path
      .replace(/^\/+/, '')
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return BUCKET_PUBLIC + encoded;
  }

  /**
   * Skins for a ship, ordered by sort. Returns a discriminated result so the UI
   * can tell a genuinely skin-less ship (`error:false, skins:[]`) apart from a
   * transient query/RLS failure (`error:true`) and offer a retry. An answer is
   * kept for the session, a failure is not: the next call asks again.
   */
  listSkins(shipId: string): Promise<{ skins: ShipSkin[]; error: boolean }> {
    if (!shipId) return Promise.resolve({ skins: [], error: false });
    const known = this.catalogs.get(shipId);
    if (known) return known;
    const asked = this.querySkins(shipId);
    this.catalogs.set(shipId, asked);
    const forget = (): void => { if (this.catalogs.get(shipId) === asked) this.catalogs.delete(shipId); };
    asked.then((res) => { if (res.error) forget(); }, forget);
    return asked;
  }

  private async querySkins(shipId: string): Promise<{ skins: ShipSkin[]; error: boolean }> {
    const { data, error } = await this.supabase.client
      .from('ship_skins')
      .select(
        'ship_id, skin_id, name, description, source, name_verified, model_path, icon_path, model_bytes, sort',
      )
      .eq('ship_id', shipId)
      .order('sort', { ascending: true });
    if (error) {
      logWarn('ship-skins', 'list failed', { shipId, error });
      return { skins: [], error: true };
    }
    const skins = (data ?? []).map((r) => ({
      shipId: r.ship_id,
      skinId: r.skin_id,
      name: r.name,
      description: r.description ?? '',
      source: r.source ?? 'store',
      nameVerified: !!r.name_verified,
      modelPath: r.model_path,
      iconPath: r.icon_path,
      modelBytes: r.model_bytes,
      sort: r.sort ?? 100,
    }));
    return { skins, error: false };
  }
}
