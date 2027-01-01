import type { ActionFunctionArgs } from "react-router";

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Deferred, Effect } from "effect";
import { createRoutesStub } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { SAMPLE_DECK } from "~/features/toolbelt/sample-deck";
import DeckCheck from "~/routes/toolbelt.deck-check";

type DeckCheckActionData = DeckCheckError | DeckCheckSuccess;

interface DeckCheckError {
  error: string;
}

interface DeckCheckSuccess {
  cards: never[];
  parsed: { computedTotal: number; declaredTotal: number; errors: never[]; sections: never[] };
  summary: { deckSizeValid: boolean; rotated: number; standardLegal: number; total: number; unknown: number };
}

const DEFAULT_ACTION = (): DeckCheckSuccess => ({
  cards: [],
  parsed: { computedTotal: 0, declaredTotal: 0, errors: [], sections: [] },
  summary: { deckSizeValid: false, rotated: 0, standardLegal: 0, total: 0, unknown: 0 },
});

function renderRoute(
  action: (args: ActionFunctionArgs) => DeckCheckActionData | Promise<DeckCheckActionData> = DEFAULT_ACTION,
) {
  const Stub = createRoutesStub([
    {
      action,
      Component: DeckCheck,
      path: "/toolbelt/deck-check",
    },
  ]);
  return render(<Stub initialEntries={["/toolbelt/deck-check"]} />);
}

describe("Deck Check render", () => {
  it("renders the labeled sample preview, metadata, and hidden sample deck without calling the action", async () => {
    const action = vi.fn(DEFAULT_ACTION);
    renderRoute(action);

    expect(await screen.findByRole("heading", { level: 1, name: /Deck Legality Check/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Example result" })).toBeInTheDocument();
    expect(screen.getByText("Example")).toBeInTheDocument();
    expect(screen.getByText("Sample data, not a live result.")).toBeInTheDocument();
    expect(screen.getByText("60 cards")).toBeInTheDocument();
    expect(screen.getByText("60 legal")).toBeInTheDocument();
    expect(screen.getByText(/This deck is Standard-legal!/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check this sample deck" })).toBeInTheDocument();

    const dreepyRow = screen.getByText("Dreepy").parentElement;
    const bossRow = screen.getByText("Boss's Orders").parentElement;
    const energyRow = screen.getByText("Basic Psychic Energy").parentElement;
    if (dreepyRow === null || bossRow === null || energyRow === null) {
      expect.fail("missing example card row");
    }
    expect(within(dreepyRow).getByText("TWM 128")).toBeInTheDocument();
    expect(within(dreepyRow).getByText("H")).toBeInTheDocument();
    expect(within(dreepyRow).queryByText("I")).not.toBeInTheDocument();
    expect(within(bossRow).getByText("MEG 114")).toBeInTheDocument();
    expect(within(bossRow).getByText("I")).toBeInTheDocument();
    expect(within(bossRow).queryByText("H")).not.toBeInTheDocument();
    expect(within(energyRow).getByText("SVE 5")).toBeInTheDocument();
    expect(within(energyRow).queryByText("H")).not.toBeInTheDocument();
    expect(within(energyRow).queryByText("I")).not.toBeInTheDocument();

    const hidden = document.querySelector<HTMLInputElement>('input[type="hidden"][name="decklist"]');
    if (hidden === null) expect.fail("missing hidden decklist input");
    expect(hidden).toHaveAttribute("type", "hidden");
    expect(hidden).toHaveValue(SAMPLE_DECK.body);
    expect(action).not.toHaveBeenCalled();
  });

  it("submits the sample deck, shows pending state, and replaces the preview with the live result", async () => {
    const deferred = await Effect.runPromise(Deferred.make<DeckCheckSuccess>());
    let submitted: FormDataEntryValue | null = null;
    const action = async ({ request }: { request: Request }) => {
      const formData = await request.formData();
      submitted = formData.get("decklist");
      return Effect.runPromise(Deferred.await(deferred));
    };

    renderRoute(action);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Check this sample deck" }));

    await waitFor(() => expect(submitted).toBe(SAMPLE_DECK.body));
    expect(screen.getByRole("button", { name: "Check this sample deck" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();

    await Effect.runPromise(
      Deferred.succeed(deferred, {
        cards: [],
        parsed: { computedTotal: 1, declaredTotal: 1, errors: [], sections: [] },
        summary: { deckSizeValid: false, rotated: 0, standardLegal: 1, total: 1, unknown: 0 },
      }),
    );

    expect(await screen.findByText("1 cards")).toBeInTheDocument();
    expect(screen.getByText(/Deck has 1 cards/)).toBeInTheDocument();
    expect(screen.queryByText("Sample data, not a live result.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check this sample deck" })).not.toBeInTheDocument();
  });

  it("replaces the preview with the error callout when the sample check fails", async () => {
    renderRoute(async () => ({
      error: "Line 1: Unrecognized line \"4 Exeggcute SVI 1\".",
    }));

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Check this sample deck" }));

    expect(await screen.findByText("Unable to check deck")).toBeInTheDocument();
    expect(screen.getByText(/Line 1:/)).toBeInTheDocument();
    expect(screen.queryByText("Sample data, not a live result.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check this sample deck" })).not.toBeInTheDocument();
  });
});
