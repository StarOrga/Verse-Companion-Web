import { Injectable, inject, signal } from '@angular/core';
import { CodexService } from '../../../codex/codex.service';
import { toErrorKey } from '../../../core/describe-error';
import { SupabaseClientProvider } from '../../../core/supabase.client';
import { IndustryGear, readGear } from './gear';

export type LoadState = 'idle' | 'loading' | 'ready' | 'error';

type Row = Record<string, unknown>;

/** Thrown when there is no Codex build to read from. */
class NoBuildError extends Error {
  constructor() {
    super('no codex build');
    this.name = 'NoBuildError';
  }
}

/**
 * Lasers, modules, gadgets, mining and salvage ships and hull sizes of the current Codex build (game data, public
 * read, no write). Read once per session: six small queries, no full payload.
 */
@Injectable({ providedIn: 'root' })
export class IndustryGearService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly codex = inject(CodexService);
  private inFlight: Promise<void> | null = null;

  readonly gear = signal<IndustryGear | null>(null);
  readonly state = signal<LoadState>('idle');
  /** i18n key of a failed read, else null. */
  readonly error = signal<string | null>(null);
  /** Stored version and day of the build the values are from. */
  readonly stand = signal<{ readonly version: string | null; readonly at: string | null }>({ version: null, at: null });

  load(): Promise<void> {
    if (this.gear()) return Promise.resolve();
    this.inFlight ??= this.run().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async run(): Promise<void> {
    this.state.set('loading');
    this.error.set(null);
    try {
      const build = await this.codex.loadCurrentBuild();
      if (!build) throw new NoBuildError();
      const from = (table: 'codex_weapons' | 'codex_items' | 'codex_ships', select: string) =>
        this.sb.client.from(table).select(`class_name, name_localized, ${select}`).eq('build_id', build.id).limit(1000);
      const rows = async (query: PromiseLike<{ data: unknown; error: unknown }>): Promise<Row[]> => {
        const { data, error } = await query;
        if (error) throw error;
        return (data ?? []) as Row[];
      };
      const [lasers, modules, gadgets, ships, controllers, hulls] = await Promise.all([
        rows(from('codex_weapons', 'size, wp:payload->weaponParams, ports:payload->itemPorts, tags:payload->tags').like('class_name', 'Mining_Laser_%')),
        rows(from('codex_items', 'mod:payload->stats->EntityComponentAttachableModifierParams').like('class_name', 'Mining_Modules_%')),
        rows(from('codex_items', 'text:payload->description->>en').like('class_name', 'Mining_Gadget_%')),
        rows(from('codex_ships', 'crew_size, loadout:payload->defaultLoadout').or('payload->providesMission.cs.["mining"],payload->providesMission.cs.["salvage"]')),
        rows(from('codex_items', 'radius:payload->stats->SCItemSalvageControllerParams->maxFracturableRadius').like('class_name', 'Controller_Salvage_%')),
        rows(from('codex_ships', 'dim:payload->dimensions, mass:payload->hull->mass')),
      ]);
      this.gear.set(readGear({ lasers, modules, gadgets, ships, controllers, hulls }));
      this.stand.set({ version: build.patchVersion, at: this.codex.buildCheckedAt() });
      this.state.set('ready');
    } catch (err) {
      this.error.set(toErrorKey('hq', 'loadIndustryGear', err));
      this.state.set('error');
    }
  }
}
