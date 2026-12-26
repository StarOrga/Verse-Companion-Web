import { placeOfName } from './hq-places';

describe('placeOfName', () => {
  it('does not find a moon inside another word', () => {
    for (const name of ['Military Outpost', 'Hospital', 'Capital City']) expect(placeOfName(name)).toBeNull();
    expect(placeOfName('Military Outpost', 'Pyro')).toMatchObject({ system: 'Pyro', planet: null });
  });

  it('still finds the short moon names as words of their own', () => {
    expect(placeOfName('Ita')?.planet).toBe('Hurston');
    expect(placeOfName('Outpost on Yela')?.planet).toBe('Crusader');
    expect(placeOfName('WalaBase')?.planet).toBe('ArcCorp');
  });
});
