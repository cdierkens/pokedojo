import type { Deck } from "@pokedojo/types";
import type { ClientActionFunctionArgs } from "react-router";

import { WorkspaceStore } from "@pokedojo/logic";
import { Effect } from "effect";
import { Hammer, Plus, Trash2 } from "lucide-react";
import { Form, Link, redirect, useLoaderData } from "react-router";

import { buildMeta, SITE_URL } from "~/lib/meta";
import { runWorkshop } from "~/lib/run-workshop";

export async function clientAction({ request }: ClientActionFunctionArgs) {
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "create") {
    const name = form.get("name");
    const nameStr = typeof name === "string" && name.trim().length > 0 ? name.trim() : "Untitled deck";
    const now = Date.now();
    const id = `deck-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const deck: Deck = {
      createdAt: now,
      decklistText: "",
      id,
      name: nameStr,
      notes: "",
      updatedAt: now,
    };
    await runWorkshop(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        yield* store.saveDeck(deck);
      }),
    );
    return redirect(`/toolbelt/workshop/${id}`);
  }

  if (intent === "delete") {
    const id = form.get("id");
    if (typeof id === "string" && id.length > 0) {
      await runWorkshop(
        Effect.gen(function* () {
          const store = yield* WorkspaceStore;
          yield* store.deleteDeck(id);
        }),
      );
    }
    return null;
  }

  return null;
}

export async function clientLoader() {
  const decks = await runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      return yield* store.listDecks;
    }),
  );
  return { decks };
}

export function meta() {
  return buildMeta({
    description: "Save your Pokémon TCG decks and review pasted game logs. Local-first — nothing leaves your browser.",
    title: "Deck Workshop",
    url: `${SITE_URL}/toolbelt/workshop`,
  });
}

export default function WorkshopIndex() {
  const { decks } = useLoaderData<typeof clientLoader>();

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">
          <Hammer className="inline-block mr-2 h-7 w-7 text-brand" />
          Deck Workshop
        </h1>
        <p className="mt-2 text-content-subtle text-lg">
          Save decks and review pasted PTCG Live game logs. Everything stays in this browser.
        </p>
      </div>

      <Form className="mb-8 flex gap-2" method="post">
        <input name="intent" type="hidden" value="create" />
        <input
          className="flex-1 rounded-lg border border-border/50 bg-surface px-4 py-2 focus:border-brand focus:outline-none"
          name="name"
          placeholder="New deck name (optional)"
          type="text"
        />
        <button
          className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-white font-medium hover:bg-brand/90"
          type="submit"
        >
          <Plus className="h-4 w-4" />
          New deck
        </button>
      </Form>

      {decks.length === 0 ? (
        <div className="rounded-xl border border-border/30 bg-surface/50 p-8 text-center text-content-subtle">
          No decks yet. Create one above to get started.
        </div>
      ) : (
        <ul className="space-y-3">
          {decks.map((deck) => (
            <li
              className="group flex items-center justify-between rounded-xl border border-border/50 bg-surface p-4 hover:border-brand/50 transition-colors"
              key={deck.id}
            >
              <Link className="flex-1 min-w-0" to={`/toolbelt/workshop/${deck.id}`}>
                <h2 className="font-semibold group-hover:text-brand transition-colors truncate">
                  {deck.name}
                </h2>
                <p className="text-sm text-content-subtle mt-1">
                  Updated {new Date(deck.updatedAt).toLocaleString()}
                </p>
              </Link>
              <Form method="post" onSubmit={(e) => { if (!confirm("Delete this deck?")) e.preventDefault(); }}>
                <input name="intent" type="hidden" value="delete" />
                <input name="id" type="hidden" value={deck.id} />
                <button
                  aria-label={`Delete ${deck.name}`}
                  className="ml-4 rounded p-2 text-content-subtle hover:text-red-500 hover:bg-red-500/10"
                  type="submit"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </Form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
