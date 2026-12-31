import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { isPlainLeftClick } from '../../core/modified-click.util';
import { PanelIconComponent } from '../../feedback/am-ort/panel-icons.component';
import { SpotJumpService, TopicWay } from '../../feedback/am-ort/spot-jump.service';
import { TopicPageComponent } from '../../feedback/am-ort/topic-text';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';

/**
 * "Hingehen" on the classic board (#549): the page a topic is about, at its spot. With a `heading` the topic's title
 * is the link too and stands above it (the opened topic). Never placed inside a card's toggle: an anchor in a button
 * is no link.
 */
@Component({
  selector: 'sc-topic-way',
  imports: [RouterLink, TranslatePipe, PanelIconComponent, ScTooltipDirective, TopicPageComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let w = way();
    @if (heading(); as text) {
      <a class="lead" [routerLink]="w.path" [queryParams]="w.query" (click)="visit($event)" [scTooltip]="'adminFeedback.sheet.toPlace' | translate">{{ text }}</a>
    }
    <div class="way">
      <a class="go" [routerLink]="w.path" [queryParams]="w.query" (click)="visit($event)">
        <b>{{ 'feedbackDock.panel.goTo' | translate }}</b><sc-topic-page [route]="w.route" /><sc-panel-icon name="go" />
      </a>
      <span class="lost" role="status">@if (spots.lostSpot() === w.place.id) { {{ 'feedbackDock.pin.gone' | translate }} }</span>
    </div>
  `,
  styles: [`
    :host { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    :host(:has(.lead)) { flex: 1 1 auto; }
    .lead { overflow: hidden; border-radius: 4px; font-weight: 600; font-size: 0.9rem; white-space: nowrap; text-overflow: ellipsis; color: inherit;
      text-decoration: underline 1px color-mix(in srgb, var(--sc-accent) 60%, transparent); text-underline-offset: 4px; }
    .lead:hover { color: var(--sc-accent); text-decoration-color: currentColor; }
    .way { display: flex; flex-wrap: wrap; align-items: center; gap: 0 12px; min-width: 0; font-size: max(14px, var(--sc-fs-floor)); }
    .go { display: inline-flex; align-items: center; gap: 4px; min-width: 0; border-radius: 4px; color: var(--sc-accent); text-decoration: none; white-space: nowrap; --icon: 16px; }
    .go b { font-weight: 600; text-decoration: underline; text-underline-offset: 4px; }
    .go sc-topic-page { overflow: hidden; text-overflow: ellipsis; }
    .go:hover :is(b, sc-topic-page) { text-decoration: underline; text-underline-offset: 4px; }
    .lost { flex: none; font-size: max(13px, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .lost:empty { display: none; }
    @media (pointer: coarse) { .go { min-height: 44px; } }
  `],
})
export class TopicWayComponent {
  readonly way = input.required<TopicWay>();
  /** The topic's title, when it is to be the link as well. */
  readonly heading = input<string | null>(null);
  /** A plain click: the page opens in place. Every other click is the browser's. */
  readonly leave = output<void>();
  protected readonly spots = inject(SpotJumpService);

  protected visit(event: MouseEvent): void {
    if (isPlainLeftClick(event)) this.leave.emit();
  }
}
