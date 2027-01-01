import { CHART_HANDOVER_MS, ChartHandover } from './hq-chart-handover';

describe('star chart: handover to the scene (#571)', () => {
  let scene: HTMLElement, host: HTMLElement, canvas: HTMLCanvasElement;

  beforeEach(() => {
    scene = document.createElement('div');
    scene.className = 'sc-shell-scene';
    scene.style.cssText = 'position: fixed; inset: 0;';
    host = document.createElement('div');
    host.style.cssText = 'position: absolute; left: 12px; top: 34px; width: 300px; height: 200px;';
    canvas = document.createElement('canvas');
    canvas.style.cssText = 'display: block; width: 100%; height: 100%;';
    host.append(canvas);
    document.body.append(scene, host);
  });
  afterEach(() => [scene, host, canvas].forEach((e) => e.remove()));

  it('moves the canvas into the scene without moving it on screen', () => {
    const before = canvas.getBoundingClientRect();
    expect(ChartHandover.begin(host, canvas)).not.toBeNull();
    const after = canvas.getBoundingClientRect();
    expect(canvas.parentElement).toBe(scene);
    expect([after.left, after.top, after.width, after.height]).toEqual([before.left, before.top, before.width, before.height]);
  });

  it('a cancelled navigation puts it back', () => {
    ChartHandover.begin(host, canvas)!.cancel();
    expect(canvas.parentElement).toBe(host);
    expect(canvas.getAttribute('style')).toBeNull();
  });

  it('survives its page, fades on the compositor and frees the engine only then', async () => {
    const h = ChartHandover.begin(host, canvas)!;
    host.remove();
    const done = vi.fn();
    h.finish(done);
    const [fade] = canvas.getAnimations();
    expect(fade.effect!.getTiming().duration).toBe(CHART_HANDOVER_MS);
    expect((fade.effect as KeyframeEffect).getKeyframes().map((k) => k['opacity'])).toEqual(['1', '0']);
    expect(done).not.toHaveBeenCalled();
    fade.finish();
    await fade.finished;
    await Promise.resolve();
    expect(done).toHaveBeenCalledTimes(1);
    expect(canvas.isConnected).toBe(false);
  });

  it('hands nothing over that is not on screen, or without a scene', () => {
    canvas.style.opacity = '0';
    expect(ChartHandover.begin(host, canvas)).toBeNull();
    canvas.style.opacity = '1';
    scene.remove();
    expect(ChartHandover.begin(host, canvas)).toBeNull();
    expect(canvas.parentElement).toBe(host);
  });
});
