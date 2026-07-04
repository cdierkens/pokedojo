// --- Unit Record (Firestore subcollection: ingest_runs/{runId}/units/{unitId}) ---

/** Result of claiming a unit for processing */
export type ClaimResult =
  | { readonly outcome: "already_claimed" }
  | { readonly outcome: "already_terminal" }
  | { readonly outcome: "claimed" }
  | { readonly outcome: "run_terminal" };

/** Persisted state for a single work unit */
export interface UnitRecord {
  readonly error?: string;
  readonly id: string;
  readonly rowsWritten?: number;
  readonly status: UnitStatus;
  readonly updatedAt: Date;
}

/** Status of a work unit within a run */
export type UnitStatus = "failed" | "pending" | "processing" | "succeeded";

/** Transition request for a unit (processing → succeeded or processing → failed) */
export interface UnitTransition {
  readonly error?: string;
  readonly rowsWritten?: number;
  readonly status: "failed" | "succeeded";
}
