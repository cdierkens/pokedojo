import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Deferred, Effect } from "effect";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import type { NewsletterSignupResult } from "./newsletter-signup";

import { NewsletterSignupForm } from "./NewsletterSignupForm";

function renderForm(
  action: () => NewsletterSignupResult | Promise<NewsletterSignupResult>,
) {
  const Stub = createRoutesStub([
    {
      action,
      Component: NewsletterSignupForm,
      path: "/",
    },
  ]);
  return render(<Stub initialEntries={["/"]} />);
}

describe("NewsletterSignupForm", () => {
  it("renders a labelled email input and submit button", () => {
    renderForm(() => ({
      email: "trainer@example.com",
      status: "success",
    }));

    const input = screen.getByLabelText(/email address/i);
    expect(input).toHaveAttribute("autocomplete", "email");
    expect(input).toHaveAttribute("name", "email");
    expect(input).toHaveAttribute("type", "email");
    expect(screen.getByRole("button", { name: /subscribe/i })).toBeInTheDocument();
  });

  it("shows a pending state while submitting and a success confirmation after subscribing", async () => {
    const deferred = await Effect.runPromise(Deferred.make<NewsletterSignupResult>());

    renderForm(() => Effect.runPromise(Deferred.await(deferred)));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email address/i), "trainer@example.com");
    await user.click(screen.getByRole("button", { name: /subscribe/i }));

    const pendingButton = await screen.findByRole("button", { name: /subscribing/i });
    expect(pendingButton).toBeDisabled();
    expect(screen.getByLabelText(/email address/i)).toBeDisabled();

    await Effect.runPromise(
      Deferred.succeed(deferred, { email: "trainer@example.com", status: "success" }),
    );

    expect(await screen.findByText(/you're subscribed/i)).toBeInTheDocument();
    expect(screen.getByText(/look out for the next dojo dispatch issue/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /subscribe/i })).not.toBeInTheDocument();
  });

  it("shows an inline validation error without a success confirmation", async () => {
    renderForm(() => ({
      error: "Enter a valid email address.",
      status: "invalid",
    }));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email address/i), "not-an-email");
    await user.click(screen.getByRole("button", { name: /subscribe/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a valid email address.");
    expect(screen.queryByText(/you're subscribed/i)).not.toBeInTheDocument();
  });

  it("shows an inline error callout when storage fails without a success confirmation", async () => {
    renderForm(() => ({
      error: "We couldn't subscribe you right now. Please try again in a moment.",
      status: "error",
    }));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email address/i), "trainer@example.com");
    await user.click(screen.getByRole("button", { name: /subscribe/i }));

    expect(await screen.findByText(/couldn't subscribe you/i)).toBeInTheDocument();
    expect(
      screen.getByText("We couldn't subscribe you right now. Please try again in a moment."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/you're subscribed/i)).not.toBeInTheDocument();
  });
});
