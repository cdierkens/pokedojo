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

    it("does not treat localhost or dev hostnames as dev in production", async () => {
      process.env.POKEDOJO_ENV = "prod";
      process.env.NODE_ENV = "production";
      const { isEnabled } = await import("./feature-flags.server");
      expect(await isEnabled("dojo", new Request("http://localhost:3000/dojo"))).toBe(false);
      expect(await isEnabled("dojo", new Request("https://dev.pokedojo.pro/dojo"))).toBe(false);
      expect(await isEnabled("deck-radar", new Request("https://dev.pokedojo.pro/toolbelt/deck-audit"))).toBe(false);
    });

    it("does not treat request hosts as dev when NODE_ENV is production", async () => {
      process.env.POKEDOJO_ENV = "";
      process.env.NODE_ENV = "production";
      const { isEnabled } = await import("./feature-flags.server");
      expect(await isEnabled("dojo", new Request("https://dev.pokedojo.pro/dojo"))).toBe(false);
    });

    it("treats POKEDOJO_ENV as authoritative over NODE_ENV", async () => {
      process.env.POKEDOJO_ENV = "prod";
      process.env.NODE_ENV = "development";
      const { isEnabled } = await import("./feature-flags.server");
      expect(await isEnabled("dojo", new Request("https://dev.pokedojo.pro/dojo"))).toBe(false);

      process.env.POKEDOJO_ENV = "dev";
      process.env.NODE_ENV = "production";
      expect(await isEnabled("dojo", new Request("https://pokedojo.pro/dojo"))).toBe(true);
    });

    it("blocks production spelling without NODE_ENV production", async () => {
      process.env.POKEDOJO_ENV = "production";
      process.env.NODE_ENV = "test";
      const { isEnabled } = await import("./feature-flags.server");
      expect(await isEnabled("dojo", new Request("http://localhost:3000/dojo"))).toBe(false);
      expect(await isEnabled("dojo", new Request("https://dev.pokedojo.pro/dojo"))).toBe(false);
    });

    it("keeps the unset-environment host fallback local-only and exact", async () => {
      process.env.POKEDOJO_ENV = "";
      process.env.NODE_ENV = "test";
      const { isEnabled } = await import("./feature-flags.server");
      expect(await isEnabled("dojo", new Request("http://localhost:3000/dojo"))).toBe(true);
      expect(await isEnabled("dojo", new Request("https://dev.pokedojo.pro/dojo"))).toBe(true);
      expect(await isEnabled("dojo", new Request("https://dev.pokedojo.pro.evil.test/dojo"))).toBe(false);
      expect(await isEnabled("dojo", new Request("https://notlocalhost/dojo"))).toBe(false);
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

    it("enables tracker-sync in production without host-based dev bypass", async () => {
      process.env.POKEDOJO_ENV = "production";
      process.env.NODE_ENV = "production";
      const { isEnabled, requireFlag } = await import("./feature-flags.server");
      expect(await isEnabled("tracker-sync", new Request("https://pokedojo.pro/api/battle-logs"))).toBe(true);
      expect(await isEnabled("dojo", new Request("https://dev.pokedojo.pro/api/battle-logs"))).toBe(false);
      await expect(requireFlag("tracker-sync", new Request("https://pokedojo.pro/account/tracker"))).resolves.toBeUndefined();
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
