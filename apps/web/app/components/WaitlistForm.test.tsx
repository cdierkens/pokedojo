import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { WaitlistForm } from "./WaitlistForm";

describe("WaitlistForm", () => {
  it("should render the email input and submit button", () => {
    const RemixStub = createRoutesStub([
      {
        path: "/",
        Component: WaitlistForm,
      },
    ]);

    render(<RemixStub />);

    expect(screen.getByLabelText(/join the waitlist/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/trainer@pokedojo.com/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /notify me/i })).toBeInTheDocument();
  });
});
