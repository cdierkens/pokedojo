/**
 * Gemini service — Effect Layer wrapping Vertex AI's generateContent endpoint.
 *
 * Auth: Google Cloud Application Default Credentials (ADC).
 *   - Locally: `gcloud auth application-default login`
 *   - Cloud Run: automatic via service account metadata
 *
 * Supports JSON mode for structured output from all pipeline passes.
 */
import { Context, Data, Duration, Effect, Layer } from "effect";
import { GoogleAuth } from "google-auth-library";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export interface GeminiServiceApi {
  /**
   * Call Vertex AI generateContent and return the text response.
   * When `jsonMode` is true, sets response_mime_type to application/json.
   */
  readonly generateContent: (options: {
    jsonMode?: boolean;
    maxOutputTokens?: number;
    model: "gemini-2.5-flash" | "gemini-2.5-pro";
    prompt: string;
    systemPrompt?: string;
  }) => Effect.Effect<string, GeminiApiError | GeminiAuthError>;

  /**
   * Call generateContent with JSON mode and parse the response.
   * Returns `unknown` — callers validate with Schema.decodeUnknown.
   */
  readonly generateJson: (options: {
    maxOutputTokens?: number;
    model: "gemini-2.5-flash" | "gemini-2.5-pro";
    prompt: string;
    systemPrompt?: string;
  }) => Effect.Effect<unknown, GeminiApiError | GeminiAuthError | GeminiParseError>;
}

export class GeminiApiError extends Data.TaggedError("GeminiApiError")<{
  readonly message: string;
  readonly status?: number;
}> {}

export class GeminiAuthError extends Data.TaggedError("GeminiAuthError")<{
  readonly message: string;
}> {}

// ---------------------------------------------------------------------------
// Service interface
// ---------------------------------------------------------------------------

export class GeminiParseError extends Data.TaggedError("GeminiParseError")<{
  readonly message: string;
  readonly raw?: string;
}> {}

export class GeminiService extends Context.Tag("GeminiService")<
  GeminiService,
  GeminiServiceApi
>() {}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const GCP_PROJECT = process.env.GCP_PROJECT ?? "pokemon-496719";
const GCP_REGION = process.env.GCP_REGION ?? "us-central1";
const VERTEX_SCOPES = ["https://www.googleapis.com/auth/cloud-platform"];
const TIMEOUT = Duration.seconds(180);

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

function buildEndpoint(model: string): string {
  return `https://${GCP_REGION}-aiplatform.googleapis.com/v1/projects/${GCP_PROJECT}/locations/${GCP_REGION}/publishers/google/models/${model}:generateContent`;
}

const makeGeminiService = Effect.gen(function* () {
  const auth = yield* Effect.tryPromise({
    catch: (e) =>
      new GeminiAuthError({
        message: `Failed to initialize Google Auth: ${e instanceof Error ? e.message : String(e)}`,
      }),
    try: async () => {
      const googleAuth = new GoogleAuth({ scopes: VERTEX_SCOPES });
      await googleAuth.getClient();
      return googleAuth;
    },
  });

  const getToken = (): Effect.Effect<string, GeminiAuthError> =>
    Effect.tryPromise({
      catch: (e) =>
        new GeminiAuthError({
          message: `Failed to get access token: ${e instanceof Error ? e.message : String(e)}`,
        }),
      try: async () => {
        const client = await auth.getClient();
        const tokenResponse = await client.getAccessToken();
        const token = typeof tokenResponse === "string" ? tokenResponse : tokenResponse.token;
        if (!token) {
          return Promise.reject(new Error("No token returned"));
        }
        return token;
      },
    });

  const generateContent: GeminiServiceApi["generateContent"] = (options) =>
    Effect.gen(function* () {
      const token = yield* getToken();
      const endpoint = buildEndpoint(options.model);

      const body: Record<string, unknown> = {
        contents: [{ parts: [{ text: options.prompt }], role: "user" }],
        generationConfig: {
          maxOutputTokens: options.maxOutputTokens ?? 8192,
          temperature: options.jsonMode ? 0.1 : 0.7,
          ...(options.jsonMode && { responseMimeType: "application/json" }),
        },
      };

      if (options.systemPrompt) {
        body.systemInstruction = {
          parts: [{ text: options.systemPrompt }],
        };
      }

      const response = yield* Effect.tryPromise({
        catch: (e) =>
          new GeminiApiError({
            message: `Vertex AI request failed: ${e instanceof Error ? e.message : String(e)}`,
          }),
        try: () =>
          fetch(endpoint, {
            body: JSON.stringify(body),
            headers: {
              "Authorization": `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            method: "POST",
          }),
      });

      if (!response.ok) {
        const errorText = yield* Effect.tryPromise({
          catch: () => new GeminiApiError({ message: `HTTP ${response.status}`, status: response.status }),
          try: () => response.text(),
        });
        return yield* Effect.fail(
          new GeminiApiError({ message: errorText, status: response.status }),
        );
      }

      const json: unknown = yield* Effect.tryPromise({
        catch: () => new GeminiApiError({ message: "Failed to parse response JSON" }),
        try: () => response.json(),
      });

      const text = extractVertexText(json);
      if (!text) {
        return yield* Effect.fail(
          new GeminiApiError({ message: "No text in Vertex AI response" }),
        );
      }

      return text;
    }).pipe(Effect.timeoutFail({
      duration: TIMEOUT,
      onTimeout: () => new GeminiApiError({ message: "Vertex AI request timed out (180s)" }),
    }));

  const generateJson: GeminiServiceApi["generateJson"] = (options) =>
    Effect.gen(function* () {
      const text = yield* generateContent({ ...options, jsonMode: true });
      const cleaned = stripMarkdownFences(text);
      return yield* Effect.try({
        catch: (e) =>
          new GeminiParseError({
            message: `Failed to parse Gemini JSON response: ${e instanceof Error ? e.message : String(e)}`,
            raw: cleaned.slice(0, 500),
          }),
        try: () => JSON.parse(cleaned),
      });
    });

  return { generateContent, generateJson } satisfies GeminiServiceApi;
});

export const GeminiServiceLive: Layer.Layer<GeminiService, GeminiAuthError> = Layer.effect(
  GeminiService,
  makeGeminiService,
);

// ---------------------------------------------------------------------------
// Vertex AI response extraction (safe runtime traversal, no type assertions)
// ---------------------------------------------------------------------------

function extractVertexText(json: unknown): string | undefined {
  if (typeof json !== "object" || json === null) return undefined;
  if (!hasKey(json, "candidates")) return undefined;
  const candidates = json.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return undefined;
  const first: unknown = candidates[0];
  if (typeof first !== "object" || first === null) return undefined;
  if (!hasKey(first, "content")) return undefined;
  const content = first.content;
  if (typeof content !== "object" || content === null) return undefined;
  if (!hasKey(content, "parts")) return undefined;
  const parts = content.parts;
  if (!Array.isArray(parts) || parts.length === 0) return undefined;
  const part: unknown = parts[0];
  if (typeof part !== "object" || part === null) return undefined;
  if (!hasKey(part, "text")) return undefined;
  const text = part.text;
  return typeof text === "string" ? text : undefined;
}

function hasKey<K extends string>(obj: object, key: K): obj is Record<K, unknown> {
  return key in obj;
}

function stripMarkdownFences(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith("```")) {
    const firstNewline = trimmed.indexOf("\n");
    const lastFence = trimmed.lastIndexOf("```");
    if (lastFence > firstNewline) {
      return trimmed.slice(firstNewline + 1, lastFence).trim();
    }
  }
  return trimmed;
}
