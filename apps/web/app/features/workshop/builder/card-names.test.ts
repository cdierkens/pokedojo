import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadBuilderCardNames, resetBuilderCardNamesCacheForTests } from "./card-names";

const okJson = (body: unknown) =>
  Promise.resolve({ json: () => Promise.resolve(body), ok: true });

describe("loadBuilderCardNames", () => {
  beforeEach(() => {
    resetBuilderCardNamesCacheForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches once across concurrent and sequential calls and returns names", async () => {
    const fetchMock = vi.fn().mockReturnValue(okJson({ names: ["Ultra Ball", "Grass Energy"], ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const firstPromise = loadBuilderCardNames();
    const secondPromise = loadBuilderCardNames();
    const thirdPromise = loadBuilderCardNames();
    const first = await firstPromise;
    const second = await secondPromise;
    const third = await thirdPromise;
    const afterResolution = await loadBuilderCardNames();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/card-names");
    expect(first).toEqual(["Ultra Ball", "Grass Energy"]);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(afterResolution).toEqual(first);
  });

  it("clears the cache on rejection so a later mount can retry", async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockReturnValueOnce(okJson({ names: ["Ultra Ball"], ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadBuilderCardNames()).rejects.toBeInstanceOf(Error);
    await expect(loadBuilderCardNames()).resolves.toEqual(["Ultra Ball"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects malformed, non-OK, and disabled responses and clears the cache", async () => {
    const fetchMock = vi.fn()
      .mockReturnValueOnce(Promise.resolve({ json: () => Promise.resolve({ names: [1], ok: true }), ok: true }))
      .mockReturnValueOnce(Promise.resolve({ json: () => Promise.resolve({}), ok: false }))
      .mockReturnValueOnce(okJson({ error: { code: "disabled", message: "off" }, ok: false }))
      .mockReturnValueOnce(okJson({ names: ["Ultra Ball"], ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadBuilderCardNames()).rejects.toBeInstanceOf(Error);
    await expect(loadBuilderCardNames()).rejects.toBeInstanceOf(Error);
    await expect(loadBuilderCardNames()).rejects.toBeInstanceOf(Error);
    await expect(loadBuilderCardNames()).resolves.toEqual(["Ultra Ball"]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("reset clears the cache for tests", async () => {
    const fetchMock = vi.fn().mockReturnValue(okJson({ names: ["Ultra Ball"], ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await loadBuilderCardNames();
    resetBuilderCardNamesCacheForTests();
    await loadBuilderCardNames();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
