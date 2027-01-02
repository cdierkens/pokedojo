import { describe, expect, it } from "vitest";

import { shouldRevalidate as homeShouldRevalidate } from "~/routes/_index";
import { shouldRevalidate as articleDetailShouldRevalidate } from "~/routes/articles.$slug";
import { shouldRevalidate as articlesIndexShouldRevalidate } from "~/routes/articles._index";
import { shouldRevalidate as newsletterDetailShouldRevalidate } from "~/routes/newsletter.$editionId";
import { shouldRevalidate as newsletterIndexShouldRevalidate } from "~/routes/newsletter._index";

import { newsletterSignupShouldRevalidate } from "./newsletter-signup-revalidation";

describe("newsletter signup revalidation", () => {
  it("skips loader revalidation for signup POSTs", () => {
    expect(
      newsletterSignupShouldRevalidate({
        defaultShouldRevalidate: true,
        formMethod: "POST",
      }),
    ).toBe(false);
  });

  it("preserves default revalidation for navigations and other methods", () => {
    expect(
      newsletterSignupShouldRevalidate({
        defaultShouldRevalidate: true,
        formMethod: "GET",
      }),
    ).toBe(true);
    expect(
      newsletterSignupShouldRevalidate({
        defaultShouldRevalidate: false,
        formMethod: "GET",
      }),
    ).toBe(false);
    expect(newsletterSignupShouldRevalidate({ defaultShouldRevalidate: false })).toBe(false);
  });

  it("wires the shared revalidation helper on all signup routes", () => {
    expect(homeShouldRevalidate).toBe(newsletterSignupShouldRevalidate);
    expect(newsletterIndexShouldRevalidate).toBe(newsletterSignupShouldRevalidate);
    expect(newsletterDetailShouldRevalidate).toBe(newsletterSignupShouldRevalidate);
    expect(articlesIndexShouldRevalidate).toBe(newsletterSignupShouldRevalidate);
    expect(articleDetailShouldRevalidate).toBe(newsletterSignupShouldRevalidate);
  });
});
