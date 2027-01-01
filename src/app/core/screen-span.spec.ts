import { NO_SPAN, SpanInput, spanInsets, windowZoom } from './screen-span';

const fhd = (o: Partial<SpanInput>): SpanInput => ({ innerWidth: 1904, outerWidth: 1920, screenX: 0, availLeft: 0, availWidth: 1920, ...o });

describe('spanInsets', () => {
  it('leaves a window on one monitor alone, maximised and ultrawide included', () => {
    expect(spanInsets(fhd({}))).toEqual(NO_SPAN);
    expect(spanInsets(fhd({ innerWidth: 1920, outerWidth: 1936, screenX: -8 }))).toEqual(NO_SPAN);
    expect(spanInsets(fhd({ innerWidth: 5120, outerWidth: 5136, screenX: -8, availWidth: 5120 }))).toEqual(NO_SPAN);
  });

  it('keeps the UI on the monitor that holds most of the window', () => {
    expect(spanInsets(fhd({ innerWidth: 3840, outerWidth: 3840 }))).toEqual({ l: 0, r: 1920 });
    expect(spanInsets(fhd({ innerWidth: 3840, outerWidth: 3840, availLeft: 1920 }))).toEqual({ l: 1920, r: 0 });
    // A monitor left of the primary one has negative coordinates.
    expect(spanInsets(fhd({ innerWidth: 3000, outerWidth: 3000, screenX: -1800, availLeft: -1920 }))).toEqual({ l: 0, r: 1200 });
  });

  it('takes the middle one of three monitors', () => {
    expect(spanInsets(fhd({ innerWidth: 5760, outerWidth: 5760, screenX: -1920 }))).toEqual({ l: 1920, r: 1920 });
  });

  it('answers in CSS px under browser zoom', () => {
    expect(spanInsets(fhd({ innerWidth: 1920, outerWidth: 3840, availWidth: 1920 }))).toEqual({ l: 0, r: 960 });
  });

  it('stays centred in the window when the monitor holds too little of it', () => {
    expect(spanInsets(fhd({ innerWidth: 1400, outerWidth: 1400, availWidth: 700 }))).toEqual(NO_SPAN);
  });
});

describe('windowZoom', () => {
  it('reads the zoom step and takes a side panel for none', () => {
    expect(windowZoom(1904, 1920)).toBe(1);
    expect(windowZoom(1536, 1920)).toBe(1.25);
    expect(windowZoom(3480, 3840)).toBe(1.1);
    expect(windowZoom(3300, 3840)).toBe(1);
  });
});
