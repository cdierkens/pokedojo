import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Deferred, Effect } from "effect";
import { createRoutesStub, data as respondWith, useLoaderData } from "react-router";
import { describe, expect, it } from "vitest";

import type { InboxData, InboxDecklistResult, InboxRow } from "./inbox-loader";

import { type InboxActionData, inboxActionStatus } from "./inbox-actions";
import { InboxPage } from "./InboxPage";

const KEY_A = "a".repeat(64);
const KEY_B = "b".repeat(64);
const KEY_U = "c".repeat(64);
const SAVED = Date.UTC(2026, 9, 12, 14, 30);

const DECKLIST = "Pokémon: 4\n\nTrainer: 4\n\nEnergy: 4\n\nTotal Cards: 12\n";

const DECK_HINT = {
  archetype: "Sharpedo Toxtricity",
  format: "TEF-30C",
  hasDecklist: true,
  opponentArchetype: "Gardevoir ex",
};

const ROW_A: InboxRow = {
  archetype: "Dragapult ex",
  deckHint: DECK_HINT,
  deviceLabel: "Gaming PC",
  logKey: KEY_A,
  opponentName: "Izunzun",
  readable: true,
  result: "win",
  savedAt: SAVED,
};
const ROW_B: InboxRow = {
  ...ROW_A,
  archetype: null,
  deckHint: null,
  deviceLabel: null,
  logKey: KEY_B,
  opponentName: "Mewtwo99",
  result: "loss",
};
const ROW_U: InboxRow = {
  ...ROW_A,
  archetype: null,
  deckHint: null,
  logKey: KEY_U,
  opponentName: null,
  readable: false,
  result: null,
};
const DECKS = [
  { id: "deck-1", name: "Dragapult" },
  { id: "deck-2", name: "Gardevoir" },
];

type Entries = Record<string, string[]>;

interface Server {
  readonly decklist?: () => InboxDecklistResult;
  readonly respond?: (entries: Entries) => InboxActionData | Promise<InboxActionData>;
}

const entriesOf = (form: FormData): Entries => {
  const out: Entries = {};
  for (const [key, value] of form.entries()) out[key] = [...(out[key] ?? []), String(value)];
  return out;
};

/** Default action: assigns or dismisses every posted key, like the real store does. */
const succeed = (entries: Entries): InboxActionData =>
  entries.intent?.[0] === "dismiss"
    ? { dismissed: entries.logKey?.length ?? 0, intent: "dismiss", ok: true }
    : {
        deckId: entries.deckId?.[0] ?? "deck-new",
        intent: "assign",
        ok: true,
        outcomes: (entries.logKey ?? []).map((logKey) => ({ _tag: "assigned", gameId: `game-${logKey}`, logKey })),
      };

const settledKeys = (result: InboxActionData): readonly string[] => {
  if (!result.ok) return [];
  return result.intent === "assign" ? result.outcomes.filter((o) => o._tag === "assigned").map((o) => o.logKey) : [];
};

const renderPage = (data: Partial<InboxData> = {}, server: Server = {}) => {
  let rows = data.rows ?? [ROW_A, ROW_B, ROW_U];
  let decks = data.decks ?? DECKS;
  const submissions: Entries[] = [];
  const loader = (): InboxData => ({ decks, rows });
  function Page() {
    const props = useLoaderData<typeof loader>();
    return <InboxPage {...props} sessionStatus="ready" />;
  }
  const Stub = createRoutesStub([
    {
      action: async ({ request }) => {
        const entries = entriesOf(await request.formData());
        submissions.push(entries);
        const result = await (server.respond ?? succeed)(entries);
        const gone = entries.intent?.[0] === "dismiss" && result.ok ? (entries.logKey ?? []) : settledKeys(result);
        rows = rows.filter((row) => !gone.includes(row.logKey));
        const created = result.ok ? (result.intent === "assign" ? result.deckId : undefined) : result.createdDeck?.id;
        if (entries.intent?.[0] === "assign-new-deck" && created !== undefined) {
          decks = [...decks, { id: created, name: entries.deckName?.[0] || "New deck" }];
        }
        // Like the route: an error status skips revalidation.
        return respondWith(result, { status: inboxActionStatus(result) });
      },
      Component: Page,
      HydrateFallback: () => null,
      loader,
      path: "/toolbelt/workshop/inbox",
    },
    {
      loader: () => respondWith(server.decklist?.() ?? { decklist: DECKLIST }),
      path: "/toolbelt/workshop/inbox-decklist",
    },
  ]);
  render(<Stub initialEntries={["/toolbelt/workshop/inbox"]} />);
  return { submissions, user: userEvent.setup() };
};

const deferred = <A,>() => {
  const gate = Effect.runSync(Deferred.make<A>());
  return {
    promise: () => Effect.runPromise(Deferred.await(gate)),
    resolve: (value: A) => Effect.runSync(Deferred.succeed(gate, value)),
  };
};

const select = async (user: ReturnType<typeof userEvent.setup>, opponent: RegExp) =>
  user.click(await screen.findByRole("checkbox", { name: opponent }));

describe("InboxPage", () => {
  it("shows the empty state with a link to connect PTCGL Tracker", async () => {
    renderPage({ rows: [] });
    expect(await screen.findByText("Nothing waiting")).toBeInTheDocument();
    expect(screen.getByText(/connect ptcgl tracker to sync games automatically/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /connect ptcgl tracker/i })).toHaveAttribute("href", "/account/tracker");
  });

  it("lists rows with date, opponent, archetype, result and device", async () => {
    renderPage();
    const row = (await screen.findByText("Izunzun")).closest("li");
    expect(row).not.toBeNull();
    const scope = within(row ?? document.body);
    expect(scope.getByText("2026-10-12 14:30 UTC")).toBeInTheDocument();
    expect(scope.getByText("Dragapult ex")).toBeInTheDocument();
    expect(scope.getByText("Win")).toBeInTheDocument();
    expect(scope.getByText("Gaming PC")).toBeInTheDocument();
    expect(screen.getByText("Loss")).toBeInTheDocument();
    expect(screen.getByText("Can't read this log yet")).toBeInTheDocument();
  });

  it("shows the tracker deck hint and reveals its decklist on demand", async () => {
    const { user } = renderPage();
    const row = (await screen.findByText("Izunzun")).closest("li");
    expect(row).not.toBeNull();
    const scope = within(row ?? document.body);
    expect(scope.getByText("TEF-30C")).toBeInTheDocument();
    expect(scope.getByText("Sharpedo Toxtricity")).toBeInTheDocument();
    expect(scope.getByText("Opponent deck hint: Gardevoir ex")).toBeInTheDocument();
    expect(scope.queryByText(/Total Cards: 12/u)).toBeNull();

    await user.click(scope.getByRole("button", { name: "View decklist" }));
    expect(await scope.findByText(/Total Cards: 12/u)).toBeInTheDocument();
    await user.click(scope.getByRole("button", { name: "Hide decklist" }));
    expect(scope.queryByText(/Total Cards: 12/u)).toBeNull();
  });

  it("shows an inline error when the decklist can't be loaded", async () => {
    const { user } = renderPage({}, { decklist: () => ({ error: "unavailable" }) });
    const row = (await screen.findByText("Izunzun")).closest("li");
    const scope = within(row ?? document.body);
    await user.click(scope.getByRole("button", { name: "View decklist" }));
    expect(await scope.findByText(/couldn't load the decklist/i)).toBeInTheDocument();
  });

  it("assigns the selected rows to the chosen deck and hides them while pending", async () => {
    const gate = deferred<InboxActionData>();
    const { submissions, user } = renderPage({}, { respond: gate.promise });
    await select(user, /vs Izunzun/);
    await user.selectOptions(screen.getByLabelText("Deck"), "deck-2");
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() => expect(screen.queryByText("Izunzun")).toBeNull());
    expect(screen.getByText("Mewtwo99")).toBeInTheDocument();
    expect(submissions).toEqual([{ deckId: ["deck-2"], intent: ["assign"], logKey: [KEY_A] }]);

    gate.resolve({ deckId: "deck-2", intent: "assign", ok: true, outcomes: [{ _tag: "assigned", gameId: "g", logKey: KEY_A }] });
    expect(await screen.findByText("Assigned 1 log")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Gardevoir" })).toHaveAttribute("href", "/toolbelt/workshop/deck-2");
    expect(screen.queryByText("Izunzun")).toBeNull();
  });

  it("shows a pending state, not the empty state, while the last rows are being filed", async () => {
    const gate = deferred<InboxActionData>();
    const { user } = renderPage({ rows: [ROW_A] }, { respond: gate.promise });
    await select(user, /vs Izunzun/);
    await user.click(screen.getByRole("button", { name: "Assign" }));

    expect(await screen.findByText("Filing logs…")).toBeInTheDocument();
    expect(screen.queryByText("Nothing waiting")).toBeNull();
    expect(screen.queryByRole("link", { name: /connect ptcgl tracker/i })).toBeNull();

    gate.resolve({ deckId: "deck-1", intent: "assign", ok: true, outcomes: [{ _tag: "assigned", gameId: "g", logKey: KEY_A }] });
    expect(await screen.findByText("Nothing waiting")).toBeInTheDocument();
    expect(screen.queryByText("Filing logs…")).toBeNull();
  });

  it("brings rows back and explains when the action fails", async () => {
    const { user } = renderPage({}, {
      respond: () => ({ message: "PokeDojo couldn't reach its database.", ok: false, reason: "unavailable" }),
    });
    await select(user, /vs Izunzun/);
    await user.click(screen.getByRole("button", { name: "Assign" }));
    expect(await screen.findByText("PokeDojo couldn't reach its database.")).toBeInTheDocument();
    expect(screen.getByText("Izunzun")).toBeInTheDocument();
  });

  it("creates a new deck from the New deck option", async () => {
    const { submissions, user } = renderPage();
    await select(user, /vs Mewtwo99/);
    await user.selectOptions(screen.getByLabelText("Deck"), "New deck…");
    await user.type(screen.getByLabelText("New deck name"), "Gholdengo");
    await user.click(screen.getByRole("button", { name: "Assign" }));
    await waitFor(() =>
      expect(submissions).toEqual([{ deckName: ["Gholdengo"], intent: ["assign-new-deck"], logKey: [KEY_B] }]),
    );
  });

  it("switches to the created deck after assigning into a new deck", async () => {
    const { submissions, user } = renderPage();
    await select(user, /vs Mewtwo99/);
    await user.selectOptions(screen.getByLabelText("Deck"), "New deck…");
    await user.type(screen.getByLabelText("New deck name"), "Gholdengo");
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() => expect(screen.getByLabelText("Deck")).toHaveValue("deck-new"));
    expect(screen.getByRole("option", { name: "Gholdengo" })).toBeInTheDocument();
    expect(screen.queryByLabelText("New deck name")).toBeNull();
    await select(user, /vs Izunzun/);
    await user.click(screen.getByRole("button", { name: "Assign" }));
    await waitFor(() => expect(submissions[1]).toEqual({ deckId: ["deck-new"], intent: ["assign"], logKey: [KEY_A] }));
  });

  it("retries into the deck a failed new-deck assign already created", async () => {
    let calls = 0;
    const { submissions, user } = renderPage({}, {
      respond: (entries) => {
        calls += 1;
        return calls > 1
          ? succeed(entries)
          : { createdDeck: { id: "deck-new", name: "Gholdengo" }, message: "Database down.", ok: false, reason: "unavailable" };
      },
    });
    await select(user, /vs Mewtwo99/);
    await user.selectOptions(screen.getByLabelText("Deck"), "New deck…");
    await user.type(screen.getByLabelText("New deck name"), "Gholdengo");
    await user.click(screen.getByRole("button", { name: "Assign" }));

    expect(await screen.findByText("Database down.")).toBeInTheDocument();
    expect(screen.getByLabelText("Deck")).toHaveValue("deck-new");
    expect(screen.getByRole("option", { name: "Gholdengo" })).toBeInTheDocument();
    expect(screen.queryByLabelText("New deck name")).toBeNull();
    await select(user, /vs Mewtwo99/);
    await user.click(screen.getByRole("button", { name: "Assign" }));
    await waitFor(() => expect(submissions[1]).toEqual({ deckId: ["deck-new"], intent: ["assign"], logKey: [KEY_B] }));
  });

  it("defaults to a new deck when there are no decks", async () => {
    renderPage({ decks: [] });
    expect(await screen.findByLabelText("New deck name")).toBeInTheDocument();
  });

  it("skips unreadable rows when assigning and says so", async () => {
    const { submissions, user } = renderPage();
    await select(user, /vs Izunzun/);
    await select(user, /unreadable/);
    expect(screen.getByText(/logs that can't be read yet are skipped/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Assign" }));
    await waitFor(() => expect(submissions).toEqual([{ deckId: ["deck-1"], intent: ["assign"], logKey: [KEY_A] }]));
  });

  it("disables Assign when only unreadable rows are selected", async () => {
    const { user } = renderPage();
    await select(user, /unreadable/);
    expect(screen.getByRole("button", { name: "Assign" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete" })).toBeEnabled();
  });

  it("deletes the selected rows after confirmation", async () => {
    const { submissions, user } = renderPage();
    await select(user, /unreadable/);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(submissions).toEqual([{ intent: ["dismiss"], logKey: [KEY_U] }]));
    await waitFor(() => expect(screen.queryByText("Can't read this log yet")).toBeNull());
  });

  it("selects every row with Select all", async () => {
    const { user } = renderPage();
    await user.click(await screen.findByRole("checkbox", { name: "Select all" }));
    for (const checkbox of screen.getAllByRole("checkbox")) expect(checkbox).toBeChecked();
  });

  it("flags a row that could not be assigned", async () => {
    const { user } = renderPage({}, {
      respond: () => ({ deckId: "deck-1", intent: "assign", ok: true, outcomes: [{ _tag: "not-assignable", logKey: KEY_A }] }),
    });
    await select(user, /vs Izunzun/);
    await user.click(screen.getByRole("button", { name: "Assign" }));
    expect(await screen.findByText(/couldn't assign this log/i)).toBeInTheDocument();
  });

  it("keeps a row whose save failed and asks to try again", async () => {
    const { user } = renderPage({}, {
      respond: () => ({ deckId: "deck-1", intent: "assign", ok: true, outcomes: [{ _tag: "failed", logKey: KEY_A }] }),
    });
    await select(user, /vs Izunzun/);
    await user.click(screen.getByRole("button", { name: "Assign" }));
    expect(await screen.findByText(/couldn't save this log\. try again/i)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /vs Izunzun/ })).toBeInTheDocument();
  });

  describe("side picker", () => {
    const ambiguousThen = (pick: (entries: Entries) => InboxActionData) => {
      let calls = 0;
      return (entries: Entries): InboxActionData => {
        calls += 1;
        if (calls > 1) return pick(entries);
        return {
          deckId: "deck-2",
          intent: "assign",
          ok: true,
          outcomes: [
            { _tag: "ambiguous", logKey: KEY_A, names: ["Izunzun", "cdierkens"] },
            { _tag: "assigned", gameId: "g", logKey: KEY_B },
          ],
        };
      };
    };

    const assignBoth = async (user: ReturnType<typeof userEvent.setup>) => {
      await select(user, /vs Izunzun/);
      await select(user, /vs Mewtwo99/);
      await user.selectOptions(screen.getByLabelText("Deck"), "deck-2");
      await user.click(screen.getByRole("button", { name: "Assign" }));
      const [prompt] = await screen.findAllByText("Which player were you?");
      return prompt ?? document.body;
    };

    it("asks which player you were on the ambiguous row and re-submits just that row", async () => {
      const { submissions, user } = renderPage({}, { respond: ambiguousThen(succeed) });
      const prompt = await assignBoth(user);
      const row = prompt.closest("li");
      expect(within(row ?? document.body).getByRole("checkbox", { name: /vs Izunzun/ })).toBeInTheDocument();
      expect(screen.getAllByText("Which player were you?")).toHaveLength(1);

      await user.click(screen.getByRole("button", { name: "cdierkens" }));
      await waitFor(() =>
        expect(submissions[1]).toEqual({ deckId: ["deck-2"], intent: ["assign"], localPlayerName: ["cdierkens"], logKey: [KEY_A] }),
      );
      await waitFor(() => expect(screen.queryByText("Which player were you?")).toBeNull());
      expect(screen.queryByText("Izunzun")).toBeNull();
    });

    it("confirms a successful pick with the assigned count and a link to the deck", async () => {
      let calls = 0;
      const { user } = renderPage({}, {
        respond: (entries) => {
          calls += 1;
          return calls > 1
            ? succeed(entries)
            : { deckId: "deck-2", intent: "assign", ok: true, outcomes: [{ _tag: "ambiguous", logKey: KEY_A, names: ["Izunzun", "cdierkens"] }] };
        },
      });
      await select(user, /vs Izunzun/);
      await user.selectOptions(screen.getByLabelText("Deck"), "deck-2");
      await user.click(screen.getByRole("button", { name: "Assign" }));
      await user.click(await screen.findByRole("button", { name: "cdierkens" }));

      expect(await screen.findByText("Assigned 1 log")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Open Gardevoir" })).toHaveAttribute("href", "/toolbelt/workshop/deck-2");
    });

    it("keeps concurrent picks on different rows pending independently", async () => {
      const gates = new Map([KEY_A, KEY_B].map((key) => [key, deferred<InboxActionData>()] as const));
      let calls = 0;
      const { submissions, user } = renderPage({}, {
        respond: (entries) => {
          calls += 1;
          if (calls === 1) {
            return {
              deckId: "deck-2",
              intent: "assign",
              ok: true,
              outcomes: [
                { _tag: "ambiguous", logKey: KEY_A, names: ["Izunzun", "cdierkens"] },
                { _tag: "ambiguous", logKey: KEY_B, names: ["Mewtwo99", "cdierkens"] },
              ],
            };
          }
          const gate = gates.get(entries.logKey?.[0] ?? "");
          return gate === undefined ? succeed(entries) : gate.promise();
        },
      });
      await assignBoth(user);
      await waitFor(() => expect(screen.getAllByText("Which player were you?")).toHaveLength(2));

      const [rowA, rowB] = screen.getAllByText("Which player were you?").map((prompt) => within(prompt.closest("li") ?? document.body));
      await user.click(rowA?.getByRole("button", { name: "cdierkens" }) ?? document.body);
      await user.click(rowB?.getByRole("button", { name: "cdierkens" }) ?? document.body);
      await waitFor(() => expect(submissions).toHaveLength(3));

      expect(screen.queryByRole("checkbox", { name: /vs Izunzun/ })).toBeNull();
      expect(screen.queryByRole("checkbox", { name: /vs Mewtwo99/ })).toBeNull();

      gates.get(KEY_B)?.resolve(succeed(submissions[2] ?? {}));
      gates.get(KEY_A)?.resolve(succeed(submissions[1] ?? {}));
      await waitFor(() => expect(screen.queryByText("Izunzun")).toBeNull());
      expect(screen.queryByText("Mewtwo99")).toBeNull();
      expect(screen.queryByText("Which player were you?")).toBeNull();
      expect(await screen.findByText("Assigned 2 logs")).toBeInTheDocument();
    });

    it("keeps the picker and shows the error when the pick fails", async () => {
      const { user } = renderPage({}, {
        respond: ambiguousThen(() => ({ message: "Database down.", ok: false, reason: "unavailable" })),
      });
      await assignBoth(user);
      await user.click(screen.getByRole("button", { name: "Izunzun" }));
      expect(await screen.findByText("Database down.")).toBeInTheDocument();
      expect(screen.getByText("Which player were you?")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "cdierkens" })).toBeInTheDocument();
    });
  });
});
