import { LogsBrowser } from "./components/LogsBrowser";
import { PasteBox } from "./components/PasteBox";
import { SettingsForm } from "./components/SettingsForm";
import { StatusPanel } from "./components/StatusPanel";

export function App() {
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <header>
        <h1 className="text-lg font-semibold text-content-primary">Battle Log Capture</h1>
      </header>

      <PasteBox />

      <StatusPanel />

      <LogsBrowser />

      <SettingsForm />
    </main>
  );
}
