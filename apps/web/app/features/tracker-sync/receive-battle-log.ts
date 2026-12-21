import type { ArchetypeDetectionProfile } from "@pokedojo/logic";
import type { SyncedLog } from "@pokedojo/types";

import { battleLogKey } from "@pokedojo/db";
import {
  buildSyncedLogPreview,
  MAX_PENDING_SYNCED_LOGS,
  type RateLimitedError,
  SyncedLogStore,
  type SyncedLogStoreError,
  type TrackerTokenError,
  TrackerTokenStore,
  type TrackerTokenStoreError,
} from "@pokedojo/logic";
import { Data, Effect, Either, type Layer, Option } from "effect";

import {
  decodeEnvelope,
  type EnvelopeError,
  type EnvelopeV1,
  MAX_BODY_BYTES,
  type PayloadTooLargeError,
  readCappedBody,
} from "./envelope";
import { requireTrackerToken } from "./require-tracker-token";

export interface ReceiveBattleLogArgs {
  /** Archetype profiles for the preview; callers degrade read failures to `[]`. */
  readonly loadProfiles: Effect.Effect<readonly ArchetypeDetectionProfile[]>;
  readonly now: number;
  readonly request: Pick<Request, "body" | "headers">;
  /** Uid-bound store, built once the token has named the uid. */
  readonly storeFor: (uid: string) => Layer.Layer<SyncedLogStore, SyncedLogStoreError>;
}

export type ReceiveBattleLogError =
  | EnvelopeError
  | InboxFullError
  | PayloadTooLargeError
  | RateLimitedError
  | SyncedLogStoreError
  | TrackerTokenError
  | TrackerTokenStoreError;

export interface ReceiveResult {
  readonly body: { readonly id: string; readonly status: SyncedLog["status"] };
  readonly status: 200 | 201;
}

export class InboxFullError extends Data.TaggedError("InboxFullError")<{
  readonly limit: number;
}> {}

const found = (log: SyncedLog): ReceiveResult => ({ body: { id: log.id, status: log.status }, status: 200 });

interface StoreLogArgs {
  readonly envelope: EnvelopeV1;
  readonly loadProfiles: ReceiveBattleLogArgs["loadProfiles"];
  readonly logKey: string;
  readonly now: number;
  readonly tokenId: string;
}

const storeLog = ({ envelope, loadProfiles, logKey, now, tokenId }: StoreLogArgs) =>
  Effect.gen(function* () {
    const store = yield* SyncedLogStore;
    const existing = yield* store.get(logKey).pipe(Effect.either);
    if (Either.isRight(existing) && Option.isSome(existing.right)) return found(existing.right.value);
    const readFailed = Either.isLeft(existing);

    // An existing record that no longer decodes still counts as delivered. `create` is the
    // dedupe authority: it answers "exists" without decoding, so the re-post gets a 200.
    if (!readFailed) {
      const pending = yield* store.countPending;
      if (pending >= MAX_PENDING_SYNCED_LOGS) {
        return yield* Effect.fail(new InboxFullError({ limit: MAX_PENDING_SYNCED_LOGS }));
      }
    }

    const playerName = envelope.playerName ?? null;
    const profiles = yield* loadProfiles;
    const { parseError, preview } = yield* buildSyncedLogPreview({ playerName, profiles, rawLog: envelope.log });
    const log: SyncedLog = {
      appVersion: envelope.appVersion,
      deckHint: envelope.deckHint,
      gameId: null,
      id: logKey,
      origin: "tracker",
      parseError,
      playerName,
      preview,
      rawLog: envelope.log,
      receivedAt: now,
      savedAt: Math.min(envelope.savedAt.getTime(), now),
      status: "pending",
      tokenId,
    };

    const outcome = yield* store.create(log);
    if (outcome === "created") {
      const created: ReceiveResult = { body: { id: logKey, status: log.status }, status: 201 };
      return created;
    }
    const winner = yield* store.get(logKey).pipe(Effect.either);
    if (Either.isRight(winner) && Option.isSome(winner.right)) return found(winner.right.value);
    return found(log);
  });

export const receiveBattleLog = ({
  loadProfiles,
  now,
  request,
  storeFor,
}: ReceiveBattleLogArgs): Effect.Effect<ReceiveResult, ReceiveBattleLogError, TrackerTokenStore> =>
  Effect.gen(function* () {
    const token = yield* requireTrackerToken(request, now);
    const tokens = yield* TrackerTokenStore;
    yield* tokens.consumeRate(token.id, now);
    const text = yield* readCappedBody(request, MAX_BODY_BYTES);
    const envelope = yield* decodeEnvelope(text);
    const logKey = battleLogKey(envelope.log);
    return yield* storeLog({ envelope, loadProfiles, logKey, now, tokenId: token.id }).pipe(
      Effect.provide(storeFor(token.uid)),
    );
  }).pipe(Effect.withSpan("tracker-sync.receiveBattleLog"));
