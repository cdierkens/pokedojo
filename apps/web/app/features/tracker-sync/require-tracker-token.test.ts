// @vitest-environment node
import type { TrackerTokenCrypto } from "@pokedojo/logic";

import { makeInMemoryTrackerTokenStore, TrackerTokenStore } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import { readBearerToken, requireTrackerToken } from "./require-tracker-token";

const CRYPTO: TrackerTokenCrypto = {
  generateToken: () => `pdj_${randomBytes(32).toString("base64url")}`,
  hashToken: (token) => createHash("sha256").update(token).digest("hex"),
};

const NOW = Date.UTC(2026, 9, 12, 14, 30);

const setup = async () => {
  const store = await Effect.runPromise(makeInMemoryTrackerTokenStore(CRYPTO));
  const { record, token } = await Effect.runPromise(store.mint({ label: "PC", now: NOW, uid: "alice" }));
  const resolve = (headers: Record<string, string>) =>
    Effect.runPromise(
      Effect.either(
        requireTrackerToken({ headers: new Headers(headers) }, NOW).pipe(
          Effect.provide(Layer.succeed(TrackerTokenStore, store)),
        ),
      ),
    );
  return { record, resolve, token };
};

describe("readBearerToken", () => {
  it.each([
    ["Bearer abc", "abc"],
    ["bearer abc", "abc"],
    ["BEARER\tabc ", "abc"],
  ])("reads %j", (header, expected) => {
    expect(readBearerToken(new Headers({ authorization: header }))).toEqual(Option.some(expected));
  });

  it.each(["Basic abc", "Bearer", "Bearer a b", "abc"])("ignores %j", (header) => {
    expect(Option.isNone(readBearerToken(new Headers({ authorization: header })))).toBe(true);
  });

  it("returns none without the header", () => {
    expect(Option.isNone(readBearerToken(new Headers()))).toBe(true);
  });
});

describe("requireTrackerToken", () => {
  it("resolves a valid token to its record", async () => {
    const { record, resolve, token } = await setup();
    expect(await resolve({ authorization: `Bearer ${token}` })).toMatchObject({ _tag: "Right", right: { id: record.id, uid: "alice" } });
  });

  it("fails missing without a bearer header, even with a session cookie", async () => {
    const { resolve } = await setup();
    expect(await resolve({ cookie: "pokedojo-auth=session" })).toMatchObject({
      _tag: "Left",
      left: { _tag: "TrackerTokenError", reason: "missing" },
    });
  });

  it("fails malformed and unknown tokens", async () => {
    const { resolve } = await setup();
    expect(await resolve({ authorization: "Bearer pdj_short" })).toMatchObject({ left: { reason: "malformed" } });
    expect(await resolve({ authorization: `Bearer pdj_${"z".repeat(43)}` })).toMatchObject({ left: { reason: "unknown" } });
  });
});
