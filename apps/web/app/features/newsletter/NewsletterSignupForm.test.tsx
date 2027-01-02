import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Deferred, Effect } from "effect";
import { StrictMode } from "react";
import { createRoutesStub, Link, useParams } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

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
  afterEach(() => {
    delete window.umami;
  });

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

  it("does not show a pending state while navigating to another page", async () => {
    const deferred = await Effect.runPromise(Deferred.make<void>());
    let loaderStarted = false;
    const Stub = createRoutesStub([
      {
        action: () => ({ email: "trainer@example.com", status: "success" }),
        Component: () => (
          <>
            <Link to="/other">Other page</Link>
            <NewsletterSignupForm />
          </>
        ),
        path: "/",
      },
      {
        Component: () => <p>Other page content</p>,
        loader: () => {
          loaderStarted = true;
          return Effect.runPromise(Deferred.await(deferred));
        },
        path: "/other",
      },
    ]);
    render(<Stub initialEntries={["/"]} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: /other page/i }));

    await waitFor(() => {
      expect(loaderStarted).toBe(true);
    });

    expect(screen.getByLabelText(/email address/i)).toBeEnabled();
    expect(screen.getByRole("button", { name: /subscribe/i })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /subscribing/i })).not.toBeInTheDocument();

    await Effect.runPromise(Deferred.succeed(deferred, undefined));
    expect(await screen.findByText("Other page content")).toBeInTheDocument();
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

  it("tracks newsletter-signup once after a successful subscription", async () => {
    const track = vi.fn();
    window.umami = { track };

    renderForm(() => ({
      email: "trainer@example.com",
      status: "success",
    }));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email address/i), "trainer@example.com");
    await user.click(screen.getByRole("button", { name: /subscribe/i }));

    expect(await screen.findByText(/you're subscribed/i)).toBeInTheDocument();
    expect(track).toHaveBeenCalledTimes(1);
    expect(track.mock.calls).toEqual([["newsletter-signup", undefined]]);
  });

  it("tracks newsletter-signup once when mounting success under StrictMode", () => {
    const track = vi.fn();
    window.umami = { track };
    const Stub = createRoutesStub([
      {
        Component: NewsletterSignupForm,
        id: "signup",
        path: "/",
      },
    ]);

    render(
      <StrictMode>
        <Stub
          hydrationData={{
            actionData: {
              signup: { email: "trainer@example.com", status: "success" },
            },
          }}
          initialEntries={["/"]}
        />
      </StrictMode>,
    );

    expect(screen.getByText(/you're subscribed/i)).toBeInTheDocument();
    expect(track).toHaveBeenCalledTimes(1);
    expect(track.mock.calls).toEqual([["newsletter-signup", undefined]]);
  });

  it("tracks each successful subscription after navigating between issues", async () => {
    const track = vi.fn();
    window.umami = { track };

    function IssueSignup() {
      const { editionId } = useParams();
      const next = editionId === "one" ? "two" : "one";
      return (
        <>
          <Link to={`/newsletter/${next}`}>Next issue</Link>
          <NewsletterSignupForm />
        </>
      );
    }

    const Stub = createRoutesStub([
      {
        action: () => ({ email: "trainer@example.com", status: "success" }),
        Component: IssueSignup,
        path: "/newsletter/:editionId",
      },
    ]);
    render(<Stub initialEntries={["/newsletter/one"]} />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/email address/i), "trainer@example.com");
    await user.click(screen.getByRole("button", { name: /subscribe/i }));
    expect(await screen.findByText(/you're subscribed/i)).toBeInTheDocument();
    expect(track).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("link", { name: /next issue/i }));
    await user.type(await screen.findByLabelText(/email address/i), "trainer@example.com");
    await user.click(screen.getByRole("button", { name: /subscribe/i }));
    expect(await screen.findByText(/you're subscribed/i)).toBeInTheDocument();
    expect(track).toHaveBeenCalledTimes(2);
    expect(track.mock.calls).toEqual([
      ["newsletter-signup", undefined],
      ["newsletter-signup", undefined],
    ]);
  });

  it("does not track newsletter-signup when the subscription fails", async () => {
    const track = vi.fn();
    window.umami = { track };

    renderForm(() => ({
      error: "We couldn't subscribe you right now. Please try again in a moment.",
      status: "error",
    }));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email address/i), "trainer@example.com");
    await user.click(screen.getByRole("button", { name: /subscribe/i }));

    expect(await screen.findByText(/couldn't subscribe you/i)).toBeInTheDocument();
    expect(track).not.toHaveBeenCalled();
  });

  it("shows an inline validation error without a success confirmation or tracking", async () => {
    const track = vi.fn();
    window.umami = { track };

    renderForm(() => ({
      error: "Enter a valid email address.",
      status: "invalid",
    }));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email address/i), "not-an-email");
    await user.click(screen.getByRole("button", { name: /subscribe/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a valid email address.");
    expect(screen.queryByText(/you're subscribed/i)).not.toBeInTheDocument();
    expect(track).not.toHaveBeenCalled();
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
