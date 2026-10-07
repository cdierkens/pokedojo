/**
 * Whether the drawer should be open after the overlay state changes: it opens
 * once on entering the results screen and closes after a save; otherwise the
 * player's choice stands.
 */
export function nextDrawerOpen(previousState: null | string, nextState: string, open: boolean): boolean {
  if (nextState === previousState) return open;
  if (nextState === "Results") return true;
  if (nextState === "Saved") return false;
  return open;
}
