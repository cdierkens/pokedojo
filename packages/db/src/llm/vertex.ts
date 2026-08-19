/**
 * VertexAiService — shared Vertex AI Effect client (Gemini generateContent +
 * text embeddings) for the read side (web, CLI) and ingest.
 *
 * Auth: Google Cloud Application Default Credentials (ADC) via google-auth-library.
 *   - Locally: `gcloud auth application-default login`
 *   - Cloud Run: automatic via service account metadata
 *
 * This mirrors apps/ingest/src/summarize/gemini.ts so both sides share one
 * prompt/response contract. Embeddings are added in a later plan.
 */
import { Context, Data, Duration, Effect, Layer } from "effect";
import { GoogleAuth } from "google-auth-library";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export interface VertexAiService {
  /** Call generateContent and return the raw text response. */
  readonly generateContent: (options: {
    jsonMode?: boolean;
    maxOutputTokens?: number;
    model: VertexModel;
    prompt: string;
    systemPrompt?: string;
  }) => Effect.Effect<string, VertexAiError>;

  /** Call generateContent in JSON mode and parse to `unknown` (callers validate). */
  readonly generateJson: (options: {
    maxOutputTokens?: number;
    model: VertexModel;
    prompt: string;
    systemPrompt?: string;
  }) => Effect.Effect<unknown, VertexAiError | VertexParseError>;

  /** Embed a single text into a dense vector. */
  readonly embedText: (text: string) => Effect.Effect<readonly number[], VertexAiError>;

  /** Embed many texts in one predict request. Returns vectors in input order. */
  readonly embedBatch: (texts: readonly string[]) => Effect.Effect<readonly (readonly number[])[], VertexAiError>;
}

export type VertexModel = "gemini-2.5-flash" | "gemini-2.5-pro";

// ---------------------------------------------------------------------------
// Service interface
// ---------------------------------------------------------------------------

export class VertexAiError extends Data.TaggedError("VertexAiError")<{
  readonly message: string;
  readonly raw?: string;
  readonly status?: number;
}> {}

export class VertexParseError extends Data.TaggedError("VertexParseError")<{
  readonly message: string;
  readonly raw?: string;
}> {}

export const VertexAiService = Context.GenericTag<VertexAiService>(
  "@pokedojo/VertexAiService",
);

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const GCP_PROJECT = process.env.GCP_PROJECT ?? "pokemon-496719";
const GCP_REGION = process.env.GCP_REGION ?? "us-central1";
const VERTEX_SCOPES = ["https://www.googleapis.com/auth/cloud-platform"];
const TIMEOUT = Duration.seconds(300);

export const EMBEDDING_MODEL = "text-embedding-005";
export const EMBEDDING_DIMENSIONS = 768;

function buildEmbedEndpoint(): string {
  return `https://${GCP_REGION}-aiplatform.googleapis.com/v1/projects/${GCP_PROJECT}/locations/${GCP_REGION}/publishers/google/models/${EMBEDDING_MODEL}:predict`;
}

export function extractVertexText(json: unknown): string | undefined {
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

// ---------------------------------------------------------------------------
// Pure helpers (exported for tests)
// ---------------------------------------------------------------------------

export function parseEmbeddingValues(json: unknown): readonly number[] | undefined {
  if (typeof json !== "object" || json === null) return undefined;
  if (!hasKey(json, "predictions")) return undefined;
  const predictions = json.predictions;
  if (!Array.isArray(predictions) || predictions.length === 0) return undefined;
  const first: unknown = predictions[0];
  if (typeof first !== "object" || first === null) return undefined;
  if (!hasKey(first, "embeddings")) return undefined;
  const embeddings = first.embeddings;
  if (typeof embeddings !== "object" || embeddings === null) return undefined;
  if (!hasKey(embeddings, "values")) return undefined;
  const values = embeddings.values;
  if (!Array.isArray(values)) return undefined;
  const nums: number[] = [];
  for (const v of values) {
    if (typeof v === "number") nums.push(v);
  }
  return nums.length > 0 ? nums : undefined;
}

export function parseEmbeddingsBatch(json: unknown): readonly (readonly number[])[] | undefined {
  if (typeof json !== "object" || json === null) return undefined;
  if (!hasKey(json, "predictions")) return undefined;
  const predictions = json.predictions;
  if (!Array.isArray(predictions)) return undefined;
  const out: number[][] = [];
  for (const prediction of predictions) {
    if (typeof prediction !== "object" || prediction === null) return undefined;
    if (!hasKey(prediction, "embeddings")) return undefined;
    const embeddings = prediction.embeddings;
    if (typeof embeddings !== "object" || embeddings === null) return undefined;
    if (!hasKey(embeddings, "values")) return undefined;
    const values = embeddings.values;
    if (!Array.isArray(values)) return undefined;
    const nums: number[] = [];
    for (const v of values) {
      if (typeof v === "number") nums.push(v);
    }
    if (nums.length === 0) return undefined;
    out.push(nums);
  }
  return out;
}

export function parseJsonFenced(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.startsWith("```")) {
    const firstNewline = trimmed.indexOf("\n");
    const lastFence = trimmed.lastIndexOf("```");
    if (lastFence > firstNewline) {
      return JSON.parse(trimmed.slice(firstNewline + 1, lastFence).trim());
    }
  }
  return JSON.parse(trimmed);
}

function buildEndpoint(model: string): string {
  return `https://${GCP_REGION}-aiplatform.googleapis.com/v1/projects/${GCP_PROJECT}/locations/${GCP_REGION}/publishers/google/models/${model}:generateContent`;
}

function hasKey<K extends string>(obj: object, key: K): obj is Record<K, unknown> {
  return key in obj;
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

const makeVertexAiService = Effect.gen(function* () {
  const auth = yield* Effect.tryPromise({
    catch: (e) =>
      new VertexAiError({
        message: `Failed to initialize Google Auth: ${e instanceof Error ? e.message : String(e)}`,
      }),
    try: async () => {
      const googleAuth = new GoogleAuth({ scopes: VERTEX_SCOPES });
      await googleAuth.getClient();
      return googleAuth;
    },
  });

  const getToken = (): Effect.Effect<string, VertexAiError> =>
    Effect.tryPromise({
      catch: (e) =>
        new VertexAiError({
          message: `Failed to get access token: ${e instanceof Error ? e.message : String(e)}`,
        }),
      try: async () => {
        const client = await auth.getClient();
        const tokenResponse = await client.getAccessToken();
        const token = typeof tokenResponse === "string" ? tokenResponse : tokenResponse.token;
        if (!token) return Promise.reject(new Error("No token returned"));
        return token;
      },
    });

  const generateContent: VertexAiService["generateContent"] = (options) =>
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
        body.systemInstruction = { parts: [{ text: options.systemPrompt }] };
      }

      const response = yield* Effect.tryPromise({
        catch: (e) =>
          new VertexAiError({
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
          catch: () => new VertexAiError({ message: `HTTP ${response.status}`, status: response.status }),
          try: () => response.text(),
        });
        return yield* Effect.fail(
          new VertexAiError({ message: errorText, status: response.status }),
        );
      }

      const json: unknown = yield* Effect.tryPromise({
        catch: () => new VertexAiError({ message: "Failed to parse response JSON" }),
        try: () => response.json(),
      });

      const text = extractVertexText(json);
      if (!text) {
        return yield* Effect.fail(new VertexAiError({ message: "No text in Vertex AI response" }));
      }
      return text;
    }).pipe(
      Effect.timeoutFail({
        duration: TIMEOUT,
        onTimeout: () => new VertexAiError({ message: "Vertex AI request timed out (300s)" }),
      }),
    );

  const generateJson: VertexAiService["generateJson"] = (options) =>
    Effect.gen(function* () {
      const text = yield* generateContent({ ...options, jsonMode: true });
      return yield* Effect.try({
        catch: (e) =>
          new VertexParseError({
            message: `Failed to parse Gemini JSON response: ${e instanceof Error ? e.message : String(e)}`,
            raw: text.slice(0, 500),
          }),
        try: () => parseJsonFenced(text),
      });
    }).pipe(Effect.retry({ times: 2, while: (e) => e._tag === "VertexParseError" }));

  const embedBatch = (texts: readonly string[]): Effect.Effect<readonly (readonly number[])[], VertexAiError> =>
    Effect.gen(function* () {
      if (texts.length === 0) return [] as const;
      const token = yield* getToken();
      const endpoint = buildEmbedEndpoint();

      const body = { instances: texts.map((t) => ({ content: t })) };

      const response = yield* Effect.tryPromise({
        catch: (e) =>
          new VertexAiError({
            message: `Vertex embedding request failed: ${e instanceof Error ? e.message : String(e)}`,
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
          catch: () => new VertexAiError({ message: `HTTP ${response.status}`, status: response.status }),
          try: () => response.text(),
        });
        return yield* Effect.fail(new VertexAiError({ message: errorText, status: response.status }));
      }

      const json: unknown = yield* Effect.tryPromise({
        catch: () => new VertexAiError({ message: "Failed to parse embedding response" }),
        try: () => response.json(),
      });

      const values = parseEmbeddingsBatch(json);
      if (!values || values.length !== texts.length) {
        return yield* Effect.fail(new VertexAiError({ message: "Embedding response count mismatch" }));
      }
      return values;
    }).pipe(
      Effect.timeoutFail({
        duration: TIMEOUT,
        onTimeout: () => new VertexAiError({ message: "Vertex embedding request timed out (300s)" }),
      }),
    );

  const embedText = (text: string): Effect.Effect<readonly number[], VertexAiError> =>
    Effect.gen(function* () {
      const batch = yield* embedBatch([text]);
      return batch[0] ?? [];
    });

  return { embedBatch, embedText, generateContent, generateJson } satisfies VertexAiService;
});

export const VertexAiLive: Layer.Layer<VertexAiService, VertexAiError> = Layer.effect(
  VertexAiService,
  makeVertexAiService,
);
