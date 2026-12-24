import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { renderDraftReadyEmail } from "../render.js";

const PROPS = {
  editionId: "2026-12-25",
  publishCommand: "pnpm ops newsletter publish 2026-12-25",
  sectionCount: 2,
  storyCount: 5,
} as const;

function plainHtml(html: string): string {
  return html.replaceAll("<!-- -->", "");
}

describe("renderDraftReadyEmail", () => {
  it("renders the minimal facts and publish command", async () => {
    const result = await Effect.runPromise(renderDraftReadyEmail(PROPS));

    expect(result.subject).toBe("Dojo Dispatch 2026-12-25 draft ready for approval");

    for (const body of [plainHtml(result.html), result.text]) {
      expect(body).toContain("Edition: 2026-12-25");
      expect(body).toContain("Sections: 2");
      expect(body).toContain("Stories: 5");
      expect(body).toContain("pnpm ops newsletter publish 2026-12-25");
      expect(body).toContain("not public until you publish it");
    }
  });

  it("contains no story digest content or archive links", async () => {
    const result = await Effect.runPromise(renderDraftReadyEmail(PROPS));

    expect(result.html).not.toContain("href=");
    expect(result.html).not.toContain("pokedojo.pro");
    expect(result.text).not.toContain("http://");
    expect(result.text).not.toContain("https://");

    for (const body of [plainHtml(result.html), result.text]) {
      expect(body).not.toContain("headline");
      expect(body).not.toContain("blurb");
      expect(body).not.toContain("Unsubscribe");
    }
  });
});
