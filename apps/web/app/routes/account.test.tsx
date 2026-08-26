import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Account from "./account";

const useAuthMock = vi.fn();

vi.mock("~/features/auth/useAuth", () => ({
  useAuth: () => useAuthMock(),
}));

function state(status: "anonymous" | "loading" | "signed-in", overrides?: Record<string, unknown>) {
  const base = Object.assign(Object.create(null), {
    emailLinkSent: false,
    error: null,
    linkGoogle: () => undefined,
    pending: false,
    sendEmailLink: () => undefined,
    signOutUser: () => undefined,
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

  it("shows the guest sign-in options when anonymous", () => {
    useAuthMock.mockReturnValue(state("anonymous"));
    const Stub = createRoutesStub([{ Component: Account, path: "/account" }]);
    render(<Stub initialEntries={["/account"]} />);
    expect(screen.getByRole("button", { name: /sign in with google/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email me a sign-in link/i)).toBeInTheDocument();
  });

  it("shows the email and sign-out when signed in", () => {
    useAuthMock.mockReturnValue(state("signed-in"));
    const Stub = createRoutesStub([{ Component: Account, path: "/account" }]);
    render(<Stub initialEntries={["/account"]} />);
    expect(screen.getByText(/trainer@example.com/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign out/i })).toBeInTheDocument();
  });

  it("surfaces a sign-in error", () => {
    useAuthMock.mockReturnValue(
      state("anonymous", {
        error: Object.assign(Object.create(null), { message: "Google sign-in failed" }),
      }),
    );
    const Stub = createRoutesStub([{ Component: Account, path: "/account" }]);
    render(<Stub initialEntries={["/account"]} />);
    expect(screen.getByText(/google sign-in failed/i)).toBeInTheDocument();
  });
});
