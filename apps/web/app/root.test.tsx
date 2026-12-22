import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { FeedbackLink } from "./root";

describe("FeedbackLink", () => {
  it("renders a tracked external feedback link and calls onClick", () => {
    const onClick = vi.fn();
    render(<FeedbackLink onClick={onClick} />);

    const link = screen.getByRole("link", { name: "Feedback" });
    expect(link).toHaveAttribute("href", "https://feedback.dierkens.dev");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAttribute("data-umami-event", "feedback-click");

    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
