import { isResultsState } from "./capture-status";

/**
 * How long after the player stops interacting the drawer may close itself.
 * Long enough to finish reading or undoing a save, short enough that the drawer
 * isn't still covering the board when the next match starts.
 */
export const ENGAGED_GRACE_MS = 4_000;

/** What the auto-close needs to know about the drawer right now. */
export interface AutoCloseInput {
  /** The latest save came from the clipboard watcher. A manual save already closes the drawer. */
  autosaved: boolean;
  /** The player has touched the drawer since it opened. */
  engaged: boolean;
  /** When they last did, or `null` when unknown. */
  interactedAtMs?: null | number;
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
 * Whether the drawer should close itself after `AUTOSAVE_CLOSE_MS`.
 *
 * Only a clipboard auto-save arms this: a manual save already closes the drawer
 * through `nextDrawerOpen`, and this exists so Undo stays reachable first.
 *
 * `engaged` is time-boxed rather than latched. It used to latch, which meant the
 * results screen — which auto-focuses the paste box — disabled auto-close on the
 * player's first keystroke, so the drawer never closed after an auto-save. Time is
 * injected rather than read so this stays pure and testable.
 */
export function shouldAutoClose(input: AutoCloseInput, now?: { nowMs: number }): boolean {
  const { autosaved, engaged, interactedAtMs = null, open } = input;
  if (!open || !autosaved) return false;
  if (!engaged) return true;
  // Engaged with no timestamp predates this logic; an unmeasurable interaction
  // must not block the close forever.
  if (now === undefined || interactedAtMs === null) return true;
  return now.nowMs - interactedAtMs >= ENGAGED_GRACE_MS;
}
