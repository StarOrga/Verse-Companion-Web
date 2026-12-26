import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterLink, RouterOutlet, provideRouter } from '@angular/router';
import { TranslatePipe, provideTranslateService } from '@ngx-translate/core';
import { BetaService } from '../../core/beta.service';
import { DesktopConnectionService } from '../../desktop/desktop-connection.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { fakeSupabase } from '../../testing/fake-supabase';
import { VerseHeaderComponent } from '../shared/verse-header.component';
import { VerseGalleryComponent } from './verse-gallery.component';

describe('VerseGalleryComponent', () => {
  it('shows the Starscape status and the share action in the head of a connected account', () => {
    TestBed.configureTestingModule({
      imports: [VerseGalleryComponent],
      providers: [
        fakeSupabase().provider,
        provideRouter([]),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: BetaService, useValue: { isEnabled: () => signal(true).asReadonly(), state: () => ({}) } },
        {
          provide: DesktopConnectionService,
          useValue: { connections: signal([]), stateFor: () => 'connected', refresh: () => Promise.resolve() },
        },
      ],
    });
    // The wall and the view cycle are not under test.
    TestBed.overrideComponent(VerseGalleryComponent, {
      set: { imports: [RouterLink, RouterOutlet, TranslatePipe, ScActionDirective, VerseHeaderComponent], schemas: [NO_ERRORS_SCHEMA] },
    });
    const fixture = TestBed.createComponent(VerseGalleryComponent);
    fixture.detectChanges();
    const actions = (fixture.nativeElement as HTMLElement).querySelector('.vh-actions')!;
    expect(actions.querySelector(':scope > .conn')).not.toBeNull();
    expect(actions.querySelector(':scope > .share button')).not.toBeNull();
  });
});
