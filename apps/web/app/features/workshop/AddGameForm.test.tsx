import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import { AddGameForm } from "./AddGameForm";

const renderWithAction = (value: unknown) => {
  const Stub = createRoutesStub([
    { action: () => ({ ok: true, value }), Component: AddGameForm, path: "/toolbelt/workshop/:deckId" },
  ]);
  return render(<Stub initialEntries={["/toolbelt/workshop/deck-a"]} />);
};

describe("AddGameForm", () => {
  it("links a duplicate paste to the existing game and keeps the pasted text", async () => {
    const user = userEvent.setup();
    renderWithAction({ _tag: "duplicate", deckId: "deck-b", gameId: "game-1" });

    await user.type(screen.getByLabelText("Paste game log"), "Setup");
    await user.click(screen.getByRole("button", { name: "Parse & save" }));

    expect(await screen.findByText("This game is already in your Workshop")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the existing game" })).toHaveAttribute(
      "href",
      "/toolbelt/workshop/deck-b/game-1",
    );
    expect(screen.getByLabelText("Paste game log")).toHaveValue("Setup");
  });

  it("shows no duplicate notice for an unparseable log", async () => {
    const user = userEvent.setup();
    renderWithAction({ _tag: "unparseable" });

    await user.type(screen.getByLabelText("Paste game log"), "nonsense");
    await user.click(screen.getByRole("button", { name: "Parse & save" }));

    expect(await screen.findByText("Could not save game")).toBeInTheDocument();
    expect(screen.queryByText("This game is already in your Workshop")).not.toBeInTheDocument();
  });
});
