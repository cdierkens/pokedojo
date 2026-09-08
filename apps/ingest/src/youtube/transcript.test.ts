import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeTranscriptService } from "./transcript.js";

// Mock the youtube-transcript module
vi.mock("youtube-transcript", () => ({
  fetchTranscript: vi.fn(),
}));

 
import { fetchTranscript } from "youtube-transcript";

describe("TranscriptService", () => {
  const service = makeTranscriptService();
  const mockedFetch = vi.mocked(fetchTranscript);

  it("returns structured transcript entries", async () => {
    mockedFetch.mockResolvedValue([
      { duration: 2000, offset: 0, text: "Hello everyone" },
      { duration: 3000, offset: 2000, text: "welcome to the finals" },
      { duration: 2000, offset: 5000, text: "of the tournament" },
    ]);

    const result = await Effect.runPromise(service.getTranscript("vid123"));
    expect(result).toEqual([
      { duration: 2000, lang: "en", offset: 0, text: "Hello everyone" },
      { duration: 3000, lang: "en", offset: 2000, text: "welcome to the finals" },
      { duration: 2000, lang: "en", offset: 5000, text: "of the tournament" },
    ]);
    expect(mockedFetch).toHaveBeenCalledWith("vid123");
  });

  it("returns null when entries are empty", async () => {
    mockedFetch.mockResolvedValue([]);

    const result = await Effect.runPromise(service.getTranscript("vid-empty"));
    expect(result).toBeNull();
  });

  it("returns null when captions are disabled", async () => {
    mockedFetch.mockRejectedValue(
      new Error("Could not get the transcript for the video"),
    );

    const result = await Effect.runPromise(service.getTranscript("vid-no-caps"));
    expect(result).toBeNull();
  });

  it("returns null when captions are not available", async () => {
    mockedFetch.mockRejectedValue(
      new Error("Transcript is disabled on this video"),
    );

    const result = await Effect.runPromise(service.getTranscript("vid-disabled"));
    expect(result).toBeNull();
  });

  it("fails with TranscriptFetchError on network errors", async () => {
    mockedFetch.mockRejectedValue(new Error("ECONNREFUSED"));

    const exit = await Effect.runPromiseExit(service.getTranscript("vid-net-err"));
    expect(exit._tag).toBe("Failure");
  });
});
