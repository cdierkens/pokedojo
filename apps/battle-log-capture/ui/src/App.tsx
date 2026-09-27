import { Button, Panel } from "@pokedojo/ui";
import { useEffect, useState } from "react";

import { StatusPanel } from "./components/StatusPanel";
import { getCaptureRunning, setCaptureRunning } from "./lib/tauri";

export function App() {
  const [running, setRunning] = useState(true);
  const [toggling, setToggling] = useState(false);

  useEffect(() => {
    void getCaptureRunning().then(setRunning);
  }, []);

  const toggle = () => {
    const next = !running;
    setRunning(next);
    setToggling(true);
    void setCaptureRunning(next).finally(() => setToggling(false));
  };

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-content-primary">Battle Log Capture</h1>
        <Button isLoading={toggling} onClick={toggle} variant={running ? "outline" : "brand"}>
          {running ? "Stop capture" : "Start capture"}
        </Button>
      </header>

      <StatusPanel />

      <Panel className="p-4 text-sm text-content-secondary">
        Captured logs and settings land here in the next tasks.
      </Panel>
    </main>
  );
}