import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideTranslateService } from '@ngx-translate/core';
import { RoutineHeartbeatService, HeartbeatState } from '../routine-heartbeat.service';
import { FeedbackHeartbeatDotComponent, HEARTBEAT_DOT_COLOR } from './heartbeat-dot.component';

describe('FeedbackHeartbeatDotComponent', () => {
  const state = signal<HeartbeatState>('online');
  let fixture: ComponentFixture<FeedbackHeartbeatDotComponent>;
  const refresh = vi.fn(() => Promise.resolve());

  beforeEach(() => {
    state.set('online');
    refresh.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService({ fallbackLang: 'de' }),
        {
          provide: RoutineHeartbeatService,
          useValue: {
            state,
            lastSeen: signal<string | null>(null),
            note: signal<string | null>(null),
            checkedAt: signal(Date.now()),
            refresh,
          },
        },
      ],
    });
    fixture = TestBed.createComponent(FeedbackHeartbeatDotComponent);
    fixture.detectChanges();
  });

  const dot = () => fixture.nativeElement.querySelector('.sc-hb-dot') as HTMLElement;

  it('asks the heartbeat for a fresh row when it mounts', () => {
    expect(refresh).toHaveBeenCalled();
  });

  it('is an image with a state label, never colour alone', () => {
    expect(dot().getAttribute('role')).toBe('img');
    expect(dot().getAttribute('aria-label')).toBeTruthy();
    expect(dot().getAttribute('data-state')).toBe('online');
  });

  it('follows every heartbeat state with its own colour token', () => {
    for (const s of Object.keys(HEARTBEAT_DOT_COLOR) as HeartbeatState[]) {
      state.set(s);
      fixture.detectChanges();
      expect(dot().getAttribute('data-state')).toBe(s);
      expect(dot().style.background).toContain(HEARTBEAT_DOT_COLOR[s].replace('var(', '').split(',')[0]);
    }
    expect(new Set(Object.values(HEARTBEAT_DOT_COLOR)).size).toBe(5);
  });

  it('pulses only while a run is working', () => {
    state.set('running');
    fixture.detectChanges();
    expect(dot().classList.contains('is-running')).toBe(true);
    state.set('offline');
    fixture.detectChanges();
    expect(dot().classList.contains('is-running')).toBe(false);
  });
});
