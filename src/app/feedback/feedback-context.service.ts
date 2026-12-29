import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import type { SupabaseClient } from '@supabase/supabase-js';
import { BetaService } from '../core/beta.service';
import { PageModesService } from '../core/page-modes.service';
import { viewForUrl } from './feedback-area.types';
import { FeedbackContext, FeedbackSpot, captureFeedbackContext, contextColumns } from './feedback-context';
import { isMissingColumnError } from './feedback-draft.service';

/**
 * The context every submit path writes with a topic: route, view (the modes of the page), device with the β switches,
 * app version and, from the dock, the spot. One place, so what the bubble shows is what is sent and no path can leave
 * the mode or the β switches out again (admin feedback #552).
 */
@Injectable({ providedIn: 'root' })
export class FeedbackContextService {
  private readonly router = inject(Router);
  private readonly modes = inject(PageModesService);
  private readonly beta = inject(BetaService);

  /** The view of the page on screen: a Codex ship page by its address, then every mode a page published. */
  view(): string | null {
    return [viewForUrl(this.router.url), this.modes.text()].filter(Boolean).join(' · ') || null;
  }

  /** The page on screen as a whole (the composers without a spot). */
  here(): FeedbackContext {
    return captureFeedbackContext(this.router.url, { view: this.view(), beta: this.beta.state() });
  }

  /** A picked spot takes the page's view with it (as its β switches): the text may be sent from another page. */
  mark(spot: FeedbackSpot): FeedbackSpot {
    const view = this.view();
    return view ? { ...spot, view } : spot;
  }

  /** The context of an open bubble: its own page, its own spot, and the modes that page had when it was picked. */
  of(at: { route: string; spot: FeedbackSpot | null } | null): FeedbackContext {
    const spot = at?.spot ?? null;
    return captureFeedbackContext(at?.route ?? '/', { spot, view: spot ? (spot.view ?? null) : this.view(), beta: spot?.beta ?? this.beta.state() });
  }
}

/** Insert a topic with its context columns; a database without them still takes the topic itself. */
export async function insertTopic(client: SupabaseClient, base: Record<string, unknown>, ctx: FeedbackContext): Promise<{ code?: string; message: string } | null> {
  const { error } = await client.from('admin_feedback').insert({ ...base, ...contextColumns(ctx) });
  if (!isMissingColumnError(error)) return error;
  return (await client.from('admin_feedback').insert(base)).error;
}
