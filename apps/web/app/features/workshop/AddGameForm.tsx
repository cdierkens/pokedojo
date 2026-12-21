import { Button, Callout, Field, Textarea } from "@pokedojo/ui";
import { Link, useFetcher } from "react-router";

import type { AddGameOutcome } from "~/features/workshop/mutations";
import type { ActionResult } from "~/lib/workshop.server";

import { track } from "~/lib/analytics";

/**
 * Paste-a-log form. The server detects players; when the log is ambiguous
 * it answers with the candidate names and the picker resubmits the same
 * log with the chosen local player. On success the action redirects to the
 * saved game; a log already in the workspace links to its existing game.
 */
export function AddGameForm() {
  const fetcher = useFetcher<ActionResult<AddGameOutcome>>();
  const isPending = fetcher.state !== "idle";
  const outcome = isPending ? undefined : fetcher.data;
  const ambiguousNames = outcome?.ok === true && outcome.value._tag === "ambiguous" ? outcome.value.names : null;
  const duplicate = outcome?.ok === true && outcome.value._tag === "duplicate" ? outcome.value : null;
  const error =
    outcome?.ok === false
      ? outcome.error
      : outcome?.ok === true && outcome.value._tag === "unparseable"
        ? "That game log couldn't be parsed for player names. Check that it includes both player names, then try again."
        : null;

  return (
    <fetcher.Form
      className="space-y-4 mb-6 rounded-xl border border-border/50 bg-surface-raised p-6"
      method="post"
      onSubmit={() => track("battle-log-upload")}
    >
      <Field htmlFor="raw-log" label="Paste game log">
        <Textarea
          className="font-mono text-xs"
          disabled={isPending}
          id="raw-log"
          name="rawLog"
          placeholder="Setup&#10;X chose tails for the opening coin flip."
          required
          rows={10}
        />
      </Field>
      {ambiguousNames !== null && (
        <Callout title="Which player are you?" variant="caution">
          <div className="mt-3 flex flex-wrap gap-2">
            {ambiguousNames.map((name) => (
              <Button
                key={name}
                onClick={(e) => {
                  const body = new FormData(e.currentTarget.form ?? undefined);
                  body.set("intent", "add-game");
                  body.set("localPlayerName", name);
                  void fetcher.submit(body, { method: "post" });
                }}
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
      {duplicate !== null && (
        <Callout title="This game is already in your Workshop" variant="info">
          <Link
            className="font-medium text-brand hover:underline"
            to={`/toolbelt/workshop/${duplicate.deckId}/${duplicate.gameId}`}
          >
            Open the existing game
          </Link>
        </Callout>
      )}
      {error !== null && (
        <Callout title="Could not save game" variant="critical">
          {error}
        </Callout>
      )}
      <Button isLoading={isPending} name="intent" type="submit" value="add-game">
        {isPending ? "Parsing…" : "Parse & save"}
      </Button>
    </fetcher.Form>
  );
}
