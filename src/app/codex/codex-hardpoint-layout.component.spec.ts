import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ItemPathService } from '../hq/data/item-path.service';
import { fakeItemPath } from '../shared/item-path/item-path.testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import {
  CodexHardpointLayoutComponent,
  LayoutChild,
  LayoutSection,
  LayoutSlot,
  LayoutTarget,
} from './codex-hardpoint-layout.component';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { fakeSupabase } from '../testing/fake-supabase';

// Renders the real component, so these guard the *structure* the reference
// layout asked for — the mounted item's name as the headline, its size class
// beside it, the maker/type line under it, and the port name demoted to
// context. A pure-function test cannot catch a template that silently renders
// nothing (the identity block is an ngTemplateOutlet).

function slot(over: Partial<LayoutSlot> & { port: string }): LayoutSlot {
  return {
    className: null,
    kind: null,
    name: null,
    size: null,
    grade: null,
    manufacturerCode: null,
    ...over,
  };
}

function child(over: Partial<LayoutChild> & { port: string }): LayoutChild {
  return {
    typeLabel: null,
    size: null,
    className: null,
    kind: null,
    name: null,
    count: 1,
    rawPorts: [],
    rawTypes: [],
    ...over,
  };
}

const PANTHER = slot({
  port: 'Hardpoint Weapon Top Left',
  className: 'KLWE_LaserRepeater_S3',
  kind: 'weapon',
  name: 'CF-337 Panther Repeater',
  size: 3,
  grade: 'A',
  manufacturerCode: 'KLA',
  typeLabel: 'Gun',
  damageChannels: ['energy'],
  stats: [
    { labelKey: 'codex.equipped.alphaDamage', value: 43.65, format: 'dec' },
    { labelKey: 'codex.equipped.projectileSpeed', value: 1480, format: 'mps' },
    { labelKey: 'codex.equipped.range', value: 1924, format: 'metres', derived: true },
    { labelKey: 'codex.equipped.penetration', value: 0.085, format: 'metresDec' },
  ],
});

// A gimbal mount with the gun seat it exposes — the pairing the admin asked
// for ("3x S3 VariPuck … > 3x S3 CF-337 Panther Repeater").
const VARIPUCK = slot({
  port: 'Hardpoint Weapon Wing Left',
  className: 'Mount_Gimbal_S3',
  kind: 'weapon',
  name: 'VariPuck S3 Gimbal Mount',
  size: 3,
  grade: 'A',
  manufacturerCode: 'FFSY',
  typeLabel: 'Gun Turret',
  children: [child({ port: 'Hardpoint Class 3', typeLabel: 'Weapon Gun', size: 3 })],
});

describe('CodexHardpointLayoutComponent', () => {
  let fixture: ComponentFixture<CodexHardpointLayoutComponent>;

  function render(sections: LayoutSection[]): HTMLElement {
    fixture.componentRef.setInput('sections', sections);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  /**
   * Render and open the airframe block, which ships folded away (32659942).
   * Tests about what a fixed ROW looks like are not tests about the fold, so
   * they open it the way a reader would and carry on.
   */
  function renderUnfolded(sections: LayoutSection[]): HTMLElement {
    const el = render(sections);
    // Every block is now a native <details>/<summary> (MASTER §6); the real
    // toggle event fires asynchronously, so drive the same signal it updates
    // rather than racing a synthetic click against a synchronous CD pass.
    fixture.componentInstance.toggleFold('structure');
    fixture.detectChanges();
    return el;
  }

  /** #1311: a card's stat sheet sits in its overflow menu — open it and pick "stats". */
  function pickStats(menu: Element | null): void {
    expect(menu).toBeTruthy();
    menu!.querySelector<HTMLButtonElement>('button')!.click();
    fixture.detectChanges();
    const item = Array.from(document.querySelectorAll<HTMLButtonElement>('.cdk-overlay-container .rm-item'))
      .find((b) => b.textContent?.includes('codex.inspect.openStats'));
    expect(item).toBeTruthy();
    item!.click();
    fixture.detectChanges();
  }

  afterEach(() => document.querySelector('.cdk-overlay-container')?.replaceChildren());

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CodexHardpointLayoutComponent],
      providers: [fakeSupabase().provider, { provide: ItemPathService, useValue: fakeItemPath() }, provideRouter([]), provideTranslateService({})],
    }).compileComponents();
    fixture = TestBed.createComponent(CodexHardpointLayoutComponent);
  });

  it('leads with the mounted weapon, not with the port name', () => {
    const el = render([{ section: 'weapons', slots: [PANTHER] }]);
    expect(el.querySelector('.slot-item')?.textContent?.trim()).toBe('CF-337 Panther Repeater');
    expect(el.querySelector('.size-tag')?.textContent?.trim()).toBe('S3');
    expect(el.querySelector('.slot-port')?.textContent?.trim()).toBe('Hardpoint Weapon Top Left');
  });

  it('counts one slot in the singular — "1 Slot", never "1 Slots"', () => {
    const el = render([{ section: 'weapons', slots: [PANTHER] }]);
    expect(el.querySelector('.mod-sec[data-sec="weapons"] .sec-ct')?.textContent).toContain('codex.module.censusSlot');
    expect(el.querySelector('.mod-sec[data-sec="weapons"] .sec-ct')?.textContent).not.toContain('codex.module.censusSlots');
  });

  it('shows a raw class name standing in for a missing item name humanized', () => {
    const el = render([{ section: 'weapons', slots: [{ ...PANTHER, name: 'Vehicle_Screen_MFD' }] }]);
    expect(el.querySelector('.slot-item')?.textContent?.trim()).toBe('Vehicle Screen MFD');
  });

  it('multiplies the headline figure out to the whole group, never the per-item value', () => {
    // concept/part-06.html:318-324: "3× S3 CF-337 Panther Repeater", l3 quoting
    // the per-gun number and the figure quoting the three of them together.
    const el = render([
      {
        section: 'weapons',
        slots: [PANTHER, { ...PANTHER, port: 'Hardpoint Weapon Top Right' }, { ...PANTHER, port: 'Hardpoint Weapon Nose' }],
      },
    ]);
    const rows = el.querySelectorAll('.mod-sec[data-sec="weapons"] li.slot');
    expect(rows.length).toBe(1); // the three identical guns collapse into one row
    expect(el.querySelector('.size-tag')?.textContent?.trim()).toBe('3× S3');
    expect(el.querySelector('.fig .n')?.textContent?.trim()).toBe('130.95'); // 43.65 × 3
    const perItem = Array.from(el.querySelectorAll('.slot-stats dd')).map((d) => d.textContent?.trim());
    expect(perItem[0]).toBe('43.65');
    // 4263fed1: the total lives INSIDE the card, top right, and says "Gesamt";
    // the damage says how many units it stands for ("3× Alphaschaden"); the
    // values every gun shares — speed, range, penetration — read once (#351).
    const fig = el.querySelector('button.slot-btn .fig.total')!;
    expect(fig).toBeTruthy();
    expect(fig.querySelector('.fig-l')?.textContent?.trim()).toBe('codex.module.total');
    expect(el.querySelector('.main > .fig')).toBeNull(); // no longer a column beside the card
    const stats = Array.from(el.querySelectorAll('.slot-stats .stat'));
    expect(stats.map((st) => st.querySelector('dt .mult')?.textContent?.trim() ?? null)).toEqual([
      '3×',
      null,
      null,
      null,
    ]);
    expect(perItem.slice(1, 3)).toEqual(['1,480 m/s', '1,924 m']);
  });

  it('drops "Gesamt" and the "3×" prefix once the block is split into single rows', () => {
    const el = render([
      {
        section: 'weapons',
        slots: [PANTHER, { ...PANTHER, port: 'Hardpoint Weapon Top Right' }, { ...PANTHER, port: 'Hardpoint Weapon Nose' }],
      },
    ]);
    (el.querySelector('.mod-sec[data-sec="weapons"] .sec-btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelectorAll('li.slot').length).toBe(3);
    // Each row is one gun: its figure is its own value, unlabelled, and no
    // stat pretends to stand for more than one unit.
    expect(el.querySelector('.fig.total')).toBeNull();
    expect(el.querySelector('.fig-l')).toBeNull();
    expect(el.querySelector('.slot-stats .mult')).toBeNull();
    expect(
      Array.from(el.querySelectorAll('.fig .n')).map((n) => n.textContent?.trim()),
    ).toEqual(['43.65', '43.65', '43.65']);
  });

  // Feedback #233: "Info in Traktor Beam. Welche Reichweite und welche Masse
  // kann das tragen." — the beam's reach leads its row, the pull carries the
  // force-not-mass hint, and a collapsed run never sums a reach.
  const SUREGRIP = slot({
    port: 'Hardpoint Tractor Beam',
    className: 'GRIN_TractorBeam_S1',
    kind: 'weapon',
    name: 'SureGrip S1 Tractor Beam',
    size: 1,
    grade: null,
    manufacturerCode: 'GRIN',
    typeLabel: 'Tractor Beam',
    damageChannels: [],
    stats: [
      { labelKey: 'codex.equipped.tractorRange', value: 150, format: 'metres' },
      { labelKey: 'codex.equipped.tractorFullStrengthRange', value: 75, format: 'metres' },
      {
        labelKey: 'codex.equipped.tractorForce',
        value: 500000,
        format: 'kn',
        hintKey: 'codex.equipped.tractorForceHint',
      },
      { labelKey: 'codex.equipped.powerDraw', value: 1, format: 'dec' },
    ],
  });

  it('leads a tractor beam with its reach and marks the pull with the force hint', () => {
    const el = render([{ section: 'weapons', slots: [SUREGRIP] }]);
    expect(el.querySelector('.fig .n')?.textContent?.trim()).toBe('150 m');
    expect(el.querySelector('.fig .u')?.textContent?.trim()).toBe('codex.equipped.tractorRange');
    const rows = Array.from(el.querySelectorAll('.slot-stats .stat'));
    const force = rows.find((r) => r.textContent?.includes('codex.equipped.tractorForce'))!;
    const forceDebugEl = fixture.debugElement
      .queryAll(By.css('.slot-stats .stat'))
      .find((de) => de.nativeElement === force)!;
    expect(forceDebugEl.injector.get(ScTooltipDirective).scTooltip()).toBe('codex.equipped.tractorForceHint');
    expect(force.querySelector('dd')?.textContent?.trim()).toBe('500 kN');
    expect(force.querySelector('.hint')).toBeTruthy();
    // nothing on the row claims a mass, and no gap note fires when the numbers are there
    expect(el.textContent).not.toContain('tractorNoStats');
  });

  it('quotes ONE beam reach for a collapsed pair — a reach is not a sum', () => {
    const el = render([
      { section: 'weapons', slots: [SUREGRIP, { ...SUREGRIP, port: 'Hardpoint Tractor Beam Aft' }] },
    ]);
    expect(el.querySelectorAll('.mod-sec[data-sec="weapons"] li.slot').length).toBe(1);
    expect(el.querySelector('.size-tag')?.textContent?.trim()).toBe('2× S1');
    expect(el.querySelector('.fig .n')?.textContent?.trim()).toBe('150 m');
    expect(el.querySelector('.fig.total')).toBeNull();
    expect(el.querySelector('.fig-l')).toBeNull();
    // …reach and pull are per beam and read once; only the pooled power draw
    // says how many beams it stands for (#351).
    const multed = Array.from(el.querySelectorAll('.slot-stats .stat'))
      .filter((st) => st.querySelector('dt .mult'))
      .map((st) => st.textContent);
    expect(multed.length).toBe(1);
    expect(multed[0]).toContain('codex.equipped.powerDraw');
  });

  it('asks for a re-extract under a beam whose build predates its numbers', () => {
    const el = render([
      {
        section: 'weapons',
        slots: [
          {
            ...SUREGRIP,
            stats: [{ labelKey: 'codex.equipped.powerDraw', value: 1, format: 'dec' }],
            statsNoteKey: 'codex.equipped.tractorNoStats',
          },
        ],
      },
    ]);
    // the power row is still there — the row is incomplete, not bare
    expect(el.querySelectorAll('.slot-stats .stat').length).toBe(1);
    const notes = Array.from(el.querySelectorAll('.slot-note')).map((n) => n.textContent?.trim());
    expect(notes).toEqual(['codex.equipped.tractorNoStats']);
  });

  it('gives the carried gun its own maker line, damage channel, stat run and figure', () => {
    // concept/part-06.html:320-324 draws the gun inside the gimbal as a FULL
    // row — "Waffe · Klaus & Werner (KLWE) · Grade A · Energie" over its stat
    // run, with the group figure beside it — not as a bare name under a mount.
    const el = render([
      {
        section: 'weapons',
        slots: [
          {
            ...VARIPUCK,
            children: [
              child({
                port: 'Hardpoint Class 3',
                typeLabel: 'Gun',
                size: 3,
                className: 'KLWE_LaserRepeater_S3',
                kind: 'weapon',
                name: 'CF-337 Panther Repeater',
                grade: 'A',
                manufacturerCode: 'KLWE',
                damageChannels: ['energy'],
                stats: [{ labelKey: 'codex.equipped.alphaDamage', value: 43.65, format: 'dec' }],
              }),
            ],
          },
        ],
      },
    ]);
    const kid = el.querySelector('.kid')!;
    expect(kid.querySelector('.slot-item')?.textContent?.trim()).toBe('CF-337 Panther Repeater');
    expect(kid.querySelector('.meta-txt')?.textContent?.trim()).toBe('KLWE · Gun');
    expect(kid.querySelector('.tag.dmg')).toBeTruthy();
    expect(
      Array.from(kid.querySelectorAll('.slot-stats dd')).map((d) => d.textContent?.trim()),
    ).toEqual(['43.65']);
    // One mount, one gun: the figure is the gun's own value — no "Gesamt".
    expect(kid.querySelector('button.kid-btn .fig .n')?.textContent?.trim()).toBe('43.65');
    expect(kid.querySelector('.fig.total')).toBeNull();
    expect(kid.querySelector('.slot-stats .mult')).toBeNull();
  });

  it('labels the gun\'s summed figure "Gesamt" inside its card when three gimbals collapse', () => {
    // 4263fed1: "der gesamte Alphaschaden rechts außen — in das Feld der Waffe
    // reinbringen oben rechts 'Gesamt', und unten bei Alpha Schaden 3× dazu".
    const gun = child({
      port: 'Hardpoint Class 3',
      typeLabel: 'Gun',
      size: 3,
      className: 'KLWE_LaserRepeater_S3',
      kind: 'weapon',
      name: 'CF-337 Panther Repeater',
      stats: [
        { labelKey: 'codex.equipped.alphaDamage', value: 43.65, format: 'dec' },
        { labelKey: 'codex.equipped.projectileSpeed', value: 1480, format: 'mps' },
      ],
    });
    const el = render([
      {
        section: 'weapons',
        slots: [
          { ...VARIPUCK, port: 'Hardpoint Weapon Wing Left', children: [gun] },
          { ...VARIPUCK, port: 'Hardpoint Weapon Wing Right', children: [gun] },
          { ...VARIPUCK, port: 'Hardpoint Weapon Nose', children: [gun] },
        ],
      },
    ]);
    expect(el.querySelectorAll('li.slot').length).toBe(1);
    const kid = el.querySelector('.kid')!;
    const fig = kid.querySelector('button.kid-btn .fig.total')!;
    expect(fig).toBeTruthy();
    expect(fig.querySelector('.fig-l')?.textContent?.trim()).toBe('codex.module.total');
    expect(fig.querySelector('.n')?.textContent?.trim()).toBe('130.95');
    expect(kid.querySelector('.kid-line > .fig')).toBeNull();
    // The damage keeps the "3×" reminder; the speed every gun shares reads
    // once, without it (#351).
    expect(
      Array.from(kid.querySelectorAll('.slot-stats .stat')).map(
        (st) => st.querySelector('dt .mult')?.textContent?.trim() ?? null,
      ),
    ).toEqual(['3×', null]);
    expect(
      Array.from(kid.querySelectorAll('.slot-stats dd')).map((d) => d.textContent?.trim()),
    ).toEqual(['43.65', '1,480 m/s']);
  });

  it('shows who made it and what it is on one meta line', () => {
    const el = render([{ section: 'weapons', slots: [PANTHER] }]);
    expect(el.querySelector('.meta-txt')?.textContent?.trim()).toBe('KLA · Gun');
    expect(el.querySelector('.tag.dmg')).toBeTruthy(); // the ENERGY badge
  });

  it('prices a swap on the figure shown: DPS against DPS, alpha only without one', () => {
    const gun = (fireRate: number, energy: number) => ({
      kind: 'weapon' as const,
      payload: { className: 'KLWE_LaserRepeater_S3', size: 3, weaponParams: { fireRate } },
      ammoPayload: { impactDamage: { energy } },
    });
    // Twice the alpha of the stock gun (+100 %) at a quarter of its fire rate: 43.65 DPS after 87.3.
    const swapped = { ...PANTHER, draftState: 'changed' as const, deltaPct: 100, stockItem: gun(240, 21.825) };
    fixture.componentRef.setInput('occupantsBySection', new Map([['weapons', [{ section: 'weapons', count: 1, ...gun(60, 43.65) }]]]));
    const el = render([{ section: 'weapons', slots: [swapped] }]);
    expect(el.querySelector('.fig .u')?.textContent?.trim()).toBe('codex.equipped.burstDps');
    expect(el.querySelector('.dl.down')?.textContent).toBe('-44');
    // No figure for the stock gun: no delta, and never the alpha one.
    render([{ section: 'weapons', slots: [{ ...swapped, stockItem: { kind: null, payload: null, ammoPayload: undefined } }] }]);
    expect(el.querySelector('.dl.up, .dl.down')).toBeNull();
    // Without a DPS the figure IS the alpha damage, and the percentage belongs to it.
    fixture.componentRef.setInput('occupantsBySection', new Map());
    render([{ section: 'weapons', slots: [swapped] }]);
    expect(el.querySelector('.dl.up')?.textContent).toBe('+22');
  });

  it('prices a swapped quantum drive in the range shown, in Gm', () => {
    const drive = (quantumFuelRequirement: number) => ({
      kind: 'component' as const,
      payload: { className: 'KLWE_LaserRepeater_S3', size: 1, stats: { SCItemQuantumDriveParams: { quantumFuelRequirement } } },
      ammoPayload: undefined,
    });
    fixture.componentRef.setInput('fuelQuantum', 1);
    fixture.componentRef.setInput('occupantsBySection', new Map([['quantum', [{ section: 'quantum', count: 1, ...drive(0.01) }]]]));
    const el = render([{ section: 'quantum', slots: [{ ...PANTHER, draftState: 'changed', deltaPct: 100, stockItem: drive(0.02) }] }]);
    const value = Number(el.querySelector('.fig .n')?.textContent?.replace(/[^\d]/g, ''));
    expect(value).toBeGreaterThan(0);
    expect(el.querySelector('.dl.up')?.textContent).toBe(`+${value / 2}`);
  });

  it('keeps a crafting quality with the item it was set for', () => {
    fixture.componentRef.setInput('craftQualities', new Map([['hp>GUN_A', [900]]]));
    const quality = (className: string) =>
      fixture.componentInstance.rowQuality({ count: 1, ports: [{ rawPort: 'hp' }], slot: { ...PANTHER, rawPort: 'hp', className } } as never);
    expect(quality('GUN_A')).toBe(900);
    expect(quality('GUN_B')).toBeNull();
  });

  it('renders the group total as the right-hand figure and keeps every per-item stat in the dl', () => {
    const el = render([{ section: 'weapons', slots: [PANTHER] }]);
    // MASTER §6: "right figure (…) with delta chip when changed". The figure is
    // the GROUP total; the per-item value stays in the l3 run beside it, exactly
    // as the concept draws it ("279 Dauer-DPS" in l3, "837 Dauer-DPS" in the
    // figure — concept/part-06.html:322 + :324). One gun, so both read 43.65.
    expect(el.querySelector('.fig .n')?.textContent?.trim()).toBe('43.65');
    expect(el.querySelector('.fig .u')?.textContent?.trim()).toBe('codex.equipped.alphaDamage');
    const values = Array.from(el.querySelectorAll('.slot-stats dd')).map((d) =>
      d.textContent?.trim(),
    );
    expect(values).toEqual(['43.65', '1,480 m/s', '1,924 m', '0.09 m']);
    // Derived rows stay marked so nobody reads them as extracted values.
    expect(el.querySelectorAll('.slot-stats .derived').length).toBe(1);
  });

  it('collapses identical mounts into one "3× S3" row without faking a position', () => {
    const el = render([
      {
        section: 'weapons',
        slots: [
          { ...PANTHER, port: 'Hardpoint Weapon Top Left' },
          { ...PANTHER, port: 'Hardpoint Weapon Top Right' },
          { ...PANTHER, port: 'Hardpoint Weapon Bottom' },
        ],
      },
    ]);
    expect(el.querySelectorAll('.slot').length).toBe(1);
    expect(el.querySelector('.size-tag')?.textContent?.trim()).toBe('3× S3');
    expect(el.querySelector('.slot-port')?.textContent?.trim()).toBe(
      '3× Hardpoint Weapon (Top Left / Top Right / Bottom)',
    );
  });

  it('omits the meta line entirely when the extract identifies nothing', () => {
    const bare = slot({ port: 'Hardpoint X', className: 'X', kind: 'item', name: 'X' });
    const el = renderUnfolded([{ section: 'structure', slots: [bare] }]);
    expect(el.querySelector('.meta-txt')).toBeNull();
    expect(el.querySelector('.tag')).toBeNull();
    expect(el.querySelector('.slot-item')?.textContent?.trim()).toBe('X');
  });

  it('marks a stock-empty mount as empty instead of inventing an occupant', () => {
    const el = render([{ section: 'weapons', slots: [slot({ port: 'Hardpoint Weapon Bottom' })] }]);
    expect(el.querySelector('.slot')?.classList).toContain('empty');
    expect(el.querySelector('.slot-empty')).toBeTruthy();
    expect(el.querySelector('.slot-item')).toBeNull();
  });

  it('badges an empty mount with the size the HARDPOINT accepts', () => {
    const el = render([
      { section: 'weapons', slots: [slot({ port: 'Hardpoint Gun Nose', portSize: 4 })] },
    ]);
    expect(el.querySelector('.size-tag')?.textContent?.trim()).toBe('S4');
    expect(el.querySelector('.size-tag')?.classList).toContain('muted');
  });

  it('chains the mount to the weapon seat inside it, counted per mount', () => {
    const el = render([
      {
        section: 'weapons',
        slots: [
          { ...VARIPUCK, port: 'Hardpoint Weapon Wing Left' },
          { ...VARIPUCK, port: 'Hardpoint Weapon Wing Right' },
          { ...VARIPUCK, port: 'Hardpoint Weapon Nose' },
        ],
      },
    ]);
    // One collapsed row: the mount headline, then its sub-slot beside it.
    expect(el.querySelectorAll('.slot').length).toBe(1);
    expect(el.querySelector('.slot-item')?.textContent?.trim()).toBe('VariPuck S3 Gimbal Mount');
    const kid = el.querySelector('.kid');
    expect(kid).toBeTruthy();
    // 3 mounts × 1 gun seat each — the "3× S3" the admin asked to read.
    expect(kid?.querySelector('.size-tag')?.textContent?.trim()).toBe('3× S3');
    // Nothing resolvable in the seat → an explicit placeholder, not a dropped row.
    expect(kid?.querySelector('.kid-empty')?.textContent?.trim()).toBe('—');
    expect(kid?.querySelector('.meta-txt')?.textContent?.trim()).toBe('Weapon Gun');
  });

  // ── admin feedback dbdb2ffe ───────────────────────────────────────────────

  it('renders the sub-slot as an indented sub-entry, not as a sibling of the mount', () => {
    // "Der Strich neben Gimbal muss unter drunter links neben die waffe da es
    // ein unterbereich ist von Gimbal! Wie ein Absatz der eingerückt ist!"
    const el = render([{ section: 'weapons', slots: [VARIPUCK] }]);
    const duo = el.querySelector('.duo')!;
    const children = Array.from(duo.children);
    // Exactly two levels, in order: the mount's own line, then its sub-slots.
    expect(children.length).toBe(2);
    expect(children[0].classList).toContain('main');
    expect(children[1].tagName).toBe('UL');
    expect(children[1].classList).toContain('kids');
    // The mount's card, figure and tools live on the mount's line…
    expect(duo.querySelector('.main > .slot-btn')).toBeTruthy();
    // …and the horizontal dash that used to sit beside the mount is gone.
    expect(el.querySelector('.chain')).toBeNull();
  });

  it('keeps the mount tools on the MOUNT line, never beside the gun inside it', () => {
    // "Das tooltip ist rechts neben der Repeater von Gimbal? das muss in
    // Gimbal rein da es damit zusammenhängt."
    const el = render([
      {
        section: 'weapons',
        slots: [
          {
            ...VARIPUCK,
            children: [
              child({
                port: 'Hardpoint Class 3',
                className: 'KLWE_LaserRepeater_S3',
                kind: 'weapon' as const,
                name: 'CF-337 Panther Repeater',
                size: 3,
              }),
            ],
          },
        ],
      },
    ]);
    expect(el.querySelector('.main > .slot-menu')).toBeTruthy();
    expect(el.querySelector('.main > .slot-swap-action')).toBeTruthy();
    // The mount's own swap stays on the mount line; the gun only gets its own (#1311).
    expect(el.querySelectorAll('.kids .slot-swap-action:not(.kid-swap-action)').length).toBe(0);
  });

  it('gives the gun inside a mount its OWN stat sheet button', () => {
    // "von den Waffen fehlt es komplett" — the mount's ⓘ describes the mount.
    const inspects: LayoutTarget[] = [];
    fixture.componentInstance.inspected.subscribe((v) => inspects.push(v));
    const el = render([
      {
        section: 'weapons',
        slots: [
          { ...VARIPUCK, port: 'Hardpoint Weapon Wing Left', rawPort: 'hardpoint_weapon_wing_left',
            children: [
              child({
                port: 'Hardpoint Class 3',
                rawPorts: ['hardpoint_class_3'],
                className: 'KLWE_LaserRepeater_S3',
                kind: 'weapon' as const,
                name: 'CF-337 Panther Repeater',
                size: 3,
                stats: [{ labelKey: 'codex.equipped.alphaDamage', value: 43.65, format: 'dec' }],
              }),
            ] },
        ],
      },
    ]);
    pickStats(el.querySelector('.kid .slot-menu'));
    expect(inspects.length).toBe(1);
    // The GUN, not the gimbal it sits in.
    expect(inspects[0].child?.className).toBe('KLWE_LaserRepeater_S3');
    expect(inspects[0].slot.className).toBe('Mount_Gimbal_S3');
    expect(inspects[0].rawPorts).toEqual(['hardpoint_weapon_wing_left.hardpoint_class_3']);
    // The alpha figure the admin pointed at stays beside the gun it belongs to.
    expect(el.querySelector('.kid .fig .n')?.textContent?.trim()).toBe('43.65');
  });

  it('marks a row as locatable only when its port has a hull position', () => {
    const located = { ...PANTHER, rawPort: 'hardpoint_weapon_top_left' };
    const unknown = slot({ port: 'Hardpoint Weapon Bottom', rawPort: 'hardpoint_weapon_bottom' });
    fixture.componentRef.setInput('locatablePorts', ['hardpoint_weapon_top_left']);
    const el = render([{ section: 'weapons', slots: [located, unknown] }]);
    const rows = Array.from(el.querySelectorAll('.slot'));
    expect(rows[0].classList).toContain('located');
    expect(rows[1].classList).not.toContain('located');
  });

  it('emits the raw port names of a hovered row, and null on leave', () => {
    const seen: (string[] | null)[] = [];
    fixture.componentInstance.hovered.subscribe((v) => seen.push(v));
    const el = render([
      {
        section: 'weapons',
        slots: [
          { ...PANTHER, rawPort: 'hardpoint_weapon_top_left' },
          { ...PANTHER, rawPort: 'hardpoint_weapon_top_right' },
        ],
      },
    ]);
    const row = el.querySelector('.slot') as HTMLElement;
    row.dispatchEvent(new MouseEvent('mouseenter'));
    row.dispatchEvent(new MouseEvent('mouseleave'));
    // The two identical mounts collapse into ONE row standing for both ports.
    expect(seen).toEqual([['hardpoint_weapon_top_left', 'hardpoint_weapon_top_right'], null]);
  });

  it('emits null for a row whose port name the extract never carried', () => {
    const seen: (string[] | null)[] = [];
    fixture.componentInstance.hovered.subscribe((v) => seen.push(v));
    const el = render([{ section: 'weapons', slots: [PANTHER] }]); // no rawPort
    (el.querySelector('.slot') as HTMLElement).dispatchEvent(new MouseEvent('mouseenter'));
    expect(seen).toEqual([null]);
  });

  it('highlights the row the hull map points at', () => {
    fixture.componentRef.setInput('activePorts', ['hardpoint_weapon_top_left']);
    const el = render([
      {
        section: 'weapons',
        slots: [
          { ...PANTHER, rawPort: 'hardpoint_weapon_top_left' },
          slot({ port: 'Hardpoint Weapon Bottom', rawPort: 'hardpoint_weapon_bottom' }),
        ],
      },
    ]);
    const rows = Array.from(el.querySelectorAll('.slot'));
    expect(rows[0].classList).toContain('on');
    expect(rows[1].classList).not.toContain('on');
  });

  it('says so when a real gun has no numbers in this extract', () => {
    const el = render([
      {
        section: 'weapons',
        slots: [{ ...PANTHER, stats: [], statsMissing: true }],
      },
    ]);
    expect(el.querySelector('.slot-note')).toBeTruthy();
    expect(el.querySelector('.slot-stats')).toBeNull();
  });

  it('orders the configurable blocks first and de-emphasises the fixed rest', () => {
    const el = render([
      { section: 'structure', slots: [slot({ port: 'Hardpoint Thruster', className: 'T', kind: 'component', name: 'T' })] },
      { section: 'lifeSupport', slots: [slot({ port: 'Hardpoint Life Support', className: 'L', kind: 'item', name: 'L' })] },
      { section: 'weapons', slots: [PANTHER] },
    ]);
    const order = Array.from(el.querySelectorAll('.mod-sec')).map((s) =>
      s.getAttribute('data-sec'),
    );
    expect(order).toEqual(['weapons', 'lifeSupport', 'structure']);
    const fixed = el.querySelector('.mod-sec[data-sec="structure"]');
    expect(fixed?.classList).toContain('fixed');
  });

  it('opens the swap picker when a CONFIGURABLE module is clicked', () => {
    const swaps: LayoutTarget[] = [];
    const inspects: LayoutTarget[] = [];
    fixture.componentInstance.swapRequested.subscribe((v) => swaps.push(v));
    fixture.componentInstance.inspected.subscribe((v) => inspects.push(v));
    const el = render([{ section: 'weapons', slots: [PANTHER, { ...PANTHER, port: 'B' }] }]);
    (el.querySelector('button.slot-btn') as HTMLButtonElement).click();
    expect(inspects.length).toBe(0);
    expect(swaps.length).toBe(1);
    expect(swaps[0].slot.className).toBe('KLWE_LaserRepeater_S3');
    expect(swaps[0].count).toBe(2); // the collapsed row stands for both mounts
    expect(swaps[0].child).toBeNull();
  });

  it('falls back to the stat sheet for a block that cannot be configured', () => {
    const swaps: LayoutTarget[] = [];
    const inspects: LayoutTarget[] = [];
    fixture.componentInstance.swapRequested.subscribe((v) => swaps.push(v));
    fixture.componentInstance.inspected.subscribe((v) => inspects.push(v));
    const thruster = slot({
      port: 'Hardpoint Thruster',
      className: 'T',
      kind: 'component',
      name: 'T',
    });
    const el = renderUnfolded([{ section: 'structure', slots: [thruster] }]);
    (el.querySelector('button.slot-btn') as HTMLButtonElement).click();
    expect(swaps.length).toBe(0);
    expect(inspects.length).toBe(1);
    // Nothing to swap here, so the row carries no swap button…
    expect(el.querySelector('.slot-swap-action')).toBeNull();
    // …but its numbers are as worth reading as a gun's, so the ⓘ stays
    // (feedback dbdb2ffe: "die anderen Module auch überprüfen … ob alles
    // alles hat"). It was configurable-only before.
    pickStats(el.querySelector('.slot-menu'));
    expect(inspects.length).toBe(2);
    expect(inspects[1].slot.className).toBe('T');
    expect(inspects[1].child).toBeNull();
  });

  it('keeps the full stat sheet reachable from a configurable row', () => {
    const inspects: LayoutTarget[] = [];
    fixture.componentInstance.inspected.subscribe((v) => inspects.push(v));
    const el = render([{ section: 'weapons', slots: [PANTHER] }]);
    pickStats(el.querySelector('.slot-menu'));
    expect(inspects.length).toBe(1);
    expect(inspects[0].slot.className).toBe('KLWE_LaserRepeater_S3');
  });

  // #1311: the gun inside a mount swaps on its own, through the same picker.
  it('gives the gun inside a configurable mount its own swap button', () => {
    const swaps: LayoutTarget[] = [];
    const warms: LayoutTarget[] = [];
    fixture.componentInstance.swapRequested.subscribe((v) => swaps.push(v));
    fixture.componentInstance.swapWarm.subscribe((v) => warms.push(v));
    const gun = child({
      port: 'Hardpoint Class 3', rawTypes: ['WeaponGun'], className: 'KLWE_LaserRepeater_S3',
      kind: 'weapon' as const, name: 'CF-337 Panther Repeater', size: 3,
    });
    const el = render([{ section: 'weapons', slots: [{ ...VARIPUCK, children: [gun] }] }]);
    const btn = el.querySelector<HTMLButtonElement>('.kid .kid-swap-action');
    expect(btn).toBeTruthy();
    expect(btn!.getAttribute('aria-label')).toBe('codex.swap.open');
    btn!.dispatchEvent(new Event('pointerdown'));
    btn!.click();
    expect(warms.at(-1)?.child?.className).toBe('KLWE_LaserRepeater_S3');
    expect(swaps.length).toBe(1);
    expect(swaps[0].child?.className).toBe('KLWE_LaserRepeater_S3');
    expect(swaps[0].child?.rawTypes).toEqual(['WeaponGun']);
    expect(swaps[0].slot.className).toBe('Mount_Gimbal_S3');
  });

  // #450: a PDC turret's gun sits on an `uneditable` port — readable, never swappable.
  it('gives a locked sub-slot in a configurable block no swap, its click opens the sheet', () => {
    const swaps: LayoutTarget[] = [];
    const inspects: LayoutTarget[] = [];
    fixture.componentInstance.swapRequested.subscribe((v) => swaps.push(v));
    fixture.componentInstance.inspected.subscribe((v) => inspects.push(v));
    const gun = child({
      port: 'Hardpoint Class 2', rawTypes: ['WeaponGun'], className: 'BEHR_LaserRepeater_PDC_S1',
      kind: 'weapon' as const, name: 'PDC Repeater', size: 1, swappable: false,
    });
    const el = render([{ section: 'remoteTurrets', slots: [{ ...VARIPUCK, children: [gun] }] }]);
    expect(el.querySelector('.kid-swap-action')).toBeNull();
    expect(el.querySelector('.kid .slot-menu')).toBeTruthy();
    el.querySelector<HTMLButtonElement>('.kid .kid-btn')!.click();
    expect(swaps.length).toBe(0);
    expect(inspects.at(-1)?.child?.className).toBe('BEHR_LaserRepeater_PDC_S1');
  });

  it('a fixed block gives the gun inside a mount no swap button', () => {
    const gun = child({ port: 'Hardpoint Class 3', className: 'G', kind: 'weapon' as const, name: 'G', size: 3 });
    const el = renderUnfolded([{ section: 'structure', slots: [{ ...VARIPUCK, children: [gun] }] }]);
    expect(el.querySelector('.kid-swap-action')).toBeNull();
    expect(el.querySelector('.kid .slot-menu')).toBeTruthy();
  });

  it('targets the gun INSIDE a mount when its sub-slot is clicked', () => {
    const swaps: LayoutTarget[] = [];
    fixture.componentInstance.swapRequested.subscribe((v) => swaps.push(v));
    const filled = {
      ...VARIPUCK,
      children: [
        child({
          port: 'Hardpoint Class 3',
          className: 'KLWE_LaserRepeater_S3',
          kind: 'weapon' as const,
          name: 'CF-337 Panther Repeater',
          size: 3,
        }),
      ],
    };
    const el = render([{ section: 'weapons', slots: [filled] }]);
    (el.querySelector('button.kid-btn') as HTMLButtonElement).click();
    expect(swaps.length).toBe(1);
    expect(swaps[0].child?.className).toBe('KLWE_LaserRepeater_S3');
  });

  it('does not open a picker for a sub-slot the extract left empty and unknown', () => {
    const swaps: LayoutTarget[] = [];
    fixture.componentInstance.swapRequested.subscribe((v) => swaps.push(v));
    const el = render([{ section: 'weapons', slots: [VARIPUCK] }]);
    expect(el.querySelector('button.kid-btn')).toBeNull(); // empty seat is inert
    expect(swaps.length).toBe(0);
  });

  it('opens the picker for an empty sub-slot whose accepted type is known (Falle 3)', () => {
    const swaps: LayoutTarget[] = [];
    fixture.componentInstance.swapRequested.subscribe((v) => swaps.push(v));
    const known = {
      ...VARIPUCK,
      rawPort: 'hardpoint_weapon_wing_left',
      children: [child({ port: 'Hardpoint Class 3', rawPorts: ['hardpoint_class_2'], rawTypes: ['WeaponGun'] })],
    };
    const el = render([{ section: 'weapons', slots: [known] }]);
    const btn = el.querySelector('button.kid-btn.open-bay') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    btn.click();
    expect(swaps.length).toBe(1);
    expect(swaps[0].child?.rawTypes).toEqual(['WeaponGun']);
    expect(swaps[0].rawPorts).toEqual(['hardpoint_weapon_wing_left.hardpoint_class_2']);
  });

  // ── admin request 1add86a4 ────────────────────────────────────────────────

  it('says an unfitted GUN mount lacks extract data, not that the ship is unarmed', () => {
    const el = render([
      {
        section: 'weapons',
        slots: [
          slot({
            port: 'Hardpoint Weapon Bottom',
            emptyLabelKey: 'codex.detail.loadoutEmptyWeaponMount',
          }),
        ],
      },
    ]);
    // The default "empty (stock)" copy would read as "this ship has no gun".
    expect(el.querySelector('.slot-empty')?.textContent?.trim()).toBe(
      'codex.detail.loadoutEmptyWeaponMount',
    );
  });

  it('puts a block note behind an info tooltip at its heading (#349)', () => {
    const el = render([
      {
        section: 'weapons',
        slots: [PANTHER],
        notes: [{ key: 'codex.equipped.armamentMissing', params: { count: 3 } }],
      },
    ]);
    const info = el.querySelector('.mod-sec[data-sec="weapons"] .sec-head .sec-info');
    expect(info?.getAttribute('aria-label')).toBe('codex.moduleSection.infoLabel');
    expect(el.querySelector('.sec-note')).toBeNull();
    expect(el.querySelector('.mod-sec[data-sec="weapons"]')?.textContent).not.toContain('codex.equipped.armamentMissing');
  });

  it('stacks identical shield generators like weapons, an empty bay keeps its own row (#348)', () => {
    const bay = (port: string, className: string | null) =>
      slot({
        port,
        className,
        kind: className ? ('component' as const) : null,
        name: className ? 'Sechs Shield' : null,
        size: className ? 1 : null,
        // The ship page only pins UNFITTED configurable bays to their own row.
        noCollapse: !className,
        roleKey: 'codex.moduleRole.shieldGenerator',
        emptySwappable: !className,
        portSize: 1,
      });
    const el = render([
      {
        section: 'shields',
        slots: [
          bay('Hardpoint Shield Generator 01', null),
          bay('Hardpoint Shield Generator 02', 'SHLD_SECO_S01'),
          bay('Hardpoint Shield Generator 03', 'SHLD_SECO_S01'),
        ],
      },
    ]);
    // Empty bay + "2× S1" — the empty one never hides inside the stack.
    expect(el.querySelectorAll('.slot').length).toBe(2);
    expect(el.querySelector('.slot:not(.empty) .size-tag')?.textContent?.trim()).toBe('2× S1');
    // "Einzeln" lists the three bays again, one row each.
    (el.querySelector('.mod-sec[data-sec="shields"] .sec-btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.slot').length).toBe(3);
    expect(el.querySelectorAll('.tag.role').length).toBe(3);
  });

  it('greys the passive shield generator and never stacks it with the active ones (4263fed1, #348)', () => {
    // The ship page puts the stock role into the grouping key.
    const bay = (port: string, roleKey: string) =>
      slot({
        port,
        className: 'SHLD_SECO_S01',
        kind: 'component',
        name: 'WEB',
        size: 1,
        roleKey,
        groupKey: `SHLD_SECO_S01|1|||${roleKey}`,
        stats: [{ labelKey: 'codex.equipped.shieldHp', value: 2160, format: 'int' }],
      });
    const el = render([
      {
        section: 'shields',
        slots: [
          bay('Hardpoint Shield Generator 01', 'codex.module.badge.active'),
          bay('Hardpoint Shield Generator 02', 'codex.module.badge.active'),
          bay('Hardpoint Shield Generator 03', 'codex.module.badge.passive'),
        ],
      },
    ]);
    const rows = Array.from(el.querySelectorAll('li.slot'));
    // "2× … Aktiv" + "1× … Passiv" — one tag per row stays true for every bay in it.
    expect(rows.length).toBe(2);
    expect(rows.map((r) => r.classList.contains('inactive'))).toEqual([false, true]);
    expect(rows.map((r) => r.querySelector('.size-tag')?.textContent?.trim())).toEqual(['2× S1', 'S1']);
    expect(rows[1].querySelector('.tag.role')?.textContent?.trim()).toBe('codex.module.badge.passive');
    // Split: three single generators, no "Gesamt", no multiplier.
    (el.querySelector('.mod-sec[data-sec="shields"] .sec-btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    const single = Array.from(el.querySelectorAll('li.slot'));
    expect(single.length).toBe(3);
    expect(single.map((r) => r.classList.contains('inactive'))).toEqual([false, false, true]);
    expect(el.querySelector('.fig.total')).toBeNull();
    expect(el.querySelector('.slot-stats .mult')).toBeNull();
  });

  it('stacks identical countermeasure launchers too (#348)', () => {
    const launcher = (port: string) =>
      slot({
        port,
        className: 'CNOU_Nomad_CML_Flare',
        kind: 'weapon',
        name: 'Decoy Launcher',
        size: 1,
        typeLabel: 'Countermeasure Launcher',
      });
    const el = render([
      {
        section: 'countermeasures',
        slots: [launcher('Hardpoint Countermeasure Left'), launcher('Hardpoint Countermeasure Right')],
      },
    ]);
    expect(el.querySelectorAll('li.slot').length).toBe(1);
    expect(el.querySelector('.size-tag')?.textContent?.trim()).toBe('2× S1');
  });

  it('folds two identical coolers into one "2×" row with the cooling total on the card', () => {
    // 4263fed1: "wenn 2x Ultra Flow drin sind, dann können diese auch als 2x
    // Ultraflow angezeigt werden … Kühlleistung ins Fenster oben rechts".
    const cooler = (port: string) =>
      slot({
        port,
        className: 'COOL_JUST_S01_UltraFlow',
        kind: 'component',
        name: 'UltraFlow',
        size: 1,
        manufacturerCode: 'JUST',
        typeLabel: 'Cooler',
        stats: [
          { labelKey: 'codex.equipped.coolingRate', value: 34, format: 'dec' },
          { labelKey: 'codex.equipped.powerDraw', value: 3, format: 'dec' },
        ],
      });
    const el = render([
      { section: 'coolers', slots: [cooler('Hardpoint Cooler Left'), cooler('Hardpoint Cooler Right')] },
    ]);
    expect(el.querySelectorAll('li.slot').length).toBe(1);
    expect(el.querySelector('.size-tag')?.textContent?.trim()).toBe('2× S1');
    const fig = el.querySelector('button.slot-btn .fig.total')!;
    expect(fig.querySelector('.fig-l')?.textContent?.trim()).toBe('codex.module.total');
    expect(fig.querySelector('.n')?.textContent?.trim()).toBe('68'); // 34 × 2, no "/s"
    expect(fig.querySelector('.u')?.textContent?.trim()).toBe('codex.equipped.coolingRate');
    expect(
      Array.from(el.querySelectorAll('.slot-stats dt')).map((d) => d.textContent?.replace(/\s+/g, ' ').trim()),
    ).toEqual(['2× codex.equipped.coolingRate', '2× codex.equipped.powerDraw']);
    expect(
      Array.from(el.querySelectorAll('.slot-stats dd')).map((d) => d.textContent?.trim()),
    ).toEqual(['34', '3']);
    // The block still offers to list them one by one.
    expect(el.querySelector('.mod-sec[data-sec="coolers"] .sec-btn')).toBeTruthy();
  });

  it('tells the shield CONTROL module apart from a generator bay', () => {
    const el = render([
      {
        section: 'shields',
        slots: [
          slot({
            port: 'Hardpoint Controller Shield',
            className: 'Controller_Shield_CNOU_Nomad',
            kind: 'item',
            name: 'Shield Controller',
            roleKey: 'codex.moduleRole.shieldController',
          }),
        ],
      },
    ]);
    expect(el.querySelector('.tag.role')?.textContent?.trim()).toBe(
      'codex.moduleRole.shieldController',
    );
  });

  it('opens the picker for an empty bay we know the accepted type of', () => {
    const swaps: LayoutTarget[] = [];
    fixture.componentInstance.swapRequested.subscribe((v) => swaps.push(v));
    const el = render([
      {
        section: 'shields',
        slots: [
          slot({
            port: 'Hardpoint Shield Generator 01',
            rawPort: 'hardpoint_shield_generator_01',
            emptySwappable: true,
            portSize: 1,
          }),
        ],
      },
    ]);
    const btn = el.querySelector('button.slot-btn.open-bay') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    btn.click();
    expect(swaps.length).toBe(1);
    expect(swaps[0].slot.rawPort).toBe('hardpoint_shield_generator_01');
    expect(swaps[0].child).toBeNull();
  });

  it('leaves an empty bay inert when nothing says what fits in it', () => {
    const swaps: LayoutTarget[] = [];
    fixture.componentInstance.swapRequested.subscribe((v) => swaps.push(v));
    const el = render([
      { section: 'weapons', slots: [slot({ port: 'Hardpoint Weapon Bottom' })] },
    ]);
    expect(el.querySelector('button.slot-btn')).toBeNull();
    expect(swaps.length).toBe(0);
  });

  it('gives countermeasures a read-only block of their own, below the choices', () => {
    const rack = slot({
      port: 'Hardpoint Missiles Wing Left',
      className: 'MRCK_S04_CNOU_Quad_S02_Left',
      kind: 'weapon',
      name: 'MSD-442 Missile Rack',
      size: 4,
      typeLabel: 'Missile Rack',
      stats: [
        { labelKey: 'codex.equipped.missileCount', value: 4, format: 'int' },
        { labelKey: 'codex.equipped.missileSize', value: 2, format: 'size' },
      ],
    });
    const decoy = slot({
      port: 'Hardpoint Countermeasure Launcher Left',
      className: 'CNOU_Nomad_CML_Flare',
      kind: 'weapon',
      name: 'Decoy Launcher',
      size: 1,
      noCollapse: true,
      typeLabel: 'Countermeasure Launcher',
    });
    const el = render([
      { section: 'countermeasures', slots: [decoy] },
      { section: 'missiles', slots: [rack] },
    ]);
    const order = Array.from(el.querySelectorAll('.mod-sec')).map((s) =>
      s.getAttribute('data-sec'),
    );
    expect(order).toEqual(['missiles', 'countermeasures']);
    // The rack leads with what it CARRIES, not only with its own size — the
    // count is the row's headline figure, and the l3 run under it keeps every
    // curated stat, the headline quantity included.
    const missilesSec = el.querySelector('.mod-sec[data-sec="missiles"]');
    expect(missilesSec?.querySelector('.fig .n')?.textContent?.trim()).toBe('4');
    const rackStats = Array.from(missilesSec?.querySelectorAll('.slot-stats dd') ?? []).map(
      (d) => d.textContent?.trim(),
    );
    expect(rackStats).toEqual(['4', 'S2']);
    // The launcher still opens its stat sheet — it just isn't a swap any more
    // (32659942), so the block wears the "not configurable" tag.
    const cm = el.querySelector('.mod-sec[data-sec="countermeasures"]');
    expect(cm?.querySelector('button.slot-btn')).toBeTruthy();
    expect(cm?.classList).toContain('fixed');
    expect(cm?.querySelector('.sec-tag')).toBeTruthy();
  });

  // ── "alle oder einzeln" (32659942) ────────────────────────────────────────

  const THREE_MOUNTS: LayoutSection[] = [
    {
      section: 'weapons',
      slots: [
        { ...VARIPUCK, port: 'Hardpoint Weapon Wing Left' },
        { ...VARIPUCK, port: 'Hardpoint Weapon Wing Right' },
        { ...VARIPUCK, port: 'Hardpoint Weapon Nose' },
      ],
    },
  ];

  it('offers to split a collapsed block into one row per hardpoint', () => {
    const el = render(THREE_MOUNTS);
    expect(el.querySelectorAll('.slot').length).toBe(1);

    const toggle = el.querySelector(
      '.mod-sec[data-sec="weapons"] .sec-btn',
    ) as HTMLButtonElement;
    expect(toggle).toBeTruthy();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    toggle.click();
    fixture.detectChanges();
    // Every mount is now its own decision, each naming its own position.
    expect(el.querySelectorAll('.slot').length).toBe(3);
    expect(
      Array.from(el.querySelectorAll('.duo > .main > .slot-btn > .slot-port')).map((p) =>
        p.textContent?.trim(),
      ),
    ).toEqual([
      'Hardpoint Weapon Wing Left',
      'Hardpoint Weapon Wing Right',
      'Hardpoint Weapon Nose',
    ]);
    expect(el.querySelector('.size-tag')?.textContent?.trim()).toBe('S3');
    expect(
      (el.querySelector('.mod-sec[data-sec="weapons"] .sec-btn') as HTMLElement).getAttribute(
        'aria-expanded',
      ),
    ).toBe('true');
  });

  it('swaps a single hardpoint once the block is split, not all three at once', () => {
    const swaps: LayoutTarget[] = [];
    fixture.componentInstance.swapRequested.subscribe((v) => swaps.push(v));
    const el = render(THREE_MOUNTS);

    (el.querySelector('button.slot-btn') as HTMLButtonElement).click();
    expect(swaps[0].count).toBe(3); // collapsed: the row stands for all three

    (el.querySelector('.mod-sec[data-sec="weapons"] .sec-btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    (el.querySelectorAll('button.slot-btn')[1] as HTMLButtonElement).click();
    expect(swaps[1].count).toBe(1);
    expect(swaps[1].slot.port).toBe('Hardpoint Weapon Wing Right');
  });

  it('offers the split only where collapsing actually hides a hardpoint', () => {
    const el = render([{ section: 'weapons', slots: [PANTHER] }]);
    expect(el.querySelector('.sec-btn')).toBeNull();
  });

  it('folds the airframe away until it is asked for', () => {
    const thruster = slot({
      port: 'Hardpoint Thruster',
      className: 'T',
      kind: 'component',
      name: 'T',
    });
    const el = render([{ section: 'weapons', slots: [PANTHER] }, { section: 'structure', slots: [thruster] }]);
    // The heading and its census stay — only the inventory is folded.
    const fixed = el.querySelector('.mod-sec[data-sec="structure"]') as HTMLDetailsElement;
    expect(fixed.querySelector('.sec-ct')).toBeTruthy();
    expect(fixed.open).toBe(false);
    expect(fixed.querySelector('.sec-rows')).toBeNull();
    // Folded away → the preview lives in the summary instead (MASTER §6).
    expect(fixed.querySelector('.fold-preview')).toBeTruthy();
    // A configurable block starts OPEN — its rows are never hidden by default.
    const weapons = el.querySelector('.mod-sec[data-sec="weapons"]') as HTMLDetailsElement;
    expect(weapons.open).toBe(true);
    expect(weapons.querySelector('.sec-rows')).toBeTruthy();

    // The native <details> toggle event is queued asynchronously by the spec
    // (fires after the click's own task), so driving it through a synthetic
    // `.click()` racing a synchronous `detectChanges()` is flaky — go through
    // the same signal the real toggle event updates (`onToggle` is a thin
    // wrapper around it) instead.
    fixture.componentInstance.toggleFold('structure');
    fixture.detectChanges();
    expect(fixed.querySelector('.sec-rows')).toBeTruthy();
  });

  // ── folded-preview (MASTER §6) ────────────────────────────────────────────
  it('shows the fold preview once a block is manually closed, with no controls in it', () => {
    const el = render([{ section: 'weapons', slots: [PANTHER] }]);
    const weapons = el.querySelector('.mod-sec[data-sec="weapons"]') as HTMLDetailsElement;
    expect(weapons.open).toBe(true);
    expect(weapons.querySelector('.fold-preview')).toBeNull();

    fixture.componentInstance.toggleFold('weapons');
    fixture.detectChanges();
    expect(weapons.open).toBe(false);
    expect(weapons.querySelector('.sec-rows')).toBeNull();
    const preview = weapons.querySelector('.fold-preview') as HTMLElement;
    expect(preview).toBeTruthy();
    // Folded: no tools, no swap button, no grip — just the read-only preview.
    expect(preview.querySelector('button')).toBeNull();
  });

  it('hides the fold preview again once the block is reopened', () => {
    const el = render([{ section: 'weapons', slots: [PANTHER] }]);
    const weapons = el.querySelector('.mod-sec[data-sec="weapons"]') as HTMLDetailsElement;
    fixture.componentInstance.toggleFold('weapons');
    fixture.detectChanges();
    expect(weapons.querySelector('.fold-preview')).toBeTruthy();

    fixture.componentInstance.toggleFold('weapons');
    fixture.detectChanges();
    expect(weapons.open).toBe(true);
    expect(weapons.querySelector('.fold-preview')).toBeNull();
    expect(weapons.querySelector('.sec-rows')).toBeTruthy();
  });

  // ── "Antrieb & Systeme": eleven headings become four blocks (decision 2) ──

  /** The five sections the concept folds into one block, plus the other three. */
  const FOUR_BLOCK_SHIP: LayoutSection[] = [
    { section: 'weapons', slots: [PANTHER] },
    { section: 'missiles', slots: [slot({ port: 'Hardpoint Missile Rack Left', className: 'R', kind: 'item', name: 'Rack' })] },
    { section: 'shields', slots: [slot({ port: 'Hardpoint Shield Generator 01', className: 'S', kind: 'component', name: 'WEB' })] },
    { section: 'powerPlants', slots: [slot({ port: 'Hardpoint Powerplant 01', className: 'P', kind: 'component', name: 'IonBurst' })] },
    { section: 'quantum', slots: [slot({ port: 'Hardpoint Quantum Drive', className: 'Q', kind: 'component', name: 'Expedition' })] },
    { section: 'coolers', slots: [slot({ port: 'Hardpoint Cooler 01', className: 'C', kind: 'component', name: 'Ultra-Flow' })] },
    { section: 'radar', slots: [slot({ port: 'Hardpoint Radar', className: 'D', kind: 'item', name: 'Beacon' })] },
    { section: 'lifeSupport', slots: [slot({ port: 'Hardpoint Life Support', className: 'L', kind: 'item', name: 'Bolon' })] },
  ];

  it('renders the loadout column as the concept’s four blocks', () => {
    const el = render(FOUR_BLOCK_SHIP);
    const blocks = Array.from(el.querySelectorAll('.mod-sec')).map((b) => b.getAttribute('data-sec'));
    expect(blocks).toEqual(['weapons', 'missiles', 'shields', 'systems']);
  });

  it('opens every block and nested section under the "Alles" lens (#240), the airframe stays folded (#333)', () => {
    fixture.componentRef.setInput('expandAll', true);
    const thruster = slot({ port: 'Hardpoint Thruster', className: 'T', kind: 'component', name: 'T' });
    const el = render([...FOUR_BLOCK_SHIP, { section: 'structure', slots: [thruster] }]);
    const all = Array.from(el.querySelectorAll<HTMLDetailsElement>('details.mod-sec, details.mod-sub'));
    const rest = all.filter((d) => d.getAttribute('data-sec') !== 'structure');
    expect(rest.length).toBeGreaterThan(5);
    expect(rest.every((d) => d.open)).toBe(true);
    const airframe = el.querySelector('.mod-sec[data-sec="structure"]') as HTMLDetailsElement;
    expect(airframe.open).toBe(false);
    expect(airframe.querySelector('.sec-rows')).toBeNull();

    // A manual unfold still opens it.
    fixture.componentInstance.toggleFold('structure');
    fixture.detectChanges();
    expect(el.querySelector('.mod-sec[data-sec="structure"] .sec-rows')).toBeTruthy();

    // Leaving "Alles" restores the default folds (airframe + nested systems).
    fixture.componentRef.setInput('expandAll', false);
    fixture.detectChanges();
    expect((el.querySelector('.mod-sec[data-sec="structure"]') as HTMLDetailsElement).open).toBe(false);
    expect((el.querySelector('.mod-sub[data-sec="coolers"]') as HTMLDetailsElement).open).toBe(false);
  });

  it('keeps all five system sections as subgroups inside the merged block', () => {
    const el = render(FOUR_BLOCK_SHIP);
    const merged = el.querySelector('.mod-sec[data-sec="systems"]') as HTMLDetailsElement;
    expect(merged.classList).toContain('merged');
    const subs = Array.from(merged.querySelectorAll('.mod-sub')).map((b) => b.getAttribute('data-sec'));
    // Order inside the block is the lens' section order, not the input order.
    expect(subs).toEqual(['powerPlants', 'quantum', 'radar', 'coolers', 'lifeSupport']);
    // The block counts every hardpoint it carries, not its subgroups.
    expect(merged.querySelector('.sec-ct')?.textContent).toContain('codex.module.censusSlots');
  });

  it('a subgroup starts closed — a reactor is one level below the block', () => {
    const el = render(FOUR_BLOCK_SHIP);
    const reactor = el.querySelector('.mod-sub[data-sec="powerPlants"]') as HTMLDetailsElement;
    expect(reactor.open).toBe(false);
    // Closed is not hidden: the fold preview still names what is installed.
    expect(reactor.querySelector('.fold-preview')).toBeTruthy();
    fixture.componentInstance.toggleFold('powerPlants');
    fixture.detectChanges();
    expect(reactor.querySelector('.sec-rows .slot-item')?.textContent?.trim()).toBe('IonBurst');
  });

  it('a lens reorders and folds, it never drops a block (concept §7)', () => {
    fixture.componentRef.setInput('sectionOrder', ['weapons', 'shields'] as const);
    const el = render([
      { section: 'weapons', slots: [PANTHER] },
      { section: 'countermeasures', slots: [slot({ port: 'Hardpoint Countermeasure Left', className: 'X', kind: 'item', name: 'Decoy' })] },
      { section: 'structure', slots: [slot({ port: 'Hardpoint Thruster', className: 'T', kind: 'component', name: 'T' })] },
    ]);
    const blocks = Array.from(el.querySelectorAll('.mod-sec')).map((b) => b.getAttribute('data-sec'));
    expect(blocks).toEqual(['weapons', 'countermeasures', 'structure']);
  });

  it('does not nest a group that has nothing to merge', () => {
    const el = render([
      { section: 'weapons', slots: [PANTHER] },
      { section: 'coolers', slots: [slot({ port: 'Hardpoint Cooler 01', className: 'C', kind: 'component', name: 'Ultra-Flow' })] },
    ]);
    expect(el.querySelector('.mod-sec[data-sec="systems"]')).toBeNull();
    expect(el.querySelector('.mod-sec[data-sec="coolers"]')).toBeTruthy();
    expect(el.querySelector('.mod-sub')).toBeNull();
  });

  // #345: every swappable slot resets on its own — a swapped gun inside a gimbal too, not only the mount.
  it('gives a swapped row and a swapped sub-slot each their own reset icon, emitting only their own paths', () => {
    const swappedGun = child({
      port: 'Hardpoint Class 3', size: 3, className: 'KLWE_LaserRepeater_S3', kind: 'weapon', name: 'CF-337 Panther Repeater',
      draftState: 'changed', draftPaths: ['Hardpoint Weapon Wing Left.Hardpoint Class 3'],
    });
    const el = render([
      {
        section: 'weapons',
        slots: [
          { ...PANTHER, draftState: 'changed', draftPaths: ['Hardpoint Weapon Top Left'] },
          { ...VARIPUCK, children: [swappedGun] },
        ],
      },
    ]);
    const emitted: string[][] = [];
    fixture.componentInstance.reverted.subscribe((p) => emitted.push(p));
    const resets = Array.from(el.querySelectorAll<HTMLButtonElement>('button.slot-revert'));
    expect(resets.length).toBe(2);
    for (const b of resets) {
      expect(b.classList.contains('sc-action--tertiary')).toBe(true);
      expect(b.getAttribute('aria-label')).toBe('codex.loadout.revert');
    }
    // #345 follow-up: each icon rides in its row's favourite/hangar cell, left of the ⓘ.
    for (const b of resets) {
      const cell = b.closest('.tools');
      expect(cell).toBeTruthy();
      expect(cell!.nextElementSibling?.classList.contains('slot-menu')).toBe(true);
    }
    el.querySelector<HTMLButtonElement>('.kid button.kid-revert')!.click();
    resets.find((b) => !b.classList.contains('kid-revert'))!.click();
    expect(emitted).toEqual([['Hardpoint Weapon Wing Left.Hardpoint Class 3'], ['Hardpoint Weapon Top Left']]);
  });

  // #541: a row stands for every turret in it, and each names its gun seat its own way.
  it('swaps and resets the sub-slot of a grouped row on every hardpoint, by its own port names', () => {
    const turret = (side: string, seat: string, swapped: boolean): LayoutSlot => ({
      ...VARIPUCK, rawPort: `hardpoint_turret_${side}`, groupKey: 'turret',
      ...(swapped ? { draftState: 'changed' as const, draftPaths: [`hardpoint_turret_${side}`] } : {}),
      children: [
        child({
          port: 'Seat', rawPorts: [seat], rawTypes: ['WeaponGun'], className: 'KLWE_LaserRepeater_S3', kind: 'weapon', name: 'Panther', size: 3,
          ...(swapped ? { draftState: 'changed' as const, draftPaths: [`hardpoint_turret_${side}.${seat}`] } : {}),
        }),
      ],
    });
    const row = (swapped: boolean) =>
      render([{ section: 'remoteTurrets', slots: [turret('left', 'weapon_a', swapped), turret('right', 'weapon_b', swapped)] }]);
    const swaps: LayoutTarget[] = [];
    const reverts: string[][] = [];
    fixture.componentInstance.swapRequested.subscribe((v) => swaps.push(v));
    fixture.componentInstance.reverted.subscribe((p) => reverts.push(p));

    const seats = ['hardpoint_turret_left.weapon_a', 'hardpoint_turret_right.weapon_b'];
    row(false).querySelector<HTMLButtonElement>('.kid .kid-swap-action')!.click();
    expect(swaps[0].count).toBe(2);
    expect(swaps[0].rawPorts).toEqual(seats);

    const el = row(true);
    el.querySelector<HTMLButtonElement>('.kid button.kid-revert')!.click();
    el.querySelector<HTMLButtonElement>('button.slot-revert:not(.kid-revert)')!.click();
    expect(reverts).toEqual([seats, ['hardpoint_turret_left', 'hardpoint_turret_right']]);
  });

  it('shows no reset icon on a slot that still carries its stock item', () => {
    const el = render([{ section: 'weapons', slots: [PANTHER, VARIPUCK] }]);
    expect(el.querySelector('button.slot-revert')).toBeNull();
  });

  // #345 follow-up: a swap must not shift the row — the info button stays where it was.
  it('keeps the info button in place when a row is swapped and gets its reset icon', () => {
    const infoLeft = (swapped: boolean): number => {
      const el = render([
        { section: 'weapons', slots: [swapped ? { ...PANTHER, draftState: 'changed', draftPaths: ['Hardpoint Weapon Top Left'] } : PANTHER] },
      ]);
      const info = el.querySelector<HTMLElement>('.main > .slot-menu')!;
      return info.getBoundingClientRect().left;
    };
    const stock = infoLeft(false);
    const swapped = infoLeft(true);
    expect(Math.abs(swapped - stock)).toBeLessThan(1);
  });

  describe('calm cards (Holotable)', () => {
    const calmSlot = { ...PANTHER, grade: 'C', roleKey: 'codex.module.badge.active' };
    // P2: the Holotisch builds a block's rows when the block nears the viewport (@defer on viewport). The stub
    // reports every observed block as visible, so a test only has to wait for the deferred part to arrive.
    const RealIO = globalThis.IntersectionObserver;
    beforeEach(() => {
      globalThis.IntersectionObserver = class {
        constructor(private readonly cb: IntersectionObserverCallback) {}
        observe(target: Element): void {
          setTimeout(() => this.cb([{ target, isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
        }
        unobserve(): void {}
        disconnect(): void {}
        takeRecords(): IntersectionObserverEntry[] { return []; }
      } as unknown as typeof IntersectionObserver;
    });
    afterEach(() => {
      globalThis.IntersectionObserver = RealIO;
    });
    async function renderDeferred(sections: LayoutSection[]): Promise<HTMLElement> {
      const el = render(sections);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(el.querySelector('.sec-ph')).toBeNull();
      }, { timeout: 5000 });
      await fixture.whenStable();
      fixture.detectChanges();
      return el;
    }
    async function renderCalm(): Promise<HTMLElement> {
      fixture.componentRef.setInput('calm', true);
      fixture.componentRef.setInput('partShares', new Map([['KLWE_LaserRepeater_S3', 0.12]]));
      fixture.componentRef.setInput('partShareOf', '506/s');
      return renderDeferred([{ section: 'weapons', slots: [calmSlot] }]);
    }

    it('shows the grade as a word with a four-step scale, a quiet status dot and no English type label', async () => {
      const el = await renderCalm();
      expect(el.querySelector('.hx-grade b')?.textContent).toContain('codex.holo.part.grade');
      const steps = el.querySelectorAll('.hx-gbar i');
      expect(steps.length).toBe(4);
      expect([...steps].map((i) => i.classList.contains('on'))).toEqual([false, false, true, false]);
      expect(el.querySelector('.hx-state i')).toBeTruthy();
      expect(el.querySelector('.slot-meta .tag.role')).toBeNull();
      expect(el.querySelector('.meta-txt')?.textContent?.trim()).toBe('KLA');
    });

    it('a sliver reads 1 %, and a share without a total uses the bare phrase (no dangling "of")', async () => {
      fixture.componentRef.setInput('calm', true);
      fixture.componentRef.setInput('partShares', new Map([['KLWE_LaserRepeater_S3', 0.002]]));
      fixture.componentRef.setInput('partShareOf', null);
      const el = await renderDeferred([{ section: 'weapons', slots: [calmSlot] }]);
      expect(el.querySelector('[data-testid="part-share"]')!.textContent).toContain('codex.holo.part.shareOnly');
      expect(el.querySelector('[data-testid="part-share"] .hx-share-b i')!.getAttribute('style')).toContain('1%');
    });

    it('carries the row\'s share of the category total as a bar', async () => {
      const el = await renderCalm();
      expect(el.querySelector('[data-testid="part-share"] .hx-share-b i')?.getAttribute('style')).toContain('12%');
    });

    it('always groups identical hardpoints and offers no split toggle (#411)', async () => {
      fixture.componentRef.setInput('calm', true);
      const el = await renderDeferred([
        {
          section: 'weapons',
          slots: [PANTHER, { ...PANTHER, port: 'Hardpoint Weapon Top Right' }, { ...PANTHER, port: 'Hardpoint Weapon Nose' }],
        },
      ]);
      expect(el.querySelectorAll('li.slot').length).toBe(1);
      expect(el.querySelector('.mod-sec[data-sec="weapons"] .sec-btn:not(.detail-btn)')).toBeNull();
    });

    it('lists the fixed systems open and clickable, without the "nicht konfigurierbar" tag (#411)', async () => {
      const inspects: LayoutTarget[] = [];
      fixture.componentInstance.inspected.subscribe((v) => inspects.push(v));
      fixture.componentRef.setInput('calm', true);
      const thruster = slot({ port: 'Hardpoint Thruster Main', className: 'THR_Main', kind: 'component', name: 'Main Thruster' });
      const el = await renderDeferred([{ section: 'structure', slots: [thruster] }]);
      const fixed = el.querySelector('.mod-sec[data-sec="structure"]') as HTMLDetailsElement;
      expect(fixed.open).toBe(true);
      expect(fixed.querySelector('.sec-tag')).toBeNull();
      expect(fixed.querySelector('.sec-head')?.textContent).toContain('codex.moduleSection.fixedSystems');
      (fixed.querySelector('button.slot-btn') as HTMLButtonElement).click();
      expect(inspects.length).toBe(1);
    });

    it('draws bars in the other columns\' sections too, and none on a row without a share', async () => {
      fixture.componentRef.setInput('calm', true);
      fixture.componentRef.setInput('partShares', new Map([['SHLD_A', 0.6], ['COOL_A', 0.25]]));
      fixture.componentRef.setInput('partShareOf', '211.200 Schild-HP');
      const mk = (className: string, port: string) => ({ ...calmSlot, className, rawPort: port, portName: port });
      const el = await renderDeferred([
        { section: 'shields', slots: [mk('SHLD_A', 'hardpoint_shield_a'), mk('SHLD_B', 'hardpoint_shield_b')] },
        { section: 'coolers', slots: [mk('COOL_A', 'hardpoint_cooler_a')] },
      ]);
      const bars = [...el.querySelectorAll('[data-testid="part-share"] .hx-share-b i')].map((i) => i.getAttribute('style'));
      expect(bars.length).toBe(2);
      expect(bars[0]).toContain('60%');
      expect(bars[1]).toContain('25%');
    });

    it('leaves the classic row as it was', async () => {
      const el = await renderDeferred([{ section: 'weapons', slots: [calmSlot] }]);
      expect(el.querySelector('.hx-grade')).toBeNull();
      expect(el.querySelector('.slot-meta .tag.role')).toBeTruthy();
      expect(el.querySelector('.meta-txt')?.textContent).toContain('Gun');
    });
  });
});
