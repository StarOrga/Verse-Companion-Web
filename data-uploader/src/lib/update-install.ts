/**
 * Install-click state machine for the staged auto-update, kept free of Electron
 * so every state is unit-testable. The main process (updater.ts) owns the
 * mutable state and feeds it in here; the renderer maps the resulting states to
 * banner text via `bannerModel`.
 *
 * Rule: every click answers at once and visibly. Waiting is allowed, silence is
 * not — each state has a banner text, and only `preparing`/`closing` lock the
 * button (they end on their own within seconds).
 */

export type InstallPhase = 'idle' | 'preparing' | 'waiting' | 'closing';

/** What the renderer is told about an install request. */
export type InstallReply = { ok: boolean; state: InstallPhase | 'none' };

export type InstallStep =
  /** Nothing staged — nothing to install. */
  | 'none'
  /** The feed has a newer release than the staged one: fetch that first. */
  | 'refetch'
  /** Work is running: keep the request standing and retry when it ends or pauses. */
  | 'wait'
  /** Show the closing notice, then quit and install. */
  | 'go';

export interface InstallInputs {
  staged: string | null;
  /** The feed's newest version, null while unknown/unreachable. */
  feedVersion: string | null;
  superseded: boolean;
  /** Extraction/skin/silhouette child running, or an upload run in flight. */
  workBusy: boolean;
}

export function nextInstallStep(i: InstallInputs): InstallStep {
  if (!i.staged) return 'none';
  if (i.superseded) return 'refetch';
  if (i.workBusy) return 'wait';
  return 'go';
}

/**
 * What a background event becomes on its way to the banner. The main process is
 * the one owner of "something is staged": a running install request keeps its
 * notice, and a re-check keeps the staged install button.
 */
export function effectiveUpdateEventType(
  type: string,
  phase: InstallPhase,
  staged: string | null,
): 'install-state' | 'downloaded' | 'unchanged' {
  if (!staged) return 'unchanged';
  if (phase !== 'idle' && ['checking', 'not-available', 'downloaded'].includes(type)) return 'install-state';
  if (type === 'checking' || type === 'not-available') return 'downloaded';
  return 'unchanged';
}

/** The install notice stays up this long before the app quits, so it can be read. */
export const CLOSING_NOTICE_MS = 4000;
/** Renderer gives up on the install IPC after this long and re-enables the button. */
export const INSTALL_REPLY_TIMEOUT_MS = 20_000;

export type InstallNoticeState = 'preparing' | 'waiting' | 'closing' | 'failed';

/**
 * What went wrong with an update check, as the renderer is told. The raw
 * electron-updater message (status line + response headers + body) only goes
 * to main.log and telemetry; the window shows a translated sentence per code.
 *   unknown-build  the feed refused this build's release token (401/403): only
 *                  a manual install of a current release gets updates again
 *   offline        no connection to the feed
 *   server         the feed answered with a server error (5xx)
 *   not-installed  a staged update did not install on the last quit
 *   other          anything else
 */
export type UpdateErrorCode = 'unknown-build' | 'offline' | 'server' | 'not-installed' | 'other';

export function classifyUpdateError(message: string): UpdateErrorCode {
  const m = message ?? '';
  if (/invalid_or_revoked_release_token/.test(m) || /HttpError:\s*40[13]\b/.test(m) || /^\s*40[13]\b/.test(m)) {
    return 'unknown-build';
  }
  if (/HttpError:\s*5\d\d\b/.test(m) || /^\s*5\d\d\b/.test(m)) return 'server';
  if (/did not install/.test(m)) return 'not-installed';
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|net::ERR_|getaddrinfo|socket hang up|timed? ?out/i.test(m)) {
    return 'offline';
  }
  return 'other';
}

/** What an update failure is reported to crash telemetry as. */
export interface UpdateTelemetry {
  /** `update-<code>`: PostHog groups issues by errorType, so each cause gets its own issue. */
  errorType: `update-${Exclude<UpdateErrorCode, 'offline'>}`;
  /** HTTP status of the feed answer, when the failure was one. */
  statusCode: number | null;
}

/**
 * Telemetry bucket for an update failure, or null when it is not worth a report:
 * an offline machine is the user's network, not a fault of the feed or the build.
 */
export function updateTelemetry(message: string, statusCode?: unknown): UpdateTelemetry | null {
  const status = httpStatus(message, statusCode);
  let code = classifyUpdateError(message);
  if (code === 'other' && status !== null) {
    if (status === 401 || status === 403) code = 'unknown-build';
    else if (status >= 500 && status <= 599) code = 'server';
  }
  if (code === 'offline') return null;
  return { errorType: `update-${code}`, statusCode: status };
}

function httpStatus(message: string, statusCode: unknown): number | null {
  if (typeof statusCode === 'number' && Number.isInteger(statusCode)) return statusCode;
  const m = /HttpError:\s*(\d{3})\b/.exec(message ?? '') ?? /^\s*(\d{3})\b/.exec(message ?? '');
  return m ? Number(m[1]) : null;
}

export interface BannerInput {
  /** The raw update event type, or the install notice. */
  type:
    | 'checking'
    | 'not-available'
    | 'manual'
    | 'available'
    | 'progress'
    | 'downloaded'
    | 'error'
    | 'install-state';
  version?: string;
  pct?: number;
  supersedes?: string;
  message?: string;
  state?: InstallNoticeState;
}

export interface BannerModel {
  visible: boolean;
  textKey: string;
  params: Record<string, string>;
  tone: 'normal' | 'error';
  button: null | { labelKey: string; disabled: boolean; action: 'install' | 'cancel' };
}

const HIDDEN: BannerModel = { visible: false, textKey: '', params: {}, tone: 'normal', button: null };

/**
 * Banner for an update event. A 'checking' / 'not-available' that arrives here
 * means nothing is staged: the main process turns them into 'downloaded' otherwise
 * (`effectiveUpdateEventType`).
 */
export function bannerModel(ev: BannerInput): BannerModel {
  const installBtn = { labelKey: 'update.install', disabled: false, action: 'install' as const };
  switch (ev.type) {
    case 'checking':
    case 'not-available':
    case 'manual':
      return HIDDEN;
    case 'available':
      if (ev.supersedes) {
        return {
          visible: true,
          textKey: 'update.supersedes',
          params: { version: ev.version ?? '', old: ev.supersedes },
          tone: 'normal',
          button: null,
        };
      }
      return { visible: true, textKey: 'update.available', params: { version: ev.version ?? '' }, tone: 'normal', button: null };
    case 'progress':
      return { visible: true, textKey: 'update.progress', params: { pct: String(ev.pct ?? 0) }, tone: 'normal', button: null };
    case 'downloaded':
      return {
        visible: true,
        textKey: 'update.downloaded',
        params: { version: ev.version ?? '' },
        tone: 'normal',
        button: installBtn,
      };
    case 'error':
      // An update failure is no banner: the connection chip carries a warning dot
      // and its popover explains the error (renderer `paintConnection`).
      return HIDDEN;
    case 'install-state': {
      const params = { version: ev.version ?? '' };
      switch (ev.state) {
        case 'preparing':
          return {
            visible: true,
            textKey: 'update.preparing',
            params,
            tone: 'normal',
            button: { labelKey: 'update.installPreparing', disabled: true, action: 'install' },
          };
        case 'waiting':
          return {
            visible: true,
            textKey: 'update.waiting',
            params,
            tone: 'normal',
            button: { labelKey: 'update.installCancel', disabled: false, action: 'cancel' },
          };
        case 'closing':
          return {
            visible: true,
            textKey: 'update.closing',
            params,
            tone: 'normal',
            button: { labelKey: 'update.installClosing', disabled: true, action: 'install' },
          };
        default:
          return { visible: true, textKey: 'update.installFailed', params, tone: 'error', button: installBtn };
      }
    }
  }
}
