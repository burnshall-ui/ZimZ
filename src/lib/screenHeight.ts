/** What decides how high the page is, separate from the browser for testing. */
export interface ScreenShape {
  /** Started from the home screen of an iPhone or iPad. */
  standalone: boolean;
  pageWidth: number;
  /** As the device reports them, upright, also when it is turned. */
  screen: [number, number];
}

/**
 * Height in pixels the page has to be given, or null to leave it to the browser.
 *
 * Started from the home screen, iOS lays the page out without the height of the
 * status bar, although it reaches below it. innerHeight may still be right, so
 * it cannot tell. But such a page always fills the screen, unless an iPad shows
 * it in a window, and then its width differs from both sides of the screen.
 */
export function pageHeight({ standalone, pageWidth, screen }: ScreenShape): number | null {
  if (!standalone) return null;
  const [short, long] = [...screen].sort((a, b) => a - b);
  if (pageWidth === short) return long;
  if (pageWidth === long) return short;
  return null;
}
