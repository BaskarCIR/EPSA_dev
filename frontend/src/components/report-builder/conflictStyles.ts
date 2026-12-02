/**
 * The red "changed elsewhere" banner in the report and template editors.
 *
 * It has fixed colours, so its buttons need them too: the outline button's
 * theme hover colours made the text pale on the light banner in dark mode.
 */
export const CONFLICT_BANNER =
  "flex flex-wrap items-center gap-3 border-b border-red-300 bg-red-50 px-4 py-2 text-sm text-red-900 " +
  "dark:border-red-900 dark:bg-red-950/70 dark:text-red-100";

export const CONFLICT_BUTTON =
  "border-red-300 bg-white text-red-900 hover:bg-red-100 hover:text-red-950 " +
  "dark:border-red-800 dark:bg-red-950 dark:text-red-100 dark:hover:bg-red-900 dark:hover:text-white";
