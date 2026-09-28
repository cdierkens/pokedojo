import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router";

import { useSessionSync } from "~/features/auth/useSessionSync";

/**
 * For route ErrorBoundaries: once a session lands, re-run the loaders so a
 * pre-session error (e.g. lock 403) can recover without a manual reload.
 *
 * Uses a same-URL replace navigation, not revalidate(). React Router's
 * RenderErrorBoundary only drops a stale error on a location change or after
 * rendering a non-idle revalidation; a fast revalidation batches straight to
 * idle and the error sticks. A new location always resets it.
 *
 * Fires at most once per uid so a genuine error cannot loop.
 */
export function useSessionRecovery(): void {
  const sync = useSessionSync();
  const navigate = useNavigate();
  const location = useLocation();
  const recoveredFor = useRef<null | string>(null);

  useEffect(() => {
    if (sync.uid === null || recoveredFor.current === sync.uid) return;
    recoveredFor.current = sync.uid;
    void navigate(
      { hash: location.hash, pathname: location.pathname, search: location.search },
      { preventScrollReset: true, replace: true, state: location.state },
    );
  }, [location, navigate, sync.uid]);
}
