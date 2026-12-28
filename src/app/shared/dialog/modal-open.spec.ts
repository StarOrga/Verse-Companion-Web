import { isModalOpen } from './modal-open';

describe('isModalOpen', () => {
  let host: HTMLElement;

  beforeEach(() => {
    host = document.createElement('div');
    host.innerHTML = '<div role="dialog" aria-modal="true">topic</div>';
  });
  afterEach(() => host.remove());

  it('sees a shown modal window', () => {
    expect(isModalOpen()).toBe(false);
    document.body.append(host);
    expect(isModalOpen()).toBe(true);
  });

  it('ignores one inside a minimised panel, which is mounted but not displayed', () => {
    host.style.display = 'none';
    document.body.append(host);
    expect(isModalOpen()).toBe(false);
  });
});
