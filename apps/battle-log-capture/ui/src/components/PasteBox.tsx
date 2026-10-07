import { Button, Callout, Field, Panel, Textarea } from "@pokedojo/ui";
import { useReducer, useRef } from "react";

import { actionForOutcome, initialPaste, isBlank, pasteReducer } from "../lib/paste-box";
import { submitBattleLog } from "../lib/tauri";
import { useOverlayState } from "../lib/use-overlay-state";

const TEXTAREA_ID = "battle-log";

export function PasteBox() {
  const [model, dispatch] = useReducer(pasteReducer, initialPaste);
  const { error: bridgeError, state } = useOverlayState();
  // Classify outcomes against the state when the response arrives, not when Save was clicked.
  const stateRef = useRef<null | string>(null);
  stateRef.current = state;

  const submit = () => {
    dispatch({ type: "submit" });
    if (isBlank(model.text)) return;
    submitBattleLog(model.text)
      .then((outcome) => dispatch(actionForOutcome(outcome, stateRef.current)))
      .catch((err: unknown) => dispatch({ message: String(err), type: "failed" }));
  };

  return (
    <Panel className="p-4">
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field
          description="In the game: Battle Log → Export, then paste here (⌘V)."
          error={model.error}
          htmlFor={TEXTAREA_ID}
          label="Save battle log"
        >
          <Textarea
            className="h-32 font-mono text-xs"
            disabled={model.submitting}
            id={TEXTAREA_ID}
            onChange={(event) => dispatch({ text: event.target.value, type: "edit" })}
            placeholder="Paste the exported battle log"
            value={model.text}
          />
        </Field>
        {bridgeError !== null ? <Callout variant="critical">{bridgeError}</Callout> : null}
        <Button isLoading={model.submitting} size="sm" type="submit">
          Save
        </Button>
      </form>
    </Panel>
  );
}
