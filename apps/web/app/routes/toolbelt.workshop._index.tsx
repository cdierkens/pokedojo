import type { Deck } from "@pokedojo/types";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { FormatWindowQueriesLayer, SyncedLogStoreLive, WorkspaceStoreLive } from "@pokedojo/db";
import { rulesetLabel } from "@pokedojo/logic";
import { Button, Callout, ConfirmDialog, EmptyState, Field, Input } from "@pokedojo/ui";
import { Effect, Schema } from "effect";
import { Hammer, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, redirect, useFetcher, useLoaderData } from "react-router";

import type { ActionResult } from "~/lib/workshop.server";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { useAuth } from "~/features/auth/useAuth";
import { DeckMetadataFields } from "~/features/workshop/DeckMetadataFields";
import { importBundleEffect, parseBundleJson } from "~/features/workshop/import-bundle";
import { ImportExportButtons } from "~/features/workshop/ImportExportButtons";
import { InboxCallout } from "~/features/workshop/InboxCallout";
import { countInbox, loadCurrentFormatWindow, loadDecks } from "~/features/workshop/loaders";
import { createDeckWithMetadata, deleteDeck } from "~/features/workshop/mutations";
import { useWorkspaceSession } from "~/features/workshop/useWorkspaceSession";
import { WorkspaceGate } from "~/features/workshop/WorkspaceGate";
import { track } from "~/lib/analytics";
import { IdentityVerifierLive } from "~/lib/auth/identity.server";
import { isEnabled } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { useNotify } from "~/lib/notify";
import { requireFormData } from "~/lib/request-body";
import { runLoader } from "~/lib/run-effect";
import { authorizeMutation, decodeForm, failure, loadWorkspaceEffect, MAX_MUTATION_BODY_BYTES, respond, runMutation } from "~/lib/workshop.server";

const CreateDeckSchema = Schema.Struct({
  customFormat: Schema.optional(Schema.String),
  format: Schema.optional(Schema.String),
  intent: Schema.Literal("create-deck"),
  name: Schema.optionalWith(Schema.String, { default: () => "" }),
  ruleset: Schema.optional(Schema.String),
  rulesetId: Schema.optional(Schema.String),
  rulesetLabel: Schema.optional(Schema.String),
});

const DeleteDeckSchema = Schema.Struct({
  deckId: Schema.NonEmptyString,
  intent: Schema.Literal("delete-deck"),
});

const ImportBundleSchema = Schema.Struct({
  bundle: Schema.instanceOf(Blob),
  intent: Schema.Literal("import-bundle"),
});

const WorkshopSchema = Schema.Union(CreateDeckSchema, DeleteDeckSchema, ImportBundleSchema);

export async function action({ request }: ActionFunctionArgs) {
  const auth = await authorizeMutation(request);
  if (!auth.ok) return respond(auth);
  const uid = auth.value;
  const form = await requireFormData(request, MAX_MUTATION_BODY_BYTES);
  const input = await Effect.runPromise(Effect.either(decodeForm(form, WorkshopSchema)));
  if (input._tag === "Left") return respond(failure("invalid", "That request was malformed."));

  switch (input.right.intent) {
    case "create-deck": {
      const currentFormatWindow = await runLoader(
        loadCurrentFormatWindow().pipe(Effect.provide(FormatWindowQueriesLayer)),
        { spanName: "workshop.createDeck.window" },
      );
      const ruleset =
        input.right.ruleset === "__open"
          ? { id: input.right.rulesetId ?? "", label: input.right.rulesetLabel ?? "" }
          : { id: input.right.ruleset ?? "standard", label: null };
      const isCustomFormat = input.right.format === "__custom";
      const format = isCustomFormat ? input.right.customFormat ?? "" : input.right.format;
      if (isCustomFormat && (input.right.customFormat ?? "").trim() === "") {
        return respond(failure("invalid", "Enter a format window, or choose Not set.", "format"));
      }
      const result = await runMutation(
        uid,
        createDeckWithMetadata({
          currentWindow: currentFormatWindow.window,
          format,
          name: input.right.name,
          ruleset,
        }),
        {
          onError: (error) => {
            switch (error._tag) {
              case "FormatNotAllowedError":
              case "InvalidFormatWindowError":
                return failure("invalid", error.message, "format");
              case "InvalidRulesetError":
                return failure("invalid", error.message, error.field);
              case "SyncedLogStoreError":
              case "WorkspaceStoreError":
                return undefined;
            }
          },
          spanName: "workshop.createDeck",
        },
      );
      if (result.ok) return redirect(`/toolbelt/workshop/${result.value.id}`);
      return respond(result);
    }
    case "delete-deck": {
      const result = await runMutation(uid, deleteDeck(input.right.deckId), {
        onError: () => undefined,
        spanName: "workshop.deleteDeck",
      });
      return respond(result);
    }
    case "import-bundle": {
      if (input.right.bundle.size > MAX_MUTATION_BODY_BYTES) {
        return respond(failure("too-large", "That backup file is too large to import."));
      }
      const text = await input.right.bundle.text();
      const program = parseBundleJson(text).pipe(Effect.flatMap(importBundleEffect));
      const result = await runMutation(uid, program, {
        onError: (error) => {
          switch (error._tag) {
            case "BundleSyntaxError":
              return failure("invalid", `That file is not valid JSON (${error.message}).`);
            case "DeckVersionMigrationError":
              return failure("unprocessable", "A deck version in that backup could not be read.");
            case "FormatNotAllowedError":
            case "InvalidRulesetError":
              return failure("unprocessable", error.message);
            case "ParseError":
              return failure("unprocessable", "That file is not a PokeDojo workshop backup.");
            case "SyncedLogStoreError":
            case "WorkspaceStoreError":
              return undefined;
          }
        },
        spanName: "workshop.importBundle",
      });
      return respond(result);
    }
  }
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt", label: "Back to Toolbelt" }} />;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const [workspace, currentFormatWindow] = await runLoader(
    Effect.all(
      [
        loadWorkspaceEffect(request, loadDecks, [], WorkspaceStoreLive),
        loadCurrentFormatWindow().pipe(Effect.provide(FormatWindowQueriesLayer)),
      ],
      { concurrency: "unbounded" },
    ).pipe(Effect.provide(IdentityVerifierLive)),
    { spanName: "workshop.index" },
  );
  const { data: decks, sessionUid } = workspace;
  const inboxCount =
    sessionUid !== null && (await isEnabled("tracker-sync", request))
      ? await runLoader(countInbox(SyncedLogStoreLive(sessionUid)), { spanName: "workshop.index.inbox" })
      : 0;
  return { currentFormatWindow, decks, inboxCount, sessionUid };
}

export function meta() {
  return buildMeta({
    description: "Save your Pokémon TCG decks and review pasted game logs. Works offline, syncs across devices.",
    title: "Deck Workshop",
    url: `${SITE_URL}/toolbelt/workshop`,
  });
}

export default function WorkshopIndex() {
  const { currentFormatWindow, decks, inboxCount, sessionUid } = useLoaderData<typeof loader>();
  const [pendingDeleteId, setPendingDeleteId] = useState<null | string>(null);
  const notify = useNotify();
  const { status } = useAuth();
  const sessionStatus = useWorkspaceSession(sessionUid);
  const createFetcher = useFetcher<ActionResult<Deck>>();
  const deleteFetcher = useFetcher<ActionResult<void>>();

  const isCreating = createFetcher.state !== "idle";
  const createError = createFetcher.state === "idle" && createFetcher.data?.ok === false ? createFetcher.data.error : null;
  const createField =
    createFetcher.state === "idle" && createFetcher.data?.ok === false ? createFetcher.data.field : undefined;
  const createFieldErrors =
    createField === "format" && createError !== null
      ? { format: createError }
      : createField === "rulesetId" && createError !== null
        ? { rulesetId: createError }
        : createField === "rulesetLabel" && createError !== null
          ? { rulesetLabel: createError }
          : {};

  // Hide the deck while its delete is in flight; the list reconciles on revalidation.
  const deletingId = deleteFetcher.state !== "idle" ? deleteFetcher.formData?.get("deckId") : null;
  const visibleDecks = decks.filter((deck) => deck.id !== deletingId);
  const deleteError = deleteFetcher.state === "idle" && deleteFetcher.data?.ok === false ? deleteFetcher.data.error : null;

  useEffect(() => {
    if (deleteFetcher.state === "idle" && deleteFetcher.data?.ok === true) {
      notify("Deck deleted", { type: "success" });
    }
  }, [deleteFetcher.data, deleteFetcher.state, notify]);

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">
          <Hammer className="inline-block mr-2 h-7 w-7 text-brand" />
          Deck Workshop
        </h1>
        <p className="mt-2 text-content-subtle text-lg">
          Save decks and review pasted PTCG Live game logs. Synced to your account on every device.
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
        <InboxCallout className="mt-4" count={inboxCount} />
        <div className="mt-4">
          <ImportExportButtons disabled={sessionStatus !== "ready"} />
        </div>
      </div>

      <createFetcher.Form
        className="mb-8 rounded-xl border border-border/50 bg-surface-raised p-4"
        method="post"
        onSubmit={() => track("deck-create")}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field className="flex-1" htmlFor="new-deck-name" label="Deck name">
            <Input
              disabled={sessionStatus !== "ready" || isCreating}
              id="new-deck-name"
              name="name"
              placeholder="New deck name (optional)"
              type="text"
            />
          </Field>
          <Button
            disabled={sessionStatus !== "ready"}
            isLoading={isCreating}
            name="intent"
            type="submit"
            value="create-deck"
          >
            {isCreating ? null : <Plus className="h-4 w-4" />}
            {isCreating ? "Creating…" : "New deck"}
          </Button>
        </div>
        <DeckMetadataFields
          className="mt-4"
          currentWindow={currentFormatWindow}
          disabled={sessionStatus !== "ready" || isCreating}
          fieldErrors={createFieldErrors}
        />
      </createFetcher.Form>
      {createError !== null && createField === undefined ? (
        <Callout className="mb-8" title="Couldn't create deck" variant="critical">
          {createError}
        </Callout>
      ) : null}
      {deleteError !== null ? (
        <Callout className="mb-8" title="Couldn't delete deck" variant="critical">
          {deleteError}
        </Callout>
      ) : null}

      <WorkspaceGate status={sessionStatus}>
      {visibleDecks.length === 0 ? (
        <EmptyState
          className="rounded-xl border border-border/30 bg-surface-raised/50"
          description="Create one above to get started."
          title="No decks yet"
        />
      ) : (
        <ul className="space-y-3">
          {visibleDecks.map((deck) => (
            <DeckRow deck={deck} key={deck.id} onDelete={() => setPendingDeleteId(deck.id)} />
          ))}
        </ul>
      )}
      </WorkspaceGate>

      <ConfirmDialog
        confirmLabel="Delete deck"
        description="This will permanently remove the deck and its saved games. This cannot be undone."
        destructive
        onConfirm={() => {
          if (pendingDeleteId === null) return;
          void deleteFetcher.submit({ deckId: pendingDeleteId, intent: "delete-deck" }, { method: "post" });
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

function DeckRow({ deck, onDelete }: { readonly deck: Deck; readonly onDelete: () => void }) {
  return (
    <li className="group flex items-center justify-between rounded-xl border border-border/50 bg-surface-raised p-4 hover:border-brand/50 transition-colors">
      <Link className="flex-1 min-w-0" to={`/toolbelt/workshop/${deck.id}`}>
        <h2 className="font-semibold group-hover:text-brand transition-colors truncate">{deck.name}</h2>
        <p className="text-sm text-content-subtle mt-1">
          {rulesetLabel(deck.ruleset)}
          {deck.format !== null ? ` · ${deck.format}` : ""}
        </p>
        <p className="text-xs text-content-subtle mt-1">Updated {new Date(deck.updatedAt).toLocaleString()}</p>
      </Link>
      <Button
        aria-label={`Delete ${deck.name}`}
        className="text-content-subtle hover:bg-status-critical/10 hover:text-status-critical"
        onClick={onDelete}
        size="sm"
        type="button"
        variant="ghost"
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </li>
  );
}
