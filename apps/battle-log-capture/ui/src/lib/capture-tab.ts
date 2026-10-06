import type { SubmitOutcome } from "./tauri";

export type TabAction =
  | { message: string; type: "failed" }
  | { text: string; type: "edit" }
  | { type: "collapse" }
  | { type: "expand" }
  | { type: "saved" }
  | { type: "submit" };

export interface TabModel {
  error: null | string;
  phase: TabPhase;
  text: string;
}

export type TabPhase = "collapsed" | "expanded" | "submitting";

export const initialTab: TabModel = { error: null, phase: "collapsed", text: "" };

export function isBlank(text: string): boolean {
  return text.trim() === "";
}

export function tabReducer(model: TabModel, action: TabAction): TabModel {
  switch (action.type) {
    case "collapse":
      return model.phase === "submitting" ? model : { ...model, error: null, phase: "collapsed" };
    case "edit":
      return { ...model, error: null, text: action.text };
    case "expand":
      return { ...model, phase: "expanded" };
    case "failed":
      return { ...model, error: action.message, phase: "expanded" };
    case "saved":
      return initialTab;
    case "submit":
      return isBlank(model.text)
        ? { ...model, error: "Paste your battle log first." }
        : { ...model, error: null, phase: "submitting" };
  }
}

export const ALREADY_SAVED_MESSAGE = "That log was already saved. Export this match's battle log and paste it.";

/** A re-paste only counts as success once this match's log is saved. */
export function actionForOutcome(outcome: SubmitOutcome, overlayState: null | string): TabAction {
  if (outcome.kind === "alreadySaved" && overlayState !== "Saved") {
    return { message: ALREADY_SAVED_MESSAGE, type: "failed" };
  }
  return { type: "saved" };
}
