import { Button, Callout, Field, Textarea } from "@pokedojo/ui";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { actionForOutcome, initialTab, isBlank, tabReducer } from "../lib/capture-tab";
import {
  getCaptureState,
  OVERLAY_STATE_EVENT,
  type OverlayStateEvent,
  setTabExpanded,
  submitBattleLog,
} from "../lib/tauri";

const TEXTAREA_ID = "battle-log";

export function CaptureTab() {
  const [model, dispatch] = useReducer(tabReducer, initialTab);
  const [overlayState, setOverlayState] = useState<null | string>(null);
  const [bridgeError, setBridgeError] = useState<null | string>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Classify submit outcomes against the state when the response arrives, not when Save was clicked.
  const overlayStateRef = useRef<null | string>(null);
  overlayStateRef.current = overlayState;
  const expanded = model.phase !== "collapsed";

  useEffect(() => {
    getCaptureState()
      .then(setOverlayState)
      .catch((err: unknown) => setBridgeError(String(err)));
    const unlisten = listen<OverlayStateEvent>(OVERLAY_STATE_EVENT, (event) => setOverlayState(event.payload.state));
    unlisten.catch((err: unknown) => setBridgeError(String(err)));
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    setTabExpanded(expanded).catch((err: unknown) => setBridgeError(String(err)));
    if (expanded) textareaRef.current?.focus();
  }, [expanded]);

  // Close only collapses the tab; the shield has its own Skip.
  const close = useCallback(() => dispatch({ type: "collapse" }), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const submit = () => {
    dispatch({ type: "submit" });
    if (isBlank(model.text)) return;
    submitBattleLog(model.text)
      .then((outcome) => dispatch(actionForOutcome(outcome, overlayStateRef.current)))
      .catch((err: unknown) => dispatch({ message: String(err), type: "failed" }));
  };

  if (!expanded) {
    const tucked = overlayState === "Saved";
    return (
      <div className="flex h-screen w-screen">
        <Button
          aria-label="Save battle log"
          className="h-full w-full rounded-b-none"
          onClick={() => dispatch({ type: "expand" })}
          size="sm"
          variant={tucked ? "positive" : "brand"}
        >
          {tucked ? null : "Save battle log"}
        </Button>
      </div>
    );
  }

  return (
    <form
      className="flex h-screen w-screen flex-col gap-2 rounded-t-lg border border-border bg-surface-raised p-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-content-primary">Save battle log</h2>
        <Button onClick={close} size="sm" type="button" variant="ghost">
          Close
        </Button>
      </div>
      <Field
        className="min-h-0 flex-1"
        description="In the game: Battle Log → Export, then paste here (⌘V)."
        error={model.error}
        htmlFor={TEXTAREA_ID}
        label="Battle log"
      >
        <Textarea
          className="min-h-0 flex-1 font-mono text-xs"
          disabled={model.phase === "submitting"}
          id={TEXTAREA_ID}
          onChange={(event) => dispatch({ text: event.target.value, type: "edit" })}
          placeholder="Paste the exported battle log"
          ref={textareaRef}
          value={model.text}
        />
      </Field>
      {bridgeError !== null ? <Callout variant="critical">{bridgeError}</Callout> : null}
      <Button isLoading={model.phase === "submitting"} size="sm" type="submit">
        Save
      </Button>
    </form>
  );
}
