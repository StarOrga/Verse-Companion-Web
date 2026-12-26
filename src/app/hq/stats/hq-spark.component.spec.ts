import { TestBed } from '@angular/core/testing';
import { HqSparkComponent } from './hq-spark.component';

describe('HqSparkComponent', () => {
  function mount(inputs: Record<string, unknown>) {
    const f = TestBed.createComponent(HqSparkComponent);
    for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const bars = () => [...el.querySelectorAll('.bar')].map((b) => ({ y: Number(b.getAttribute('y')), h: Number(b.getAttribute('height')), down: b.classList.contains('down') }));
    return { f, el, bars, zero: () => Number(el.querySelector('.base')!.getAttribute('y1')) };
  }

  it('a loss hangs under the baseline instead of being cut off', () => {
    const { bars, zero } = mount({ kind: 'signed', values: [200, -100] });
    const [win, loss] = bars();
    expect(win.y + win.h).toBeCloseTo(zero());
    expect(loss).toMatchObject({ down: true, y: zero() });
    expect(win.h / loss.h).toBeCloseTo(2);
  });

  it('mirror shares one scale between both series', () => {
    const { bars } = mount({ kind: 'mirror', values: [3, 0], values2: [1, 0] });
    expect(bars().length).toBe(2);
    expect(bars()[0].h / bars()[1].h).toBeCloseTo(3);
  });

  it('an empty series draws its baseline at the foot and no bar', () => {
    const { bars, zero } = mount({ values: [0, 0] });
    expect(bars()).toEqual([]);
    expect(zero()).toBe(31);
  });

  it('names the bucket under the pointer only when it has labels', () => {
    const { f, el } = mount({ values: [1, 2], labels: ['01.12.', '08.12.'] });
    el.style.cssText = 'display:block;width:200px;height:40px';
    const box = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent('pointermove', { clientX: box.left + 150 }));
    f.detectChanges();
    expect(el.querySelector('.tip')?.textContent).toContain('08.12.');
    el.dispatchEvent(new PointerEvent('pointerleave'));
    f.detectChanges();
    expect(el.querySelector('.tip')).toBeNull();
  });
});
