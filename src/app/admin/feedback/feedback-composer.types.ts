import type { FeedbackArea, FeedbackAreaView } from '../../feedback/feedback-area.types';
import type { AnnotationShape } from './image-annotation.util';

/** An image queued in the composer, held as a compressed data URI until send. */
export interface PendingImage {
  id: string;
  name: string;
  /**
   * Compressed data URI of the picked/pasted file. Empty for an image restored
   * from a stored draft — those already live in the bucket and are never
   * downloaded back into the browser just to be re-uploaded — and empty for a
   * non-image attachment, whose bytes stay in `file` instead of being base64'd.
   */
  dataUrl: string;
  /**
   * Public bucket URL, set once the image was uploaded for a persisted draft.
   * `uploadFeedbackImages` passes such an image straight through, so sending a
   * restored draft neither re-uploads nor duplicates it.
   */
  url?: string;
  /**
   * MIME type of the attachment. Absent means image — every attachment was one
   * until admins gained arbitrary files (admin feedback 312a4acc), and every
   * stored draft written before that is still read back correctly.
   */
  mime?: string;
  /**
   * Raw file for a NON-image attachment, uploaded byte-for-byte. Images never
   * carry it: they go through `processImage`'s re-encode, which is what keeps a
   * 12 MP phone screenshot under the bucket's per-object ceiling.
   */
  file?: File;
  /**
   * Marked-up image only: the picture without the marks and the marks as data,
   * so reopening it can still erase or reset them. Session only — the stored
   * draft and the message know nothing but the flattened picture.
   */
  original?: Pick<PendingImage, 'dataUrl' | 'url' | 'mime'>;
  marks?: readonly AnnotationShape[];
}

/** What a composer hands back on submit: the trimmed text plus queued images. */
export interface ComposerPayload {
  text: string;
  images: PendingImage[];
  /**
   * Which part of the app the message is about (admin feedback 835fec58).
   * Only new-topic composers carry one — a thread reply inherits the topic's
   * tag, so it stays undefined there. `null`/undefined must be persisted as a
   * null column, never as a made-up default: a topic that was never tagged is
   * not "Sonstiges", it is untagged.
   */
  area?: FeedbackArea | null;
  /**
   * The view inside the area the topic was written from — Holotisch or classic
   * on a Codex ship page (admin feedback #241). Set only when the tag is
   * `codex` and the page has a view; the handler appends it to the body with
   * `withViewMarker`, because the table has no column for it.
   */
  view?: FeedbackAreaView | null;
  /**
   * The "work this one at a raised reasoning level" opt-in (admin feedback
   * 423e5130). Only a composer that shows the checkbox (`complexToggle`) sets
   * it; everywhere else it stays undefined, which the handler persists as the
   * column default `false`.
   */
  complex?: boolean;
}
