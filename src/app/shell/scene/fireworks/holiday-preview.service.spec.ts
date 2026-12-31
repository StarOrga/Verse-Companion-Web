import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RoleService } from '../../../auth/role.service';
import { HolidayPreviewService } from './holiday-preview.service';

describe('HolidayPreviewService', () => {
  it('shows the picked holiday to the team only', () => {
    const isCollaborator = signal(true);
    TestBed.configureTestingModule({ providers: [{ provide: RoleService, useValue: { isCollaborator } }] });
    const preview = TestBed.inject(HolidayPreviewService);
    expect(preview.holiday()).toBeNull();
    preview.pick('easter');
    expect(preview.holiday()).toBe('easter');
    isCollaborator.set(false);
    expect(preview.holiday()).toBeNull();
    isCollaborator.set(true);
    preview.pick(null);
    expect(preview.holiday()).toBeNull();
  });
});
