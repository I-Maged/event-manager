/** User-facing application title, shared across UI, metadata, and exports. */
export const APP_TITLE = 'Event Manager';

/** Format a page-specific title with the application title suffix. */
export function pageTitle(title: string): string {
  return `${title} | ${APP_TITLE}`;
}
