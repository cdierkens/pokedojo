import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import { InboxCallout } from "./InboxCallout";

const renderAt = (count: number) => {
  const Stub = createRoutesStub([{ Component: () => <InboxCallout count={count} />, path: "/toolbelt/workshop" }]);
  return render(<Stub initialEntries={["/toolbelt/workshop"]} />);
};

describe("InboxCallout", () => {
  it("renders nothing when the Inbox is empty", () => {
    const { container } = renderAt(0);
    expect(container).toBeEmptyDOMElement();
  });

  it("names the waiting count and links to the Inbox", () => {
    renderAt(3);
    expect(screen.getByText("Inbox (3)")).toBeInTheDocument();
    expect(screen.getByText(/Logs from PTCGL Tracker waiting for a deck/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Inbox" })).toHaveAttribute("href", "/toolbelt/workshop/inbox");
  });
});
