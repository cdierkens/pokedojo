/**
 * Derive deck-audit axis roles from card-function entries. Card roles are a
 * projection of card functions (see CONTEXT.md "Card role (axis)"); the
 * `card_roles` collection no longer exists.
 */
import type { CardFunctionEntry, CardFunctionVerb } from "@pokedojo/types";

import { LOW_CONFIDENCE_THRESHOLD } from "@pokedojo/types";

import type { CardRoleMap } from "./scorer.js";
import type { AxisId, CardRoleEntry } from "./types.js";

/** Partial map: verbs absent here contribute to no axis. */
export const VERB_TO_AXIS: Readonly<Partial<Record<CardFunctionVerb, AxisId>>> = {
  accel: "energy-accel",
  bounce: "switching-mobility",
  cleanse: "recovery-tech",
  "deck-stack": "draw-search",
  draw: "draw-search",
  "energy-deny": "disruption-control",
  "energy-transfer": "energy-accel",
  gust: "gust-targeting",
  "hand-disrupt": "disruption-control",
  heal: "recovery-tech",
  lock: "disruption-control",
  mill: "disruption-control",
  pivot: "switching-mobility",
  ramp: "energy-accel",
  recover: "recovery-tech",
  tutor: "draw-search",
};

const AXIS_ORDER: readonly AxisId[] = [
  "consistency-setup",
  "disruption-control",
  "draw-search",
  "energy-accel",
  "gust-targeting",
  "recovery-tech",
  "switching-mobility",
];

export interface DeriveRolesOptions {
  /** Entries with confidence below this are ignored. Defaults to LOW_CONFIDENCE_THRESHOLD. */
  readonly minConfidence?: number;
}

/** Function strength is 0-1; deck-audit role strength is 1-10. */
const toRoleStrength = (n: number): number => Math.min(10, Math.max(1, Math.round(n * 10)));

export function deriveRoleMap(
  functions: ReadonlyMap<string, readonly CardFunctionEntry[]>,
  opts?: DeriveRolesOptions,
): CardRoleMap {
  const out = new Map<string, readonly CardRoleEntry[]>();
  // Classified cards with no mapped axis stay in the map (as []) so callers can
  // tell "classified, contributes nothing" from "not classified".
  for (const [cardId, entries] of functions) out.set(cardId, deriveRoles(entries, opts));
  return out;
}

export function deriveRoles(
  entries: readonly CardFunctionEntry[],
  opts?: DeriveRolesOptions,
): readonly CardRoleEntry[] {
  const minConfidence = opts?.minConfidence ?? LOW_CONFIDENCE_THRESHOLD;
  const best = new Map<AxisId, number>();
  for (const e of entries) {
    if (e.confidence < minConfidence) continue;
    const axis = VERB_TO_AXIS[e.function];
    if (axis === undefined) continue;
    const strength = toRoleStrength(e.strength);
    best.set(axis, Math.max(best.get(axis) ?? 0, strength));
  }
  return AXIS_ORDER.flatMap((axis) => {
    const strength = best.get(axis);
    return strength === undefined ? [] : [{ axis, strength }];
  });
}
