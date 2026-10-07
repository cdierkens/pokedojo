/** Overlay state names reported while the results screen is up. */
const RESULTS_STATES = new Set(["Dismissed", "Results", "Saved"]);

/**
 * Whether the drawer should be open after the overlay state changes: it opens
 * once on entering the results screen and closes after a save or on leaving the
 * results screen; otherwise the player's choice stands.
 */
export function nextDrawerOpen(previousState: null | string, nextState: string, open: boolean): boolean {
  if (nextState === previousState) return open;
  if (nextState === "Results") return true;
  if (nextState === "Saved") return false;
  if (previousState !== null && RESULTS_STATES.has(previousState) && !RESULTS_STATES.has(nextState)) return false;
  return open;
}
