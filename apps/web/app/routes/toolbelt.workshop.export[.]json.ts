import type { LoaderFunctionArgs } from "react-router";

import { exportBundle } from "~/features/workshop/mutations";
import { loadWorkspace } from "~/lib/workshop.server";

/** Resource route: the signed-in workspace as a downloadable backup file. */
export async function loader({ request }: LoaderFunctionArgs) {
  const { data: bundle, sessionUid } = await loadWorkspace(request, exportBundle, {
    guest: null,
    spanName: "workshop.export",
  });
  if (bundle === null || sessionUid === null) {
    return new Response("Sign in to export your workspace", { status: 401 });
  }
  const day = new Date(bundle.exportedAt).toISOString().slice(0, 10);
  return new Response(JSON.stringify(bundle, null, 2), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="pokedojo-workshop-${day}.json"`,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}
