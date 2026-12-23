import { fireEvent, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { FeedbackLink, PrivacyLink } from "./root";

vi.mock("~/features/auth/AccountMenu", () => ({
  AccountMenu: () => null,
}));

describe("FeedbackLink", () => {
  it("renders a tracked external feedback link and calls onClick", () => {
    const onClick = vi.fn();
    render(<FeedbackLink onClick={onClick} />);

    const link = screen.getByRole("link", { name: "Feedback" });
    expect(link).toHaveAttribute("href", "https://feedback.pokedojo.pro");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAttribute("data-umami-event", "feedback-click");

    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("PrivacyLink", () => {
  it("renders a footer privacy link", () => {
    const Stub = createRoutesStub([{ Component: PrivacyLink, path: "/" }]);
    render(<Stub initialEntries={["/"]} />);

    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
  });
});
