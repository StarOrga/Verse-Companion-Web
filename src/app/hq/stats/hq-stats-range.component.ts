import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ScSegmentedComponent, type ScSegmentOption } from '../../shared/segmented-control.component';
import type { HqStatsRange } from '../data/hq-db.types';
import { HQ_STATS_RANGES, HqStatsService } from '../data/hq-stats.service';

/** 7 / 30 / 90 days: stands in the page header, so the figures start right under the title. */
@Component({
  selector: 'sc-hq-stats-range',
  standalone: true,
  imports: [TranslatePipe, ScSegmentedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<sc-segmented [options]="options" [value]="svc.range()" [ariaLabel]="'hq.stats.range.label' | translate" (valueChange)="set($event)" />`,
  styles: [`:host { display: block; }`],
})
export class HqStatsRangeComponent {
  protected readonly svc = inject(HqStatsService);
  protected readonly options: readonly ScSegmentOption[] = HQ_STATS_RANGES.map((r) => ({ value: r, labelKey: `hq.stats.range.${r}` }));

  protected set(v: string): void {
    if ((HQ_STATS_RANGES as readonly string[]).includes(v)) void this.svc.load(v as HqStatsRange);
  }
}
