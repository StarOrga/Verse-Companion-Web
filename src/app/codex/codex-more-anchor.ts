/**
 * The anchor of the Codex page's lower part ("Mehr in Codex", admin feedback #319):
 * `/codex#more`. Kept in its own file so the route table can import it without
 * pulling the page component into the main bundle.
 */
export const CODEX_MORE_ANCHOR = 'more';

/**
 * The Codex tools that sit left and right of "Mehr in Codex" (admin feedback #477): each one
 * opens in the lower part of /codex under its own anchor (`/codex#refinery`, …), the way
 * "Mehr in Codex" opens the overview there. Their own routes (`/codex/refinery`, …) stay.
 */
export const CODEX_TOOL_VIEWS = ['refinery', 'commodities', 'trade-routes', 'keybinds'] as const;
export type CodexToolView = (typeof CODEX_TOOL_VIEWS)[number];

/** What the lower part of /codex shows: the overview (`more`) or one of the tools. */
export type CodexLowerView = typeof CODEX_MORE_ANCHOR | CodexToolView;

/** The lower view an anchor names, null for none (the landing on top). */
export function lowerViewOf(fragment: string | null | undefined): CodexLowerView | null {
  if (fragment === CODEX_MORE_ANCHOR) return CODEX_MORE_ANCHOR;
  return (CODEX_TOOL_VIEWS as readonly string[]).includes(fragment ?? '') ? (fragment as CodexToolView) : null;
}
