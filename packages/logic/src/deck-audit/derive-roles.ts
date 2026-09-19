/**
 * Derive deck-audit axis roles from card-function entries. Card roles are a
 * projection of card functions (see CONTEXT.md "Card role (axis)"); the
 * `card_roles` collection no longer exists.
 */
import type { CardFunctionEntry, CardFunctionVerb } from "@pokedojo/types";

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

const clamp = (n: number): number => Math.min(10, Math.max(1, Math.round(n)));

export function deriveRoleMap(functions: ReadonlyMap<string, readonly CardFunctionEntry[]>): CardRoleMap {
  const out = new Map<string, readonly CardRoleEntry[]>();
  for (const [cardId, entries] of functions) {
    const roles = deriveRoles(entries);
    if (roles.length > 0) out.set(cardId, roles);
  }
  return out;
}

export function deriveRoles(entries: readonly CardFunctionEntry[]): readonly CardRoleEntry[] {
  const best = new Map<AxisId, number>();
  for (const e of entries) {
    const axis = VERB_TO_AXIS[e.function];
    if (axis === undefined) continue;
    const strength = clamp(e.strength);
    best.set(axis, Math.max(best.get(axis) ?? 0, strength));
  }
  return AXIS_ORDER.flatMap((axis) => {
    const strength = best.get(axis);
    return strength === undefined ? [] : [{ axis, strength }];
  });
}
