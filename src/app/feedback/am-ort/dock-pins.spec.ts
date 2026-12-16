import { feedbackDockActive } from './dock-gate';
import { pinEventState, pinTone, routePath, sameRoutePath, titleOf } from './dock-pins';
import { pathSteps, waitHintKey } from './feedback-status-path.component';

describe('feedbackDockActive (B2 gate)', () => {
  const on = { signedIn: true, rolesLoaded: true, betaFeedback: true, isCollaborator: true };

  it('is on only for a signed-in collaborator/admin with the beta area on', () => {
    expect(feedbackDockActive(on)).toBe(true);
  });

  it('keeps the old panel for a plain viewer even when the beta area is on', () => {
    expect(feedbackDockActive({ ...on, isCollaborator: false })).toBe(false);
  });

  it('keeps the old panel with the switch off, before the role loaded, or signed out', () => {
    expect(feedbackDockActive({ ...on, betaFeedback: false })).toBe(false);
    expect(feedbackDockActive({ ...on, rolesLoaded: false })).toBe(false);
    expect(feedbackDockActive({ ...on, signedIn: false })).toBe(false);
  });
});

describe('dock pins', () => {
  it('maps the brief A8 colours', () => {
    expect(pinTone('waiting')).toBe('warning');
    expect(pinTone('review')).toBe('accent');
    expect(pinTone('approval')).toBe('hot');
    expect(pinTone('in_progress')).toBe('muted');
  });

  it('matches pages by path, ignoring query and trailing slash', () => {
    expect(routePath('/codex/ships?q=c8#x')).toBe('/codex/ships');
    expect(sameRoutePath('/codex/ships/', '/codex/ships?q=1')).toBe(true);
    expect(sameRoutePath('/codex', '/codex/ships')).toBe(false);
    expect(sameRoutePath(null, '/')).toBe(false);
  });

  it('folds approval into the event vocabulary and clips titles', () => {
    expect(pinEventState('approval')).toBe('waiting');
    expect(titleOf('![img](u)\n\n## Kopf')).toBe('Kopf');
    expect(titleOf('x'.repeat(200)).length).toBe(80);
  });
});

describe('status path (R4, one look on desktop and phone)', () => {
  it('marks steps before the current one as done', () => {
    expect(pathSteps('waiting').map((s) => s.state)).toEqual(['done', 'done', 'now', 'todo']);
    expect(pathSteps('received').map((s) => s.state)).toEqual(['now', 'todo', 'todo', 'todo']);
  });

  it('puts Nicht umgesetzt in place of Live', () => {
    const steps = pathSteps('declined');
    expect(steps.map((s) => s.status)).toEqual(['received', 'in_progress', 'waiting', 'declined']);
    expect(steps[3].state).toBe('now');
  });

  it('shows the one-day wait line while it is with the team', () => {
    expect(waitHintKey('received')).toBe('feedbackDock.path.waitDay');
    expect(waitHintKey('waiting')).toBe('feedbackDock.path.waitAnswer');
    expect(waitHintKey('live')).toBeNull();
  });
});
