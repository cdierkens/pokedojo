import type { NewsletterEditionDoc } from "@pokedojo/db";

import { verifyNewsletterUnsubscribeToken } from "@pokedojo/logic";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { buildNewsletterBulkMessages, newsletterSubject } from "./newsletter-batch.js";

const edition: NewsletterEditionDoc = {
  generatedAt: "2026-12-19T12:00:00.000Z",
  id: "2026-12-19",
  intro: "Week in review.",
  sections: [],
  status: "approved",
};

const SECRET = "fixture-unsubscribe-secret";

function tokenFromHtml(html: string): string {
  const match = /\/newsletter\/unsubscribe\?token=([^"&]+)/.exec(html);
  expect(match).not.toBeNull();
  return decodeURIComponent(match?.[1] ?? "");
}

describe("newsletter batch helpers", () => {
  it("builds a Dojo Dispatch subject with no waitlist wording", () => {
    const subject = newsletterSubject("2026-12-19");

    expect(subject).toContain("Dojo Dispatch");
    expect(subject).not.toMatch(/PokeDojo Weekly|waitlist|early access/i);
  });

  it("renders per-recipient bulk messages with unique signed unsubscribe URLs", async () => {
    const messages = await Effect.runPromise(
      buildNewsletterBulkMessages(edition, ["  Trainer@Example.COM ", "second@example.com"], SECRET),
    );

    expect(messages).toHaveLength(2);
    expect(messages.map((message) => message.email)).toEqual([
      "trainer@example.com",
      "second@example.com",
    ]);
    for (const message of messages) {
      expect(message.html).toContain("Dojo Dispatch");
      expect(message.html).not.toMatch(/waitlist|early access/i);
      expect(message.text).toContain("Unsubscribe");
    }

    const firstToken = tokenFromHtml(messages[0]?.html ?? "");
    const secondToken = tokenFromHtml(messages[1]?.html ?? "");
    expect(firstToken).not.toBe(secondToken);

    const firstEmail = await Effect.runPromise(
      verifyNewsletterUnsubscribeToken(firstToken, SECRET),
    );
    const secondEmail = await Effect.runPromise(
      verifyNewsletterUnsubscribeToken(secondToken, SECRET),
    );
    expect(firstEmail).toBe("trainer@example.com");
    expect(secondEmail).toBe("second@example.com");
  });
});
