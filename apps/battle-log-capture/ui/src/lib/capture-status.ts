export interface StateLabel {
  label: string;
  tone: Tone;
}

export type Tone = "brand" | "caution" | "critical" | "info" | "outline" | "positive" | "secondary";

const MAP: Record<string, StateLabel> = {
  Dismissed: { label: "Shield skipped", tone: "caution" },
  InMatch: { label: "Watching for results", tone: "info" },
  NoWindow: { label: "Waiting for the game", tone: "secondary" },
  PermissionRequired: { label: "Screen recording permission needed", tone: "critical" },
  Results: { label: "Results screen — save your battle log", tone: "brand" },
  Saved: { label: "Battle log saved", tone: "positive" },
  Stopped: { label: "Stopped", tone: "secondary" },
};

/** One status-history line: the message, plus its detail (e.g. an overlay error reason). */
export function historyText(event: { detail: null | string; message: string }): string {
  return event.detail === null ? event.message : `${event.message} — ${event.detail}`;
}

export function labelForState(state: string): StateLabel {
  return Object.hasOwn(MAP, state) ? MAP[state] : { label: state, tone: "secondary" };
}

/** The overlay state a successful tab save produces. */
export function logSavedState(state: string): boolean {
  return state === "Saved";
}
