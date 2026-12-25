import type { AddPrintingOutcome } from "@pokedojo/logic";

import { track } from "~/lib/analytics";

export type BuilderSearchDurationBucket = "100-500" | "500-1500" | "gt1500" | "lt100";
export type BuilderSearchMatch = "literal" | "near" | "none";
export type BuilderSearchOutcome = "disabled" | "empty" | "error" | "success";
export type BuilderSearchResultBucket = "0" | "1-10" | "11-50" | "51+";

export interface BuilderSearchTrackInput {
  readonly durationMs: number;
  readonly match: BuilderSearchMatch;
  readonly outcome: BuilderSearchOutcome;
  readonly totalMatching?: number;
}

export function durationBucket(durationMs: number): BuilderSearchDurationBucket {
  if (durationMs < 100) return "lt100";
  if (durationMs < 500) return "100-500";
  if (durationMs < 1500) return "500-1500";
  return "gt1500";
}

export function resultCountBucket(totalMatching: number): BuilderSearchResultBucket {
  if (totalMatching <= 0) return "0";
  if (totalMatching <= 10) return "1-10";
  if (totalMatching <= 50) return "11-50";
  return "51+";
}

export function trackBuilderCardAdd(outcome: AddPrintingOutcome): void {
  track("builder-card-add", { outcome });
}

export function trackBuilderSearch(input: BuilderSearchTrackInput): void {
  track("builder-search", {
    durationBucket: durationBucket(input.durationMs),
    match: input.match,
    outcome: input.outcome,
    resultBucket: resultCountBucket(input.totalMatching ?? 0),
  });
}
