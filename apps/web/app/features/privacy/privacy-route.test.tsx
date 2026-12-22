import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import PrivacyRoute, { meta } from "~/routes/privacy";

function renderPrivacy() {
  const Stub = createRoutesStub([{ Component: PrivacyRoute, path: "/privacy" }]);
  return render(<Stub initialEntries={["/privacy"]} />);
}

describe("privacy route", () => {
  it("renders the notice and contact link", () => {
    renderPrivacy();

    expect(screen.getByRole("heading", { level: 1, name: "Privacy notice" })).toBeInTheDocument();
    expect(screen.getByText("Effective December 22, 2026")).toBeInTheDocument();
    expect(screen.getByText(/Umami does not set cookies/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "cjdierkens@gmail.com" })[0]).toHaveAttribute(
      "href",
      "mailto:cjdierkens@gmail.com",
    );
  });

  it("renders every required section and the noindex metadata", () => {
    renderPrivacy();

    for (const heading of [
      "Who is responsible",
      "Information we collect",
      "How analytics works",
      "Cookies and browser storage",
      "Legal bases and retention",
      "Service providers and transfers",
      "Your rights",
      "Children",
      "Changes to this notice",
    ]) {
      expect(screen.getByRole("heading", { level: 2, name: heading })).toBeInTheDocument();
    }
    expect(meta()).toContainEqual({ content: "noindex", name: "robots" });
  });
});
