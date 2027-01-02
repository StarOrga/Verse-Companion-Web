import { TestBed } from '@angular/core/testing';
import { ConsentService } from '../../core/consent.service';
import { LandingVisitService } from './landing-visit.service';

const KEYS = ['sc.consent', 'sc.landing.perksSeen', 'sc.landing.member'];

describe('LandingVisitService', () => {
  beforeEach(() => KEYS.forEach((k) => localStorage.removeItem(k)));
  afterEach(() => KEYS.forEach((k) => localStorage.removeItem(k)));

  const allow = (preferences: boolean) =>
    localStorage.setItem('sc.consent', JSON.stringify({ preferences, statistics: false, decidedAt: '2027-01-02T00:00:00Z' }));
  const stored = () => JSON.parse(localStorage.getItem('sc.landing.perksSeen') ?? 'null') as string[] | null;

  it('writes nothing before the visitor allows it, and still varies within the tab', () => {
    const visit = TestBed.inject(LandingVisitService);
    const first = visit.next().map((b) => b.id);
    const second = visit.next().map((b) => b.id);
    visit.rememberMember();
    expect(second.filter((id) => first.includes(id))).toEqual([]);
    expect(stored()).toBeNull();
    expect(visit.isMember()).toBe(false);
  });

  it('stores the ids, and only the ids, and goes on from there at the next visit', () => {
    allow(true);
    const first = TestBed.inject(LandingVisitService).next().map((b) => b.id);
    expect([...(stored() ?? [])].sort()).toEqual([...first].sort());
    TestBed.resetTestingModule();
    const second = TestBed.inject(LandingVisitService).next().map((b) => b.id);
    expect(second.filter((id) => first.includes(id))).toEqual([]);
    expect(stored()?.length).toBe(6);
  });

  it('stores what is on the page once the consent banner is answered with yes, and drops it with no', () => {
    const visit = TestBed.inject(LandingVisitService);
    const consent = TestBed.inject(ConsentService);
    visit.next();
    consent.acceptAll();
    TestBed.tick();
    expect(stored()?.length).toBe(3);
    visit.rememberMember();
    expect(visit.isMember()).toBe(true);
    consent.setPreferences(false);
    TestBed.tick();
    expect(stored()).toBeNull();
    expect(visit.isMember()).toBe(false);
  });

  it('starts over on a damaged entry', () => {
    allow(true);
    for (const broken of ['{', '7', '["a", 3, null]']) {
      localStorage.setItem('sc.landing.perksSeen', broken);
      TestBed.resetTestingModule();
      expect(TestBed.inject(LandingVisitService).next().length).toBe(3);
    }
  });
});
