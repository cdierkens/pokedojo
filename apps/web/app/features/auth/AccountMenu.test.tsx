import { fireEvent, render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AccountMenu } from "./AccountMenu";

const useAuthMock = vi.fn();

vi.mock("./useAuth", () => ({
  useAuth: () => useAuthMock(),
}));

function state(status: "anonymous" | "loading" | "signed-in") {
  const base = Object.assign(Object.create(null), {
    emailLinkSent: false,
    error: null,
    linkGoogle: () => undefined,
    pending: false,
    sendEmailLink: () => undefined,
    signOutUser: () => undefined,
    user: null,
  });
  if (status === "signed-in") {
    base.user = Object.assign(Object.create(null), { email: "trainer@example.com" });
  }
  base.status = status;
  return base;
}

describe("AccountMenu", () => {
  beforeEach(() => {
    useAuthMock.mockReset();
  });

  it("renders a compact placeholder while auth is loading", () => {
    useAuthMock.mockReturnValue(state("loading"));
    const Stub = createRoutesStub([{ Component: AccountMenu, path: "/" }]);
    render(<Stub />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("links to /account to sign in when anonymous", () => {
    useAuthMock.mockReturnValue(state("anonymous"));
    const Stub = createRoutesStub([{ Component: AccountMenu, path: "/" }]);
    render(<Stub />);
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute("href", "/account");
  });

  it("shows the email linking to /account when signed in", () => {
    useAuthMock.mockReturnValue(state("signed-in"));
    const Stub = createRoutesStub([{ Component: AccountMenu, path: "/" }]);
    render(<Stub />);
    expect(screen.getByRole("link", { name: /trainer@example.com/i })).toHaveAttribute(
      "href",
      "/account",
    );
  });

  it("invokes onClick when the link is clicked", () => {
    const onClick = vi.fn();
    useAuthMock.mockReturnValue(state("anonymous"));
    const Stub = createRoutesStub([
      { Component: () => <AccountMenu onClick={onClick} />, path: "/" },
    ]);
    render(<Stub />);
    fireEvent.click(screen.getByRole("link", { name: /sign in/i }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
