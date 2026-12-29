// layout.ts — which app shell the web app shows at a given window width, and how wide the feed is.
// Same numbers as the generated --breakpoint-* variables. Components themselves use container queries, not these.

export type Shell = 'phone' | 'tablet' | 'compact-desktop' | 'desktop' | 'wide';
export interface LayoutPlan {
  readonly shell: Shell;
  readonly nav: 'bottom-tabs' | 'icon-rail' | 'full';
  readonly rightRail: boolean;
  readonly feedColumnRem: number;
}
export const BREAKPOINTS_PX = { sm: 600, md: 900, lg: 1200, xl: 1536 } as const;
export const FEED_COLUMN = { min: 38, default: 40, max: 44 } as const;

/** The feed column never stretches: it is clamped to 38 to 44 rem, default 40 rem. Bad input gives the default. */
export function clampFeedColumn(rem: number): number {
  if (!Number.isFinite(rem)) return FEED_COLUMN.default;
  return Math.min(Math.max(rem, FEED_COLUMN.min), FEED_COLUMN.max);
}

export function layoutFor(widthPx: number, feedRem: number = FEED_COLUMN.default): LayoutPlan {
  const w = Number.isFinite(widthPx) ? widthPx : BREAKPOINTS_PX.sm - 1;
  const feedColumnRem = clampFeedColumn(feedRem);
  if (w < BREAKPOINTS_PX.sm) return { shell: 'phone', nav: 'bottom-tabs', rightRail: false, feedColumnRem };
  if (w < BREAKPOINTS_PX.md) return { shell: 'tablet', nav: 'icon-rail', rightRail: false, feedColumnRem };
  if (w < BREAKPOINTS_PX.lg) return { shell: 'compact-desktop', nav: 'icon-rail', rightRail: false, feedColumnRem };
  if (w < BREAKPOINTS_PX.xl) return { shell: 'desktop', nav: 'full', rightRail: true, feedColumnRem };
  return { shell: 'wide', nav: 'full', rightRail: true, feedColumnRem };
}

/** Chat is two panes (list + thread) from the tablet shell up, one pane on a phone. */
export function chatPanes(widthPx: number): 1 | 2 {
  return layoutFor(widthPx).shell === 'phone' ? 1 : 2;
}
