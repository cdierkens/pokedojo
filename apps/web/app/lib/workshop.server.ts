import type { WorkspaceStore, WorkspaceStoreError } from "@pokedojo/logic";
import type { Layer } from "effect";

import { WorkspaceStoreLive } from "@pokedojo/db";
import { Effect, Option } from "effect";

import type { IdentityError, IdentityVerifier } from "./auth/identity.server";
import type { ErrorStatusMap } from "./run-effect";

import { getVerifiedIdentityStrict, IdentityVerifierLive } from "./auth/identity.server";
import { runLoader } from "./run-effect";

export interface WorkspaceLoad<A> {
  readonly data: A;
  /** The uid the workspace was read for; null when the request carried no valid session. */
  readonly sessionUid: null | string;
}

interface Tagged {
  readonly _tag: string;
}

/**
 * Run a `WorkspaceStore` program against the workspace of the request's
 * verified uid. A request with no valid session (first visit before the
 * client has exchanged its token, or an expired cookie) gets `guest` back
 * instead of anyone's data; the client revalidates once the exchange lands.
 * An unavailable verifier fails rather than degrading to guest, so an auth
 * outage never reads as an empty workspace.
 */
export const loadWorkspaceEffect = <A, E, StoreError>(
  request: Request,
  program: Effect.Effect<A, E, WorkspaceStore>,
  guest: A,
  storeFor: (uid: string) => Layer.Layer<WorkspaceStore, StoreError>,
): Effect.Effect<WorkspaceLoad<A>, E | IdentityError | StoreError, IdentityVerifier> =>
  getVerifiedIdentityStrict(request).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed<WorkspaceLoad<A>>({ data: guest, sessionUid: null }),
        onSome: ({ uid }) =>
          program.pipe(
            Effect.provide(storeFor(uid)),
            Effect.map((data): WorkspaceLoad<A> => ({ data, sessionUid: uid })),
          ),
      }),
    ),
  );

export function loadWorkspace<A, E extends Tagged>(
  request: Request,
  program: Effect.Effect<A, E, WorkspaceStore>,
  options: {
    readonly errorMap?: ErrorStatusMap<E>;
    readonly guest: A;
    readonly spanName: string;
  },
): Promise<WorkspaceLoad<A>> {
  const effect = loadWorkspaceEffect(request, program, options.guest, WorkspaceStoreLive).pipe(
    Effect.provide(IdentityVerifierLive),
  );
  // IdentityError and WorkspaceStoreError map to 503 via runLoader's base map.
  const errorMap: ErrorStatusMap<E | IdentityError | WorkspaceStoreError> | undefined = options.errorMap;
  return runLoader(effect, { errorMap, spanName: options.spanName });
}
