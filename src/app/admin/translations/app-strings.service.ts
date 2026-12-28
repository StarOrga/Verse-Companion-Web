import { Injectable } from '@angular/core';
import { AppProduct, packLocale } from './app-translations.logic';

/**
 * Raw string tables of our own apps as this build ships them. Web and the Verse Companion App packs are
 * served by the site itself (`/i18n/…`); the Data Uploader and the browser extension tables live outside
 * `public/`, so they ride in a lazy chunk of this admin page. Starscape has no table yet (its tray menu is
 * compiled into the Rust binary). A table that does not exist reads as `null`.
 */
@Injectable({ providedIn: 'root' })
export class AppStringsService {
  async load(product: AppProduct, lang: string): Promise<unknown> {
    switch (product) {
      case 'web':
        return this.get(`/i18n/${lang}.json`);
      case 'app':
        return this.get(`/i18n/scc-app/${packLocale(lang)}.json`);
      case 'uploader':
        if (lang === 'en') return (await import('../../../../data-uploader/src/i18n/en.json')).default;
        if (lang === 'de') return (await import('../../../../data-uploader/src/i18n/de.json')).default;
        return null;
      case 'extension':
        if (lang === 'en') return (await import('../../../../browser-extension/_locales/en/messages.json')).default;
        if (lang === 'de') return (await import('../../../../browser-extension/_locales/de/messages.json')).default;
        return null;
      default:
        return null;
    }
  }

  /** A missing file (404) is no table; any other failure is an error the page shows. */
  private async get(url: string): Promise<unknown> {
    const res = await fetch(url, { cache: 'no-cache' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }
}
