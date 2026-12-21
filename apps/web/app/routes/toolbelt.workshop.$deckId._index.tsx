import type { ArchetypeProfileDoc, MatchupBaselineDoc } from "@pokedojo/db";
import type { Deck, DeckVersion, Game } from "@pokedojo/types";
import type { ActionFunctionArgs, FetcherWithComponents, LoaderFunctionArgs } from "react-router";

import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer, FormatWindowQueriesLayer, MatchupBaselineQueries, MatchupBaselineQueriesLayer } from "@pokedojo/db";
import { buildMatchupDossier, formatCandidates, resolveLineage, rulesetLabel, serializeDecklist } from "@pokedojo/logic";
import { Badge, Button, Callout, ConfirmDialog, EmptyState, Field, Input, Textarea } from "@pokedojo/ui";
import { Effect, Schema } from "effect";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, redirect, useFetcher, useLoaderData } from "react-router";

import type { CurrentFormatWindow, DeckDetail as DeckDetailData } from "~/features/workshop/loaders";
import type { ActionResult } from "~/lib/workshop.server";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { DeckList } from "~/features/decklist";
import { AddGameForm } from "~/features/workshop/AddGameForm";
import { ArchetypeSelect } from "~/features/workshop/ArchetypeSelect";
import { DeckMetadataFields } from "~/features/workshop/DeckMetadataFields";
import { loadCurrentFormatWindow, loadDeckDetail } from "~/features/workshop/loaders";
import { MatchupTable } from "~/features/workshop/MatchupTable";
import { addGame, confirmOpponentArchetype, deleteGame, saveDeck } from "~/features/workshop/mutations";
import { useWorkspaceSession } from "~/features/workshop/useWorkspaceSession";
import { WorkspaceGate } from "~/features/workshop/WorkspaceGate";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { useNotify } from "~/lib/notify";
import { runLoader } from "~/lib/run-effect";
import { authorizeMutation, decodeForm, failure, loadWorkspace, respond, runMutation } from "~/lib/workshop.server";

const SaveDeckSchema = Schema.Struct({
  archetype: Schema.optionalWith(Schema.String, { default: () => "" }),
  customFormat: Schema.optional(Schema.String),
  decklistText: Schema.optionalWith(Schema.String, { default: () => "" }),
  // The header always submits a value; an omitted field only happens when the
  // control is disabled for a known non-Standard ruleset, where Not set is right.
  format: Schema.optionalWith(Schema.String, { default: () => "" }),
  intent: Schema.Literal("save-deck"),
  name: Schema.optionalWith(Schema.String, { default: () => "" }),
  notes: Schema.optionalWith(Schema.String, { default: () => "" }),
  ruleset: Schema.optional(Schema.String),
  rulesetId: Schema.optional(Schema.String),
  rulesetLabel: Schema.optional(Schema.String),
});

const AddGameSchema = Schema.Struct({
  intent: Schema.Literal("add-game"),
  localPlayerName: Schema.optional(Schema.NonEmptyString),
  rawLog: Schema.String.pipe(Schema.filter((log) => log.trim().length > 0)),
});

const ConfirmArchetypeSchema = Schema.Struct({
  gameId: Schema.NonEmptyString,
  intent: Schema.Literal("confirm-archetype"),
  value: Schema.NonEmptyString,
});

const DeleteGameSchema = Schema.Struct({
  gameId: Schema.NonEmptyString,
  intent: Schema.Literal("delete-game"),
});

const DeckRouteSchema = Schema.Union(SaveDeckSchema, AddGameSchema, ConfirmArchetypeSchema, DeleteGameSchema);

const notFound = (error: { readonly _tag: string }) =>
  error._tag === "WorkshopNotFoundError" ? failure("not-found", "That item is no longer in your workshop.") : undefined;

const loadProfiles = () =>
  runLoader(
    Effect.gen(function* () {
      const queries = yield* ArchetypeProfileQueries;
      return yield* queries.listAll();
    }).pipe(Effect.provide(ArchetypeProfileQueriesLayer)),
    { spanName: "workshop.deck.profiles" },
  );

export async function action({ params, request }: ActionFunctionArgs) {
  const deckId = params.deckId ?? "";
  const auth = await authorizeMutation(request);
  if (!auth.ok) return respond(auth);
  const uid = auth.value;
  const form = await request.formData();
  const input = await Effect.runPromise(Effect.either(decodeForm(form, DeckRouteSchema)));
  if (input._tag === "Left") return respond(failure("invalid", "That request was malformed."));

  switch (input.right.intent) {
    case "add-game": {
      const profiles = await loadProfiles();
      const result = await runMutation(
        uid,
        addGame({ deckId, localPlayerName: input.right.localPlayerName, profiles, rawLog: input.right.rawLog }),
        {
          onError: (error) =>
            error._tag === "UnmatchedBattleLogLineError"
              ? failure("unprocessable", `Line ${String(error.lineNumber)} of that log couldn't be read: ${error.line}`)
              : notFound(error),
          spanName: "workshop.addGame",
        },
      );
      if (result.ok && result.value._tag === "saved") {
        return redirect(`/toolbelt/workshop/${deckId}/${result.value.game.id}`);
      }
      return respond(result);
    }
    case "confirm-archetype": {
      const result = await runMutation(uid, confirmOpponentArchetype(deckId, input.right.gameId, input.right.value), {
        onError: notFound,
        spanName: "workshop.confirmArchetype",
      });
      return respond(result);
    }
    case "delete-game": {
      const result = await runMutation(uid, deleteGame(deckId, input.right.gameId), {
        onError: notFound,
        spanName: "workshop.deleteGame",
      });
      return respond(result);
    }
    case "save-deck": {
      if (
        input.right.ruleset !== undefined &&
        input.right.format === "__custom" &&
        (input.right.customFormat ?? "").trim() === ""
      ) {
        return respond(failure("invalid", "Enter a format window, or choose Not set.", "format"));
      }
      const metadata =
        input.right.ruleset === undefined
          ? undefined
          : {
              currentWindow: (
                await runLoader(
                  loadCurrentFormatWindow().pipe(Effect.provide(FormatWindowQueriesLayer)),
                  { spanName: "workshop.saveDeck.window" },
                )
              ).window,
              format:
                input.right.format === "__custom"
                  ? input.right.customFormat ?? ""
                  : input.right.format,
              ruleset:
                input.right.ruleset === "__open"
                  ? { id: input.right.rulesetId ?? "", label: input.right.rulesetLabel ?? "" }
                  : { id: input.right.ruleset, label: null },
            };
      const result = await runMutation(
        uid,
        saveDeck(deckId, {
          archetype: input.right.archetype,
          decklistText: input.right.decklistText,
          metadata,
          name: input.right.name,
          notes: input.right.notes,
        }),
        {
          onError: (error) => {
            switch (error._tag) {
              case "FormatNotAllowedError":
              case "InvalidFormatWindowError":
                return failure("invalid", error.message, "format");
              case "InvalidDecklistError":
                return failure("invalid", error.message, "decklistText");
              case "InvalidRulesetError":
                return failure("invalid", error.message, error.field);
              case "SyncedLogStoreError":
              case "WorkspaceStoreError":
                return undefined;
              case "WorkshopNotFoundError":
                return failure("not-found", "That item is no longer in your workshop.");
            }
          },
          spanName: "workshop.saveDeck",
        },
      );
      return respond(result);
    }
  }
}

export default function DeckDetail() {
  const { baselines, candidateFormats, currentFormatWindow, detail, profiles, sessionUid } =
    useLoaderData<typeof loader>();
  const sessionStatus = useWorkspaceSession(sessionUid);

  if (detail === null) {
    return (
      <div className="container mx-auto px-6 py-12">
        <WorkspaceGate status={sessionStatus}>
          <p>Deck not found.</p>
        </WorkspaceGate>
        <Link className="text-brand" to="/toolbelt/workshop">← Back to workshop</Link>
      </div>
    );
  }

  return (
    <DeckEditor
      baselines={baselines}
      candidateFormats={candidateFormats}
      currentFormatWindow={currentFormatWindow}
      detail={detail}
      profiles={profiles}
    />
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt/workshop", label: "Back to workshop" }} />;
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  const deckId = params.deckId ?? "";
  const [{ baselines, profiles }, currentFormatWindow] = await runLoader(
    Effect.all(
      [
        Effect.gen(function* () {
          const profileQueries = yield* ArchetypeProfileQueries;
          const profiles = yield* profileQueries.listAll();
          const baselineQueries = yield* MatchupBaselineQueries;
          const baselineLists = yield* Effect.all(
            profiles.map((profile) => baselineQueries.listForArchetype(profile.archetype)),
            { concurrency: 4 },
          );
          return { baselines: baselineLists.flat(), profiles };
        }).pipe(
          Effect.provide(ArchetypeProfileQueriesLayer),
          Effect.provide(MatchupBaselineQueriesLayer),
        ),
        loadCurrentFormatWindow().pipe(Effect.provide(FormatWindowQueriesLayer)),
      ],
      { concurrency: "unbounded" },
    ),
    { spanName: "workshop.deck.meta" },
  );
  const { data: detail, sessionUid } = await loadWorkspace(request, loadDeckDetail(deckId, profiles), {
    guest: null,
    spanName: "workshop.deck",
  });
  const candidateFormats = detail?.currentVersion ? formatCandidates(detail.currentVersion.decklist) : [];
  return { baselines, candidateFormats, currentFormatWindow, detail, profiles, sessionUid };
}

export function meta() {
  return buildMeta({
    description: "Deck detail — Deck Workshop",
    title: "Deck",
    url: `${SITE_URL}/toolbelt/workshop`,
  });
}

function DeckEditor({
  baselines,
  candidateFormats,
  currentFormatWindow,
  detail,
  profiles,
}: {
  readonly baselines: readonly MatchupBaselineDoc[];
  readonly candidateFormats: readonly string[];
  readonly currentFormatWindow: CurrentFormatWindow;
  readonly detail: DeckDetailData;
  readonly profiles: readonly ArchetypeProfileDoc[];
}) {
  const { allDecks, currentVersion, deck, games } = detail;
  const [showAddGame, setShowAddGame] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<null | string>(null);
  const notify = useNotify();
  const deleteFetcher = useFetcher<ActionResult<void>>();
  // Owned here, not by the keyed DeckForm, so the result outlives the remount a save triggers.
  const saveFetcher = useFetcher<ActionResult<Deck>>();

  // Hide the game while its delete is in flight; the list reconciles on revalidation.
  const deletingId = deleteFetcher.state !== "idle" ? deleteFetcher.formData?.get("gameId") : null;
  const visibleGames = games.filter((game) => game.id !== deletingId);
  const deleteError = deleteFetcher.state === "idle" && deleteFetcher.data?.ok === false ? deleteFetcher.data.error : null;

  useEffect(() => {
    if (deleteFetcher.state === "idle" && deleteFetcher.data?.ok === true) {
      notify("Game deleted", { type: "success" });
    }
  }, [deleteFetcher.data, deleteFetcher.state, notify]);

  useEffect(() => {
    if (saveFetcher.state === "idle" && saveFetcher.data?.ok === true) notify("Deck saved", { type: "success" });
  }, [saveFetcher.data, saveFetcher.state, notify]);

  const lineage = resolveLineage(deck.id, allDecks);
  const lineageDeckIds = new Set(lineage.decks.map((lineageDeck) => lineageDeck.id));
  const matchupRows = buildMatchupDossier({
    baselines,
    deckArchetype: deck.archetype,
    games: games.filter((game) => lineageDeckIds.has(game.deckId)),
  });

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <Link
        className="inline-flex items-center gap-1 text-sm text-content-subtle hover:text-brand mb-4"
        to="/toolbelt/workshop"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to workshop
      </Link>

      {/* Keyed on the saved revision so the fields re-seed after a save without
          remounting the add-game panel below. */}
      <DeckForm
        candidateFormats={candidateFormats}
        currentFormatWindow={currentFormatWindow}
        currentVersion={currentVersion}
        deck={deck}
        fetcher={saveFetcher}
        key={`${deck.currentVersionId}:${String(deck.updatedAt)}`}
        profiles={profiles}
      />

      <section className="border-t border-border/30 pt-8 mb-8">
        <div className="mb-4">
          <h2 className="text-2xl font-bold">Matchups</h2>
          <p className="text-sm text-content-subtle mt-1">Aggregated across this deck lineage.</p>
        </div>
        <MatchupTable deckId={deck.id} games={games} rows={matchupRows} />
      </section>

      <div className="border-t border-border/30 pt-8">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-2xl font-bold">Games ({visibleGames.length})</h2>
          <Button
            onClick={() => setShowAddGame((v) => !v)}
            type="button"
          >
            <Plus className="h-4 w-4" />
            Add game
          </Button>
        </div>

        {showAddGame && <AddGameForm />}

        {deleteError !== null ? (
          <Callout className="mb-4" title="Couldn't delete game" variant="critical">
            {deleteError}
          </Callout>
        ) : null}

        {visibleGames.length === 0 ? (
          <EmptyState
            className="rounded-xl border border-border/30 bg-surface-raised/50"
            title="No games saved yet"
          />
        ) : (
          <ul className="space-y-3">
            {visibleGames.map((game) => (
              <GameRow
                deckId={deck.id}
                game={game}
                key={game.id}
                onDelete={() => setPendingDeleteId(game.id)}
                profiles={profiles}
              />
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        confirmLabel="Delete game"
        description="This will permanently remove the game from your workshop. This cannot be undone."
        destructive
        onConfirm={() => {
          if (pendingDeleteId === null) return;
          void deleteFetcher.submit({ gameId: pendingDeleteId, intent: "delete-game" }, { method: "post" });
        }}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteId(null);
        }}
        open={pendingDeleteId !== null}
        title="Delete this game?"
      />
    </div>
  );
}

function DeckForm({
  candidateFormats,
  currentFormatWindow,
  currentVersion,
  deck,
  fetcher,
  profiles,
}: {
  readonly candidateFormats: readonly string[];
  readonly currentFormatWindow: CurrentFormatWindow;
  readonly currentVersion: DeckVersion | null;
  readonly deck: Deck;
  readonly fetcher: FetcherWithComponents<ActionResult<Deck>>;
  readonly profiles: readonly ArchetypeProfileDoc[];
}) {
  const [archetype, setArchetype] = useState(deck.archetype ?? "");
  const isSaving = fetcher.state !== "idle";
  const saveError = fetcher.state === "idle" && fetcher.data?.ok === false ? fetcher.data.error : null;
  const saveField = fetcher.state === "idle" && fetcher.data?.ok === false ? fetcher.data.field : undefined;
  const decklistError = saveField === "decklistText" && saveError !== null ? saveError : undefined;
  const saveFieldErrors =
    saveField === "format" && saveError !== null
      ? { format: saveError }
      : saveField === "rulesetId" && saveError !== null
        ? { rulesetId: saveError }
        : saveField === "rulesetLabel" && saveError !== null
          ? { rulesetLabel: saveError }
          : {};

  return (
    <fetcher.Form
      className="space-y-4 mb-10"
      method="post"
      onSubmit={(e) => {
        // The archetype combobox has no native field; append its value.
        e.preventDefault();
        const body = new FormData(e.currentTarget);
        body.set("intent", "save-deck");
        body.set("archetype", archetype);
        void fetcher.submit(body, { method: "post" });
      }}
    >
      <Field htmlFor="deck-name" label="Deck name">
        <Input defaultValue={deck.name} id="deck-name" name="name" />
      </Field>
      <p className="text-sm text-content-subtle">
        {rulesetLabel(deck.ruleset)}
        {deck.format !== null ? ` · ${deck.format}` : ""}
      </p>
      <DeckMetadataFields
        candidateFormats={candidateFormats}
        currentWindow={currentFormatWindow}
        defaultFormat={deck.format}
        defaultRuleset={deck.ruleset}
        disabled={isSaving}
        existingFormat={deck.format}
        fieldErrors={saveFieldErrors}
      />
      {currentVersion ? (
        <div>
          <p className="mb-2 text-sm font-medium text-content-secondary">Card preview</p>
          <DeckList decklist={currentVersion.decklist} />
        </div>
      ) : null}
      <Field error={decklistError} htmlFor="deck-list" label="Decklist (paste TCG Live export)">
        <Textarea
          className="font-mono"
          defaultValue={currentVersion ? serializeDecklist(currentVersion.decklist) : ""}
          id="deck-list"
          name="decklistText"
          rows={12}
        />
      </Field>
      <Field htmlFor="deck-notes" label="Notes">
        <Textarea defaultValue={deck.notes} id="deck-notes" name="notes" rows={4} />
      </Field>
      <Field htmlFor="deck-archetype" label="Archetype">
        <ArchetypeSelect id="deck-archetype" onChange={setArchetype} profiles={profiles} value={archetype} />
      </Field>
      {saveError !== null && saveField === undefined ? (
        <Callout title="Couldn't save deck" variant="critical">
          {saveError}
        </Callout>
      ) : null}
      <Button isLoading={isSaving} type="submit">
        {isSaving ? "Saving…" : "Save deck"}
      </Button>
    </fetcher.Form>
  );
}

function GameRow({
  deckId,
  game,
  onDelete,
  profiles,
}: {
  readonly deckId: string;
  readonly game: Game;
  readonly onDelete: () => void;
  readonly profiles: readonly ArchetypeProfileDoc[];
}) {
  const archetypeFetcher = useFetcher<ActionResult<Game>>();
  const pendingValue = archetypeFetcher.state !== "idle" ? archetypeFetcher.formData?.get("value") : null;
  const archetypeValue =
    typeof pendingValue === "string" ? pendingValue : game.opponentArchetype ?? game.opponentArchetypeDetected ?? "unknown";
  const archetypeError = archetypeFetcher.state === "idle" && archetypeFetcher.data?.ok === false ? archetypeFetcher.data.error : null;

  return (
    <li className="group flex items-center justify-between rounded-xl border border-border/50 bg-surface-raised p-4 hover:border-brand/50 transition-colors">
      <Link className="flex-1 min-w-0" to={`/toolbelt/workshop/${deckId}/${game.id}`}>
        <div className="flex items-center gap-2">
          <ResultBadge winner={game.summary.winner} />
          <h3 className="font-semibold group-hover:text-brand transition-colors truncate">
            vs {game.opponentName}
          </h3>
        </div>
        <p className="text-sm text-content-subtle mt-1">
          {game.summary.turnCount} turns · {game.summary.totalEntries} events ·{" "}
          {new Date(game.createdAt).toLocaleString()}
        </p>
      </Link>
      <div className="ml-4 w-56">
        <ArchetypeSelect
          aria-label="Opponent archetype"
          onChange={(value) =>
            void archetypeFetcher.submit({ gameId: game.id, intent: "confirm-archetype", value }, { method: "post" })
          }
          profiles={profiles}
          value={archetypeValue}
        />
        {archetypeError !== null ? (
          <p className="mt-1 text-xs text-status-critical" role="alert">
            {archetypeError}
          </p>
        ) : null}
      </div>
      <Button
        aria-label="Delete game"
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

function ResultBadge({ winner }: { winner: "opponent" | "self" | null }) {
  if (winner === "self") {
    return <Badge variant="positive">WIN</Badge>;
  }
  if (winner === "opponent") {
    return <Badge variant="critical">LOSS</Badge>;
  }
  return <Badge variant="secondary">TIE/INCOMPLETE</Badge>;
}
