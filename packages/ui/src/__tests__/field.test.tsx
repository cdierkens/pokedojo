import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Field } from "../components/Field";
import { Input } from "../components/Input";
import { Label } from "../components/Label";

describe("Label", () => {
  it("associates with a control via htmlFor", () => {
    render(<Label htmlFor="email">Email</Label>);

    expect(screen.getByText("Email")).toHaveAttribute("for", "email");
  });
});

describe("Field", () => {
  it("renders label, control, and description", () => {
    render(
      <Field description="We will never share it." htmlFor="email" label="Email">
        <Input id="email" />
      </Field>
    );

    expect(screen.getByText("Email")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toBeInTheDocument();
    expect(screen.getByText("We will never share it.")).toBeInTheDocument();
  });

  it("renders the error slot and hides description when error is set", () => {
    render(
      <Field description="hint" error="Email is required" htmlFor="email" label="Email">
        <Input id="email" />
      </Field>
    );

    expect(screen.getByText("Email is required")).toBeInTheDocument();
    expect(screen.queryByText("hint")).not.toBeInTheDocument();
  });
});
