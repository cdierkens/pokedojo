import { Button, Callout, cn } from "@pokedojo/ui";
import { useCallback, useEffect, useRef, useState } from "react";

import { Hub } from "../components/Hub";
import { ENGAGED_GRACE_MS, nextDrawerOpen, shouldAutoClose } from "../lib/capture-drawer";
import { handleForState, isResultsState } from "../lib/capture-status";
import { setDrawerOpen } from "../lib/tauri";
import { useOverlayState } from "../lib/use-overlay-state";
import { useSettings } from "../lib/use-settings";
import { useStatusHistory } from "../lib/use-status-history";

/** Matches the panel's `duration-200` slide. */
const SLIDE_MS = 200;
/** After a clipboard auto-save the drawer closes itself unless the player engages with it. */
const AUTOSAVE_CLOSE_MS = 8000;

export function CaptureDrawer() {
  const { autosaved, error: bridgeError, state } = useOverlayState();
  const prompts = useSettings().settings?.prompt_after_match ?? true;
  const { error: historyError, history } = useStatusHistory();
  const [open, setOpen] = useState(false);
  const [focusPaste, setFocusPaste] = useState(false);
  // `mounted` renders the panel and `shown` slides it in. The window grows before the
  // slide-in and shrinks after the slide-out, so no transparent area blocks the game.
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState(false);
  const [resizeError, setResizeError] = useState<null | string>(null);
  // Time-boxed, not latched: see `shouldAutoClose`. A single stray click must not
  // disable auto-close for the rest of the drawer's life.
  const engagedAt = useRef<null | number>(null);
  const markEngaged = useCallback(() => {
    engagedAt.current = Date.now();
  }, []);
  const previousState = useRef<null | string>(null);

  useEffect(() => {
    if (state === null) return;
    const previous = previousState.current;
    previousState.current = state;
    setOpen((current) => nextDrawerOpen(previous, state, current, prompts, autosaved));
  }, [autosaved, prompts, state]);

  useEffect(() => {
    if (!open) {
      engagedAt.current = null;
      setFocusPaste(false);
    }
  }, [open]);

  // Arm the countdown on a clipboard auto-save. Deps deliberately exclude
  // `state`: the engine moves off "Saved" as soon as the shield is dismissed or
  // the match ends, and re-running this effect on that transition used to cancel
  // the timer mid-flight and strand the drawer open.
  const autoCloseArmed = useRef(false);
  useEffect(() => {
    if (shouldAutoClose({ autosaved, engaged: false, open, state })) {
      autoCloseArmed.current = true;
      return;
    }
    if (!open || !autosaved) autoCloseArmed.current = false;
  }, [autosaved, open, state]);

  useEffect(() => {
    if (!autoCloseArmed.current || !open) return;
    // Re-check on each tick rather than deciding once: an interaction inside the
    // grace window defers the close rather than cancelling it, so the drawer still
    // gets out of the way once the player stops touching it.
    let timer = 0;
    const tick = () => {
      const idle = shouldAutoClose(
        { autosaved, engaged: engagedAt.current !== null, interactedAtMs: engagedAt.current, open, state },
        { nowMs: Date.now() },
      );
      if (idle) {
        setOpen(false);
        return;
      }
      timer = window.setTimeout(tick, ENGAGED_GRACE_MS);
    };
    timer = window.setTimeout(tick, AUTOSAVE_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [autosaved, open, state]);

  useEffect(() => {
    if (open) {
      let cancelled = false;
      setMounted(true);
      setDrawerOpen(true)
        .then(() => {
          setResizeError(null);
          if (!cancelled) requestAnimationFrame(() => setShown(true));
        })
        .catch((err: unknown) => setResizeError(String(err)));
      return () => {
        cancelled = true;
      };
    }
    setShown(false);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setDrawerOpen(false)
        .then(() => setResizeError(null))
        .catch((err: unknown) => setResizeError(String(err)));
    }, SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!mounted) {
    const handle = handleForState(state);
    return (
      <div className="flex h-screen w-screen">
        <Button
          aria-label={`${handle.label}: open the Battle Log Capture drawer`}
          className={cn(
            "h-full w-full",
            handle.pulse && "animate-pulse [animation-iteration-count:3] motion-reduce:animate-none",
          )}
          onClick={() => {
            setFocusPaste(state === "Results" || state === "Dismissed");
            setOpen(true);
          }}
          size="sm"
          variant={handle.variant}
        >
          {handle.label}
        </Button>
      </div>
    );
  }

  return (
    <aside
      aria-label="Battle Log Capture"
      className={cn(
        "flex h-screen w-screen flex-col border-r border-border bg-background transition-transform duration-200 motion-reduce:transition-none",
        // The click that opened the drawer must not land on whatever renders under the cursor.
        shown ? "translate-x-0" : "pointer-events-none -translate-x-full",
      )}
      onKeyDown={markEngaged}
      onPointerDown={markEngaged}
    >
      {resizeError !== null ? <Callout variant="critical">{resizeError}</Callout> : null}
      <div className="min-h-0 flex-1">
        <Hub
          focusPaste={focusPaste && isResultsState(state)}
          history={history}
          historyError={historyError ?? bridgeError}
          onClose={() => setOpen(false)}
        />
      </div>
    </aside>
  );
}
