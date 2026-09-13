import type { LoaderFunctionArgs } from "react-router";

import { Button, Callout, ConfirmDialog, EmptyState, Input } from "@pokedojo/ui";
import { Hammer, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useLoaderData, useNavigate, useRevalidator } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { useAuth } from "~/features/auth/useAuth";
import { createDeckAction, deleteDeckAction } from "~/features/workshop/actions";
import { ImportExportButtons } from "~/features/workshop/ImportExportButtons";
import { loadDecks } from "~/features/workshop/loaders";
import { useWorkspaceSession } from "~/features/workshop/useWorkspaceSession";
import { WorkspaceGate } from "~/features/workshop/WorkspaceGate";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { useNotify } from "~/lib/notify";
import { loadWorkspace } from "~/lib/workshop.server";

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt", label: "Back to Toolbelt" }} />;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { data: decks, sessionUid } = await loadWorkspace(request, loadDecks, {
    guest: [],
    spanName: "workshop.index",
  });
  return { decks, sessionUid };
}

export function meta() {
  return buildMeta({
    description: "Save your Pokémon TCG decks and review pasted game logs. Works offline, syncs across devices.",
    title: "Deck Workshop",
    url: `${SITE_URL}/toolbelt/workshop`,
  });
}

export default function WorkshopIndex() {
  const { decks, sessionUid } = useLoaderData<typeof loader>();
  const [name, setName] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<null | string>(null);
  const navigate = useNavigate();
  const notify = useNotify();
  const { status } = useAuth();
  const { revalidate } = useRevalidator();
  const sessionStatus = useWorkspaceSession(sessionUid);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreating(true);
    const deck = await createDeckAction(name);
    setName("");
    void navigate(`/toolbelt/workshop/${deck.id}`);
  };

  const handleDelete = async (id: string) => {
    await deleteDeckAction(id);
    notify("Deck deleted", { type: "success" });
    void revalidate();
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
        {status === "anonymous" ? (
          <Callout className="mt-4" title="Guest workspace">
            <span>
              Sign in to keep your decks and games on every device.{" "}
              <Link className="font-medium text-brand hover:underline" to="/account">
                Sign in
              </Link>
            </span>
          </Callout>
        ) : null}
        <div className="mt-4">
          <ImportExportButtons onImport={() => void revalidate()} />
        </div>
      </div>

      <form className="mb-8 flex gap-2" onSubmit={handleCreate}>
        <Input
          aria-label="New deck name"
          className="flex-1"
          onChange={(e) => setName(e.target.value)}
          placeholder="New deck name (optional)"
          type="text"
          value={name}
        />
        <Button isLoading={isCreating} type="submit">
          {isCreating ? null : <Plus className="h-4 w-4" />}
          {isCreating ? "Creating…" : "New deck"}
        </Button>
      </form>

      <WorkspaceGate status={sessionStatus}>
      {decks.length === 0 ? (
        <EmptyState
          className="rounded-xl border border-border/30 bg-surface-raised/50"
          description="Create one above to get started."
          title="No decks yet"
        />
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
              <Button
                aria-label={`Delete ${deck.name}`}
                className="text-content-subtle hover:bg-status-critical/10 hover:text-status-critical"
                onClick={() => setPendingDeleteId(deck.id)}
                size="sm"
                type="button"
                variant="ghost"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      </WorkspaceGate>

      <ConfirmDialog
        confirmLabel="Delete deck"
        description="This will permanently remove the deck and its saved games. This cannot be undone."
        destructive
        onConfirm={() => {
          if (pendingDeleteId !== null) void handleDelete(pendingDeleteId);
        }}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteId(null);
        }}
        open={pendingDeleteId !== null}
        title="Delete this deck?"
      />
    </div>
  );
}
