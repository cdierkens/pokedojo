/* eslint-disable @typescript-eslint/consistent-type-assertions -- browser Response mock */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { subscribeToLoops } from "./loops";

describe("subscribeToLoops", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  it("should return success when the API call is successful", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      json: async () => ({ success: true }),
      ok: true,
    } as Response);

    const result = await subscribeToLoops({
      apiKey: "test-key",
      email: "test@pokedojo.com",
    });

    expect(result.success).toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      "https://app.loops.so/api/v1/contacts/update",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer test-key",
        }),
        method: "PUT",
      })
    );
  });

  it("should return error message when the API call fails", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      json: async () => ({ message: "Invalid API Key" }),
      ok: false,
    } as Response);

    const result = await subscribeToLoops({
      apiKey: "wrong-key",
      email: "test@pokedojo.com",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("Invalid API Key");
  });

  it("should handle network errors", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("Network Error"));

    const result = await subscribeToLoops({
      apiKey: "test-key",
      email: "test@pokedojo.com",
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("unexpected error occurred");
  });
});
