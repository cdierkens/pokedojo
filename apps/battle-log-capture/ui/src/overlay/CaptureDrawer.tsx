import { Button, Callout, cn } from "@pokedojo/ui";
import { useEffect, useRef, useState } from "react";

import { App } from "../App";
import { nextDrawerOpen } from "../lib/capture-drawer";
import { setDrawerOpen } from "../lib/tauri";
import { useOverlayState } from "../lib/use-overlay-state";
import { useSettings } from "../lib/use-settings";

/** Matches the panel's `duration-200` slide. */
const SLIDE_MS = 200;

export function CaptureDrawer() {
  const { error: bridgeError, state } = useOverlayState();
  const prompts = useSettings().settings?.prompt_after_match ?? true;
  const [open, setOpen] = useState(false);
  // `mounted` renders the panel and `shown` slides it in. The window grows before the
  // slide-in and shrinks after the slide-out, so no transparent area blocks the game.
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState(false);
  const [resizeError, setResizeError] = useState<null | string>(null);
  const previousState = useRef<null | string>(null);

  useEffect(() => {
    if (state === null) return;
    const previous = previousState.current;
    previousState.current = state;
    setOpen((current) => nextDrawerOpen(previous, state, current, prompts));
  }, [prompts, state]);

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
    const saved = state === "Saved";
    return (
      <div className="flex h-screen w-screen">
        <Button className="h-full w-full" onClick={() => setOpen(true)} size="sm" variant={saved ? "positive" : "brand"}>
          {saved ? "Battle log saved" : "Battle log"}
        </Button>
      </div>
    );
  }

  const error = resizeError ?? bridgeError;
  return (
    <aside
      className={cn(
        "flex h-screen w-screen flex-col border-r border-border bg-background transition-transform duration-200",
        shown ? "translate-x-0" : "-translate-x-full",
      )}
    >
      <div className="flex items-center justify-end border-b border-border p-2">
        <Button onClick={() => setOpen(false)} size="sm" variant="ghost">
          Close
        </Button>
      </div>
      {error !== null ? <Callout variant="critical">{error}</Callout> : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <App />
      </div>
    </aside>
  );
}
