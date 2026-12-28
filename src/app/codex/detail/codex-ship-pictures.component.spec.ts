import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { CodexShipPicturesComponent } from './codex-ship-pictures.component';
import type { ShipPicture } from './ship-pictures';

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const BROKEN = 'data:image/gif;base64,AAAA';
const pic = (id: string, file: string): ShipPicture => ({ id, title: id, quick: [file], large: [], original: null });

describe('CodexShipPicturesComponent', () => {
  let fixture: ComponentFixture<CodexShipPicturesComponent>;
  const el = (): HTMLElement => fixture.nativeElement;
  const title = (): string | undefined => el().querySelector('.ttl')?.textContent?.trim();
  const arrow = (key: string): void => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    fixture.detectChanges();
  };

  function open(pictures: ShipPicture[]): void {
    TestBed.configureTestingModule({
      imports: [CodexShipPicturesComponent],
      providers: [provideRouter([]), provideTranslateService()],
    });
    fixture = TestBed.createComponent(CodexShipPicturesComponent);
    fixture.componentRef.setInput('pictures', pictures);
    fixture.componentRef.setInput('startUrl', PIXEL);
    fixture.detectChanges();
  }

  it('shows a single picture without paging controls', () => {
    open([pic('Idris-M', PIXEL)]);
    expect(title()).toBe('Idris-M');
    expect(el().querySelector('.edge')).toBeNull();
  });

  it('pages round through the pictures that load and leaves a broken one out', async () => {
    open([pic('Idris-M', PIXEL), pic('Dead', BROKEN), pic('Idris-P', PIXEL)]);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el().querySelectorAll('button.edge').length).toBe(2);
    });
    (el().querySelector('button.edge.r') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(title()).toBe('Idris-P');
    arrow('ArrowRight');
    expect(title()).toBe('Idris-M');
    arrow('ArrowLeft');
    expect(title()).toBe('Idris-P');
  });
});
