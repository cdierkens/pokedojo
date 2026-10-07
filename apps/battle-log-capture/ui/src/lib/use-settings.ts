import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";

import { getSettings, type Settings, SETTINGS_CHANGED_EVENT } from "./tauri";

/** Live settings: loaded once, then kept in sync with `settings://changed` (any window or the tray). */
export function useSettings(): { error: null | string; settings: null | Settings } {
  const [settings, setSettings] = useState<null | Settings>(null);
  const [error, setError] = useState<null | string>(null);

  useEffect(() => {
    getSettings()
      // An event may already have delivered newer settings.
      .then((initial) => setSettings((current) => current ?? initial))
      .catch((err: unknown) => setError(String(err)));
    const unlisten = listen<Settings>(SETTINGS_CHANGED_EVENT, (event) => setSettings(event.payload));
    unlisten.catch((err: unknown) => setError(String(err)));
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  return { error, settings };
}
