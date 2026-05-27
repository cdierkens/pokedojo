/**
 * @deprecated Use `src/youtube/` module and `src/sources/youtube-vod-source.ts` /
 * `src/sources/youtube-community-source.ts` instead. This file remains for the
 * legacy newsletter pipeline until it is migrated.
 */
import { HttpClient, HttpClientRequest } from "@effect/platform";
import { Context, Effect, Layer } from "effect";
import * as S from "effect/Schema";
import { fetchTranscript } from "youtube-transcript";

import { FirestoreClient } from "./firestore-client.js";

// --- Errors ---

export class DbError {
  readonly _tag = "DbError";
  constructor(readonly reason: unknown) {}
}

export class FetchError {
  readonly _tag = "FetchError";
  constructor(readonly reason: unknown) {}
}

export class ParseError {
  readonly _tag = "ParseError";
  constructor(readonly reason: unknown) {}
}

export class TranscriptError {
  readonly _tag = "TranscriptError";
  constructor(readonly reason: unknown) {}
}

// --- Schemas ---

export const YouTubeVideoSchema = S.Struct({
  description: S.String,
  id: S.String,
  publishedAt: S.String,
  title: S.String,
});

export const TranscriptEntrySchema = S.Struct({
  duration: S.Number,
  lang: S.String,
  offset: S.Number,
  text: S.String,
});

export const YouTubeVideoDocSchema = S.Struct({
  description: S.String,
  player1: S.optional(S.String),
  player2: S.optional(S.String),
  publishedAt: S.String,
  stage: S.String,
  syncedAt: S.String,
  title: S.String,
  tournamentId: S.String,
  transcript: S.Array(TranscriptEntrySchema),
  transcriptText: S.String,
  videoId: S.String,
});

export interface YouTubeService {
  readonly syncVideos: (videoUrls: string[]) => Effect.Effect<number, DbError | FetchError | ParseError | TranscriptError, FirestoreClient | HttpClient.HttpClient>;
}

// --- Service Definition ---

export type YouTubeVideoDoc = S.Schema.Type<typeof YouTubeVideoDocSchema>;

export const YouTubeService = Context.GenericTag<YouTubeService>("@pokedojo/YouTubeService");

// --- Helpers ---

function extractPlayers(title: string): { player1?: string; player2?: string; stage: string } {
  const finalsMatch = /(.+?)\s+(?:vs|Vs|VS)\s+(.+?)\s+-\s+Pokémon TCG\s+(.+?)\s+\|/i.exec(title);
  if (finalsMatch) {
    return {
      player1: finalsMatch[1].trim(),
      player2: finalsMatch[2].trim(),
      stage: finalsMatch[3].trim(),
    };
  }

  const dayMatch = /TCG\s+(Day \d+)\s+\|/i.exec(title);
  if (dayMatch) {
    return { stage: dayMatch[1].trim() };
  }

  return { stage: "unknown" };
}

function extractVideoId(url: string): null | string {
  const match = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/.exec(url);
  return match ? match[1] : url.length === 11 ? url : null;
}

function matchTournament(title: string): null | string {
  const cityMap: Record<string, string> = {
    "Birmingham": "0000191",
    "Houston": "0000195",
    "Los Angeles": "0000203",
    "Orlando": "0000199",
    "Prague": "0000205",
    "Sacramento": "0000186",
    "San Antonio": "0000184",
    "Seattle": "0000204",
    "Stuttgart": "0000188",
    "Toronto": "0000190",
  };

  const lower = title.toLowerCase();
  for (const [city, eventId] of Object.entries(cityMap)) {
    if (lower.includes(city.toLowerCase())) {
      return eventId;
    }
  }
  return null;
}

function toRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- narrowed object to record is safe
    return value as Record<string, unknown>;
  }
  return {};
}

// --- Implementation ---

export const YouTubeServiceLive = Layer.succeed(
  YouTubeService,
  YouTubeService.of({
    syncVideos: (videoUrls: string[]) =>
      Effect.gen(function* () {
        const { db } = yield* FirestoreClient;
        let syncedCount = 0;

        for (const url of videoUrls) {
          const videoId = extractVideoId(url);
          if (!videoId) {
            yield* Effect.logInfo(`  Skipping invalid URL: ${url}`);
            continue;
          }

          yield* Effect.logInfo(`\nProcessing video: ${videoId}`);

          // Check if already synced
          const existing = yield* Effect.tryPromise({
            catch: (e) => new DbError(e),
            try: () => db.collection("videos").doc(videoId).get(),
          });

          if (existing.exists) {
            yield* Effect.logInfo(`  Video ${videoId} already synced, skipping.`);
            continue;
          }

          // Fetch transcript
          yield* Effect.logInfo("  Fetching transcript...");
          const transcript = yield* Effect.tryPromise({
            catch: (e) => new TranscriptError(e),
            try: () => fetchTranscript(videoId),
          });

          if (!transcript || transcript.length === 0) {
            yield* Effect.logInfo(
              `  No transcript available for ${videoId}, skipping.`,
            );
            continue;
          }

          // Get video metadata from YouTube oEmbed
          const client = yield* HttpClient.HttpClient;
          const oembedReq = HttpClientRequest.get(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`);
          const oembedRes = yield* client.execute(oembedReq).pipe(
            Effect.mapError((e) => new FetchError(e))
          );
          const oembedJson = yield* oembedRes.json.pipe(
            Effect.mapError((e) => new FetchError(e))
          );
          const oembedData = toRecord(oembedJson);

          const title = typeof oembedData.title === "string" ? oembedData.title : "";
          const description = "";

          // Match to tournament
          const tournamentId = matchTournament(title);
          if (!tournamentId) {
            yield* Effect.logInfo(`  Could not match tournament for: ${title}`);
            continue;
          }

          yield* Effect.logInfo(`  Matched tournament: ${tournamentId}`);

          // Extract players and stage
          const { player1, player2, stage } = extractPlayers(title);
          if (player1 || player2) {
            yield* Effect.logInfo(
              `  Players: ${player1} vs ${player2} (${stage})`,
            );
          } else {
            yield* Effect.logInfo(`  Stage: ${stage}`);
          }

          // Build transcript text
          const transcriptText = transcript.map((t) => t.text).join(" ");

          // Save to Firestore
          const docData: YouTubeVideoDoc = {
            description,
            player1,
            player2,
            publishedAt: new Date().toISOString(),
            stage,
            syncedAt: new Date().toISOString(),
            title,
            tournamentId,
            transcript: transcript.map((t) => ({
              duration: t.duration,
              lang: t.lang || "en",
              offset: t.offset,
              text: t.text,
            })),
            transcriptText,
            videoId,
          };

          yield* Effect.tryPromise({
            catch: (e) => new DbError(e),
            try: () => db.collection("videos").doc(videoId).set(docData),
          });

          yield* Effect.logInfo(
            `  Saved ${transcript.length} transcript entries.`,
          );
          syncedCount++;

          // Be polite to YouTube
          yield* Effect.sleep("1 second");
        }

        return syncedCount;
      }),
  })
);
