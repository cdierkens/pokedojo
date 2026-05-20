import { Effect, Context, Layer } from "effect";
import * as S from "effect/Schema";
import { HttpClient, HttpClientRequest } from "@effect/platform";
import { fetchTranscript } from "youtube-transcript";
import { db } from "@pokedojo/db";

// --- Errors ---

export class FetchError {
  readonly _tag = "FetchError";
  constructor(readonly reason: unknown) {}
}

export class ParseError {
  readonly _tag = "ParseError";
  constructor(readonly reason: unknown) {}
}

export class DbError {
  readonly _tag = "DbError";
  constructor(readonly reason: unknown) {}
}

export class TranscriptError {
  readonly _tag = "TranscriptError";
  constructor(readonly reason: unknown) {}
}

// --- Schemas ---

export const YouTubeVideoSchema = S.Struct({
  id: S.String,
  title: S.String,
  description: S.String,
  publishedAt: S.String,
});

export const TranscriptEntrySchema = S.Struct({
  text: S.String,
  duration: S.Number,
  offset: S.Number,
  lang: S.String,
});

export const YouTubeVideoDocSchema = S.Struct({
  videoId: S.String,
  tournamentId: S.String,
  title: S.String,
  description: S.String,
  publishedAt: S.String,
  stage: S.String,
  player1: S.optional(S.String),
  player2: S.optional(S.String),
  transcript: S.Array(TranscriptEntrySchema),
  transcriptText: S.String,
  syncedAt: S.String,
});

export type YouTubeVideoDoc = S.Schema.Type<typeof YouTubeVideoDocSchema>;

// --- Service Definition ---

export interface YouTubeService {
  readonly syncVideos: (videoUrls: string[]) => Effect.Effect<number, FetchError | ParseError | DbError | TranscriptError, HttpClient.HttpClient>;
}

export const YouTubeService = Context.GenericTag<YouTubeService>("@pokedojo/YouTubeService");

// --- Helpers ---

function extractVideoId(url: string): string | null {
  const match = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : url.length === 11 ? url : null;
}

function matchTournament(title: string): string | null {
  const cityMap: Record<string, string> = {
    "Los Angeles": "0000203",
    "Seattle": "0000204",
    "Prague": "0000205",
    "Orlando": "0000199",
    "Houston": "0000195",
    "Birmingham": "0000191",
    "Toronto": "0000190",
    "Stuttgart": "0000188",
    "Sacramento": "0000186",
    "San Antonio": "0000184",
  };

  const lower = title.toLowerCase();
  for (const [city, eventId] of Object.entries(cityMap)) {
    if (lower.includes(city.toLowerCase())) {
      return eventId;
    }
  }
  return null;
}

function extractPlayers(title: string): { player1?: string; player2?: string; stage: string } {
  const finalsMatch = title.match(/(.+?)\s+(?:vs|Vs|VS)\s+(.+?)\s+-\s+Pokémon TCG\s+(.+?)\s+\|/i);
  if (finalsMatch) {
    return {
      player1: finalsMatch[1].trim(),
      player2: finalsMatch[2].trim(),
      stage: finalsMatch[3].trim(),
    };
  }

  const dayMatch = title.match(/TCG\s+(Day \d+)\s+\|/i);
  if (dayMatch) {
    return { stage: dayMatch[1].trim() };
  }

  return { stage: "unknown" };
}

// --- Implementation ---

export const YouTubeServiceLive = Layer.succeed(
  YouTubeService,
  YouTubeService.of({
    syncVideos: (videoUrls: string[]) =>
      Effect.gen(function* () {
        let syncedCount = 0;

        for (const url of videoUrls) {
          const videoId = extractVideoId(url);
          if (!videoId) {
            console.log(`  Skipping invalid URL: ${url}`);
            continue;
          }

          console.log(`\nProcessing video: ${videoId}`);

          // Check if already synced
          const existing = yield* Effect.tryPromise({
            try: () => db.collection("videos").doc(videoId).get(),
            catch: (e) => new DbError(e),
          });

          if (existing.exists) {
            console.log(`  Video ${videoId} already synced, skipping.`);
            continue;
          }

          // Fetch transcript
          console.log(`  Fetching transcript...`);
          const transcript = yield* Effect.tryPromise({
            try: () => fetchTranscript(videoId),
            catch: (e) => new TranscriptError(e),
          });

          if (!transcript || transcript.length === 0) {
            console.log(`  No transcript available for ${videoId}, skipping.`);
            continue;
          }

          // Get video metadata from YouTube oEmbed
          const client = yield* HttpClient.HttpClient;
          const oembedReq = HttpClientRequest.get(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`);
          const oembedRes = yield* client.execute(oembedReq).pipe(
            Effect.mapError((e) => new FetchError(e))
          );
          const oembedJson = (yield* oembedRes.json.pipe(
            Effect.mapError((e) => new FetchError(e))
          )) as Record<string, unknown>;

          const title = typeof oembedJson.title === "string" ? oembedJson.title : "";
          const description = "";

          // Match to tournament
          const tournamentId = matchTournament(title);
          if (!tournamentId) {
            console.log(`  Could not match tournament for: ${title}`);
            continue;
          }

          console.log(`  Matched tournament: ${tournamentId}`);

          // Extract players and stage
          const { player1, player2, stage } = extractPlayers(title);
          if (player1 || player2) {
            console.log(`  Players: ${player1} vs ${player2} (${stage})`);
          } else {
            console.log(`  Stage: ${stage}`);
          }

          // Build transcript text
          const transcriptText = transcript.map((t) => t.text).join(" ");

          // Save to Firestore
          const docData: YouTubeVideoDoc = {
            videoId,
            tournamentId,
            title,
            description,
            publishedAt: new Date().toISOString(),
            stage,
            player1,
            player2,
            transcript: transcript.map((t) => ({
              text: t.text,
              duration: t.duration,
              offset: t.offset,
              lang: t.lang || "en",
            })),
            transcriptText,
            syncedAt: new Date().toISOString(),
          };

          yield* Effect.tryPromise({
            try: () => db.collection("videos").doc(videoId).set(docData),
            catch: (e) => new DbError(e),
          });

          console.log(`  Saved ${transcript.length} transcript entries.`);
          syncedCount++;

          // Be polite to YouTube
          yield* Effect.sleep("1 second");
        }

        return syncedCount;
      }),
  })
);
