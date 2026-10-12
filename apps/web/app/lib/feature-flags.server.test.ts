import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("feature-flags.server", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("isEnabled", () => {
    it("returns true for all flags when POKEDOJO_ENV=dev", async () => {
      process.env.POKEDOJO_ENV = "dev";
      const { isEnabled } = await import("./feature-flags.server");
      expect(await isEnabled("academy")).toBe(true);
      expect(await isEnabled("dojo")).toBe(true);
      expect(await isEnabled("card-search")).toBe(true);
    });

    it("returns true when request hostname is localhost", async () => {
      process.env.POKEDOJO_ENV = "production";
      process.env.NODE_ENV = "production";
      const { isEnabled } = await import("./feature-flags.server");
      const request = new Request("http://localhost:3000/dojo");
      expect(await isEnabled("dojo", request)).toBe(true);
    });

    it("returns true when request hostname starts with dev.", async () => {
      process.env.POKEDOJO_ENV = "production";
      process.env.NODE_ENV = "production";
      const { isEnabled } = await import("./feature-flags.server");
      const request = new Request("https://dev.pokedojo.com/academy");
      expect(await isEnabled("academy", request)).toBe(true);
    });

    it("returns false for gated flags in production", async () => {
      process.env.POKEDOJO_ENV = "production";
      process.env.NODE_ENV = "production";
      const { isEnabled } = await import("./feature-flags.server");
      const request = new Request("https://pokedojo.com/");
      expect(await isEnabled("dojo", request)).toBe(false);
      expect(await isEnabled("deck-radar", request)).toBe(false);
    });

    it("returns true for enabled flags in production", async () => {
      process.env.POKEDOJO_ENV = "production";
      process.env.NODE_ENV = "production";
      const { isEnabled } = await import("./feature-flags.server");
      const request = new Request("https://pokedojo.com/");
      expect(await isEnabled("academy", request)).toBe(true);
      expect(await isEnabled("card-search", request)).toBe(true);
    });

    it("gates tracker-sync: off in production, on for dev hosts", async () => {
      process.env.POKEDOJO_ENV = "production";
      process.env.NODE_ENV = "production";
      const { isEnabled, requireFlag } = await import("./feature-flags.server");
      expect(await isEnabled("tracker-sync", new Request("https://pokedojo.com/api/battle-logs"))).toBe(false);
      expect(await isEnabled("tracker-sync", new Request("https://dev.pokedojo.pro/api/battle-logs"))).toBe(true);
      await expect(requireFlag("tracker-sync", new Request("https://pokedojo.com/account/tracker"))).rejects.toMatchObject({
        status: 404,
      });
    });
  });

  describe("requireFlag", () => {
    it("does not throw when flag is enabled", async () => {
      process.env.POKEDOJO_ENV = "dev";
      const { requireFlag } = await import("./feature-flags.server");
      const request = new Request("http://localhost:3000/dojo");
      await expect(requireFlag("dojo", request)).resolves.toBeUndefined();
    });

    it("throws a 404 Response when flag is disabled", async () => {
      process.env.POKEDOJO_ENV = "production";
      process.env.NODE_ENV = "production";
      const { requireFlag } = await import("./feature-flags.server");
      const request = new Request("https://pokedojo.com/dojo");
      const result = requireFlag("dojo", request).catch((e: unknown) => e);
      const thrown = await result;
      expect(thrown).toBeInstanceOf(Response);
      expect((thrown instanceof Response) && thrown.status).toBe(404);
    });
  });

  describe("getVisibleNavItems", () => {
    it("returns all nav items in dev", async () => {
      process.env.POKEDOJO_ENV = "dev";
      const { getVisibleNavItems } = await import("./feature-flags.server");
      const items = await getVisibleNavItems();
      const labels = items.map((i) => i.label);
      expect(labels).toContain("Academy");
      expect(labels).toContain("Articles");
      expect(labels).toContain("Newsletter");
      expect(labels).toContain("Toolbelt");
      expect(labels).toContain("Dojo");
    });

    it("excludes gated items in production", async () => {
      process.env.POKEDOJO_ENV = "production";
      process.env.NODE_ENV = "production";
      const { getVisibleNavItems } = await import("./feature-flags.server");
      const request = new Request("https://pokedojo.com/");
      const items = await getVisibleNavItems(request);
      const labels = items.map((i) => i.label);
      expect(labels).not.toContain("Dojo");
      expect(labels).toContain("Academy");
      expect(labels).toContain("Articles");
      expect(labels).toContain("Newsletter");
      expect(labels).toContain("Toolbelt");
    });
  });
});
