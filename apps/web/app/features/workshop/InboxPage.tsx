import { Badge, Button, Callout, Checkbox, ConfirmDialog, EmptyState, Field, Input, Select, Spinner } from "@pokedojo/ui";
import { ArrowLeft, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useFetcher, useFetchers } from "react-router";

import type { AssignSyncedLogOutcome } from "./assign-synced-logs";
import type { InboxActionData } from "./inbox-actions";
import type { InboxData, InboxDecklistResult, InboxDeckOption, InboxRow } from "./inbox-loader";
import type { WorkspaceSessionStatus } from "./useWorkspaceSession";

import { WorkspaceGate } from "./WorkspaceGate";

export const NEW_DECK = "__new__";

const formatSaved = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function InboxPage({ decks, rows, sessionStatus }: InboxData & { readonly sessionStatus: WorkspaceSessionStatus }) {
  return (
    <div className="container mx-auto max-w-4xl px-6 py-12">
      <Link className="inline-flex items-center gap-1 text-sm text-content-subtle hover:text-brand" to="/toolbelt/workshop">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Workshop
      </Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">Inbox</h1>
      <p className="mt-2 mb-8 text-content-subtle">Logs from PTCGL Tracker waiting for a deck.</p>
      <WorkspaceGate status={sessionStatus}>
        <InboxBody decks={decks} rows={rows} />
      </WorkspaceGate>
    </div>
  );
}

function InboxBody({ decks, rows }: InboxData) {
  const assignFetcher = useFetcher<InboxActionData>();
  const dismissFetcher = useFetcher<InboxActionData>();
  const fetchers = useFetchers();
  const submitting = submittingKeys(fetchers);
  const filing = fetchers.some((fetcher) => fetcher.state !== "idle");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [deckChoice, setDeckChoice] = useState(decks[0]?.id ?? NEW_DECK);
  const [deckName, setDeckName] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // A failed assign skips revalidation, so the deck it created is only known from its result.
  const [createdDeck, setCreatedDeck] = useState<InboxDeckOption | null>(null);
  const [seenAssignResult, setSeenAssignResult] = useState<InboxActionData | undefined>(undefined);
  const [pickedKeys, setPickedKeys] = useState<readonly string[]>([]);
  const [pickResults, setPickResults] = useState<ReadonlyMap<string, InboxActionData>>(new Map());
  const settlePick = useCallback(
    (logKey: string, result: InboxActionData | undefined) =>
      setPickResults((current) => {
        if (current.get(logKey) === result) return current;
        const next = new Map(current);
        if (result === undefined) next.delete(logKey);
        else next.set(logKey, result);
        return next;
      }),
    [],
  );

  const deckOptions = createdDeck === null || decks.some((deck) => deck.id === createdDeck.id) ? decks : [...decks, createdDeck];
  const visible = rows.filter((row) => !submitting.has(row.logKey));
  const selectedRows = visible.filter((row) => selected.has(row.logKey));
  const assignable = selectedRows.filter((row) => row.readable);
  const deckValue =
    deckChoice === NEW_DECK || deckOptions.some((deck) => deck.id === deckChoice) ? deckChoice : (deckOptions[0]?.id ?? NEW_DECK);

  const assignResult = assignFetcher.state === "idle" ? assignFetcher.data : undefined;
  if (assignResult !== seenAssignResult) {
    setSeenAssignResult(assignResult);
    const deckId = assignedDeckId(assignResult);
    // Point later assigns at the deck this one created, so a retry never makes a second deck.
    if (deckValue === NEW_DECK && deckId !== undefined) {
      if (assignResult?.ok === false && assignResult.createdDeck !== undefined) setCreatedDeck(assignResult.createdDeck);
      setDeckChoice(deckId);
      setDeckName("");
    }
  }
  const dismissResult = dismissFetcher.state === "idle" ? dismissFetcher.data : undefined;
  const picks = [...pickResults.values()];
  // A pick answers for one row, so its outcome replaces that row's bulk outcome.
  const outcomes = new Map([...outcomesOf(assignResult), ...picks.flatMap(outcomesOf)]);

  const toggle = (logKey: string, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(logKey);
      else next.delete(logKey);
      return next;
    });

  const submit = (fetcher: typeof assignFetcher, fields: Record<string, string>, keys: readonly string[]) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    for (const key of keys) form.append("logKey", key);
    void fetcher.submit(form, { method: "post" });
    setSelected(new Set());
  };

  const assign = () => {
    setPickResults(new Map());
    submit(
      assignFetcher,
      deckValue === NEW_DECK ? { deckName, intent: "assign-new-deck" } : { deckId: deckValue, intent: "assign" },
      assignable.map((row) => row.logKey),
    );
  };

  const picked = (logKey: string) => {
    setPickedKeys((current) => (current.includes(logKey) ? current : [...current, logKey]));
    toggle(logKey, false);
  };

  const allSelected = visible.length > 0 && selectedRows.length === visible.length;

  return (
    <div className="space-y-6">
      {pickedKeys.map((logKey) => (
        <PickWatcher key={logKey} logKey={logKey} onSettled={settlePick} />
      ))}
      <ResultCallouts assignResult={assignResult} decks={deckOptions} dismissResult={dismissResult} picks={picks} />
      {visible.length === 0 && filing ? (
        <div
          className="flex items-center justify-center gap-2 rounded-xl border border-border/30 bg-surface-raised/50 p-8 text-sm text-content-subtle"
          role="status"
        >
          <Spinner label="" size="sm" />
          Filing logs…
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          action={
            <Link className="font-medium text-brand hover:underline" to="/account/tracker">
              Connect PTCGL Tracker
            </Link>
          }
          className="rounded-xl border border-border/30 bg-surface-raised/50"
          description="Connect PTCGL Tracker to sync games automatically."
          title="Nothing waiting"
        />
      ) : (
        <>
          <div className="space-y-3 rounded-xl border border-border/50 bg-surface-raised p-4">
            <div className="flex flex-wrap items-end gap-3">
              <Field className="min-w-48 flex-1" htmlFor="inbox-deck" label="Deck">
                <Select id="inbox-deck" onChange={(event) => setDeckChoice(event.target.value)} value={deckValue}>
                  {deckOptions.map((deck) => (
                    <option key={deck.id} value={deck.id}>
                      {deck.name}
                    </option>
                  ))}
                  <option value={NEW_DECK}>New deck…</option>
                </Select>
              </Field>
              {deckValue === NEW_DECK ? (
                <Field className="min-w-48 flex-1" htmlFor="inbox-deck-name" label="New deck name">
                  <Input
                    id="inbox-deck-name"
                    maxLength={100}
                    onChange={(event) => setDeckName(event.target.value)}
                    placeholder="Optional"
                    value={deckName}
                  />
                </Field>
              ) : null}
              <Button disabled={assignable.length === 0} isLoading={assignFetcher.state !== "idle"} onClick={assign} type="button">
                Assign
              </Button>
              <Button
                disabled={selectedRows.length === 0}
                isLoading={dismissFetcher.state !== "idle"}
                onClick={() => setConfirmingDelete(true)}
                type="button"
                variant="outline"
              >
                <Trash2 aria-hidden="true" className="mr-2 h-4 w-4" />
                Delete
              </Button>
            </div>
            <Checkbox
              isIndeterminate={selectedRows.length > 0 && !allSelected}
              isSelected={allSelected}
              onChange={(on) => setSelected(on ? new Set(visible.map((row) => row.logKey)) : new Set())}
            >
              Select all
            </Checkbox>
            {assignable.length < selectedRows.length ? (
              <p className="text-sm text-content-subtle">Logs that can't be read yet are skipped when assigning. You can delete them.</p>
            ) : null}
          </div>
          <ul className="space-y-3">
            {visible.map((row) => (
              <InboxRowItem
                key={row.logKey}
                onPicked={picked}
                onToggle={(on) => toggle(row.logKey, on)}
                outcome={outcomes.get(row.logKey)}
                row={row}
                selected={selected.has(row.logKey)}
              />
            ))}
          </ul>
        </>
      )}
      <ConfirmDialog
        confirmLabel="Delete"
        description="Deleted logs won't come back, even if PTCGL Tracker sends them again."
        destructive
        onConfirm={() => {
          setConfirmingDelete(false);
          submit(dismissFetcher, { intent: "dismiss" }, selectedRows.map((row) => row.logKey));
        }}
        onOpenChange={setConfirmingDelete}
        open={confirmingDelete}
        title={`Delete ${plural(selectedRows.length, "log")}?`}
      />
    </div>
  );
}

const pickFetcherKey = (logKey: string) => `inbox-pick-${logKey}`;

function InboxRowItem({
  onPicked,
  onToggle,
  outcome: rowOutcome,
  row,
  selected,
}: {
  readonly onPicked: (logKey: string) => void;
  readonly onToggle: (on: boolean) => void;
  readonly outcome: RowOutcome | undefined;
  readonly row: InboxRow;
  readonly selected: boolean;
}) {
  // Keyed per row so concurrent picks on different rows don't cancel each other.
  const pickFetcher = useFetcher<InboxActionData>({ key: pickFetcherKey(row.logKey) });
  const decklistFetcher = useFetcher<InboxDecklistResult>({ key: `inbox-decklist-${row.logKey}` });
  const [showDecklist, setShowDecklist] = useState(false);
  const decklistId = `inbox-decklist-${row.logKey}`;
  const decklist = decklistFetcher.data !== undefined && "decklist" in decklistFetcher.data ? decklistFetcher.data.decklist : null;
  const decklistFailed = decklistFetcher.data !== undefined && "error" in decklistFetcher.data;
  const toggleDecklist = () => {
    const opening = !showDecklist;
    setShowDecklist(opening);
    if (opening && decklist === null && decklistFetcher.state === "idle") {
      void decklistFetcher.load(`/toolbelt/workshop/inbox-decklist?logKey=${encodeURIComponent(row.logKey)}`);
    }
  };
  const saved = formatSaved(row.savedAt);
  const pick = (deckId: string, localPlayerName: string) => {
    onPicked(row.logKey);
    const form = new FormData();
    form.set("deckId", deckId);
    form.set("intent", "assign");
    form.set("localPlayerName", localPlayerName);
    form.append("logKey", row.logKey);
    void pickFetcher.submit(form, { method: "post" });
  };
  const outcome = rowOutcome?.outcome;
  const label = row.readable
    ? `Select game vs ${row.opponentName ?? "unknown opponent"} on ${saved}`
    : `Select unreadable log from ${saved}`;

  return (
    <li className="rounded-xl border border-border/50 bg-surface-raised p-4">
      <div className="flex items-start gap-3">
        <Checkbox aria-label={label} className="mt-1" isSelected={selected} onChange={onToggle} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-content-primary">{row.opponentName ?? "Opponent unknown"}</span>
            {row.archetype !== null ? <Badge variant="outline">{row.archetype}</Badge> : null}
            {row.result === "win" ? <Badge variant="positive">Win</Badge> : null}
            {row.result === "loss" ? <Badge variant="critical">Loss</Badge> : null}
            {row.readable ? null : <Badge variant="caution">Can't read this log yet</Badge>}
          </div>
          <p className="flex flex-wrap gap-2 text-sm text-content-subtle">
            <span>{saved}</span>
            {row.deviceLabel !== null ? <span>{row.deviceLabel}</span> : null}
          </p>
        </div>
      </div>
      {row.deckHint !== null ? (
        <div className="mt-3 rounded-lg border border-border/30 bg-surface-sunken/40 p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-content-primary">Tracker deck hint</span>
            <Badge variant="outline">{row.deckHint.format}</Badge>
            {row.deckHint.archetype !== null ? <Badge variant="outline">{row.deckHint.archetype}</Badge> : null}
            {row.deckHint.hasDecklist ? (
              <Button
                aria-controls={decklistId}
                aria-expanded={showDecklist}
                isLoading={decklistFetcher.state !== "idle"}
                onClick={toggleDecklist}
                size="sm"
                type="button"
                variant="ghost"
              >
                {showDecklist ? "Hide decklist" : decklistFailed ? "Retry decklist" : "View decklist"}
              </Button>
            ) : null}
          </div>
          {row.deckHint.opponentArchetype !== null ? (
            <p className="mt-1 text-sm text-content-subtle">Opponent deck hint: {row.deckHint.opponentArchetype}</p>
          ) : null}
          {row.deckHint.hasDecklist ? (
            <div id={decklistId}>
              {showDecklist && decklistFetcher.state !== "idle" ? (
                <p className="mt-2 text-sm text-content-subtle">Loading decklist…</p>
              ) : null}
              {showDecklist && decklist !== null ? (
                <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-md border border-border/30 bg-surface-raised p-2 font-mono text-xs text-content-primary">
                  {decklist}
                </pre>
              ) : null}
              {showDecklist && decklistFailed ? (
                <Callout className="mt-2" variant="critical">
                  Couldn't load the decklist. Try again.
                </Callout>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {outcome?._tag === "ambiguous" && rowOutcome !== undefined ? (
        <Callout className="mt-3" title="Which player were you?" variant="caution">
          <div className="mt-3 flex flex-wrap gap-2">
            {outcome.names.map((name) => (
              <Button
                key={name}
                onClick={() => pick(rowOutcome.deckId, name)}
                size="sm"
                type="button"
                variant="outline"
              >
                {name}
              </Button>
            ))}
          </div>
        </Callout>
      ) : null}
      {outcome?._tag === "not-assignable" ? (
        <Callout className="mt-3" variant="caution">
          Couldn't assign this log. It may already be assigned or deleted, or it can't be read yet.
        </Callout>
      ) : null}
      {outcome?._tag === "failed" ? (
        <Callout className="mt-3" variant="critical">
          Couldn't save this log. Try again.
        </Callout>
      ) : null}
    </li>
  );
}

/** Keeps a row's pick fetcher alive after the row leaves the list, and reports its settled result. */
function PickWatcher({
  logKey,
  onSettled,
}: {
  readonly logKey: string;
  readonly onSettled: (logKey: string, result: InboxActionData | undefined) => void;
}) {
  const fetcher = useFetcher<InboxActionData>({ key: pickFetcherKey(logKey) });
  const result = fetcher.state === "idle" ? fetcher.data : undefined;
  useEffect(() => onSettled(logKey, result), [logKey, onSettled, result]);
  return null;
}

const assignedDeckId = (result: InboxActionData | undefined): string | undefined => {
  if (result === undefined) return undefined;
  if (!result.ok) return result.createdDeck?.id;
  return result.intent === "assign" ? result.deckId : undefined;
};

const outcomesOf = (result: InboxActionData | undefined) =>
  result?.ok === true && result.intent === "assign"
    ? result.outcomes.map((outcome): readonly [string, RowOutcome] => [outcome.logKey, { deckId: result.deckId, outcome }])
    : [];

interface RowOutcome {
  /** The deck the row was submitted to; a side pick re-submits to it. */
  readonly deckId: string;
  readonly outcome: AssignSyncedLogOutcome;
}

function ResultCallouts({
  assignResult,
  decks,
  dismissResult,
  picks,
}: {
  readonly assignResult: InboxActionData | undefined;
  readonly decks: readonly InboxDeckOption[];
  readonly dismissResult: InboxActionData | undefined;
  readonly picks: readonly InboxActionData[];
}) {
  const pickFailure = picks.findLast((pick) => !pick.ok);
  const assignedByDeck = new Map<string, number>();
  for (const result of [assignResult, ...picks]) {
    if (result?.ok !== true || result.intent !== "assign") continue;
    const count = result.outcomes.filter((outcome) => outcome._tag === "assigned").length;
    if (count > 0) assignedByDeck.set(result.deckId, (assignedByDeck.get(result.deckId) ?? 0) + count);
  }
  const assigned = [...assignedByDeck.values()].reduce((sum, count) => sum + count, 0);

  return (
    <>
      {assignResult?.ok === false ? (
        <Callout title="Couldn't assign logs" variant="critical">
          {assignResult.message}
        </Callout>
      ) : null}
      {pickFailure?.ok === false ? (
        <Callout title="Couldn't assign the log" variant="critical">
          {pickFailure.message}
        </Callout>
      ) : null}
      {dismissResult?.ok === false ? (
        <Callout title="Couldn't delete logs" variant="critical">
          {dismissResult.message}
        </Callout>
      ) : null}
      {assigned > 0 ? (
        <Callout title={`Assigned ${plural(assigned, "log")}`} variant="positive">
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {[...assignedByDeck.keys()].map((deckId) => (
              <Link className="font-medium text-brand hover:underline" key={deckId} to={`/toolbelt/workshop/${deckId}`}>
                Open {decks.find((deck) => deck.id === deckId)?.name ?? "deck"}
              </Link>
            ))}
          </span>
        </Callout>
      ) : null}
    </>
  );
}

/** Log keys of every in-flight Inbox submission; their rows are hidden until the list revalidates. */
function submittingKeys(fetchers: ReturnType<typeof useFetchers>): ReadonlySet<string> {
  return new Set(
    fetchers.flatMap((fetcher) =>
      (fetcher.formData?.getAll("logKey") ?? []).filter((value): value is string => typeof value === "string"),
    ),
  );
}
