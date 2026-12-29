/**
 * Animated WebP without an encoder library: every frame is a single-image WebP (Chromium encodes
 * those, `canvas.convertToBlob`), and this file joins their bitstreams into the extended RIFF
 * container (VP8X + ANIM + one ANMF per frame).
 * Layout: https://developers.google.com/speed/webp/docs/riff_container
 */

const FRAME_CHUNKS = ['ALPH', 'VP8 ', 'VP8L'];
const MAX_SIDE = 16384;

/** The chunks of a RIFF/WEBP file as `{ type, data }`. */
export function webpChunks(bytes) {
  const b = Buffer.from(bytes);
  if (b.length < 12 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') {
    throw new Error('not a WebP file');
  }
  const out = [];
  for (let at = 12; at + 8 <= b.length; ) {
    const type = b.toString('latin1', at, at + 4);
    const size = b.readUInt32LE(at + 4);
    if (at + 8 + size > b.length) throw new Error('truncated WebP chunk');
    out.push({ type, data: b.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size & 1);
  }
  return out;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, Buffer.alloc(data.length & 1)]);
}

const uint24 = (n) => Buffer.from([n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff]);

/**
 * Join still WebPs of one size into a looping animation. `frames` is `[{ webp, ms }]`; every frame
 * covers the whole canvas and replaces the one before (no blending).
 */
export function muxAnimatedWebp(frames, { width, height, loop = 0 }) {
  if (!frames?.length) throw new Error('no frames');
  if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= MAX_SIDE)) throw new Error('bad canvas size');
  let alpha = false;
  const anmf = frames.map(({ webp, ms }) => {
    const parts = webpChunks(webp).filter((c) => FRAME_CHUNKS.includes(c.type));
    if (!parts.some((c) => c.type !== 'ALPH')) throw new Error('frame has no image data');
    if (parts.some((c) => c.type === 'ALPH')) alpha = true;
    const header = Buffer.concat([
      uint24(0), // x / 2
      uint24(0), // y / 2
      uint24(width - 1),
      uint24(height - 1),
      uint24(Math.min(Math.max(Math.round(ms), 1), 0xffffff)),
      Buffer.from([0x02]), // do not blend, do not dispose
    ]);
    return chunk('ANMF', Buffer.concat([header, ...parts.map((c) => chunk(c.type, c.data))]));
  });
  const vp8x = Buffer.concat([Buffer.from([0x02 | (alpha ? 0x10 : 0), 0, 0, 0]), uint24(width - 1), uint24(height - 1)]);
  const anim = Buffer.alloc(6); // background colour 0, then the loop count (0 = forever)
  anim.writeUInt16LE(loop, 4);
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), chunk('VP8X', vp8x), chunk('ANIM', anim), ...anmf]);
  const head = Buffer.alloc(8);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}
