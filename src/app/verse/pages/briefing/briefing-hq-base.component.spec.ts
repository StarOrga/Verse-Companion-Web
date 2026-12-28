import { TestBed } from '@angular/core/testing';
import { BriefingHqBaseComponent, HQ_ART } from './briefing-hq-base.component';

describe('BriefingHqBaseComponent', () => {
  function render(): HTMLElement {
    const fixture = TestBed.createComponent(BriefingHqBaseComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('is a decorative picture: hidden from assistive tech, the anchor carries the name', () => {
    const el = render();
    expect(el.getAttribute('aria-hidden')).toBe('true');
    const img = el.querySelector('img')!;
    expect(img.getAttribute('alt')).toBe('');
    expect(img.getAttribute('src')).toBe('/img/verse/hq-outpost.webp');
    expect(img.getAttribute('width')).toBe(String(HQ_ART.w));
    expect(img.getAttribute('height')).toBe(String(HQ_ART.h));
  });

  it('stands the picture with its ground point on the bottom centre of the box', () => {
    const el = render();
    el.style.cssText = 'display:block;position:relative;width:400px;height:200px';
    const box = el.getBoundingClientRect();
    const img = el.querySelector('img')!.getBoundingClientRect();
    const baseX = img.left + HQ_ART.base[0] * img.width;
    const baseY = img.top + HQ_ART.base[1] * img.width * (HQ_ART.h / HQ_ART.w);
    expect(Math.abs(baseX - (box.left + box.width / 2))).toBeLessThan(1);
    // Sunk 3 % of the box height into the limb, never floating above it.
    expect(baseY - box.bottom).toBeGreaterThan(4);
    expect(baseY - box.bottom).toBeLessThan(10);
  });

  it('puts the blinking lamp on the tower top', () => {
    const el = render();
    el.style.cssText = 'display:block;position:relative;width:400px;height:200px';
    const img = el.querySelector('img')!.getBoundingClientRect();
    const lamp = el.querySelector('.lamp')!.getBoundingClientRect();
    const h = img.width * (HQ_ART.h / HQ_ART.w);
    expect(Math.abs(lamp.left + lamp.width / 2 - (img.left + HQ_ART.beacon[0] * img.width))).toBeLessThan(1.5);
    expect(Math.abs(lamp.top + lamp.height / 2 - (img.top + HQ_ART.beacon[1] * h))).toBeLessThan(1.5);
  });
});
