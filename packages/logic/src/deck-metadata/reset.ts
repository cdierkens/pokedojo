import { isKnownRulesetId } from "@pokedojo/types";

/**
 * The format selection after a ruleset change:
 * Standard → current window; known non-Standard → null; open → preserve.
 */
export function resetFormatOnRulesetChange(
  _previousRulesetId: string,
  nextRulesetId: string,
  currentFormat: null | string,
  currentWindow: null | string,
): null | string {
  const next = nextRulesetId.trim().toLowerCase();
  if (isKnownRulesetId(next)) return next === "standard" ? currentWindow : null;
  return currentFormat;
}
