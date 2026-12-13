import { hqReserve } from './hq-page-frame.component';

describe('hqReserve (#470: one HQ page = one window on desktop)', () => {
  const made: HTMLElement[] = [];
  afterEach(() => made.splice(0).forEach((e) => e.remove()));

  function mount(html: string): void {
    const wrap = document.createElement('div');
    wrap.innerHTML = html;
    document.body.appendChild(wrap);
    made.push(wrap);
  }

  it('adds the frame top, the main bottom padding and the footer height', () => {
    mount(`
      <main style="display:block;margin:0;padding:100px 0 32px"><div id="hq-f" style="height:10px"></div></main>
      <sc-footer style="display:contents"><footer style="display:block;height:80px"></footer></sc-footer>`);
    const host = document.getElementById('hq-f')!;
    const top = host.getBoundingClientRect().top + window.scrollY;
    expect(hqReserve(host)).toBe(Math.ceil(top + 32 + 80));
  });
});
