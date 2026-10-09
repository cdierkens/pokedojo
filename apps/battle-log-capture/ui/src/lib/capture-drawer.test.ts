import { describe, expect, it } from "vitest";

import { nextDrawerOpen, shouldAutoClose } from "./capture-drawer";

describe("nextDrawerOpen", () => {
  it("opens on entering the results screen", () => {
    expect(nextDrawerOpen("InMatch", "Results", false, true)).toBe(true);
  });
  it("opens when the app starts on the results screen", () => {
    expect(nextDrawerOpen(null, "Results", false, true)).toBe(true);
  });
  it("stays closed if the player closed it on the same results screen", () => {
    expect(nextDrawerOpen("Results", "Results", false, true)).toBe(false);
  });
  it("closes after a save", () => {
    expect(nextDrawerOpen("Results", "Saved", true, true)).toBe(false);
  });
  it("closes on leaving the results screen", () => {
    expect(nextDrawerOpen("Dismissed", "InMatch", true, true)).toBe(false);
    expect(nextDrawerOpen("Results", "NoWindow", true, true)).toBe(false);
    expect(nextDrawerOpen("Dismissed", "NoWindow", true, true)).toBe(false);
    expect(nextDrawerOpen("Saved", "InMatch", true, true)).toBe(false);
  });
  it("keeps the player's choice otherwise", () => {
    expect(nextDrawerOpen("Results", "Dismissed", true, true)).toBe(true);
    expect(nextDrawerOpen("Saved", "InMatch", false, true)).toBe(false);
    expect(nextDrawerOpen("InMatch", "InMatch", true, true)).toBe(true);
  });
  it("does not auto-open when prompts are off", () => {
    expect(nextDrawerOpen("InMatch", "Results", false, false)).toBe(false);
    expect(nextDrawerOpen("InMatch", "Results", true, false)).toBe(true);
  });
  it("stays open after a clipboard auto-save so Undo is reachable", () => {
    expect(nextDrawerOpen("Results", "Saved", true, true, true)).toBe(true);
    expect(nextDrawerOpen("Results", "Saved", false, true, true)).toBe(false);
  });
});

describe("shouldAutoClose", () => {
  const HELD = { autosaved: true, engaged: false, open: true, state: "Saved" };

  it("arms after a clipboard auto-save", () => {
    expect(shouldAutoClose(HELD)).toBe(true);
  });
  it("does not arm without a clipboard auto-save", () => {
    // A manual save already closes the drawer via nextDrawerOpen.
    expect(shouldAutoClose({ ...HELD, autosaved: false })).toBe(false);
  });
  it("does not arm when the drawer is shut", () => {
    expect(shouldAutoClose({ ...HELD, open: false })).toBe(false);
  });
  it("stays armed while the player is only reading", () => {
    // The results screen auto-focuses the paste box, so an old build latched
    // `engaged` on the very first keypress and never auto-closed at all.
    expect(shouldAutoClose({ ...HELD, engaged: true, interactedAtMs: 0 }, { nowMs: 5_000 })).toBe(true);
  });
  it("stands down while the player is actively interacting", () => {
    expect(shouldAutoClose({ ...HELD, engaged: true, interactedAtMs: 4_000 }, { nowMs: 5_000 })).toBe(false);
  });
  it("re-arms once the interaction is stale", () => {
    expect(shouldAutoClose({ ...HELD, engaged: true, interactedAtMs: 1_000 }, { nowMs: 5_000 })).toBe(true);
  });
  it("stands down when the player was never engaged", () => {
    expect(shouldAutoClose({ ...HELD, engaged: false, interactedAtMs: null }, { nowMs: 5_000 })).toBe(true);
  });
});
