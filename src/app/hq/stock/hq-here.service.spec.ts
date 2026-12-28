import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../auth/auth.service';
import { AccountPrefsService } from '../../core/account-prefs.service';
import { HqLiveService } from '../now/hq-live.service';
import { HqHereService } from './hq-here.service';

describe('HqHereService', () => {
  const KEYS = ['sc.hq.here', 'sc.hq.here.a', 'sc.hq.here.b'];
  const clean = () => KEYS.forEach((k) => localStorage.removeItem(k));
  beforeEach(clean);
  afterEach(clean);

  function make(id: string | null) {
    const user = signal<{ id: string } | null>(id ? { id } : null);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user } },
        { provide: AccountPrefsService, useValue: { prefs: signal(null), set: vi.fn() } },
        { provide: HqLiveService, useValue: { state: signal(null) } },
      ],
    });
    const svc = TestBed.inject(HqHereService);
    TestBed.tick();
    return { svc, user };
  }

  it('a place set by one account is not the place of the next one in the same browser', () => {
    const { svc, user } = make('a');
    svc.setManual('Lorville');
    user.set({ id: 'b' });
    TestBed.tick();
    expect(svc.manual()).toBeNull();
    user.set({ id: 'a' });
    TestBed.tick();
    expect(svc.manual()).toBe('Lorville');
    expect(make('b').svc.manual()).toBeNull();
    expect(make('a').svc.manual()).toBe('Lorville');
  });

  it('the copy from before, which names no account, is dropped', () => {
    localStorage.setItem('sc.hq.here', 'Lorville');
    expect(make('b').svc.manual()).toBeNull();
    expect(localStorage.getItem('sc.hq.here')).toBeNull();
  });
});
