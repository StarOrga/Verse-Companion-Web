import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { useViewport } from '../../../testing/viewport';
import type { TranslationCard } from '../translations.service';
import { longestWordEm } from './cards.logic';
import { termCard } from './cards.testing';
import { DuelCardComponent } from './duel-card.component';

/**
 * Admin feedback #526, measured in a real browser: a one-word answer of the Duell-Karte must stay on one line
 * („Torpedoschach / t“ was the bug). The answer font shrinks until its longest word fits the half
 * (`longestWordEm` → `--tc-word-em`), so the check is geometric: one line box tall, nothing sticking out.
 * The words are the long ones of the game-string languages — German compounds, capitals, Cyrillic, accents.
 */
@Component({
  standalone: true,
  imports: [DuelCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="frame" [style.width.px]="width()"><sc-duel-card [card]="card()" /></div>`,
})
class HostComponent {
  readonly card = input.required<TranslationCard>();
  readonly width = input(520);
}

const WORDS: [string, string][] = [
  ['Torpedoschacht', 'TORPEDOBUNKER'],
  ['Quantenantrieb', 'QUANTENANTRIEB'],
  ['Schildgenerator', 'SCHILDGENERATOR'],
  ['Frachtraumverwaltung', 'Waffenkontrollsystem'],
  ['Déverrouillage', 'DÉVERROUILLAGE'],
  ['Almacenamiento', 'Compartimento'],
  ['Lanciasiluri', 'Przeciwpancerny'],
  ['Торпедохранилище', 'ТОРПЕДОХРАНИЛИЩЕ'],
  ['Torpido yuvası', 'Kapatmak'],
  ['魚雷格納庫', '어뢰 격납고'],
];

async function render(a: string, b: string, width: number) {
  await TestBed.configureTestingModule({ imports: [HostComponent], providers: [provideTranslateService()] }).compileComponents();
  const base = termCard();
  const card: TranslationCard = { ...base, option_a: { ...base.option_a!, text: a }, option_b: { ...base.option_b!, text: b } };
  const fixture = TestBed.createComponent(HostComponent);
  fixture.componentRef.setInput('card', card);
  fixture.componentRef.setInput('width', width);
  fixture.detectChanges();
  await document.fonts.ready;
  return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.name'));
}

/** The answer's design size, 1.375rem (the root size follows the window height, src/styles.scss). */
const designSize = () => 1.375 * parseFloat(getComputedStyle(document.documentElement).fontSize);

function expectOneLine(name: HTMLElement): void {
  const style = getComputedStyle(name);
  const line = parseFloat(style.lineHeight);
  const fontSize = parseFloat(style.fontSize);
  expect(fontSize, `${name.textContent}: font floor`).toBeGreaterThanOrEqual(13);
  expect(name.getBoundingClientRect().height, `${name.textContent} at ${fontSize}px`).toBeLessThan(line * 1.5);
  expect(name.scrollWidth, `${name.textContent}: no overflow`).toBeLessThanOrEqual(name.clientWidth + 1);
}

describe('Duell-Karte answer of one long word (#526)', () => {
  afterEach(() => TestBed.resetTestingModule());

  describe('desktop deck (520px)', () => {
    for (const [a, b] of WORDS) {
      it(`keeps „${a}“ and „${b}“ on one line each`, async () => {
        for (const name of await render(a, b, 520)) expectOneLine(name);
      });
    }

    it('keeps a short answer at the design size', async () => {
      const [name] = await render('Öffnen', 'Auf', 520);
      expect(parseFloat(getComputedStyle(name).fontSize)).toBe(designSize());
    });

    it('still lets an answer of several words wrap between the words', async () => {
      const [name] = await render('Torpedo Schacht Steuerung Hauptsystem', 'Auf', 520);
      expect(parseFloat(getComputedStyle(name).fontSize)).toBe(designSize());
    });
  });

  /* A phone is a touch screen: the card's `(hover: none), (pointer: coarse)` block hides the key caps and gives
     their room back to the answer (--tc-name-cap: 0px). The headless window has a mouse, so this applies the same. */
  describe('touch phone (375px viewport)', () => {
    useViewport(375, 760);
    let touch: HTMLStyleElement;
    beforeEach(() => {
      touch = document.createElement('style');
      touch.textContent = 'sc-duel-card .desk { display: none !important; } sc-duel-card .name { --tc-name-cap: 0px !important; }';
      document.head.appendChild(touch);
    });
    afterEach(() => touch.remove());
    for (const [a, b] of WORDS.slice(0, 3)) {
      it(`keeps „${a}“ and „${b}“ on one line each`, async () => {
        for (const name of await render(a, b, 343)) expectOneLine(name);
      });
    }
  });
});

describe('longestWordEm', () => {
  it('measures the longest word, not the whole answer', () => {
    expect(longestWordEm('Auf Torpedoschacht')).toBe(longestWordEm('Torpedoschacht'));
    expect(longestWordEm('Torpedo-Schacht')).toBe(longestWordEm('Schacht'));
  });

  it('never counts CJK or Hangul as one word, and never returns less than 1', () => {
    expect(longestWordEm('魚雷格納庫')).toBe(1);
    expect(longestWordEm('어뢰 격납고')).toBe(1);
    expect(longestWordEm('')).toBe(1);
  });
});
