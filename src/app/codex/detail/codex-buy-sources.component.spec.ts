import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { vi } from 'vitest';
import { AnalyticsService } from '../../core/analytics.service';
import { isWikeloReward, wikeloContractFor } from '../wikelo-contracts';
import { CodexBuySourcesComponent, RSI_PLEDGE_SHIPS_URL } from './codex-buy-sources.component';

describe('wikeloContractFor', () => {
  it('matches every edition of the hull family on a whole name segment', () => {
    expect(wikeloContractFor('AEGS_Idris_M')?.contract).toBe('Special Idris For Killing');
    expect(wikeloContractFor('aegs_idris_p_war')?.contract).toBe('Special Idris For Killing');
    expect(wikeloContractFor('AEGS_Idris')?.contract).toBe('Special Idris For Killing');
    expect(wikeloContractFor('AEGS_Idrisx')).toBeNull();
    expect(wikeloContractFor('AEGS_Gladius')).toBeNull();
    expect(wikeloContractFor(null)).toBeNull();
  });

  it('carries a source and a game version for every contract', () => {
    const k = wikeloContractFor('ANVL_Lightning_F8C')!;
    expect(k.sourceUrl).toMatch(/^https:\/\/starcitizen\.tools\//);
    expect(k.gameVersion).toMatch(/^\d+\.\d+/);
    expect(k.needs.every((n) => n.qty > 0 && n.name.length > 0)).toBe(true);
  });

  it('tells a Wikelo reward from a pledge ship', () => {
    expect(isWikeloReward('Aegis Idris-P Wikelo War Special', 'AEGS_Idris_P_War')).toBe(true);
    expect(isWikeloReward('Aegis Idris-M', 'AEGS_Idris_M')).toBe(false);
  });
});

describe('CodexBuySourcesComponent', () => {
  let fixture: ComponentFixture<CodexBuySourcesComponent>;
  const track = vi.fn();
  const q = (sel: string) => fixture.nativeElement.querySelector(sel) as HTMLElement | null;

  function setup(inputs: Record<string, unknown>): void {
    TestBed.configureTestingModule({
      imports: [CodexBuySourcesComponent],
      providers: [provideTranslateService({}), provideRouter([]), { provide: AnalyticsService, useValue: { track } }],
    });
    fixture = TestBed.createComponent(CodexBuySourcesComponent);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
  }

  beforeEach(() => track.mockClear());

  it('lists the RSI pledge page as a real external anchor', () => {
    setup({ classNameSlug: 'AEGS_Gladius', name: 'Aegis Gladius', rsiHref: 'https://robertsspaceindustries.com/pledge/ships/gladius/Gladius' });
    const a = q('.bs-rsi a') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('https://robertsspaceindustries.com/pledge/ships/gladius/Gladius');
    expect(a.target).toBe('_blank');
    expect(a.rel).toContain('noopener');
    expect(a.rel).toContain('noreferrer');
    expect(q('.bs-wk')).toBeNull();
    a.addEventListener('click', (e) => e.preventDefault()); // no real tab in the test browser
    a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(track).toHaveBeenCalledWith('codex:buy_source_open', { source: 'rsi' });
  });

  it('falls back to the pledge-store list without a ship link', () => {
    setup({ classNameSlug: 'AEGS_Gladius', name: 'Aegis Gladius' });
    expect(q('.bs-rsi a')!.getAttribute('href')).toBe(RSI_PLEDGE_SHIPS_URL);
  });

  it('shows the Wikelo row with a closed guide that opens on demand', () => {
    setup({ classNameSlug: 'AEGS_Idris_M', name: 'Aegis Idris-M' });
    expect(q('.bs-rsi')).not.toBeNull();
    const reward = q('.bs-wk .bs-txt a') as HTMLAnchorElement;
    expect(reward.getAttribute('href')).toBe('/codex/ship/AEGS_Idris_P_War');
    const btn = q('.bs-wk button') as HTMLButtonElement;
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(q('.bs-guide')!.hidden).toBe(true);
    expect(q('.bs-needs')).toBeNull();

    btn.click();
    fixture.detectChanges();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(q('.bs-guide')!.hidden).toBe(false);
    const needs = Array.from(fixture.nativeElement.querySelectorAll('.bs-needs li')) as HTMLElement[];
    expect(needs.length).toBe(wikeloContractFor('AEGS_Idris_M')!.needs.length);
    expect(needs[0].textContent).toContain('50');
    expect(needs[0].textContent).toContain('Wikelo Favor');
    const src = q('.bs-src a') as HTMLAnchorElement;
    expect(src.getAttribute('href')).toBe('https://starcitizen.tools/Special_Idris_For_Killing');
    expect(src.target).toBe('_blank');
    expect(track).toHaveBeenCalledWith('codex:buy_source_open', { source: 'wikelo_guide' });

    btn.click();
    fixture.detectChanges();
    expect(q('.bs-guide')!.hidden).toBe(true);
    expect(track).toHaveBeenCalledTimes(1);
  });

  it('drops the RSI row and the self link on the Wikelo reward record itself', () => {
    setup({ classNameSlug: 'AEGS_Idris_P_War', name: 'Aegis Idris-P Wikelo War Special' });
    expect(q('.bs-rsi')).toBeNull();
    expect(q('.bs-wk')).not.toBeNull();
    expect(q('.bs-wk .bs-txt a')).toBeNull();
    expect(q('.bs-reward')!.textContent).toContain('Aegis Idris-P Wikelo War Special');
  });

  it('renders nothing for a Wikelo record outside the contract table', () => {
    setup({ classNameSlug: 'ANVL_Terrapin_Medic_Wikelo', name: 'Anvil Terrapin Medic Wikelo Savior Special' });
    expect(q('.bs')).toBeNull();
  });
});
