import { fireEvent, render, screen } from "@testing-library/react";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FeedbackLink, loader, PrivacyLink } from "./root";

vi.mock("~/features/auth/AccountMenu", () => ({
  AccountMenu: () => null,
}));

describe("FeedbackLink", () => {
  it("renders a tracked external feedback link and calls onClick", () => {
    const onClick = vi.fn();
    render(<FeedbackLink onClick={onClick} />);

    const link = screen.getByRole("link", { name: "Feedback" });
    expect(link).toHaveAttribute("href", "https://feedback.pokedojo.pro");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAttribute("data-umami-event", "feedback-click");

    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("PrivacyLink", () => {
  it("renders a footer privacy link", () => {
    const Stub = createRoutesStub([{ Component: PrivacyLink, path: "/" }]);
    render(<Stub initialEntries={["/"]} />);

    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
  });
});

describe("root loader dev context", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const loadRoot = (url: string) => {
    const request = new Request(url);
    return loader({
      context: new RouterContextProvider(),
      params: {},
      pattern: "/",
      request,
      url: new URL(url),
    });
  };

  it("does not mark dev hosts as dev in production", async () => {
    vi.stubEnv("POKEDOJO_ENV", "prod");
    vi.stubEnv("NODE_ENV", "production");
    expect((await loadRoot("https://dev.pokedojo.pro/")).isDev).toBe(false);
    expect((await loadRoot("http://localhost/")).isDev).toBe(false);
  });

  it("marks dev context when POKEDOJO_ENV is dev", async () => {
    vi.stubEnv("POKEDOJO_ENV", "dev");
    vi.stubEnv("NODE_ENV", "production");
    expect((await loadRoot("https://pokedojo.pro/")).isDev).toBe(true);
  });
});
