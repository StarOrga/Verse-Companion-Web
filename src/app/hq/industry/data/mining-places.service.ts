import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { toErrorKey } from '../../../core/describe-error';
import type { DataStand } from '../../../shared/data-age/data-age';
import { MaterialPlaces, PlaceOption, placeOptions } from './find';
import { LoadState } from './industry-gear.service';
import { ORE_STAND } from './industry-tables';
import { LiveSignals } from './scan';

interface PlacesBody {
  gameVersion?: unknown;
  checkedAt?: unknown;
  materials?: unknown;
  signals?: unknown;
}

/** The function answered 200 without the table. */
class PlacesMissingError extends Error {
  readonly status = 502;
  constructor() {
    super('mining places missing in the answer');
    this.name = 'PlacesMissingError';
  }
}

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Where every ore stands and which signal its rocks show, per game version (edge function `mining-places`; source:
 * Star Citizen Wiki API, credited on every page that shows it). Read once per session. Without it the signals of the
 * static table stand in (`signals()` is null, `signalStand()` names their patch), places are missing.
 */
@Injectable({ providedIn: 'root' })
export class MiningPlacesService {
  private readonly http = inject(HttpClient);
  private inFlight: Promise<void> | null = null;

  readonly materials = signal<Readonly<Record<string, MaterialPlaces>>>({});
  readonly signals = signal<LiveSignals | null>(null);
  readonly stand = signal<DataStand | null>(null);
  readonly state = signal<LoadState>('idle');
  /** i18n key of a failed read, else null. */
  readonly error = signal<string | null>(null);

  readonly signalStand = computed<DataStand>(() => (this.signals() ? (this.stand() ?? ORE_STAND) : ORE_STAND));
  readonly options = computed<readonly PlaceOption[]>(() => placeOptions(this.materials()));
  readonly systems = computed(() => [...new Set(this.options().map((o) => o.system))]);

  load(): Promise<void> {
    if (this.state() === 'ready') return Promise.resolve();
    this.inFlight ??= this.run().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async run(): Promise<void> {
    this.state.set('loading');
    this.error.set(null);
    try {
      const body = await firstValueFrom(
        this.http.get<PlacesBody | null>(`${environment.supabase.url}/functions/v1/mining-places`).pipe(timeout(REQUEST_TIMEOUT_MS)),
      );
      const materials = body?.materials as Record<string, MaterialPlaces> | undefined;
      if (!materials || !Object.values(materials).some((m) => Array.isArray(m?.places) && m.places.length)) throw new PlacesMissingError();
      this.materials.set(materials);
      const signals = body?.signals as LiveSignals | undefined;
      this.signals.set(signals && Object.keys(signals).length ? signals : null);
      this.stand.set({
        gameVersion: typeof body?.gameVersion === 'string' ? body.gameVersion : null,
        at: typeof body?.checkedAt === 'string' ? body.checkedAt : null,
        source: 'sc-wiki',
      });
      this.state.set('ready');
    } catch (err) {
      this.error.set(toErrorKey('hq', 'loadMiningPlaces', err));
      this.state.set('error');
    }
  }
}
