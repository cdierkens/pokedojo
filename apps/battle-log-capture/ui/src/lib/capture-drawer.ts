import { isResultsState, logSavedState } from "./capture-status";

/** What the auto-close needs to know about the drawer right now. */
export interface AutoCloseInput {
  /** The latest save came from the clipboard watcher. A manual save already closes the drawer. */
  autosaved: boolean;
  /** The player has touched the drawer since it opened. */
  engaged: boolean;
  open: boolean;
  state: null | string;
}

/**
 * Whether the drawer should be open after the overlay state changes: it opens
 * once on entering the results screen and closes after a save or on leaving the
 * results screen; otherwise the player's choice stands. With `prompts` off it never
 * auto-opens. After a clipboard auto-save it stays as it was so Undo is reachable.
 */
export function nextDrawerOpen(
  previousState: null | string,
  nextState: string,
  open: boolean,
  prompts: boolean,
  autosaved = false,
): boolean {
  if (nextState === previousState) return open;
  if (nextState === "Results") return prompts || open;
  if (nextState === "Saved") return autosaved && open;
  if (isResultsState(previousState) && !isResultsState(nextState)) return false;
  return open;
}

/**
 * Whether the drawer should close itself now that the save is done.
 *
 * The drawer shows a saving state while the clipboard watcher works, then gets
 * out of the way the moment the log lands — no grace period. Nothing is lost by
 * closing immediately: a saved log can always be deleted from the matches list,
 * so the old time-boxed Undo button was protecting a capability that already
 * exists permanently, at the cost of the drawer covering the board.
 *
 * A manual save already closes the drawer through `nextDrawerOpen`, so only the
 * clipboard path needs this.
 */
export function shouldAutoClose(input: AutoCloseInput): boolean {
  const { autosaved, open, state } = input;
  return open && autosaved && logSavedState(state);
}
