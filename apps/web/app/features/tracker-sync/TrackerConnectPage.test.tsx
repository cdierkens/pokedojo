import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ConnectActionData, MintSucceeded, TrackerConnectLoaderData } from "./connect-actions";

import { SAVE_WARNING, TrackerConnectPage } from "./TrackerConnectPage";

const NOW = Date.UTC(2026, 9, 12, 14, 30);
const TOKEN = `pdj_${"t".repeat(43)}`;
const DEVICE = { createdAt: NOW, id: "a".repeat(64), label: "Gaming PC", lastUsedAt: null };

const MINTED: MintSucceeded = {
  config: {
    auth: { token: TOKEN, type: "bearer" },
    name: "PokeDojo",
    ptcglTrackerDestination: 1,
    url: "https://pokedojo.pro/api/battle-logs",
  },
  httpsWarning: false,
  intent: "mint",
  label: "Gaming PC",
  ok: true,
  tokenId: "b".repeat(64),
};

const renderPage = (data: Partial<TrackerConnectLoaderData> = {}, respond: ConnectActionData = MINTED) => {
  const submissions: Record<string, string>[] = [];
  const props: TrackerConnectLoaderData = { devices: [], maxDevices: 10, signedIn: true, ...data };
  function Page() {
    return <TrackerConnectPage {...props} />;
  }
  const Stub = createRoutesStub([
    {
      action: async ({ request }) => {
        const form = await request.formData();
        const submission: Record<string, string> = {};
        for (const [key, value] of form.entries()) submission[key] = String(value);
        submissions.push(submission);
        return respond;
      },
      Component: Page,
      path: "/account/tracker",
    },
  ]);
  render(<Stub initialEntries={["/account/tracker"]} />);
  return { submissions };
};

const mint = async (label = "Gaming PC") => {
  fireEvent.change(await screen.findByLabelText(/device label/i), { target: { value: label } });
  fireEvent.click(screen.getByRole("button", { name: "Add device" }));
};

describe("TrackerConnectPage", () => {
  beforeEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it("asks signed-out visitors to sign in", async () => {
    renderPage({ signedIn: false });
    expect(await screen.findByText("Sign in to connect PTCGL Tracker")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /sign in on your account page/i })).toHaveAttribute("href", "/account");
    expect(screen.queryByLabelText(/device label/i)).toBeNull();
  });

  it("shows an empty state with no devices", async () => {
    renderPage();
    expect(await screen.findByText("No devices connected")).toBeInTheDocument();
  });

  it("lists devices with day and hour precision", async () => {
    renderPage({ devices: [DEVICE, { ...DEVICE, id: "c".repeat(64), label: "Laptop", lastUsedAt: NOW }] });
    expect(await screen.findByText("Added 2026-10-12 · Last used never")).toBeInTheDocument();
    expect(screen.getByText("Added 2026-10-12 · Last used 2026-10-12 14:00 UTC")).toBeInTheDocument();
  });

  it("disables Add device at the cap and explains why", async () => {
    renderPage({
      devices: Array.from({ length: 10 }, (_, i) => ({ ...DEVICE, id: String(i).padStart(64, "0"), label: `Device ${i}` })),
    });
    expect(await screen.findByRole("button", { name: "Add device" })).toBeDisabled();
    expect(screen.getByText(/maximum of 10 devices/i)).toBeInTheDocument();
  });

  it("mints, warns once, and reveals the config only on Show", async () => {
    const { submissions } = renderPage();
    await mint();
    expect(await screen.findByText(SAVE_WARNING)).toBeInTheDocument();
    expect(submissions).toEqual([{ intent: "mint", label: "Gaming PC" }]);
    expect(screen.queryByTestId("tracker-config")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByTestId("tracker-config")).toHaveTextContent(TOKEN);
    expect(screen.getByRole("button", { name: "Hide" })).toHaveAttribute("aria-expanded", "true");
  });

  it("requires a device label and clears it after a successful mint", async () => {
    const { submissions } = renderPage();
    const input = await screen.findByLabelText(/device label/i);
    expect(input).toBeRequired();
    await mint("Gaming PC");
    expect(await screen.findByText(SAVE_WARNING)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/device label/i)).toHaveValue(""));
    expect(submissions).toEqual([{ intent: "mint", label: "Gaming PC" }]);
  });

  it("copies the config JSON", async () => {
    renderPage();
    await mint();
    const copy = await screen.findByRole("button", { name: "Copy config" });
    expect(copy).toHaveClass("bg-brand");
    fireEvent.click(copy);
    expect(vi.mocked(navigator.clipboard.writeText)).toHaveBeenCalledWith(JSON.stringify(MINTED.config, null, 2));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("reports a failed copy", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    renderPage();
    await mint();
    fireEvent.click(await screen.findByRole("button", { name: "Copy config" }));
    expect(await screen.findByRole("button", { name: "Copy failed" })).toBeInTheDocument();
  });

  it("notes that PTCGL Tracker won't accept a non-https destination", async () => {
    renderPage({}, { ...MINTED, httpsWarning: true });
    await mint();
    expect(await screen.findByText(/PTCGL Tracker only accepts https destination URLs/i)).toBeInTheDocument();
    expect(screen.getByText(/local testing only/i)).toBeInTheDocument();
  });

  it("shows the limit error from the action", async () => {
    renderPage({}, { message: "You can connect up to 10 devices. Revoke one to add another.", ok: false, reason: "limit" });
    await mint();
    expect(await screen.findByText("You can connect up to 10 devices. Revoke one to add another.")).toBeInTheDocument();
  });

  it("revokes a device after confirmation", async () => {
    const { submissions } = renderPage({ devices: [DEVICE] }, { id: DEVICE.id, intent: "revoke", ok: true });
    fireEvent.click(await screen.findByRole("button", { name: "Revoke Gaming PC" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(submissions).toEqual([{ id: DEVICE.id, intent: "revoke" }]));
  });
});
