import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  normalizeNewsletterEmail,
  signNewsletterUnsubscribeToken,
  verifyNewsletterUnsubscribeToken,
} from "./unsubscribe-token.js";

const SECRET = "test-unsubscribe-secret";
const EMAIL = "  Trainer@Example.COM ";

describe("newsletter unsubscribe tokens", () => {
  it("normalizes newsletter emails with trim and lowercase", () => {
    expect(normalizeNewsletterEmail(EMAIL)).toBe("trainer@example.com");
  });

  it("signs v1 tokens and verifies them back to the normalized email", async () => {
    const token = await Effect.runPromise(signNewsletterUnsubscribeToken(EMAIL, SECRET));
    expect(token.startsWith("v1.")).toBe(true);
    expect(token.split(".")).toHaveLength(3);

    const verified = await Effect.runPromise(verifyNewsletterUnsubscribeToken(token, SECRET));
    expect(verified).toBe("trainer@example.com");
  });

  it("rejects wrong secret, tampered, malformed, wrong-version, and empty tokens", async () => {
    const token = await Effect.runPromise(signNewsletterUnsubscribeToken(EMAIL, SECRET));
    const parts = token.split(".");
    const tamperedPayload = `v1.${parts[1] === undefined ? "" : `${parts[1]}x`}.${parts[2] === undefined ? "" : parts[2]}`;
    const tamperedSignature = `v1.${parts[1] === undefined ? "" : parts[1]}.${parts[2] === undefined ? "" : `${parts[2]}x`}`;

    for (const candidate of [
      token,
      tamperedPayload,
      tamperedSignature,
      "v2.abc.def",
      "not-a-token",
      "",
    ]) {
      const result = await Effect.runPromise(
        verifyNewsletterUnsubscribeToken(candidate, candidate === token ? "wrong-secret" : SECRET),
      );
      expect(result).toBeNull();
    }
  });

  it("rejects an empty secret when signing", async () => {
    const exit = await Effect.runPromiseExit(signNewsletterUnsubscribeToken(EMAIL, ""));
    expect(exit._tag).toBe("Failure");
  });
});
