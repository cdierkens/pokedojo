import type { UpstreamSetIdentity } from "@pokedojo/logic";

/**
 * Loads the upstream TCGdex set list (`/v2/en/sets`) used to tell which
 * Firestore set ids are still served. Upstream occasionally renames a set id,
 * leaving the old document behind — see `docs/specs/2026-11-10-retired-set-ids.md`.
 */
import { FileSystem, HttpClient, HttpClientResponse } from "@effect/platform";
import { UpstreamSetSchema } from "@pokedojo/logic";
import { Data, Duration, Effect, Option, Schedule, Schema } from "effect";

const DEFAULT_UPSTREAM_SETS_URL = "https://api.tcgdex.net/v2/en/sets";
const FETCH_TIMEOUT = Duration.seconds(15);
const RETRY = Schedule.exponential(Duration.millis(500)).pipe(Schedule.intersect(Schedule.recurs(4)));

export class UpstreamSetsError extends Data.TaggedError("UpstreamSetsError")<{
  readonly cause: unknown;
  readonly source: string;
}> {
  override get message(): string {
    const detail = this.cause instanceof Error ? this.cause.message : String(this.cause);
    return `Could not load the upstream set list from ${this.source}: ${detail}`;
  }
}

const decodeUpstreamSets = (source: string) => (raw: unknown) =>
  Schema.decodeUnknown(Schema.Array(UpstreamSetSchema))(raw).pipe(
    Effect.mapError((cause) => new UpstreamSetsError({ cause, source })),
    Effect.flatMap((sets) =>
      sets.length === 0
        ? Effect.fail(new UpstreamSetsError({ cause: new Error("the set list is empty"), source }))
        : Effect.succeed<readonly UpstreamSetIdentity[]>(sets),
    ),
  );

const parseJson = (source: string, text: string) =>
  Effect.try({
    catch: (cause) => new UpstreamSetsError({ cause, source }),
    try: (): unknown => JSON.parse(text),
  });

const SetDetailSchema = Schema.Struct({
  abbreviation: Schema.optional(Schema.Struct({ official: Schema.optional(Schema.String) })),
});

const setDetailUrl = (setId: string) =>
  `${DEFAULT_UPSTREAM_SETS_URL}/${encodeURIComponent(setId)}`;

/**
 * The Live code a replacement set is served under today, or null when TCGdex
 * does not give it one. Used to prove a rename before deleting the old doc.
 */
export const loadUpstreamLiveCode = (
  setId: string,
): Effect.Effect<null | string, UpstreamSetsError, HttpClient.HttpClient> =>
  Effect.gen(function* () {
    const source = setDetailUrl(setId);
    const client = yield* HttpClient.HttpClient;
    const body = yield* client.get(source).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.json),
      Effect.timeout(FETCH_TIMEOUT),
      Effect.retry(RETRY),
      Effect.mapError((cause) => new UpstreamSetsError({ cause, source })),
    );
    const detail = yield* Schema.decodeUnknown(SetDetailSchema)(body).pipe(
      Effect.mapError((cause) => new UpstreamSetsError({ cause, source })),
    );
    return detail.abbreviation?.official ?? null;
  });

/** Read the upstream set list from a local JSON file or the TCGdex API. */
export const loadUpstreamSets = (
  localPath: Option.Option<string>,
): Effect.Effect<readonly UpstreamSetIdentity[], UpstreamSetsError, FileSystem.FileSystem | HttpClient.HttpClient> =>
  Effect.gen(function* () {
    if (Option.isSome(localPath)) {
      const fs = yield* FileSystem.FileSystem;
      const text = yield* fs
        .readFileString(localPath.value)
        .pipe(Effect.mapError((cause) => new UpstreamSetsError({ cause, source: localPath.value })));
      return yield* parseJson(localPath.value, text).pipe(Effect.flatMap(decodeUpstreamSets(localPath.value)));
    }

    const client = yield* HttpClient.HttpClient;
    const body = yield* client.get(DEFAULT_UPSTREAM_SETS_URL).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.json),
      Effect.timeout(FETCH_TIMEOUT),
      Effect.retry(RETRY),
      Effect.mapError((cause) => new UpstreamSetsError({ cause, source: DEFAULT_UPSTREAM_SETS_URL })),
    );
    return yield* decodeUpstreamSets(DEFAULT_UPSTREAM_SETS_URL)(body);
  });
