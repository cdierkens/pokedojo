import { describe, it, expect, vi, beforeEach } from "vitest";
import { subscribeToLoops } from "./loops";

describe("subscribeToLoops", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  it("should return success when the API call is successful", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true }),
    } as Response);

    const result = await subscribeToLoops({
      email: "test@pokedojo.com",
      apiKey: "test-key",
    });

    expect(result.success).toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      "https://app.loops.so/api/v1/contacts/update",
      expect.objectContaining({
        method: "PUT",
        headers: expect.objectContaining({
          Authorization: "Bearer test-key",
        }),
      })
    );
  });

  it("should return error message when the API call fails", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ message: "Invalid API Key" }),
    } as Response);

    const result = await subscribeToLoops({
      email: "test@pokedojo.com",
      apiKey: "wrong-key",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("Invalid API Key");
  });

  it("should handle network errors", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("Network Error"));

    const result = await subscribeToLoops({
      email: "test@pokedojo.com",
      apiKey: "test-key",
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("unexpected error occurred");
  });
});
