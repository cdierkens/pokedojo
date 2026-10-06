import { describe, expect, it } from "vitest";

import { actionForOutcome, ALREADY_SAVED_MESSAGE, initialTab, isBlank, tabReducer } from "./capture-tab";

const expanded = tabReducer(initialTab, { type: "expand" });

describe("tabReducer", () => {
  it("expands and edits", () => {
    expect(expanded.phase).toBe("expanded");
    expect(tabReducer(expanded, { text: "Setup", type: "edit" }).text).toBe("Setup");
  });
  it("refuses to submit blank text", () => {
    const next = tabReducer(expanded, { type: "submit" });
    expect(next.phase).toBe("expanded");
    expect(next.error).toBe("Paste your battle log first.");
  });
  it("submits non-blank text", () => {
    const filled = tabReducer(expanded, { text: "Setup", type: "edit" });
    expect(tabReducer(filled, { type: "submit" })).toEqual({ error: null, phase: "submitting", text: "Setup" });
  });
  it("shows a failure inline and keeps the text", () => {
    const submitting = tabReducer(tabReducer(expanded, { text: "x", type: "edit" }), { type: "submit" });
    expect(tabReducer(submitting, { message: "nope", type: "failed" })).toEqual({ error: "nope", phase: "expanded", text: "x" });
  });
  it("resets after a save", () => {
    const submitting = tabReducer(tabReducer(expanded, { text: "x", type: "edit" }), { type: "submit" });
    expect(tabReducer(submitting, { type: "saved" })).toEqual(initialTab);
  });
  it("cannot collapse mid-submit", () => {
    const submitting = tabReducer(tabReducer(expanded, { text: "x", type: "edit" }), { type: "submit" });
    expect(tabReducer(submitting, { type: "collapse" }).phase).toBe("submitting");
    expect(tabReducer(expanded, { type: "collapse" }).phase).toBe("collapsed");
  });
  it("editing clears the error", () => {
    const errored = tabReducer(expanded, { type: "submit" });
    expect(tabReducer(errored, { text: "a", type: "edit" }).error).toBeNull();
  });
});

describe("isBlank", () => {
  it("treats whitespace as blank", () => {
    expect(isBlank("  \n")).toBe(true);
    expect(isBlank("Setup")).toBe(false);
  });
});

describe("actionForOutcome", () => {
  it("treats a new save as saved", () => {
    expect(actionForOutcome({ kind: "saved", path: "/x" }, "Results")).toEqual({ type: "saved" });
  });
  it("rejects a re-pasted log while this match is unsaved", () => {
    expect(actionForOutcome({ kind: "alreadySaved" }, "Results")).toEqual({ message: ALREADY_SAVED_MESSAGE, type: "failed" });
    expect(actionForOutcome({ kind: "alreadySaved" }, "InMatch")).toEqual({ message: ALREADY_SAVED_MESSAGE, type: "failed" });
  });
  it("accepts a re-paste once this match is saved", () => {
    expect(actionForOutcome({ kind: "alreadySaved" }, "Saved")).toEqual({ type: "saved" });
  });
});
