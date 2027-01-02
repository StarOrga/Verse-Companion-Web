import { Injectable, inject, signal } from '@angular/core';
import type { AppLanguage } from '../core/locale/locale.types';
import { CodexLocaleShards } from './codex-locale-shards';
import type { LocalizedText } from './codex.types';
import { OverlaySlices } from './overlay-slices';

/**
 * Ship descriptions in the reader's language (feedback #580).
 *
 * The catalog payload holds German and English only, and German only where CIG
 * ships it. Precedence per text (docs/translation/ARCHITECTURE.md § Ship
 * descriptions): the game's own string of the language (German from the
 * payload, every other language from the build's locale shards) > our
 * translation, when it was made from exactly this English text > English.
 */
@Injectable({ providedIn: 'root' })
export class DescriptionTranslations {
  private readonly slices = inject(OverlaySlices);
  private readonly shards = inject(CodexLocaleShards);
  /** Async answers by id; absent = not asked or under way, '' = there is none. */
  private readonly answers = signal<Readonly<Record<string, string>>>({});
  private readonly pending = new Set<string>();

  /**
   * The text for `lang`, or null when the caller's own pick (German or English
   * of the payload) is the right one. Reactive: null until everything that
   * outranks or checks the translation is known, so a text never changes twice.
   */
  text(lang: AppLanguage, buildId: string | null | undefined, source: LocalizedText | null | undefined): string | null {
    const en = source?.en ?? '';
    if (lang === 'en' || !source?.key || !isGameText(en, '')) return null;
    if (lang === 'de') {
      if (isGameText(source.de, en)) return null;
    } else if (buildId) {
      const own = this.answer(`${lang}/${buildId}/${source.key}`, () => this.gameString(lang, buildId, source.key));
      if (own === undefined) return null;
      if (isGameText(own, en)) return own;
    }
    const entry = this.slices.entries(lang, 'descriptions').get(overlayLookupKey(source.key));
    if (!entry) return null;
    // A translation of an older English text must not show under the new one.
    return this.answer(`sha256/${en}`, () => sha256Hex(en)) === entry.h ? entry.t : null;
  }

  private async gameString(lang: AppLanguage, buildId: string, key: string): Promise<string> {
    const plain = key.replace(/^@/, '');
    return (await this.shards.resolve(buildId, lang, [plain]))?.get(plain) ?? '';
  }

  private answer(id: string, load: () => Promise<string>): string | undefined {
    const have = this.answers()[id];
    if (have === undefined && !this.pending.has(id)) {
      this.pending.add(id);
      void (async () => {
        let value = '';
        try {
          value = await load();
        } catch {
          // No crypto or no shard: the English text stays.
        }
        this.answers.update((m) => ({ ...m, [id]: value }));
      })();
    }
    return have;
  }
}

/**
 * The form in which the slice holds a loc key: no `@`, no `,P` suffix, lower case. Same function as
 * `overlayLookupKey` in supabase/functions/translate-orchestrator/_io.ts.
 */
export function overlayLookupKey(key: string): string {
  return key.replace(/^@/, '').replace(/,p$/i, '').toLowerCase();
}

/** A real text of the game: not blank, no unresolved key, no "TRANSLATION NOT FOUND" marker, not the English copy. */
function isGameText(value: string | null | undefined, en: string): boolean {
  const s = (value ?? '').trim();
  return !!s && !s.startsWith('@') && !/translation not found/i.test(s) && s !== en.trim();
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
