import { fireEvent, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Account from "~/routes/account";

const useAuthMock = vi.fn();

vi.mock("~/features/auth/useAuth", () => ({
  useAuth: () => useAuthMock(),
}));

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

  it("shows a spinner while loading", () => {
    useAuthMock.mockReturnValue(state("loading"));
    const Stub = createRoutesStub([{ Component: Account, path: "/account" }]);
    render(<Stub initialEntries={["/account"]} />);
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("invokes linkGoogle when the Google button is clicked", () => {
    const authState = state("anonymous");
    useAuthMock.mockReturnValue(authState);
    const Stub = createRoutesStub([{ Component: Account, path: "/account" }]);
    render(<Stub initialEntries={["/account"]} />);
    fireEvent.click(screen.getByRole("button", { name: /sign in with google/i }));
    expect(authState.linkGoogle).toHaveBeenCalledTimes(1);
  });

  it("invokes sendEmailLink with the trimmed email on submit", () => {
    const authState = state("anonymous");
    useAuthMock.mockReturnValue(authState);
    const Stub = createRoutesStub([{ Component: Account, path: "/account" }]);
    render(<Stub initialEntries={["/account"]} />);
    const input = screen.getByLabelText<HTMLInputElement>(/email me a sign-in link/i);
    fireEvent.change(input, { target: { value: "  me@example.com  " } });
    const form = input.form;
    if (form === null) {
      expect(form).not.toBeNull();
      return;
    }
    fireEvent.submit(form);
    expect(authState.sendEmailLink).toHaveBeenCalledWith("me@example.com");
  });

  it("invokes signOutUser when sign out is clicked", () => {
    const authState = state("signed-in");
    useAuthMock.mockReturnValue(authState);
    const Stub = createRoutesStub([{ Component: Account, path: "/account" }]);
    render(<Stub initialEntries={["/account"]} />);
    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));
    expect(authState.signOutUser).toHaveBeenCalledTimes(1);
  });
});
