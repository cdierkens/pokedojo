import { Button, Callout, Field, Input, Panel } from "@pokedojo/ui";
import { useEffect, useState } from "react";

import { saveSettings } from "../lib/tauri";
import { useSettings } from "../lib/use-settings";

export function SettingsForm() {
  const { error: loadError, settings } = useSettings();
  const [playerName, setPlayerName] = useState("");
  const [outputDir, setOutputDir] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<null | string>(null);
  const [error, setError] = useState<null | string>(null);

  useEffect(() => {
    if (settings === null || loaded) return;
    setPlayerName(settings.player_name);
    setOutputDir(settings.output_dir);
    setLoaded(true);
  }, [loaded, settings]);

  const save = () => {
    if (settings === null) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    void saveSettings({ ...settings, output_dir: outputDir, player_name: playerName })
      .then(() => setMessage("Settings saved."))
      .catch((err: unknown) => setError(String(err)))
      .finally(() => setSaving(false));
  };

  const shownError = error ?? loadError;
  return (
    <Panel className="space-y-3 p-4">
      <h2 className="text-sm font-semibold text-content-secondary">Settings</h2>
      {shownError !== null ? <Callout variant="critical">{shownError}</Callout> : null}
      {message !== null ? <Callout variant="positive">{message}</Callout> : null}
      <Field htmlFor="player-name" label="Player name">
        <Input id="player-name" onChange={(e) => setPlayerName(e.target.value)} value={playerName} />
      </Field>
      <Field htmlFor="output-dir" label="Output directory">
        <Input id="output-dir" onChange={(e) => setOutputDir(e.target.value)} value={outputDir} />
      </Field>
      <Button disabled={settings === null} isLoading={saving} onClick={save}>
        Save settings
      </Button>
    </Panel>
  );
}
