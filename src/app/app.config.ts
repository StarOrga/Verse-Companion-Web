import {
  ApplicationConfig,
  ErrorHandler,
  isDevMode,
  provideBrowserGlobalErrorListeners,
  provideZoneChangeDetection,
} from '@angular/core';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling, withPreloading } from '@angular/router';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { FullscreenOverlayContainer, OverlayContainer } from '@angular/cdk/overlay';
import { REMOVE_STYLES_ON_COMPONENT_DESTROY } from '@angular/platform-browser';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideServiceWorker } from '@angular/service-worker';
import { provideTranslateLoader, provideTranslateService } from '@ngx-translate/core';
import { routes } from './app.routes';
import { authInterceptor } from './auth/auth.interceptor';
import { provideCodexNumberLocale } from './codex/codex-number-locale';
import { AppErrorHandler } from './core/app-error-handler';
import { IdlePreloadingStrategy } from './core/idle-preloading.strategy';
import { AppTranslateLoader } from './core/locale/app-translate-loader';
import { provideOverlayRouteScroll } from './core/overlay-route-scroll';
import { provideNavOrigin } from './shared/page-header/nav-origin.service';
import { provideRoutePrefetch } from './core/prefetch/route-prefetch.service';
import { VERSE_HUB_WARMER } from './core/prefetch/verse-hub.warmer';
import { CODEX_WARMERS } from './codex/codex-prefetch';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    // Every uncaught error: console with route, and a redacted $exception to
    // PostHog only with statistics consent (core/app-error-handler.ts). The
    // global listeners also catch errors outside the zone; the handler dedupes.
    { provide: ErrorHandler, useClass: AppErrorHandler },
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      // 'disabled' + provideOverlayRouteScroll(): top on every navigation
      // except opening/closing a routed overlay (admin feedback #245).
      withInMemoryScrolling({ scrollPositionRestoration: 'disabled', anchorScrolling: 'enabled' }),
      // The main areas' code loads in idle time once the opened page is up, so
      // switching tabs or opening a Codex entry does not wait for a chunk.
      withPreloading(IdlePreloadingStrategy),
    ),
    provideOverlayRouteScroll(),
    // The destination of a link loads on intent (hover 80 ms, focus, press): its lazy code
    // and, signed in, its first data — so a camera flight no longer loads either mid-way.
    // App-wide, not behind the shell beta: it only loads what the click would load anyway.
    provideRoutePrefetch(VERSE_HUB_WARMER, ...CODEX_WARMERS),
    provideAnimationsAsync(),
    // Tooltips, menus and confirms (the CDK overlay container) go into an element in full screen
    // while it is up, or they would open invisibly behind it — the feedback dock follows the
    // gallery lightbox into full screen, its tooltips and confirms with it (admin feedback #496).
    { provide: OverlayContainer, useClass: FullscreenOverlayContainer },
    // Keep a component's <style> in the document once it has been added, instead
    // of reference-counting it away when the last instance of that component is
    // destroyed (Angular's default since v16).
    //
    // Why: the admin feedback board rendered its reply composer completely
    // UNSTYLED after a reply was sent (admin feedback 18e96ad3, with a
    // screenshot: native 20-column textarea, native buttons, no card frame —
    // i.e. the sc-feedback-composer styles were not in effect while a live
    // instance was on screen, whereas every global and every sibling-component
    // style still applied). Sending runs a full board refresh, which destroys
    // and recreates every composer in the list, and the collapse/expand
    // animation defers part of that teardown (BaseAnimationRenderer.destroy
    // hands delegate.destroy() to afterFlushAnimationsDone + queueMicrotask,
    // while the matching addStyles is synchronous) — so add and remove race
    // across the swap. Turning removal off makes the whole class of race
    // impossible; the cost is a handful of <style> elements that stay in <head>
    // for the session, which is what Angular did before v16 anyway.
    { provide: REMOVE_STYLES_ON_COMPONENT_DESTROY, useValue: false },
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    provideTranslateService({
      fallbackLang: 'en',
      loader: provideTranslateLoader(AppTranslateLoader),
    }),
    // Every catalog figure is grouped in the resolved UI locale (feedback
    // dbdb2ffe). Bootstrap-eager on purpose — see codex-number-locale.ts.
    provideCodexNumberLocale(),
    // Breadcrumbs lead back to the page the user came from (index with its
    // filters, FPS list, hangar) — the history has to start at bootstrap.
    provideNavOrigin(),
  ],
};
