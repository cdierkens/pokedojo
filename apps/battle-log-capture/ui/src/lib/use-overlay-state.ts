import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";

import { getCaptureState, OVERLAY_STATE_EVENT, type OverlayStateEvent } from "./tauri";

/** The engine's overlay state name, kept live from `overlay://state`. */
export function useOverlayState(): { error: null | string; state: null | string } {
  const [state, setState] = useState<null | string>(null);
  const [error, setError] = useState<null | string>(null);

  useEffect(() => {
    getCaptureState()
      // An event may already have delivered a newer state.
      .then((initial) => setState((current) => current ?? initial))
      .catch((err: unknown) => setError(String(err)));
    const unlisten = listen<OverlayStateEvent>(OVERLAY_STATE_EVENT, (event) => setState(event.payload.state));
    unlisten.catch((err: unknown) => setError(String(err)));
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  return { error, state };
}
