import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import { CardLink } from "./CardLink";

const Stub = createRoutesStub([
  {
    Component: () => <h1>Card detail page</h1>,
    path: "/cards/:setCode/:collectorNumber",
  },
  {
    Component: () => (
      <>
        <CardLink cardRef={{ collectorNumber: 76, setCode: "SSP" }} name="Charizard ex" />
        <CardLink cardRef={{ collectorNumber: 146, setCode: "SV9" }}>
          <strong>Brock&apos;s Scouting</strong>
        </CardLink>
      </>
    ),
    path: "/",
  },
]);

describe("CardLink", () => {
  it("renders a link to the card detail page with the card name", () => {
    render(<Stub initialEntries={["/"]} />);

    const link = screen.getByRole("link", { name: "Charizard ex" });
    expect(link).toHaveAttribute("href", "/cards/SSP/76");
  });

  it("uses children as the inline label", () => {
    render(<Stub initialEntries={["/"]} />);

    const link = screen.getByRole("link", { name: "Brock's Scouting" });
    expect(link).toHaveAttribute("href", "/cards/SV9/146");
  });

  it("navigates to the card detail page on click", async () => {
    const user = userEvent.setup();
    render(<Stub initialEntries={["/"]} />);

    await user.click(screen.getByRole("link", { name: "Charizard ex" }));

    expect(screen.getByText("Card detail page")).toBeInTheDocument();
  });
});