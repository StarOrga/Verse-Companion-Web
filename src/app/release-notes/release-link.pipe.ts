import { Pipe, PipeTransform, inject } from '@angular/core';
import { Router, UrlTree } from '@angular/router';

/**
 * A release-note link (`/verse/news?filter=events#top`) as a UrlTree for
 * `[routerLink]`, so its query and fragment survive (a plain string would
 * encode `?` and `#` into the path). Pure: parsed once per link.
 */
@Pipe({ name: 'rnLink', standalone: true })
export class ReleaseLinkPipe implements PipeTransform {
  private readonly router = inject(Router);

  transform(link: string): UrlTree {
    return this.router.parseUrl(link);
  }
}
