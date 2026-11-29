import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AuthService } from '../../auth/auth.service';
import { RoleService } from '../../auth/role.service';
import { BetaService } from '../../core/beta.service';
import { FeedbackDockGate } from './dock-gate';

describe('FeedbackDockGate (B2)', () => {
  const feedback = signal(false);
  const collaborator = signal(true);
  const user = signal<{ id: string } | null>({ id: 'u' });

  beforeEach(() => {
    feedback.set(false);
    collaborator.set(true);
    user.set({ id: 'u' });
    TestBed.configureTestingModule({
      providers: [
        { provide: BetaService, useValue: { state: () => ({ verse: false, codex: false, shell: false, feedback: feedback() }) } },
        { provide: AuthService, useValue: { user } },
        { provide: RoleService, useValue: { loaded: signal(true), isCollaborator: collaborator } },
      ],
    });
  });

  it('follows the person’s beta switch', () => {
    const gate = TestBed.inject(FeedbackDockGate);
    expect(gate.active()).toBe(false);
    feedback.set(true);
    expect(gate.active()).toBe(true);
    feedback.set(false);
    expect(gate.active()).toBe(false);
  });

  it('stays off for a plain viewer and when signed out', () => {
    const gate = TestBed.inject(FeedbackDockGate);
    feedback.set(true);
    collaborator.set(false);
    expect(gate.active()).toBe(false);
    collaborator.set(true);
    user.set(null);
    expect(gate.active()).toBe(false);
  });

  it('does not touch auth or roles while the switch is off', () => {
    TestBed.overrideProvider(RoleService, { useValue: {} });
    expect(TestBed.inject(FeedbackDockGate).active()).toBe(false);
  });
});
