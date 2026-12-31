import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { RoleService } from '../../auth/role.service';
import { BetaService } from '../../core/beta.service';
import { HolidayPreviewService } from '../scene/fireworks/holiday-preview.service';
import { HOLIDAYS } from '../scene/fireworks/holidays';
import { SceneCameraService } from '../scene/scene-camera.service';
import { BetaPanelComponent } from './beta-panel.component';

describe('BetaPanelComponent holiday preview', () => {
  const mount = (o: { collab: boolean; shell?: boolean; still?: boolean }): ComponentFixture<BetaPanelComponent> => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: RoleService, useValue: { isCollaborator: signal(o.collab) } },
        { provide: BetaService, useValue: { state: signal({ shell: o.shell ?? true }), locked: signal({}), toggle: () => undefined } },
        { provide: SceneCameraService, useValue: { reducedMotion: () => o.still ?? false } },
      ],
    });
    const f = TestBed.createComponent(BetaPanelComponent);
    f.componentRef.setInput('staff', o.collab);
    f.detectChanges();
    return f;
  };
  const chips = (f: ComponentFixture<BetaPanelComponent>): HTMLButtonElement[] => [...(f.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.chip')];

  it('lets the team pick any holiday, and go back to the calendar', () => {
    const f = mount({ collab: true }), preview = TestBed.inject(HolidayPreviewService);
    const press = (i: number): void => {
      expect(chips(f).length).toBe(HOLIDAYS.length + 1);
      chips(f)[i].click();
      f.detectChanges();
      expect(chips(f).map((c) => c.getAttribute('aria-pressed') === 'true').indexOf(true)).toBe(i);
    };
    press(HOLIDAYS.length);
    expect(preview.holiday()).toBe('christmas');
    press(0);
    expect(preview.holiday()).toBeNull();
  });

  it('is not there for viewers, nor in the old shell, which has no planet', () => {
    expect(chips(mount({ collab: false }))).toEqual([]);
    TestBed.resetTestingModule();
    expect(chips(mount({ collab: true, shell: false }))).toEqual([]);
  });

  it('says why nothing plays under reduced motion', () => {
    const f = mount({ collab: true, still: true });
    expect((f.nativeElement as HTMLElement).querySelector('.hint')?.textContent).toContain('fireworks.preview.still');
    expect(chips(f).every((c) => c.disabled)).toBe(true);
  });
});
