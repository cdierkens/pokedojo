// --- Unit Record (Firestore subcollection: ingest_runs/{runId}/units/{unitId}) ---

/** Persisted state for a single work unit */
export interface UnitRecord {
  readonly error?: string;
  readonly id: string;
  readonly rowsWritten?: number;
  readonly status: UnitStatus;
  readonly updatedAt: Date;
}

/** Status of a work unit within a run */
export type UnitStatus = "failed" | "pending" | "succeeded";

/** Transition request for a unit (pending → succeeded or pending → failed) */
export interface UnitTransition {
  readonly error?: string;
  readonly rowsWritten?: number;
  readonly status: "failed" | "succeeded";
}
