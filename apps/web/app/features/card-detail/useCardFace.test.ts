import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearCache, setCachedCard } from "./card-cache";
import { useCardFace } from "./useCardFace";

const CARD_JSON = {
  abilities: null,
  attacks: null,
  effect: null,
  energyType: null,
  evolveFrom: null,
  hp: 330,
  image: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp",
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: null,
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: null,
};

const REF = { collectorNumber: "76", setCode: "SSP" };

const fetchMock = vi.fn();

beforeEach(() => {
  clearCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useCardFace", () => {
  it("returns a cached card immediately without fetching", () => {
    setCachedCard("SSP-76", CARD_JSON);

    const { result } = renderHook(() => useCardFace(REF));

    expect(result.current.status).toBe("success");
    expect(result.current.card?.name).toBe("Charizard ex");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches the JSON resource route and caches on success", async () => {
    fetchMock.mockResolvedValue({
      json: () => Promise.resolve(CARD_JSON),
      ok: true,
    });

    const { result } = renderHook(() => useCardFace(REF));

    expect(result.current.status).toBe("loading");
    expect(fetchMock).toHaveBeenCalledWith("/cards/SSP/76.json");

    await waitFor(() => expect(result.current.status).toBe("success"));
    expect(result.current.card?.name).toBe("Charizard ex");
  });

  it("reports an error when the resource route fails", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404 });

    const { result } = renderHook(() => useCardFace(REF));

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.card).toBeNull();
  });

  it("reports an error when the response fails schema decoding", async () => {
    fetchMock.mockResolvedValue({
      json: () => Promise.resolve({ name: 123 }),
      ok: true,
    });

    const { result } = renderHook(() => useCardFace(REF));

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.card).toBeNull();
  });

  it("reports an error when the fetch rejects", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));

    const { result } = renderHook(() => useCardFace(REF));

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.card).toBeNull();
  });

  it("fetches the promo JSON route with the raw non-numeric collector number", async () => {
    fetchMock.mockResolvedValue({
      json: () => Promise.resolve(CARD_JSON),
      ok: true,
    });

    renderHook(() => useCardFace({ collectorNumber: "TG017", setCode: "SVP" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/cards/SVP/TG017.json"));
  });
});
