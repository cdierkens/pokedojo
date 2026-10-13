import { fireEvent, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Account from "~/routes/account";

const useAuthMock = vi.fn();

vi.mock("~/features/auth/useAuth", () => ({
  useAuth: () => useAuthMock(),
}));

function renderAccount(trackerSyncEnabled = false) {
  const Stub = createRoutesStub([{ Component: Account, loader: () => ({ trackerSyncEnabled }), path: "/account" }]);
  render(<Stub initialEntries={["/account"]} />);
}

function state(status: "anonymous" | "loading" | "signed-in", overrides?: Record<string, unknown>) {
  const base = Object.assign(Object.create(null), {
    emailLinkSent: false,
    error: null,
    linkGoogle: vi.fn(),
    pending: false,
    sendEmailLink: vi.fn(),
    signOutUser: vi.fn(),
    user: null,
    ...overrides,
  });
  if (status === "signed-in" && base.user === null) {
    base.user = Object.assign(Object.create(null), { email: "trainer@example.com" });
  }
  base.status = status;
  return base;
}

describe("Account page", () => {
  beforeEach(() => {
    useAuthMock.mockReset();
  });

  it("shows the guest sign-in options when anonymous", async () => {
    useAuthMock.mockReturnValue(state("anonymous"));
    renderAccount();
    expect(await screen.findByRole("button", { name: /sign in with google/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
  });

  it("shows the email and sign-out when signed in", async () => {
    useAuthMock.mockReturnValue(state("signed-in"));
    renderAccount();
    expect(await screen.findByText(/trainer@example.com/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign out/i })).toBeInTheDocument();
  });

  it("surfaces a sign-in error", async () => {
    useAuthMock.mockReturnValue(
      state("anonymous", {
        error: Object.assign(Object.create(null), { message: "Google sign-in failed" }),
      }),
    );
    renderAccount();
    expect(await screen.findByText(/google sign-in failed/i)).toBeInTheDocument();
  });

  it("shows a spinner while loading", async () => {
    useAuthMock.mockReturnValue(state("loading"));
    renderAccount();
    expect(await screen.findByRole("status")).toBeInTheDocument();
  });

  it("invokes linkGoogle when the Google button is clicked", async () => {
    const authState = state("anonymous");
    useAuthMock.mockReturnValue(authState);
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: /sign in with google/i }));
    expect(authState.linkGoogle).toHaveBeenCalledTimes(1);
  });

  it("invokes sendEmailLink with the trimmed email on submit", async () => {
    const authState = state("anonymous");
    useAuthMock.mockReturnValue(authState);
    renderAccount();
    const input = await screen.findByLabelText<HTMLInputElement>(/email address/i);
    fireEvent.change(input, { target: { value: "  me@example.com  " } });
    const form = input.form;
    if (form === null) {
      expect(form).not.toBeNull();
      return;
    }
    fireEvent.submit(form);
    expect(authState.sendEmailLink).toHaveBeenCalledWith("me@example.com");
  });

  it("invokes signOutUser when sign out is clicked", async () => {
    const authState = state("signed-in");
    useAuthMock.mockReturnValue(authState);
    renderAccount();
    fireEvent.click(await screen.findByRole("button", { name: /sign out/i }));
    expect(authState.signOutUser).toHaveBeenCalledTimes(1);
  });

  it("links to Connect PTCGL Tracker when signed in and the flag is on", async () => {
    useAuthMock.mockReturnValue(state("signed-in"));
    renderAccount(true);
    expect(await screen.findByRole("link", { name: /connect ptcgl tracker/i })).toHaveAttribute("href", "/account/tracker");
  });

  it("hides the tracker link while the flag is off", async () => {
    useAuthMock.mockReturnValue(state("signed-in"));
    renderAccount(false);
    expect(await screen.findByRole("button", { name: /sign out/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /connect ptcgl tracker/i })).toBeNull();
  });
});
