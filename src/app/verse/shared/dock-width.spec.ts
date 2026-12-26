import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DOCK_HOST_CLASS, DOCK_WIDTH_STYLE } from './dock-width';

@Component({ selector: 'sc-dock-page', standalone: true, template: 'x', host: { class: DOCK_HOST_CLASS }, styles: [':host { display: block; }', DOCK_WIDTH_STYLE] })
class DockPageComponent {}

describe('DOCK_WIDTH_STYLE', () => {
  /** The page in a 600px main; `frame`: the shell beta's track frame, else the shell's padded `.content`. */
  function boxes(frame: boolean) {
    const fixture = TestBed.createComponent(DockPageComponent);
    const page = fixture.nativeElement as HTMLElement;
    const main = document.createElement('main');
    main.setAttribute('style', '--sc-page-gutter: 28px; --sc-page-max: 1280px; --sc-content-max: 1280px; --sc-dock-w: min(100% - 56px, 1280px); width: 600px; box-sizing: border-box;' + (frame ? 'display: block;' : 'padding-inline: 28px;'));
    if (frame) main.className = 'sc-frame';
    page.parentElement!.replaceChild(main, page);
    main.appendChild(page);
    fixture.detectChanges();
    const width = page.getBoundingClientRect().width;
    main.remove();
    return width;
  }

  it('takes the gutter off once in either shell', () => {
    expect(boxes(true)).toBeCloseTo(544, 0);
    expect(boxes(false)).toBeCloseTo(544, 0);
  });
});
