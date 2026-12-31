import { ChangeDetectionStrategy, Component, Pipe, PipeTransform, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { relativeFromNow } from '../../admin/feedback/routine-heartbeat.service';
import { LocaleService } from '../../core/locale/locale.service';
import type { FeedbackRow } from '../../admin/feedback/feedback.types';
import { senderNameKey, senderOf } from '../../admin/feedback/feedback-sender';
import { PanelTopic, pageName } from './panel-topics';
import { personName } from './turn-groups';

/** "vor 2 Stunden" for an ISO time. */
@Pipe({ name: 'topicSince' })
export class TopicSincePipe implements PipeTransform {
  private readonly locale = inject(LocaleService);

  transform(iso: string): string {
    return relativeFromNow(iso, Date.now(), this.locale.intlLocale()) ?? '';
  }
}

/** What a page is called (`pageName`), a sub-page with its area ("Admin · Benutzer"); `here` = the page on screen. */
@Component({
  selector: 'sc-topic-page',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (panel()) { {{ 'feedbackDock.panel.self' | translate }} } @else if (here()) { {{ 'feedbackDock.panel.here' | translate }} } @else if (!route()) { {{ 'feedbackDock.panel.noPage' | translate }} } @else if (name().detail) { @if (name().parent; as p) { {{ p | translate }} · } {{ name().detail }} } @else if (name().parent) { {{ name().parent! | translate }} · {{ name().key! | translate }} } @else { {{ name().key! | translate }} }`,
})
export class TopicPageComponent {
  readonly route = input<string | null>(null);
  readonly here = input(false);
  /** The topic is about the feedback panel itself (#561). */
  readonly panel = input(false);
  readonly name = computed(() => pageName(this.route()));
}

/** The name of a page as text, worded like `sc-topic-page`; `say` translates a key. */
export function pageLabel(route: string, say: (key: string) => string): string {
  const { key, detail, parent } = pageName(route);
  return [parent && say(parent), detail ?? (key && say(key))].filter(Boolean).join(' · ');
}

/** i18n key of what a topic waits for ("Abnahme", "Freigabe", "Rückfrage") or where it stands. */
export function topicKindKey(topic: PanelTopic): string {
  return topic.state === 'waiting' ? 'feedbackDock.panel.question' : `feedbackDock.status.${topic.state}`;
}

/**
 * Who filed a topic, one of three: `line` = the i18n key of the whole line ("Von dir", "Von einem
 * gelöschten Konto"), `name` = a person's name, `nameKey` = the i18n key of a sender's name (the AI,
 * a guard) — both of these go into `feedbackDock.panel.by`.
 */
export interface TopicAuthor {
  line?: string;
  name?: string;
  nameKey?: string;
}

/**
 * The author line of a board topic (feedback #485), named as the board names them (`senderOf`):
 * the reader's own topic reads "you", a person their username, else their display name (#553). Null without a
 * board row (a viewer's own topic: the panel already says whose they are).
 */
export function topicAuthor(row: FeedbackRow | undefined, selfId: string | null): TopicAuthor | null {
  if (!row) return null;
  const sender = senderOf(row.origin, row.author_id, row.source);
  if (sender === 'none') return { line: 'feedbackDock.panel.byNoAccount' };
  const nameKey = senderNameKey(sender);
  if (nameKey) return { nameKey };
  if (row.author_id === selfId) return { line: 'feedbackDock.panel.byYou' };
  const name = personName(row.author);
  return name ? { name } : { line: 'feedbackDock.panel.byNoAccount' };
}
