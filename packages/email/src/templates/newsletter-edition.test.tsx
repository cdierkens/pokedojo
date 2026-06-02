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

describe("NewsletterEditionEmail", () => {
  it("renders the CTA block before the footer", async () => {
    const html = await render(
      React.createElement(NewsletterEditionEmail, { edition }),
    );

    const ctaIndex = html.indexOf("Want to level up your game?");
    const footerIndex = html.indexOf(
      "You&#x27;re receiving this because you signed up for PokeDojo updates.",
    );

    expect(ctaIndex).toBeGreaterThan(-1);
    expect(footerIndex).toBeGreaterThan(ctaIndex);
    expect(html).toContain("https://pokemon.dierkens.dev");
    expect(html).toContain("Learn more →");
  });

  it("renders story sources with link labels", async () => {
    const html = await render(
      React.createElement(NewsletterEditionEmail, { edition }),
    );

    expect(html).toContain("PokéBeach");
    expect(html).toContain("https://pokebeach.com/gardevoir-recap");
  });
});
