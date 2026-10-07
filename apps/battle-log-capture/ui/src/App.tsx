import { Button, Callout } from "@pokedojo/ui";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";

import { LogsBrowser } from "./components/LogsBrowser";
import { PasteBox } from "./components/PasteBox";
import { SettingsForm } from "./components/SettingsForm";
import { StatusPanel } from "./components/StatusPanel";
import { CAPTURE_RUNNING_EVENT, getCaptureRunning, setCaptureRunning } from "./lib/tauri";

export function App() {
  const [error, setError] = useState<null | string>(null);
  const [running, setRunning] = useState<boolean | null>(null);
  const [toggling, setToggling] = useState(false);

  useEffect(() => {
    void getCaptureRunning()
      // An event may already have delivered a newer value.
      .then((initial) => setRunning((current) => current ?? initial))
      .catch((err: unknown) => setError(String(err)));
    // The other window (main or drawer) may toggle capture.
    const unlisten = listen<boolean>(CAPTURE_RUNNING_EVENT, (event) => setRunning(event.payload));
    unlisten.catch((err: unknown) => setError(String(err)));
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  const toggle = () => {
    if (running === null) return;
    const next = !running;
    const previous = running;
    setRunning(next);
    setToggling(true);
    void setCaptureRunning(next)
      .then(() => setError(null))
      .catch((err: unknown) => {
        setRunning(previous);
        setError(String(err));
      })
      .finally(() => setToggling(false));
  };

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-content-primary">Battle Log Capture</h1>
        <Button
          disabled={running === null}
          isLoading={toggling}
          onClick={toggle}
          variant={running ? "outline" : "brand"}
        >
          {running === null ? "Loading…" : running ? "Stop capture" : "Start capture"}
        </Button>
      </header>

      {error !== null ? (
        <Callout variant="critical">Capture failed: {error}</Callout>
      ) : null}

      <PasteBox />

      <StatusPanel />

      <LogsBrowser />

      <SettingsForm />
    </main>
  );
}