import { describe, expect, it } from "vitest";

import { nextDrawerOpen } from "./capture-drawer";

describe("nextDrawerOpen", () => {
  it("opens on entering the results screen", () => {
    expect(nextDrawerOpen("InMatch", "Results", false)).toBe(true);
  });
  it("opens when the app starts on the results screen", () => {
    expect(nextDrawerOpen(null, "Results", false)).toBe(true);
  });
  it("stays closed if the player closed it on the same results screen", () => {
    expect(nextDrawerOpen("Results", "Results", false)).toBe(false);
  });
  it("closes after a save", () => {
    expect(nextDrawerOpen("Results", "Saved", true)).toBe(false);
  });
  it("closes on leaving the results screen", () => {
    expect(nextDrawerOpen("Dismissed", "InMatch", true)).toBe(false);
    expect(nextDrawerOpen("Results", "NoWindow", true)).toBe(false);
    expect(nextDrawerOpen("Dismissed", "NoWindow", true)).toBe(false);
    expect(nextDrawerOpen("Saved", "InMatch", true)).toBe(false);
  });
  it("keeps the player's choice otherwise", () => {
    expect(nextDrawerOpen("Results", "Dismissed", true)).toBe(true);
    expect(nextDrawerOpen("Saved", "InMatch", false)).toBe(false);
    expect(nextDrawerOpen("InMatch", "InMatch", true)).toBe(true);
  });
});
