import type { Deck } from "@pokedojo/types";

import { PageSpinner } from "@pokedojo/ui";
import { Hammer, Loader2, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";

import {
  createDeckAction,
  deleteDeckAction,
  listDecksAction,
} from "~/features/workshop/actions";
import { ImportExportButtons } from "~/features/workshop/ImportExportButtons";
import { useWorkshopUid } from "~/features/workshop/useWorkshopUid";
import { WorkshopAuthBadge } from "~/features/workshop/WorkshopAuthBadge";
import { buildMeta, SITE_URL } from "~/lib/meta";

export function meta() {
  return buildMeta({
    description: "Save your Pokémon TCG decks and review pasted game logs. Local-first — nothing leaves your browser.",
    title: "Deck Workshop",
    url: `${SITE_URL}/toolbelt/workshop`,
  });
}

export default function WorkshopIndex() {
  const [decks, setDecks] = useState<null | readonly Deck[]>(null);
  const [name, setName] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const navigate = useNavigate();
  // Re-read the workspace when the signed-in user changes.
  const uid = useWorkshopUid();

  const refresh = useCallback(async () => {
    const next = await listDecksAction();
    setDecks(next);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, uid]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreating(true);
    const deck = await createDeckAction(name);
    setName("");
    void navigate(`/toolbelt/workshop/${deck.id}`);
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this deck?")) return;
    await deleteDeckAction(id);
    await refresh();
  };

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">
          <Hammer className="inline-block mr-2 h-7 w-7 text-brand" />
          Deck Workshop
        </h1>
        <p className="mt-2 text-content-subtle text-lg">
          Save decks and review pasted PTCG Live game logs. Works offline, syncs when you're online.
        </p>
        <div className="mt-4">
          <WorkshopAuthBadge />
        </div>
        <div className="mt-4">
          <ImportExportButtons onImport={() => void refresh()} />
        </div>
      </div>

      <form className="mb-8 flex gap-2" onSubmit={handleCreate}>
        <input
          className="flex-1 rounded-lg border border-border/50 bg-surface-raised px-4 py-2 focus:border-brand focus:outline-none"
          onChange={(e) => setName(e.target.value)}
          placeholder="New deck name (optional)"
          type="text"
          value={name}
        />
        <button
          className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-white font-medium hover:bg-brand/90 disabled:opacity-50 disabled:cursor-not-allowed"
          disabled={isCreating}
          type="submit"
        >
          {isCreating ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          {isCreating ? "Creating…" : "New deck"}
        </button>
      </form>

      {decks === null ? (
        <PageSpinner />
      ) : decks.length === 0 ? (
        <div className="rounded-xl border border-border/30 bg-surface-raised/50 p-8 text-center text-content-subtle">
          No decks yet. Create one above to get started.
        </div>
      ) : (
        <ul className="space-y-3">
          {decks.map((deck) => (
            <li
              className="group flex items-center justify-between rounded-xl border border-border/50 bg-surface-raised p-4 hover:border-brand/50 transition-colors"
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
              <button
                aria-label={`Delete ${deck.name}`}
                className="ml-4 rounded p-2 text-content-subtle hover:text-red-500 hover:bg-red-500/10"
                onClick={() => void handleDelete(deck.id)}
                type="button"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
