import { CameraPose, FULL_FRAME, POSES, SceneFrame, WORLD_RECTS, framePose, poseCam, sceneFrame, skyTransform } from './scene.model';

/** Screen rect (vw) of a world rect under pose `p`: left, top, width. */
const onScreen = (p: CameraPose, [x, y, w]: readonly [number, number, number, number]): [number, number, number] => [p.s * (x + p.x), p.s * (y + p.y), p.s * w];
const px = (v: number, w: number): number => (v * w) / 100;

describe('Shell scene — wide windows', () => {
  it('leaves every usual window alone', () => {
    for (const [w, h] of [[390, 844], [844, 340], [1280, 800], [1440, 600], [1920, 950], [1920, 1080], [2560, 1440], [3840, 2160]]) {
      expect(sceneFrame(w, h)).toEqual(FULL_FRAME);
    }
    expect(poseCam('news', null, null, FULL_FRAME)).toEqual(POSES.news.cam);
  });

  it('keeps the picture at 2.35 times the height, in the middle of the window', () => {
    const f = sceneFrame(5120, 1300);
    expect(px(f.k * 100, 5120)).toBeCloseTo(2.35 * 1300, 3);
    expect(f.mid).toBeCloseTo(50, 6);
    // The centre line stays the centre line, sizes shrink with the picture.
    const [x, , w] = onScreen(framePose(POSES.codex.cam, 'codex', f), WORLD_RECTS.holo);
    const [x0, , w0] = onScreen(POSES.codex.cam, WORLD_RECTS.holo);
    expect(w).toBeCloseTo(w0 * f.k, 6);
    expect(x + w / 2 - 50).toBeCloseTo((x0 + w0 / 2 - 50) * f.k, 6);
  });

  it('puts the picture on the monitor of the interface when the window spans several', () => {
    const right = sceneFrame(3840, 950, { l: 1920, r: 0 });
    expect(right.mid).toBeCloseTo(75, 6);
    expect(right.left).toBeCloseTo(50, 6);
    expect(px(right.k * 100, 3840)).toBeCloseTo(1920, 6);
    // The door planets hang on that monitor's left edge, as large as in a window of its size.
    const [x, y, w] = onScreen(poseCam('news', null, null, right), WORLD_RECTS.news).map((v) => px(v, 3840));
    const [x0, y0, w0] = onScreen(POSES.news.cam, WORLD_RECTS.news).map((v) => px(v, 1920));
    expect(x).toBeCloseTo(1920 + x0, 3);
    expect(y).toBeCloseTo(y0, 3);
    expect(w).toBeCloseTo(w0, 3);
  });

  it('takes a pose out of one picture and into the next', () => {
    const f: SceneFrame = sceneFrame(3840, 950, { l: 0, r: 1920 });
    for (const id of ['news', 'hq', 'deep'] as const) {
      const back = framePose(framePose(POSES[id].cam, id, f), id, f, true);
      expect(back.s).toBeCloseTo(POSES[id].cam.s, 9);
      expect(back.x).toBeCloseTo(POSES[id].cam.x, 9);
    }
  });

  it('never moves the sky further than its bleed', () => {
    const f = sceneFrame(3840, 950, { l: 1920, r: 0 });
    for (const id of Object.keys(POSES) as (keyof typeof POSES)[]) {
      const m = /translate\((-?[\d.]+)vw, (-?[\d.]+)vw\)/.exec(skyTransform(poseCam(id, null, null, f)));
      expect(Math.abs(Number(m?.[1]))).toBeLessThan(24);
      expect(Math.abs(Number(m?.[2]))).toBeLessThan(24);
    }
  });
});
