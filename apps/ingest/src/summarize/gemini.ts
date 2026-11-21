/**
 * Gemini service — Effect Layer wrapping Vertex AI's generateContent endpoint.
 *
 * Auth: Google Cloud Application Default Credentials (ADC).
 *   - Locally: `gcloud auth application-default login`
 *   - Cloud Run: automatic via service account metadata
 *
 * Supports JSON mode for structured output from all pipeline passes.
 */
import { Context, Data, Duration, Effect, Layer, Schedule } from "effect";
import { GoogleAuth } from "google-auth-library";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export interface GeminiServiceApi {
  /**
   * Create an explicit context cache for grounding LLM calls.
   * Returns the cache resource name for use in generateWithCache.
   */
  readonly createContextCache: (options: {
    contents: string;
    displayName: string;
    model: "gemini-2.5-flash" | "gemini-2.5-pro";
    systemInstruction: string;
    ttlSeconds?: number;
  }) => Effect.Effect<string, GeminiApiError | GeminiAuthError>;

  /**
   * Delete a context cache (cleanup after pipeline run).
   */
  readonly deleteContextCache: (options: {
    cacheName: string;
  }) => Effect.Effect<void, GeminiApiError | GeminiAuthError>;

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

  /**
   * Call generateContent using a cached context.
   * System instruction and grounding data come from the cache — do NOT
   * include them in the request body.
   */
  readonly generateWithCache: (options: {
    cacheName: string;
    jsonMode?: boolean;
    maxOutputTokens?: number;
    model: "gemini-2.5-flash" | "gemini-2.5-pro";
    prompt: string;
  }) => Effect.Effect<string, GeminiApiError | GeminiAuthError>;
}

export class GeminiApiError extends Data.TaggedError("GeminiApiError")<{
  readonly message: string;
  /** True when re-sending the request is safe and may succeed later (429, 5xx, timeouts, transport failures). */
  readonly retryable?: boolean;
  readonly status?: number;
}> {}

export class GeminiAuthError extends Data.TaggedError("GeminiAuthError")<{
  readonly message: string;
}> {}

export class GeminiParseError extends Data.TaggedError("GeminiParseError")<{
  readonly message: string;
  readonly raw?: string;
}> {}

export class GeminiService extends Context.Tag("GeminiService")<
  GeminiService,
  GeminiServiceApi
>() {}

// ---------------------------------------------------------------------------
// Transient-failure retry policy
// ---------------------------------------------------------------------------

const RETRYABLE_STATUS_CODES: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504]);
const TRANSIENT_RETRY_ATTEMPTS = 5;

/**
 * Five retries with jittered exponential backoff (5s, 10s, 20s, 40s, 80s —
 * ~155s total). Vertex AI 429s are quota/login-rate failures that usually
 * clear within a minute, and each attempt has its own 300s request timeout.
 */
export const GEMINI_RETRY_SCHEDULE: Schedule.Schedule<[number, Duration.Duration]> = Schedule.intersect(
  Schedule.recurs(TRANSIENT_RETRY_ATTEMPTS),
  Schedule.jittered(Schedule.exponential("5 seconds")),
);

/** Re-sending is safe for throttling, upstream 5xx, timeouts, and transport failures. */
export function isRetryableGeminiApiError(error: GeminiApiError): boolean {
  if (error.retryable !== undefined) return error.retryable;
  return error.status !== undefined && RETRYABLE_STATUS_CODES.has(error.status);
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const GCP_PROJECT = process.env.GCP_PROJECT ?? "pokemon-496719";
const GCP_REGION = process.env.GCP_REGION ?? "us-central1";
const VERTEX_SCOPES = ["https://www.googleapis.com/auth/cloud-platform"];
const TIMEOUT = Duration.seconds(300);

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

function buildEndpoint(model: string): string {
  return `https://${GCP_REGION}-aiplatform.googleapis.com/v1/projects/${GCP_PROJECT}/locations/${GCP_REGION}/publishers/google/models/${model}:generateContent`;
}

/**
 * Retry only transient Vertex AI failures. Auth errors and malformed responses
 * fail immediately because re-sending cannot fix them.
 */
function retryTransient<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
  return Effect.retry(effect, {
    schedule: GEMINI_RETRY_SCHEDULE,
    while: (error: E) => error instanceof GeminiApiError && isRetryableGeminiApiError(error),
  });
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
            retryable: true,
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
        const retryable = RETRYABLE_STATUS_CODES.has(response.status);
        const errorText = yield* Effect.tryPromise({
          catch: () => new GeminiApiError({ message: `HTTP ${response.status}`, retryable, status: response.status }),
          try: () => response.text(),
        });
        return yield* Effect.fail(
          new GeminiApiError({ message: errorText, retryable, status: response.status }),
        );
      }

      const json: unknown = yield* Effect.tryPromise({
        catch: () => new GeminiApiError({ message: "Failed to parse response JSON", retryable: false }),
        try: () => response.json(),
      });

      const text = extractVertexText(json);
      if (!text) {
        return yield* Effect.fail(
          new GeminiApiError({ message: "No text in Vertex AI response", retryable: false }),
        );
      }

      return text;
    }).pipe(
      Effect.timeoutFail({
        duration: TIMEOUT,
        onTimeout: () => new GeminiApiError({ message: "Vertex AI request timed out (300s)", retryable: true }),
      }),
      retryTransient,
    );

  const generateJson: GeminiServiceApi["generateJson"] = (options) =>
    Effect.gen(function* () {
      const text = yield* generateContent({ ...options, jsonMode: true });
      return yield* parseGeminiJson(text);
    }).pipe(
      Effect.retry({ times: 2, while: (e) => e._tag === "GeminiParseError" }),
    );

  // -------------------------------------------------------------------------
  // Context Cache methods
  // -------------------------------------------------------------------------

  function buildCacheEndpoint(_model: string): string {
    return `https://${GCP_REGION}-aiplatform.googleapis.com/v1/projects/${GCP_PROJECT}/locations/${GCP_REGION}/cachedContents`;
  }

  const createContextCache: GeminiServiceApi["createContextCache"] = (options) =>
    Effect.gen(function* () {
      const token = yield* getToken();
      const endpoint = buildCacheEndpoint(options.model);

      const body = {
        contents: [{
          parts: [{ text: options.contents }],
          role: "user",
        }],
        displayName: options.displayName,
        model: `projects/${GCP_PROJECT}/locations/${GCP_REGION}/publishers/google/models/${options.model}`,
        systemInstruction: {
          parts: [{ text: options.systemInstruction }],
        },
        ttl: `${options.ttlSeconds ?? 3600}s`,
      };

      const response = yield* Effect.tryPromise({
        catch: (e) =>
          new GeminiApiError({
            message: `Context cache creation failed: ${e instanceof Error ? e.message : String(e)}`,
            retryable: true,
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
        const retryable = RETRYABLE_STATUS_CODES.has(response.status);
        const errorText = yield* Effect.tryPromise({
          catch: () => new GeminiApiError({ message: `HTTP ${response.status} creating cache`, retryable, status: response.status }),
          try: () => response.text(),
        });
        return yield* Effect.fail(
          new GeminiApiError({ message: `Cache creation failed: ${errorText}`, retryable, status: response.status }),
        );
      }

      const json: unknown = yield* Effect.tryPromise({
        catch: () => new GeminiApiError({ message: "Failed to parse cache creation response", retryable: false }),
        try: () => response.json(),
      });

      // Extract cache resource name from response
      if (typeof json !== "object" || json === null || !hasKey(json, "name")) {
        return yield* Effect.fail(
          new GeminiApiError({ message: "No 'name' field in cache creation response", retryable: false }),
        );
      }
      const name = json.name;
      if (typeof name !== "string") {
        return yield* Effect.fail(
          new GeminiApiError({ message: "Cache 'name' is not a string", retryable: false }),
        );
      }
      return name;
    }).pipe(
      Effect.timeoutFail({
        duration: Duration.seconds(120),
        onTimeout: () => new GeminiApiError({ message: "Context cache creation timed out (120s)", retryable: true }),
      }),
      retryTransient,
    );

  const generateWithCache: GeminiServiceApi["generateWithCache"] = (options) =>
    Effect.gen(function* () {
      const token = yield* getToken();
      const endpoint = buildEndpoint(options.model);

      const body: Record<string, unknown> = {
        cachedContent: options.cacheName,
        contents: [{ parts: [{ text: options.prompt }], role: "user" }],
        generationConfig: {
          maxOutputTokens: options.maxOutputTokens ?? 8192,
          temperature: options.jsonMode ? 0.1 : 0.7,
          ...(options.jsonMode && { responseMimeType: "application/json" }),
        },
      };

      const response = yield* Effect.tryPromise({
        catch: (e) =>
          new GeminiApiError({
            message: `Vertex AI cached request failed: ${e instanceof Error ? e.message : String(e)}`,
            retryable: true,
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
        const retryable = RETRYABLE_STATUS_CODES.has(response.status);
        const errorText = yield* Effect.tryPromise({
          catch: () => new GeminiApiError({ message: `HTTP ${response.status}`, retryable, status: response.status }),
          try: () => response.text(),
        });
        return yield* Effect.fail(
          new GeminiApiError({ message: errorText, retryable, status: response.status }),
        );
      }

      const json: unknown = yield* Effect.tryPromise({
        catch: () => new GeminiApiError({ message: "Failed to parse cached response JSON", retryable: false }),
        try: () => response.json(),
      });

      const text = extractVertexText(json);
      if (!text) {
        return yield* Effect.fail(
          new GeminiApiError({ message: "No text in cached Vertex AI response", retryable: false }),
        );
      }

      return text;
    }).pipe(
      Effect.timeoutFail({
        duration: TIMEOUT,
        onTimeout: () => new GeminiApiError({ message: "Vertex AI cached request timed out", retryable: true }),
      }),
      retryTransient,
    );

  const deleteContextCache: GeminiServiceApi["deleteContextCache"] = (options) =>
    Effect.gen(function* () {
      const token = yield* getToken();
      const endpoint = `https://${GCP_REGION}-aiplatform.googleapis.com/v1/${options.cacheName}`;

      const response = yield* Effect.tryPromise({
        catch: (e) =>
          new GeminiApiError({
            message: `Cache deletion failed: ${e instanceof Error ? e.message : String(e)}`,
          }),
        try: () =>
          fetch(endpoint, {
            headers: { "Authorization": `Bearer ${token}` },
            method: "DELETE",
          }),
      });

      if (!response.ok && response.status !== 404) {
        const errorText = yield* Effect.tryPromise({
          catch: () => new GeminiApiError({ message: `HTTP ${response.status} deleting cache`, status: response.status }),
          try: () => response.text(),
        });
        return yield* Effect.fail(
          new GeminiApiError({ message: `Cache deletion failed: ${errorText}`, status: response.status }),
        );
      }
    });

  return { createContextCache, deleteContextCache, generateContent, generateJson, generateWithCache } satisfies GeminiServiceApi;
});

export const GeminiServiceLive: Layer.Layer<GeminiService, GeminiAuthError> = Layer.effect(
  GeminiService,
  makeGeminiService,
);

// ---------------------------------------------------------------------------
// Vertex AI response extraction (safe runtime traversal, no type assertions)
// ---------------------------------------------------------------------------

/**
 * Parse a raw Gemini text response as JSON, stripping markdown fences.
 * Returns Effect that fails with GeminiParseError on invalid JSON.
 */
export function parseGeminiJson(text: string): Effect.Effect<unknown, GeminiParseError> {
  const cleaned = stripMarkdownFences(text);
  return Effect.try({
    catch: (e) =>
      new GeminiParseError({
        message: `Failed to parse Gemini JSON response: ${e instanceof Error ? e.message : String(e)}`,
        raw: cleaned.slice(0, 500),
      }),
    try: () => JSON.parse(cleaned),
  });
}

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
