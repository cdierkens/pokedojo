// @vitest-environment node
import { RateLimitedError, SyncedLogStoreError, TrackerTokenError, TrackerTokenStoreError } from "@pokedojo/logic";
import { describe, expect, it } from "vitest";

import { EnvelopeError, PayloadTooLargeError } from "./envelope";
import { InboxFullError } from "./receive-battle-log";
import { receiveErrorResponse, receiveSuccessResponse } from "./receive-response";

describe("receiveErrorResponse", () => {
  it("401 with the token reason", async () => {
    const response = receiveErrorResponse(new TrackerTokenError({ reason: "malformed" }));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "TrackerTokenError", reason: "malformed" });
  });

  it("413 for an oversized body", async () => {
    const response = receiveErrorResponse(new PayloadTooLargeError({ limit: 262_144 }));
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "PayloadTooLargeError" });
  });

  it("422 with the envelope reason", async () => {
    const response = receiveErrorResponse(new EnvelopeError({ message: "bad", reason: "unsupported-version" }));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "EnvelopeError", reason: "unsupported-version" });
  });

  it("429 with Retry-After for the rate limit", async () => {
    const response = receiveErrorResponse(new RateLimitedError({ retryAfterSeconds: 1800 }));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("1800");
    expect(await response.json()).toEqual({ error: "RateLimitedError" });
  });

  it("429 with a one-hour Retry-After when the Inbox is full", async () => {
    const response = receiveErrorResponse(new InboxFullError({ limit: 500 }));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("3600");
    expect(await response.json()).toEqual({ error: "InboxFullError" });
  });

  it.each([
    new SyncedLogStoreError({ message: "down" }),
    new TrackerTokenStoreError({ message: "down" }),
  ])("503 for $_tag", async (error) => {
    const response = receiveErrorResponse(error);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: error._tag });
  });
});

describe("receiveSuccessResponse", () => {
  it("returns the status and { id, status } body", async () => {
    const response = receiveSuccessResponse({ body: { id: "abc", status: "pending" }, status: 201 });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: "abc", status: "pending" });
  });
});
