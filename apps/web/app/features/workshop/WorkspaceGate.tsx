import type { ReactNode } from "react";

import { Callout } from "@pokedojo/ui";

import type { WorkspaceSessionStatus } from "./useWorkspaceSession";

/** Renders workspace content only once the server has read it for a session. */
export function WorkspaceGate({
  children,
  status,
}: {
  readonly children: ReactNode;
  readonly status: WorkspaceSessionStatus;
}) {
  if (status === "ready") return children;
  if (status === "failed") {
    return (
      <Callout title="Couldn't connect to your workspace" variant="critical">
        Your session couldn't be established. Reload the page to try again; if it keeps
        happening, check that cookies are enabled.
      </Callout>
    );
  }
  return (
    <Callout title="Connecting to your workspace…">
      Your decks and games will appear in a moment.
    </Callout>
  );
}
