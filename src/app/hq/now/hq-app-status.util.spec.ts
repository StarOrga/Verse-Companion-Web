import { hqAppAction, hqAppStatus } from './hq-app-status.util';

const sig = (o: Partial<{ everConnected: boolean; remembered: boolean; connected: boolean; gameLive: boolean }> = {}) => ({
  everConnected: false,
  remembered: false,
  connected: false,
  gameLive: false,
  ...o,
});

describe('hqAppStatus', () => {
  it('is missing when the app never reported and this browser never saw it', () => {
    expect(hqAppStatus(sig())).toBe('missing');
  });

  it('is off once it reported before, or answered a launch in this browser, but has no fresh life sign', () => {
    expect(hqAppStatus(sig({ everConnected: true }))).toBe('off');
    expect(hqAppStatus(sig({ remembered: true }))).toBe('off');
  });

  it('is ready with a fresh life sign while the game is not running', () => {
    expect(hqAppStatus(sig({ everConnected: true, connected: true }))).toBe('ready');
  });

  it('is tracking while the game runs, whatever else is known', () => {
    expect(hqAppStatus(sig({ everConnected: true, connected: true, gameLive: true }))).toBe('tracking');
    expect(hqAppStatus(sig({ gameLive: true }))).toBe('tracking');
  });
});

describe('hqAppAction', () => {
  it('downloads when missing, starts when off, offers nothing while it runs', () => {
    expect(hqAppAction('missing')).toBe('download');
    expect(hqAppAction('off')).toBe('launch');
    expect(hqAppAction('ready')).toBeNull();
    expect(hqAppAction('tracking')).toBeNull();
  });
});

