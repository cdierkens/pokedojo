import type { NewsletterEditionDoc } from "@pokedojo/db";

import { render } from "@react-email/render";
import * as React from "react";
import { describe, expect, it } from "vitest";

import { NewsletterEditionEmail } from "./newsletter-edition.js";

const edition: NewsletterEditionDoc = {
  generatedAt: "2026-06-02T12:00:00.000Z",
  id: "2026-06-02",
  intro: "The format keeps moving.",
  sections: [
    {
      category: "strategy",
      emoji: "🎯",
      stories: [
        {
          blurb: "Gardevoir ex adapts again.",
          headline: "Gardevoir ex Keeps Evolving",
          sources: [
            {
              label: "PokéBeach",
              title: "Gardevoir ex Tournament Recap",
              url: "https://pokebeach.com/gardevoir-recap",
            },
          ],
        },
      ],
    },
  ],
  status: "draft",
};

const UNSUBSCRIBE_URL =
  "https://pokedojo.pro/newsletter/unsubscribe?token=v1.Zm9vQGJhci5jb20.c2ln";

describe("NewsletterEditionEmail", () => {
  it("renders Dojo Dispatch branding and removes waitlist language", async () => {
    const html = await render(
      React.createElement(NewsletterEditionEmail, { edition, unsubscribeUrl: UNSUBSCRIBE_URL }),
    );

    expect(html).toContain("Dojo Dispatch");
    expect(html).not.toContain("PokeDojo Weekly");
    expect(html).not.toMatch(/waitlist|early access/i);
    expect(html).toContain("https://pokedojo.pro");
    expect(html).toContain("Explore PokeDojo");
  });

  it("renders story sources with link labels", async () => {
    const html = await render(
      React.createElement(NewsletterEditionEmail, { edition, unsubscribeUrl: UNSUBSCRIBE_URL }),
    );

    expect(html).toContain("PokéBeach");
    expect(html).toContain("https://pokebeach.com/gardevoir-recap");
  });

  it("renders the per-recipient unsubscribe link in the footer", async () => {
    const html = await render(
      React.createElement(NewsletterEditionEmail, { edition, unsubscribeUrl: UNSUBSCRIBE_URL }),
    );

    expect(html).toContain(UNSUBSCRIBE_URL);
    expect(html).toContain("Unsubscribe");
    expect(html).not.toContain("Join the waitlist");
  });
});
