import type { ArchetypeProfileDoc, MatchupBaselineDoc } from "@pokedojo/db";
import type { CardFunctionResult } from "@pokedojo/logic";
import type { Deck, Game } from "@pokedojo/types";
import type { Key } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer, FormatWindowQueriesLayer, MatchupBaselineQueries, MatchupBaselineQueriesLayer } from "@pokedojo/db";
import {
  addPrinting,
  buildMatchupDossier,
  cloneDecklist,
  copyLimitForName,
  decklistsEqual,
  formatCandidates,
  normalizeRulesetRef,
  parseDecklist,
  resolveLineage,
  rulesetLabel,
  sectionForCategory,
  serializeDecklist,
  toDecklist,
} from "@pokedojo/logic";
import { isKnownRulesetId } from "@pokedojo/types";
import { Badge, Button, Callout, ConfirmDialog, Dialog, EmptyState, Field, Input, Tab, TabList, TabPanel, Tabs, Textarea } from "@pokedojo/ui";
import { Effect, Schema } from "effect";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, redirect, useBlocker, useFetcher, useLoaderData, useSearchParams } from "react-router";

import type { DeckDraft, EditorMode } from "~/features/workshop/builder/draft";
import type { DeckMetadataValue } from "~/features/workshop/DeckMetadataFields";
import type { CurrentFormatWindow, DeckDetail as DeckDetailData } from "~/features/workshop/loaders";
import type { ActionResult } from "~/lib/workshop.server";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { AddGameForm } from "~/features/workshop/AddGameForm";
import { ArchetypeSelect } from "~/features/workshop/ArchetypeSelect";
import { BuilderDecklist } from "~/features/workshop/builder/BuilderDecklist";
import { BuilderSearchPanel } from "~/features/workshop/builder/BuilderSearchPanel";
import { CopyListButton } from "~/features/workshop/builder/CopyListButton";
import { planDiscardDuringSave } from "~/features/workshop/builder/deck-route-state";
import { DeckReadinessSummary } from "~/features/workshop/builder/DeckReadinessSummary";
import {
  createDeckDraft,
  isDeckDraftDirty,
  isStandardRuleset,
  saveDecklistText,
  visibleEditorMode,
} from "~/features/workshop/builder/draft";
import { PasteDecklistDialog } from "~/features/workshop/builder/PasteDecklistDialog";
import { trackBuilderCardAdd } from "~/features/workshop/builder/search-analytics";
import { DeckMetadataFields } from "~/features/workshop/DeckMetadataFields";
import { loadCurrentFormatWindow, loadDeckDetail } from "~/features/workshop/loaders";
import { MatchupTable } from "~/features/workshop/MatchupTable";
import { addGame, confirmOpponentArchetype, deleteGame, saveDeck } from "~/features/workshop/mutations";
import { useWorkspaceSession } from "~/features/workshop/useWorkspaceSession";
import { WorkspaceGate } from "~/features/workshop/WorkspaceGate";
import { isEnabled } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { useNotify } from "~/lib/notify";
import { requireFormData } from "~/lib/request-body";
import { runLoader } from "~/lib/run-effect";
import { authorizeMutation, decodeForm, failure, loadWorkspace, MAX_MUTATION_BODY_BYTES, respond, runMutation } from "~/lib/workshop.server";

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
  const form = await requireFormData(request, MAX_MUTATION_BODY_BYTES);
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
  const { baselines, candidateFormats, cardSearchEnabled, currentFormatWindow, detail, profiles, sessionUid } =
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
      cardSearchEnabled={cardSearchEnabled}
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
  const [{ baselines, profiles }, currentFormatWindow, cardSearchEnabled] = await runLoader(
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
        Effect.promise(() => isEnabled("card-search", request)),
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
  return { baselines, candidateFormats, cardSearchEnabled, currentFormatWindow, detail, profiles, sessionUid };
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
  cardSearchEnabled,
  currentFormatWindow,
  detail,
  profiles,
}: {
  readonly baselines: readonly MatchupBaselineDoc[];
  readonly candidateFormats: readonly string[];
  readonly cardSearchEnabled: boolean;
  readonly currentFormatWindow: CurrentFormatWindow;
  readonly detail: DeckDetailData;
  readonly profiles: readonly ArchetypeProfileDoc[];
}) {
  const { allDecks, currentVersion, deck, games } = detail;
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedTab = searchParams.get("tab") === "track" ? "track" : "build";

  const baselineKey = `${deck.currentVersionId}:${String(deck.updatedAt)}`;
  const [seedKey, setSeedKey] = useState(baselineKey);
  const [baseline, setBaseline] = useState({ deck, version: currentVersion });
  const [draft, setDraft] = useState<DeckDraft>(() => createDeckDraft(deck, currentVersion));
  const [editorIntent, setEditorIntent] = useState<EditorMode>(() =>
    cardSearchEnabled && isStandardRuleset(deck.ruleset) ? "builder" : "paste",
  );
  const [showAddGame, setShowAddGame] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<null | string>(null);
  const [pendingTab, setPendingTab] = useState<"build" | "track" | null>(null);
  const [pendingPasteText, setPendingPasteText] = useState<null | string>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [mobileDeckOpen, setMobileDeckOpen] = useState(false);
  const [builderNotice, setBuilderNotice] = useState<null | string>(null);
  const notify = useNotify();
  const deleteFetcher = useFetcher<ActionResult<void>>();
  const saveFetcher = useFetcher<ActionResult<Deck>>();
  const pendingContinueRef = useRef<(() => void) | null>(null);
  const pendingSaveRef = useRef<null | { decklistText: string; draftSnapshot: DeckDraft; effectiveMode: EditorMode }>(null);
  const [searchDisabled, setSearchDisabled] = useState(false);
  const [optimisticBaselineKey, setOptimisticBaselineKey] = useState<null | string>(null);
  const [pendingDiscardTab, setPendingDiscardTab] = useState<"build" | "track" | null>(null);
  const [metadataResetSignal, setMetadataResetSignal] = useState(0);

  // Reseed the draft when the saved baseline changes (after a successful save).
  const saveCompleting =
    saveFetcher.state !== "idle" ||
    (saveFetcher.data?.ok === true && pendingSaveRef.current !== null);
  if (seedKey !== baselineKey) {
    setSeedKey(baselineKey);
    if (!saveCompleting && baselineKey !== optimisticBaselineKey) {
      setBaseline({ deck, version: currentVersion });
      setDraft(createDeckDraft(deck, currentVersion));
      setEditorIntent(cardSearchEnabled && isStandardRuleset(deck.ruleset) ? "builder" : "paste");
      setMetadataResetSignal((value) => value + 1);
    }
  }

  const effectiveEnabled = cardSearchEnabled && !searchDisabled;
  const effectiveMode = visibleEditorMode(effectiveEnabled, draft.ruleset, editorIntent);
  const dirty = isDeckDraftDirty(draft, baseline.deck, baseline.version, effectiveMode);
  const blocker = useBlocker(dirty);
  const unsavedOpen = pendingTab !== null || blocker.state === "blocked";

  // Hide the game while its delete is in flight; the list reconciles on revalidation.
  const deletingId = deleteFetcher.state !== "idle" ? deleteFetcher.formData?.get("gameId") : null;
  const visibleGames = games.filter((game) => game.id !== deletingId);
  const deleteError = deleteFetcher.state === "idle" && deleteFetcher.data?.ok === false ? deleteFetcher.data.error : null;
  const saveError = saveFetcher.state === "idle" && saveFetcher.data?.ok === false ? saveFetcher.data.error : null;
  const saveField = saveFetcher.state === "idle" && saveFetcher.data?.ok === false ? saveFetcher.data.field : undefined;
  const saveFieldErrors =
    saveField === "format" && saveError !== null
      ? { format: saveError }
      : saveField === "rulesetId" && saveError !== null
        ? { rulesetId: saveError }
        : saveField === "rulesetLabel" && saveError !== null
          ? { rulesetLabel: saveError }
          : {};
  const isSaving = saveFetcher.state !== "idle";

  useEffect(() => {
    if (deleteFetcher.state === "idle" && deleteFetcher.data?.ok === true) {
      notify("Game deleted", { type: "success" });
    }
  }, [deleteFetcher.data, deleteFetcher.state, notify]);

  useEffect(() => {
    if (saveFetcher.state === "idle" && saveFetcher.data?.ok === true) {
      notify("Deck saved", { type: "success" });
      const savedDeck = saveFetcher.data.value;
      const snapshot = pendingSaveRef.current;
      if (snapshot === null) return;
      // Build the new baseline from the snapshot, not the live draft.
      const savedVersion = {
        changeNote: null,
        createdAt: savedDeck.updatedAt,
        deckId: savedDeck.id,
        decklist: toDecklist(parseDecklist(snapshot.decklistText)),
        id: savedDeck.currentVersionId,
      };
      setOptimisticBaselineKey(`${savedDeck.currentVersionId}:${savedDeck.updatedAt}`);
      setBaseline({ deck: savedDeck, version: savedVersion });
      // Compare the live draft with the snapshot: if equal, reseed from the new baseline (clean);
      // if different (edits during flight), keep the live draft unchanged so it stays dirty against
      // the new baseline and the unsaved guard still applies.
      const liveDecklist =
        effectiveMode === "builder" ? draft.decklist : toDecklist(parseDecklist(draft.pasteText));
      const liveRoundTrip = toDecklist(parseDecklist(serializeDecklist(liveDecklist)));
      const snapshotRoundTrip = toDecklist(
        parseDecklist(serializeDecklist(toDecklist(parseDecklist(snapshot.decklistText)))),
      );
      const liveRuleset = normalizeRulesetRef(draft.ruleset);
      const snapRuleset = normalizeRulesetRef(snapshot.draftSnapshot.ruleset);
      const metadataEqual =
        draft.name === snapshot.draftSnapshot.name &&
        draft.notes === snapshot.draftSnapshot.notes &&
        draft.archetype === snapshot.draftSnapshot.archetype &&
        (draft.format ?? "") === (snapshot.draftSnapshot.format ?? "") &&
        liveRuleset.id === snapRuleset.id &&
        liveRuleset.label === snapRuleset.label &&
        draft.pasteText === snapshot.draftSnapshot.pasteText;
      const clean = metadataEqual && decklistsEqual(liveRoundTrip, snapshotRoundTrip);
      pendingSaveRef.current = null;
      if (clean) {
        setDraft(createDeckDraft(savedDeck, savedVersion));
        setMetadataResetSignal((value) => value + 1);
        setEditorIntent(cardSearchEnabled && isStandardRuleset(savedDeck.ruleset) ? "builder" : "paste");
        const proceed = pendingContinueRef.current;
        const pendingTabCapture = pendingTab;
        pendingContinueRef.current = null;
        if (proceed !== null) {
          proceed();
        } else if (pendingTabCapture !== null) {
          setPendingTab(null);
          setPendingDiscardTab(pendingTabCapture);
        } else if (blocker.state === "blocked") {
          blocker.proceed();
        }
      } else {
        // Edits during flight: keep the live draft unchanged and dirty; do not navigate away.
        pendingContinueRef.current = null;
        setEditorIntent(cardSearchEnabled && isStandardRuleset(savedDeck.ruleset) ? "builder" : "paste");
      }
    }
    if (saveFetcher.state === "idle" && saveFetcher.data?.ok === false) {
      pendingContinueRef.current = null;
      pendingSaveRef.current = null;
    }
    // draft/effectiveMode are read at save-completion time for the new baseline.
  }, [saveFetcher.data, saveFetcher.state, notify, pendingSaveRef]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const lineage = resolveLineage(deck.id, allDecks);
  const lineageDeckIds = new Set(lineage.decks.map((lineageDeck) => lineageDeck.id));
  const matchupRows = buildMatchupDossier({
    baselines,
    deckArchetype: deck.archetype,
    games: games.filter((game) => lineageDeckIds.has(game.deckId)),
  });

  const parsedPaste = parseDecklist(draft.pasteText);
  const visibleDecklist = effectiveMode === "builder" ? draft.decklist : toDecklist(parsedPaste);
  const pasteNotice = !effectiveEnabled
    ? "Card search is unavailable right now. Paste a TCG Live export to edit this deck."
    : !isStandardRuleset(draft.ruleset)
      ? "Card search is Standard-only for now. Paste a TCG Live export to edit this deck."
      : parsedPaste.errors.length > 0
        ? "That pasted list has errors. Fix them below, then save."
        : null;

  const setTab = (tab: "build" | "track") => {
    const next = new URLSearchParams(searchParams);
    if (tab === "track") next.set("tab", "track");
    else next.delete("tab");
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    if (pendingDiscardTab === null || dirty) return;
    const next = new URLSearchParams(searchParams);
    if (pendingDiscardTab === "track") next.set("tab", "track");
    else next.delete("tab");
    setPendingDiscardTab(null);
    setSearchParams(next, { replace: true });
  }, [dirty, pendingDiscardTab, searchParams, setSearchParams]);

  const handleTabChange = (key: Key) => {
    const nextTab = String(key) === "track" ? "track" : "build";
    if (nextTab === selectedTab) return;
    if (dirty) {
      setPendingTab(nextTab);
      return;
    }
    setTab(nextTab);
  };

  const closeUnsaved = () => {
    pendingContinueRef.current = null;
    setPendingTab(null);
    if (blocker.state === "blocked") blocker.reset();
  };

  const discardAndContinue = () => {
    const plan = planDiscardDuringSave({ isSaving, pendingTab });
    if (plan.clearPendingContinue) pendingContinueRef.current = null;
    if (plan.clearPendingDiscardTab) setPendingDiscardTab(null);
    if (plan.clearPendingTab) setPendingTab(null);
    if (plan.resetBlockedBlocker && blocker.state === "blocked") blocker.reset();
    if (!plan.applyDraft) return;
    setDraft(createDeckDraft(baseline.deck, baseline.version));
    setMetadataResetSignal((value) => value + 1);
    setEditorIntent(
      cardSearchEnabled && baseline.deck.ruleset && isStandardRuleset(baseline.deck.ruleset)
        ? "builder"
        : "paste",
    );
    if (blocker.state === "blocked") blocker.proceed();
    else if (plan.navigateTab !== null) setPendingDiscardTab(plan.navigateTab);
  };

  const buildSaveFormData = (draftSnapshot: DeckDraft, mode: EditorMode): FormData => {
    const form = new FormData();
    form.set("intent", "save-deck");
    form.set("name", draftSnapshot.name);
    form.set("notes", draftSnapshot.notes);
    form.set("archetype", draftSnapshot.archetype);
    form.set("decklistText", saveDecklistText(draftSnapshot, mode));

    const rulesetId = draftSnapshot.ruleset.id.toLowerCase();
    if (isKnownRulesetId(rulesetId)) {
      form.set("ruleset", rulesetId);
    } else {
      form.set("ruleset", "__open");
      form.set("rulesetId", draftSnapshot.ruleset.id);
      form.set("rulesetLabel", draftSnapshot.ruleset.label ?? "");
    }

    const knownNonStandard = isKnownRulesetId(rulesetId) && rulesetId !== "standard";
    if (knownNonStandard) {
      form.set("format", "");
    } else if (draftSnapshot.format === null) {
      form.set("format", "");
    } else {
      const currentLabel = currentFormatWindow.window?.label ?? null;
      const options = [currentLabel, ...candidateFormats, deck.format].filter(
        (label): label is string => label !== null && label !== "",
      );
      if (options.includes(draftSnapshot.format)) {
        form.set("format", draftSnapshot.format);
      } else {
        form.set("format", "__custom");
        form.set("customFormat", draftSnapshot.format);
      }
    }
    return form;
  };

  const submitSave = (continueAfter?: () => void) => {
    const decklistText = saveDecklistText(draft, effectiveMode);
    const draftSnapshot: DeckDraft = {
      archetype: draft.archetype,
      decklist: cloneDecklist(draft.decklist),
      format: draft.format,
      name: draft.name,
      notes: draft.notes,
      pasteText: draft.pasteText,
      ruleset: draft.ruleset,
    };
    pendingSaveRef.current = { decklistText, draftSnapshot, effectiveMode };
    pendingContinueRef.current = continueAfter ?? null;
    void saveFetcher.submit(buildSaveFormData(draftSnapshot, effectiveMode), { method: "post" });
  };

  const continueAfterSave = () => {
    const tab = pendingTab;
    setPendingTab(null);
    if (blocker.state === "blocked") blocker.proceed();
    else if (tab !== null) setPendingDiscardTab(tab);
  };

  const updateMetadata = (next: DeckMetadataValue) => {
    const wasStandard = isStandardRuleset(draft.ruleset);
    const nextStandard = isStandardRuleset(next.ruleset);
    const currentMode = visibleEditorMode(effectiveEnabled, draft.ruleset, editorIntent);
    let nextDraft: DeckDraft = { ...draft, format: next.format, ruleset: next.ruleset };
    if (wasStandard && !nextStandard) {
      if (currentMode === "builder") {
        nextDraft = { ...nextDraft, pasteText: serializeDecklist(draft.decklist) };
      } else {
        // Visible editor is already "paste" — preserve pasteText verbatim;
        // do not overwrite it with a serialized decklist.
      }
      setEditorIntent("paste");
    } else if (!wasStandard && nextStandard) {
      const parsed = parseDecklist(nextDraft.pasteText);
      if (cardSearchEnabled && parsed.errors.length === 0) {
        nextDraft = { ...nextDraft, decklist: toDecklist(parsed) };
        setEditorIntent("builder");
      } else {
        setEditorIntent("paste");
      }
    }
    setDraft(nextDraft);
  };

  const handleAdd = (result: CardFunctionResult) => {
    const sectionType = sectionForCategory(result.category);
    const outcome = addPrinting(draft.decklist, {
      addable: result.printing.addable && sectionType !== null,
      name: result.name,
      ...(result.printing.unaddableReason === undefined ? {} : { reason: result.printing.unaddableReason }),
      ref: result.printing.ref,
      sectionType,
    });
    trackBuilderCardAdd(outcome.outcome);
    if (outcome.outcome === "added" || outcome.outcome === "incremented") {
      setBuilderNotice(null);
      setDraft({ ...draft, decklist: outcome.decklist });
    } else if (outcome.outcome === "copy-limit") {
      setBuilderNotice(`${result.name} is already at the ${String(copyLimitForName(result.name) ?? 4)}-copy limit.`);
    } else {
      setBuilderNotice("That printing can't be added to a decklist export.");
    }
  };

  const applyPaste = (text: string) => {
    const parsed = parseDecklist(text);
    if (parsed.errors.length > 0) return;
    setDraft({ ...draft, decklist: toDecklist(parsed), pasteText: text });
    setBuilderNotice(null);
  };

  const handlePasteImport = (text: string) => {
    if (dirty) {
      setPendingPasteText(text);
      return;
    }
    applyPaste(text);
  };

  const totalCards =
    effectiveMode === "builder"
      ? draft.decklist.sections.reduce(
          (sum, section) => sum + section.entries.reduce((count, entry) => count + entry.count, 0),
          0,
        )
      : parsedPaste.computedTotal;

  return (
    <div className="container mx-auto max-w-6xl px-6 py-12">
      <Link
        className="inline-flex items-center gap-1 text-sm text-content-subtle hover:text-brand mb-4"
        to="/toolbelt/workshop"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to workshop
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{draft.name || deck.name}</h1>
          <p className="mt-1 text-sm text-content-subtle">
            {rulesetLabel(draft.ruleset)}
            {draft.format !== null ? ` · ${draft.format}` : ""} · {totalCards}/60 cards
          </p>
        </div>
        <Badge variant={dirty ? "brand" : "secondary"}>
          {isSaving ? "Saving…" : dirty ? "Unsaved changes" : "Saved"}
        </Badge>
      </div>

      <Tabs onSelectionChange={handleTabChange} selectedKey={selectedTab}>
        <TabList aria-label="Deck sections">
          <Tab id="build">Build</Tab>
          <Tab id="track">Track</Tab>
        </TabList>

        <TabPanel className="overflow-visible" id="build">
          <div className={`space-y-6 pt-6 ${effectiveMode === "builder" ? "pb-28 lg:pb-0" : ""}`}>
            <Field htmlFor="deck-name" label="Deck name">
              <Input
                id="deck-name"
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                value={draft.name}
              />
            </Field>
            <DeckMetadataFields
              candidateFormats={candidateFormats}
              currentWindow={currentFormatWindow}
              disabled={isSaving}
              existingFormat={deck.format}
              fieldErrors={saveFieldErrors}
              onChange={updateMetadata}
              resetSignal={metadataResetSignal}
              value={{ format: draft.format, ruleset: draft.ruleset }}
            />

            {effectiveMode === "builder" ? (
              <>
                <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
                  {!mobileDeckOpen ? (
                    <div
                      className="hidden overflow-y-auto rounded-lg bg-background lg:sticky lg:top-20 lg:z-10 lg:block lg:max-h-[calc(100vh-6rem)] lg:self-start"
                      data-testid="builder-decklist-column"
                    >
                      <BuilderDecklist
                        copyText={saveDecklistText(draft, "builder")}
                        decklist={draft.decklist}
                        onChange={(decklist) => setDraft({ ...draft, decklist })}
                        onPaste={() => setPasteOpen(true)}
                      />
                    </div>
                  ) : null}
                  <div className="space-y-6" data-testid="builder-search-column">
                    <BuilderSearchPanel
                      draftDecklist={draft.decklist}
                      onAdd={handleAdd}
                      onDisabled={() => {
                        if (effectiveMode === "builder") {
                          setDraft((prev) => ({ ...prev, pasteText: serializeDecklist(prev.decklist) }));
                          setEditorIntent("paste");
                        }
                        setSearchDisabled(true);
                      }}
                    />
                    {builderNotice !== null ? (
                      <Callout title="Couldn't add that card" variant="caution">
                        {builderNotice}
                      </Callout>
                    ) : null}
                  </div>
                </div>
                <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-4 py-3 backdrop-blur lg:hidden">
                  <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-content-primary">{totalCards}/60 cards</span>
                    <Button onClick={() => setMobileDeckOpen(true)} type="button" variant="outline">
                      View deck
                    </Button>
                  </div>
                </div>
                <Dialog
                  footer={
                    <Button onClick={() => setMobileDeckOpen(false)} type="button" variant="outline">
                      Done
                    </Button>
                  }
                  onOpenChange={setMobileDeckOpen}
                  open={mobileDeckOpen}
                  size="lg"
                  title="Decklist"
                >
                  <BuilderDecklist
                    copyText={saveDecklistText(draft, "builder")}
                    decklist={draft.decklist}
                    onChange={(decklist) => setDraft({ ...draft, decklist })}
                    onPaste={() => {
                      setMobileDeckOpen(false);
                      setPasteOpen(true);
                    }}
                  />
                </Dialog>
              </>
            ) : (
              <>
                {pasteNotice !== null ? (
                  <Callout title="Paste editing" variant="info">
                    {pasteNotice}
                  </Callout>
                ) : null}
                <Field
                  error={saveField === "decklistText" ? saveError : undefined}
                  htmlFor="deck-list"
                  label="Decklist (paste TCG Live export)"
                >
                  <Textarea
                    className="font-mono"
                    id="deck-list"
                    onChange={(event) => {
                      const text = event.target.value;
                      if (
                        cardSearchEnabled &&
                        !searchDisabled &&
                        isStandardRuleset(draft.ruleset) &&
                        text.trim() !== ""
                      ) {
                        const parsed = parseDecklist(text);
                        if (parsed.errors.length === 0 && parsed.computedTotal > 0) {
                          setDraft({ ...draft, decklist: toDecklist(parsed), pasteText: text });
                          setEditorIntent("builder");
                          return;
                        }
                      }
                      setDraft({ ...draft, pasteText: text });
                    }}
                    rows={12}
                    value={draft.pasteText}
                  />
                </Field>
                <div className="flex justify-end">
                  <CopyListButton copyText={saveDecklistText(draft, "paste")} />
                </div>
                {parsedPaste.errors.length > 0 ? (
                  <Callout title="Couldn't read that list" variant="caution">
                    <ul className="list-disc space-y-1 pl-5">
                      {parsedPaste.errors.map((error) => (
                        <li key={`${error.line}-${error.rawLine}`}>
                          Line {error.line}: {error.message}
                        </li>
                      ))}
                    </ul>
                  </Callout>
                ) : null}
              </>
            )}

            <DeckReadinessSummary decklist={visibleDecklist} />

            <Field htmlFor="deck-notes" label="Notes">
              <Textarea
                id="deck-notes"
                onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
                rows={4}
                value={draft.notes}
              />
            </Field>
            <Field htmlFor="deck-archetype" label="Archetype">
              <ArchetypeSelect
                id="deck-archetype"
                onChange={(archetype) => setDraft({ ...draft, archetype })}
                profiles={profiles}
                value={draft.archetype}
              />
            </Field>

            {saveError !== null && saveField !== "format" && saveField !== "rulesetId" && saveField !== "rulesetLabel" ? (
              <Callout title="Couldn't save deck" variant="critical">
                {saveError}
              </Callout>
            ) : null}

            <div className="flex justify-end">
              <Button isLoading={isSaving} onClick={() => submitSave()} type="button">
                {isSaving ? "Saving…" : "Save deck"}
              </Button>
            </div>
          </div>
        </TabPanel>

        <TabPanel id="track">
          <div className="space-y-10 pt-6">
            <section>
              <div className="mb-4">
                <h2 className="text-2xl font-bold">Matchups</h2>
                <p className="text-sm text-content-subtle mt-1">Aggregated across this deck lineage.</p>
              </div>
              <MatchupTable deckId={deck.id} games={games} rows={matchupRows} />
            </section>

            <section>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-2xl font-bold">Games ({visibleGames.length})</h2>
                <Button onClick={() => setShowAddGame((v) => !v)} type="button">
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
            </section>
          </div>
        </TabPanel>
      </Tabs>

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

      <PasteDecklistDialog
        initialText={saveDecklistText(draft, effectiveMode)}
        onImport={handlePasteImport}
        onOpenChange={setPasteOpen}
        open={pasteOpen}
      />

      <ConfirmDialog
        cancelLabel="Cancel"
        confirmLabel="Replace draft"
        description="Pasting this list will replace the cards currently in the builder draft."
        onConfirm={() => {
          if (pendingPasteText !== null) applyPaste(pendingPasteText);
          setPendingPasteText(null);
        }}
        onOpenChange={(open) => {
          if (!open) setPendingPasteText(null);
        }}
        open={pendingPasteText !== null}
        title="Replace current draft?"
      />

      <Dialog
        footer={
          <>
            <Button className="whitespace-nowrap" onClick={closeUnsaved} type="button" variant="outline">
              Cancel
            </Button>
            <Button
              className="whitespace-nowrap"
              disabled={isSaving}
              onClick={discardAndContinue}
              type="button"
              variant="outline"
            >
              Discard and continue
            </Button>
            <Button className="whitespace-nowrap" isLoading={isSaving} onClick={() => submitSave(continueAfterSave)} type="button">
              Save and continue
            </Button>
          </>
        }
        onOpenChange={(open) => {
          if (!open) closeUnsaved();
        }}
        open={unsavedOpen}
        title="Unsaved changes"
      >
        <p className="text-sm text-content-secondary">
          You have unsaved deck changes. Save them before leaving Build, or discard them and continue.
        </p>
      </Dialog>
    </div>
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
