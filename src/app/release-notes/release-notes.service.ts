import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { READ_TIMEOUT_MS } from '../core/deadline';
import { toErrorKey } from '../core/describe-error';

/** One changelog bullet: an optional bold headline plus its description. */
export interface ReleaseNoteItem {
  title: string;
  text: string;
  /** Topic id from the generator (`releaseNotes.area.<id>`), e.g. news, codex, uploader. */
  area?: string;
  /** Label-like changelog prefix ("Search") when the entry has no known area. */
  topic?: string;
  /** In-app route the entry is about (`/verse/news`, may carry `?query` / `#fragment`). */
  link?: string;
}

/** A "### Added" / "### Fixed — News feeds" group within a release. */
export interface ReleaseNoteSection {
  /** Leading category token, e.g. "Added", "Changed", "Migrations / infra". */
  category: string;
  /** Optional descriptive remainder after the em-dash ("" if none). */
  label: string;
  items: ReleaseNoteItem[];
}

export interface Release {
  version: string;
  date: string;
  sections: ReleaseNoteSection[];
}

export interface ReleaseNotes {
  generatedFrom: string;
  current: string | null;
  releases: Release[];
}

/**
 * Loads the build-time-generated `/release-notes.json` (produced from
 * CHANGELOG.md by `scripts/gen-release-notes.js`). Cached after the first
 * successful fetch so the footer and the What's-New page share one request.
 */
@Injectable({ providedIn: 'root' })
export class ReleaseNotesService {
  private readonly http = inject(HttpClient);

  readonly notes = signal<ReleaseNotes | null>(null);
  /** True while a fetch is in flight. */
  readonly loading = signal(false);
  /** `errors.*` key of the last failed fetch; null after a success or a new attempt. */
  readonly error = signal<string | null>(null);
  private inflight: Promise<ReleaseNotes | null> | null = null;

  /** Fetch once; subsequent calls resolve from cache. A failed fetch is retried on the next call. Never throws. */
  async load(): Promise<ReleaseNotes | null> {
    if (this.notes()) return this.notes();
    if (this.inflight) return this.inflight;
    this.loading.set(true);
    this.error.set(null);
    this.inflight = firstValueFrom(this.http.get<ReleaseNotes>('release-notes.json').pipe(timeout(READ_TIMEOUT_MS)))
      .then((data) => {
        this.notes.set(data);
        return data;
      })
      .catch((err: unknown) => {
        this.error.set(toErrorKey('release-notes', 'load', err));
        return null;
      })
      .finally(() => {
        this.inflight = null;
        this.loading.set(false);
      });
    return this.inflight;
  }
}
