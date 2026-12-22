import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import { HqLiveService } from './hq-live.service';
import { gameWordKey, readGame, zonesWithGame, type LiveGame, type LiveGameView } from './hq-live-game.util';
import { HqNowComponent } from './hq-now.component';
import { HqNowGameComponent } from './hq-now-game.component';

/** The full example of the app's contract (VC-App docs/features/game-telemetry-web-contract.md). */
const EXAMPLE = {
  live: true,
  ship: { name: 'Test Ship', className: 'TEST_Class', manufacturer: 'Testco', type: 'ship' },
  fuel: { hydrogen: 0.83, quantum: 0.5 },
  shields: { level: 0.46, hull: 1 },
  quantum: { state: 'traveling', destination: 'Test Moon', etaSeconds: 125 },
  vitals: { health: 0.9, oxygen: 0.13, hunger: 0.1, thirst: null },
  place: { name: 'Test Station', path: ['Test System', 'Test Planet', 'Test Station'], jurisdiction: 'Test Jurisdiction', armistice: true },
  contract: { title: 'Test Job', objective: 'Deliver the test cargo', completed: 1, total: 3, endsAt: '2026-12-21T00:00:00.000Z' },
  money: { uec: 123456, crimeStat: 0 },
  pilot: { name: 'Test Pilot One' },
  role: { locomotion: 'seated', crewRole: 'pilot', seatName: 'Pilot Seat' },
  lastLifeEvent: { type: 'respawn', at: '2026-12-20T09:00:00.000Z' },
  net: { shardName: 'test-shard-01', pingMs: 50 },
};

const stateWith = (game: unknown, ageMs = 1000): Record<string, unknown> => ({
  location: { name: 'Lorville', system: 'Stanton' },
  currentShip: 'Log Ship',
  presence: { gameRunning: true, at: new Date(Date.now() - ageMs).toISOString() },
  ...(game === undefined ? {} : { game }),
});
const read = (game: unknown, ageMs?: number): LiveGameView => readGame(stateWith(game, ageMs), [], Date.now());
const values = (game: unknown): LiveGame => {
  const v = read(game);
  if (!v?.live) throw new Error('expected live values');
  return v.game;
};

describe('readGame', () => {
  it('tells not released, no connection and live apart', () => {
    expect(read(undefined)).toBeNull();
    expect(read({ live: false })).toEqual({ live: false });
    expect(read(EXAMPLE)?.live).toBe(true);
  });

  it('never shows the last block of a closed app', () => {
    expect(read(EXAMPLE, 4 * 60_000)).toBeNull();
    expect(readGame({ game: EXAMPLE }, [], Date.now())).toBeNull();
  });

  it('reads the example of the contract', () => {
    const g = values(EXAMPLE);
    expect(g.ship).toBe('Test Ship');
    expect(g.place).toEqual(['Test System', 'Test Planet', 'Test Station']);
    expect(g.gauges.map((x) => [x.key, x.pct])).toEqual([
      ['hydrogen', 83], ['quantumFuel', 50], ['shields', 46], ['hull', 100], ['health', 90], ['oxygen', 13], ['hunger', 10],
    ]);
    expect(g.role).toBe('pilot');
  });

  it('warns about a low gauge, but not about hunger (its scale is not confirmed)', () => {
    expect(values(EXAMPLE).gauges.filter((x) => x.low).map((x) => x.key)).toEqual(['oxygen']);
  });

  it('clamps ratios outside 0..1 instead of dropping them', () => {
    const g = values({ live: true, fuel: { hydrogen: 1.4, quantum: -0.2 } });
    expect(g.gauges.map((x) => x.pct)).toEqual([100, 0]);
  });

  it('survives null, missing and wrong-typed parts', () => {
    const g = values({ live: true, fuel: null, shields: 'x', vitals: [], place: { path: 'x' }, contract: null, role: { crewRole: 'unknown', locomotion: 'eva' }, extra: 1 });
    expect(g.gauges).toEqual([]);
    expect(g.place).toEqual([]);
    expect(g.contract).toBeNull();
    expect(g.role).toBe('eva');
    expect(read('x')).toBeNull();
  });
});

describe('zonesWithGame', () => {
  it('lets the game decide about the armistice zone and keeps the other zones', () => {
    expect(zonesWithGame(null, true)).toEqual(['armistice']);
    expect(zonesWithGame(['restricted', 'monitored'], true)).toEqual(['restricted', 'armistice', 'monitored']);
    expect(zonesWithGame(['armistice', 'monitored'], false)).toEqual(['monitored']);
    expect(zonesWithGame(['armistice'], false)).toBeNull();
    expect(zonesWithGame(['armistice'], null)).toEqual(['armistice']);
  });
});

describe('gameWordKey', () => {
  it('has a text for every known word and none for a new one', () => {
    const texts = de.hq.now.game as unknown as Record<string, Record<string, string>>;
    for (const group of ['quantum', 'role', 'life'] as const) {
      for (const w of Object.keys(texts[group])) expect(gameWordKey(group, w)).toBe(`hq.now.game.${group}.${w}`);
      expect(gameWordKey(group, 'brand_new')).toBeNull();
    }
  });
});

describe('HqNowGameComponent', () => {
  function mount(view: LiveGameView): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideTranslateService()] });
    const f = TestBed.createComponent(HqNowGameComponent);
    f.componentRef.setInput('view', view);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  it('renders nothing without a release', () => {
    expect(mount(null).querySelector('.game')).toBeNull();
  });

  it('says so when the game connection is down, without values', () => {
    const el = mount({ live: false });
    expect(el.querySelector('.off')?.textContent).toContain('hq.now.game.off');
    expect(el.querySelector('.gauges, dl')).toBeNull();
  });

  it('shows gauges and rows, and no row for a clean crime stat', () => {
    const el = mount(read(EXAMPLE));
    expect(el.querySelector('[data-gauge="oxygen"]')?.classList.contains('low')).toBe(true);
    expect(el.querySelector('[data-gauge="hydrogen"] [role="meter"]')?.getAttribute('aria-valuenow')).toBe('83');
    expect(el.querySelector('[data-row="quantum"]')?.textContent).toContain('Test Moon');
    expect(el.querySelector('[data-row="contract"]')?.textContent).toContain('1/3');
    expect(el.querySelector('[data-row="crime"]')).toBeNull();
  });

  it('prints a new game word and markup as plain text', () => {
    const el = mount(read({ live: true, quantum: { state: 'warping', destination: '<img src=x>' } }));
    expect(el.querySelector('[data-row="quantum"]')?.textContent).toContain('warping');
    expect(el.querySelector('img')).toBeNull();
    expect(el.textContent).toContain('<img src=x>');
  });
});

describe('HqNowComponent with game values', () => {
  function mount(game: unknown): HTMLElement {
    const live = {
      state: signal(stateWith(game)), stateUpdatedAt: signal<string | null>(null), events: signal([]), loaded: signal(true),
      error: signal<string | null>(null), hasMore: signal(true), toast: signal(null), connected: signal(true),
      refresh: () => undefined, loadMore: () => undefined, undo: () => undefined, undoable: () => false, dismissToast: () => undefined,
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideTranslateService(), { provide: HqLiveService, useValue: live }],
    });
    const f = TestBed.createComponent(HqNowComponent);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  it('puts ship and place of the game into the anchor', () => {
    const el = mount(EXAMPLE);
    expect(el.querySelector('.anchor .sys')?.textContent).toBe('Test System › Test Planet');
    expect(el.querySelector('.anchor .place')?.textContent).toBe('Test Station');
    expect(el.querySelector('.ship-name')?.textContent).toBe('Test Ship');
    expect(el.querySelector('sc-hq-now-game .gauges')).toBeTruthy();
  });

  it('keeps the log values without a release or a connection', () => {
    for (const game of [undefined, { live: false }]) {
      const el = mount(game);
      expect(el.querySelector('.anchor .place')?.textContent).toBe('Lorville');
      expect(el.querySelector('.ship-name')?.textContent).toBe('Log Ship');
      TestBed.resetTestingModule();
    }
  });
});
