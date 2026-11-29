import { sectionOfFragment } from './patch-dossier.component';

describe('sectionOfFragment', () => {
  it('maps the stability deep link and every pd- anchor to its section', () => {
    expect(sectionOfFragment('stabilitaet')).toBe('stabilitaet');
    expect(sectionOfFragment('pd-fixed')).toBe('fixed');
    expect(sectionOfFragment('pd-contents')).toBe('contents');
  });

  it('ignores empty, unknown and foreign fragments', () => {
    expect(sectionOfFragment(null)).toBeNull();
    expect(sectionOfFragment('')).toBeNull();
    expect(sectionOfFragment('pd-nope')).toBeNull();
    expect(sectionOfFragment('fixed')).toBeNull();
    expect(sectionOfFragment('pd-fixed-list')).toBeNull();
  });
});
