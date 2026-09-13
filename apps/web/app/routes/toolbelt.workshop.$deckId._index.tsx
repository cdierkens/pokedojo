import type { ArchetypeProfileDoc, MatchupBaselineDoc } from "@pokedojo/db";
import type { BattleLog, Deck, DeckVersion, Game } from "@pokedojo/types";
import type { LoaderFunctionArgs } from "react-router";

import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer, MatchupBaselineQueries, MatchupBaselineQueriesLayer } from "@pokedojo/db";
import {
  buildMatchupDossier,
  collectOpponentCardNames,
  deriveGameSummary,
  detectOpponentArchetype,
  detectPlayers,
  parseBattleLog,
  parseDecklist,
  resolveLineage,
  serializeDecklist,
  toDecklist,
  WorkspaceStore,
} from "@pokedojo/logic";
import { Badge, Button, Callout, ConfirmDialog, EmptyState, Field, Input, Textarea } from "@pokedojo/ui";
import { Effect, Either, Option } from "effect";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useLoaderData, useNavigate, useRevalidator } from "react-router";

import type { DeckDetail as DeckDetailData } from "~/features/workshop/loaders";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { DeckList } from "~/features/decklist";
import { ArchetypeSelect } from "~/features/workshop/ArchetypeSelect";
import { loadDeckDetail } from "~/features/workshop/loaders";
import { MatchupTable } from "~/features/workshop/MatchupTable";
import { useWorkspaceSession } from "~/features/workshop/useWorkspaceSession";
import { WorkspaceGate } from "~/features/workshop/WorkspaceGate";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { useNotify } from "~/lib/notify";
import { runLoader } from "~/lib/run-effect";
import { runWorkshop } from "~/lib/run-workshop";
import { loadWorkspace } from "~/lib/workshop.server";

export default function DeckDetail() {
  const { baselines, detail, profiles, sessionUid } = useLoaderData<typeof loader>();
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

  return <DeckEditor baselines={baselines} detail={detail} profiles={profiles} />;
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt/workshop", label: "Back to workshop" }} />;
}

export async function loader({ params, request }: LoaderFunctionArgs) {
  const deckId = params.deckId ?? "";
  const { baselines, profiles } = await runLoader(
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
    { spanName: "workshop.deck.meta" },
  );
  const { data: detail, sessionUid } = await loadWorkspace(request, loadDeckDetail(deckId, profiles), {
    guest: null,
    spanName: "workshop.deck",
  });
  return { baselines, detail, profiles, sessionUid };
}

export function meta() {
  return buildMeta({
    description: "Deck detail — Deck Workshop",
    title: "Deck",
    url: `${SITE_URL}/toolbelt/workshop`,
  });
}

async function addGame(args: {
  readonly deckId: string;
  readonly deckVersionId: string;
  readonly localPlayerName: string;
  readonly opponentName: string;
  readonly profiles: readonly ArchetypeProfileDoc[];
  readonly rawLog: string;
}): Promise<Game> {
  const parsed = await Effect.runPromise(parseBattleLog(args.rawLog, { localPlayerName: args.localPlayerName }));
  const summary = deriveGameSummary(parsed, { localPlayerName: args.localPlayerName });
  const opponentCardNames = collectOpponentCardNames(parsed, args.opponentName);
  const detectedArchetype = detectOpponentArchetype({ opponentCardNames, profiles: args.profiles })[0]?.archetype ?? null;
  const now = Date.now();
  const gameId = `game-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const game: Game = {
    createdAt: now,
    deckId: args.deckId,
    deckVersionId: args.deckVersionId,
    id: gameId,
    localPlayerName: args.localPlayerName,
    opponentArchetype: null,
    opponentArchetypeDetected: detectedArchetype,
    opponentName: args.opponentName,
    rawLog: args.rawLog,
    summary,
  };
  await runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      yield* store.saveGame(game);
    }),
  );
  return game;
}

function collectPlayerNamesForPicker(parsed: BattleLog): readonly string[] {
  const names = new Set<string>();
  for (const phase of parsed.phases) {
    const turn = /^(.+?)['’]s Turn$/u.exec(phase.plainTextPhaseTitle);
    const turnName = turn?.[1];
    if (turnName !== undefined) names.add(turnName);
    for (const main of phase.mainEntries) {
      const playerName = main.event.groups.playerName;
      if (playerName !== undefined) names.add(playerName);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

async function confirmOpponentArchetype(gameId: string, value: string): Promise<void> {
  await runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const gameOpt = yield* store.getGame(gameId);
      if (Option.isNone(gameOpt)) return;
      yield* store.saveGame({
        ...gameOpt.value,
        opponentArchetype: value === "unknown" ? null : value,
      });
    }),
  );
}

function DeckEditor({
  baselines,
  detail,
  profiles,
}: {
  readonly baselines: readonly MatchupBaselineDoc[];
  readonly detail: DeckDetailData;
  readonly profiles: readonly ArchetypeProfileDoc[];
}) {
  const { allDecks, currentVersion, deck, games } = detail;
  const deckId = deck.id;
  const navigate = useNavigate();
  const { revalidate } = useRevalidator();
  const [showAddGame, setShowAddGame] = useState(false);
  const [ambiguousPlayers, setAmbiguousPlayers] = useState<null | {
    readonly names: readonly string[];
    readonly rawLog: string;
  }>(null);
  const [addGameError, setAddGameError] = useState<null | string>(null);
  const [isDeleting, setIsDeleting] = useState<null | string>(null);
  const [isAddingGame, setIsAddingGame] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<null | string>(null);
  const notify = useNotify();

  const lineage = resolveLineage(deck.id, allDecks);
  const lineageDeckIds = new Set(lineage.decks.map((lineageDeck) => lineageDeck.id));
  const matchupRows = buildMatchupDossier({
    baselines,
    deckArchetype: deck.archetype,
    games: games.filter((game) => lineageDeckIds.has(game.deckId)),
  });

  const handleAddGame = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsAddingGame(true);
    setAddGameError(null);
    const form = new FormData(e.currentTarget);
    const rawLog = String(form.get("rawLog") ?? "");
    if (rawLog.trim().length === 0) { setIsAddingGame(false); return; }

    const parsed = await Effect.runPromise(parseBattleLog(rawLog));
    const detected = detectPlayers(parsed);
    if (Either.isLeft(detected)) {
      if (detected.left.reason === "ambiguous") {
        setAmbiguousPlayers({ names: collectPlayerNamesForPicker(parsed), rawLog });
      } else {
        setAmbiguousPlayers(null);
        setAddGameError("That game log couldn't be parsed for player names. Check that it includes both player names, then try again.");
      }
      setIsAddingGame(false);
      return;
    }

    const game = await addGame({
      deckId: deck.id,
      deckVersionId: deck.currentVersionId,
      localPlayerName: detected.right.localPlayerName,
      opponentName: detected.right.opponentName,
      profiles,
      rawLog,
    });
    setAddGameError(null);
    setAmbiguousPlayers(null);
    void navigate(`/toolbelt/workshop/${deckId}/${game.id}`);
  };

  const handleResolveAmbiguous = async (localPlayerName: string) => {
    if (ambiguousPlayers === null) return;
    const opponentName = ambiguousPlayers.names.find((name) => name !== localPlayerName) ?? "Unknown opponent";
    const game = await addGame({
      deckId: deck.id,
      deckVersionId: deck.currentVersionId,
      localPlayerName,
      opponentName,
      profiles,
      rawLog: ambiguousPlayers.rawLog,
    });
    setAddGameError(null);
    setAmbiguousPlayers(null);
    void navigate(`/toolbelt/workshop/${deckId}/${game.id}`);
  };

  const handleDeleteGame = async (id: string) => {
    setIsDeleting(id);
    await deleteGame(id);
    await revalidate();
    setIsDeleting(null);
    notify("Game deleted", { type: "success" });
  };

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
        currentVersion={currentVersion}
        deck={deck}
        key={`${deck.currentVersionId}:${String(deck.updatedAt)}`}
        onSaved={() => notify("Deck saved", { type: "success" })}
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
          <h2 className="text-2xl font-bold">Games ({games.length})</h2>
          <Button
            onClick={() => setShowAddGame((v) => !v)}
            type="button"
          >
            <Plus className="h-4 w-4" />
            Add game
          </Button>
        </div>

        {showAddGame && (
          <form className="space-y-4 mb-6 rounded-xl border border-border/50 bg-surface-raised p-6" onSubmit={handleAddGame}>
            <Field htmlFor="raw-log" label="Paste game log">
              <Textarea
                className="font-mono text-xs"
                id="raw-log"
                name="rawLog"
                placeholder="Setup&#10;X chose tails for the opening coin flip."
                required
                rows={10}
              />
            </Field>
            {ambiguousPlayers !== null && (
              <Callout title="Which player are you?" variant="caution">
                <div className="mt-3 flex flex-wrap gap-2">
                  {ambiguousPlayers.names.map((name) => (
                    <Button
                      key={name}
                      onClick={() => void handleResolveAmbiguous(name)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      {name}
                    </Button>
                  ))}
                </div>
              </Callout>
            )}
            {addGameError !== null && (
              <Callout title="Could not parse game log" variant="critical">
                {addGameError}
              </Callout>
            )}
            <Button isLoading={isAddingGame} type="submit">
              {isAddingGame ? "Parsing…" : "Parse & save"}
            </Button>
          </form>
        )}

        {games.length === 0 ? (
          <EmptyState
            className="rounded-xl border border-border/30 bg-surface-raised/50"
            title="No games saved yet"
          />
        ) : (
          <ul className="space-y-3">
            {games.map((game) => (
              <li
                className="group flex items-center justify-between rounded-xl border border-border/50 bg-surface-raised p-4 hover:border-brand/50 transition-colors"
                key={game.id}
              >
                <Link className="flex-1 min-w-0" to={`/toolbelt/workshop/${deck.id}/${game.id}`}>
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
                    onChange={(val) => void confirmOpponentArchetype(game.id, val).then(() => revalidate())}
                    profiles={profiles}
                    value={game.opponentArchetype ?? game.opponentArchetypeDetected ?? "unknown"}
                  />
                </div>
                <Button
                  aria-label="Delete game"
                  className="text-content-subtle hover:bg-status-critical/10 hover:text-status-critical"
                  isLoading={isDeleting === game.id}
                  onClick={() => setPendingDeleteId(game.id)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  {isDeleting === game.id ? null : <Trash2 className="h-4 w-4" />}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        confirmLabel="Delete game"
        description="This will permanently remove the game from your workshop. This cannot be undone."
        destructive
        onConfirm={() => {
          if (pendingDeleteId !== null) void handleDeleteGame(pendingDeleteId);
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
  currentVersion,
  deck,
  onSaved,
  profiles,
}: {
  readonly currentVersion: DeckVersion | null;
  readonly deck: Deck;
  readonly onSaved: () => void;
  readonly profiles: readonly ArchetypeProfileDoc[];
}) {
  const { revalidate } = useRevalidator();
  const [formName, setFormName] = useState(deck.name);
  const [formDecklist, setFormDecklist] = useState(
    currentVersion ? serializeDecklist(currentVersion.decklist) : "",
  );
  const [formNotes, setFormNotes] = useState(deck.notes);
  const [formArchetype, setFormArchetype] = useState(deck.archetype ?? "");
  const [isSaving, setIsSaving] = useState(false);

  const handleSaveDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    await saveDeck(deck, formName, formNotes, formDecklist, formArchetype);
    await revalidate();
    setIsSaving(false);
    onSaved();
  };

  return (
    <form className="space-y-4 mb-10" onSubmit={handleSaveDeck}>
      <Field htmlFor="deck-name" label="Deck name">
        <Input
          id="deck-name"
          onChange={(e) => setFormName(e.target.value)}
          value={formName}
        />
      </Field>
      {currentVersion ? (
        <div>
          <p className="mb-2 text-sm font-medium text-content-secondary">Card preview</p>
          <DeckList decklist={currentVersion.decklist} />
        </div>
      ) : null}
      <Field htmlFor="deck-list" label="Decklist (paste TCG Live export)">
        <Textarea
          className="font-mono"
          id="deck-list"
          onChange={(e) => setFormDecklist(e.target.value)}
          rows={12}
          value={formDecklist}
        />
      </Field>
      <Field htmlFor="deck-notes" label="Notes">
        <Textarea
          id="deck-notes"
          onChange={(e) => setFormNotes(e.target.value)}
          rows={4}
          value={formNotes}
        />
      </Field>
      <Field htmlFor="deck-archetype" label="Archetype">
        <ArchetypeSelect
          id="deck-archetype"
          onChange={setFormArchetype}
          profiles={profiles}
          value={formArchetype}
        />
      </Field>
      <Button isLoading={isSaving} type="submit">
        {isSaving ? "Saving…" : "Save deck"}
      </Button>
    </form>
  );
}

async function deleteGame(id: string): Promise<void> {
  await runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      yield* store.deleteGame(id);
    }),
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

async function saveDeck(
  deck: Deck,
  name: string,
  notes: string,
  decklistText: string,
  archetype: string,
): Promise<void> {
  const now = Date.now();
  const versionId = `version-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const nextDeck: Deck = {
    ...deck,
    archetype: archetype.trim() || null,
    currentVersionId: versionId,
    name: name.trim() || "Untitled deck",
    notes,
    updatedAt: now,
  };
  return runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      yield* store.saveDeckVersion({
        changeNote: "browser workshop save",
        createdAt: now,
        deckId: deck.id,
        decklist: toDecklist(parseDecklist(decklistText)),
        id: versionId,
      });
      yield* store.saveDeck(nextDeck);
    }),
  );
}
