import { ChangeDetectionStrategy, Component, Pipe, PipeTransform, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { relativeFromNow } from '../../admin/feedback/routine-heartbeat.service';
import { LocaleService } from '../../core/locale/locale.service';
import { PanelTopic, pageName } from './panel-topics';

/** "vor 2 Stunden" for an ISO time. */
@Pipe({ name: 'topicSince' })
export class TopicSincePipe implements PipeTransform {
  private readonly locale = inject(LocaleService);

  transform(iso: string): string {
    return relativeFromNow(iso, Date.now(), this.locale.intlLocale()) ?? '';
  }
}

/** What a page is called (`pageName`); `here` = the page on screen. */
@Component({
  selector: 'sc-topic-page',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (here()) { {{ 'feedbackDock.panel.here' | translate }} } @else if (!route()) { {{ 'feedbackDock.panel.noPage' | translate }} } @else if (name().detail) { {{ name().detail }} } @else { {{ name().key! | translate }} }`,
})
export class TopicPageComponent {
  readonly route = input<string | null>(null);
  readonly here = input(false);
  readonly name = computed(() => pageName(this.route()));
}

/** i18n key of what a topic waits for ("Abnahme", "Freigabe", "Rückfrage") or where it stands. */
export function topicKindKey(topic: PanelTopic): string {
  return topic.state === 'waiting' ? 'feedbackDock.panel.question' : `feedbackDock.status.${topic.state}`;
}
