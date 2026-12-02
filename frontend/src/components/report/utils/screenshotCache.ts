// Lightweight localStorage cache for report screenshots
// Keyed per project to avoid cross-project collisions

// Deprecated localStorage cache: intentionally kept empty to remove usage
export type ScreenshotMap = Record<string, string>;
export function loadScreenshots(_: string): ScreenshotMap { return {}; }
export function saveScreenshots(_: string, __: ScreenshotMap): void { /* noop */ }
export function clearScreenshots(_: string): void { /* noop */ }


