import { firstLoading, shipPictures } from './ship-pictures';

const media = (id: string, file = 'store_large') => `https://media.robertsspaceindustries.com/${id}/${file}.jpg`;
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const BROKEN = 'data:image/gif;base64,AAAA';

describe('shipPictures', () => {
  it('leads with the ship itself, then paints, then the other models, one entry per motif', () => {
    const out = shipPictures(
      { title: 'Aegis Idris-M', urls: [media('m'), media('m', 'post')] },
      [
        { label: 'Standard', imageUrl: null },
        { label: 'Invictus', imageUrl: 'https://assets.test/ship-skins/invictus.webp' },
      ],
      [
        { title: 'Aegis Idris-M', urls: [media('m')] },
        { title: 'Aegis Idris-P Wikelo War Special', urls: [media('p')] },
        { title: 'Aegis Idris-P', urls: [media('p')] },
        { title: 'Aegis Idris-X', urls: [] },
      ],
    );
    expect(out.map((p) => p.title)).toEqual(['Aegis Idris-M', 'Aegis Idris-M · Invictus', 'Aegis Idris-P']);
    expect(out[0].original).toBe(media('m', 'source'));
    expect(out[0].large[0]).toBe(media('m', 'wallpaper_1920x1080'));
    expect(out[1].original).toBeNull();
  });

  it('gives one picture for a ship with one render and none without art', () => {
    expect(shipPictures({ title: 'A', urls: ['https://assets.test/a.webp'] }, [], []).length).toBe(1);
    expect(shipPictures({ title: 'A', urls: [] }, [], [])).toEqual([]);
  });

  it('walks past a broken file and reports a picture without any working one', async () => {
    expect(await firstLoading([BROKEN, PIXEL])).toBe(PIXEL);
    expect(await firstLoading([BROKEN])).toBeNull();
  });
});
