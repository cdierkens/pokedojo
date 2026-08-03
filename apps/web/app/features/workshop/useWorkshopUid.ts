import { onAuthStateChanged } from "firebase/auth";
import { useEffect, useState } from "react";

import { workshopAuth } from "~/lib/firebase.client";

/**
 * The uid whose workspace is currently being read, or null before auth
 * resolves. Side-effect free on purpose: `useWorkshopAuth` owns sign-in,
 * and rendering it twice would run the email-link completion twice.
 *
 * Screens depend on this so that signing in re-reads the workspace —
 * otherwise a guest who signs in keeps looking at the empty guest data.
 */
export function useWorkshopUid(): null | string {
  // Must not read `workshopAuth` during render: the module is client-only,
  // so it is undefined while server-rendering. The effect fills this in.
  const [uid, setUid] = useState<null | string>(null);

  useEffect(
    () =>
      onAuthStateChanged(workshopAuth, (user) => {
        setUid(user?.uid ?? null);
      }),
    [],
  );

  return uid;
}
