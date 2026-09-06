// ---------------------------------------------------------------------------
// Content text extractor for glossary pipeline
// Maps (content_type, metadata) → plain text for LLM extraction
// ---------------------------------------------------------------------------

interface ExtractableItem {
  readonly content_type: string;
  readonly metadata: unknown;
  readonly title: string;
}

const CONTENT_TYPE_FIELD_MAP: Record<string, string> = {
  article: "body_text",
  post: "selftext",
  tweet: "fullText",
  vod_transcript: "transcript_text",
};

export function extractTextFromItem(item: ExtractableItem): string | undefined {
  const fieldName = CONTENT_TYPE_FIELD_MAP[item.content_type];
  if (!fieldName) return undefined;

  const meta = parseMetadata(item.metadata);
  if (!meta) return undefined;

  const raw = typeof meta[fieldName] === "string" ? meta[fieldName] : undefined;
  const text = raw === "__unavailable__" ? undefined : raw;
  if (!text) return undefined;

  if (item.title && item.title.trim().length > 0) {
    return `${item.title.trim()}\n\n${text}`;
  }
  return text;
}

function parseMetadata(metadata: unknown): Record<string, unknown> | undefined {
  if (metadata === null || metadata === undefined) return undefined;
  if (typeof metadata === "object") return toRecord(metadata);
  if (typeof metadata === "string") {
    // BQ stores metadata as JSON strings — always valid
    const parsed: unknown = JSON.parse(metadata);
    if (typeof parsed === "object" && parsed !== null) return toRecord(parsed);
  }
  return undefined;
}

function toRecord(obj: null | object): Record<string, unknown> | undefined {
  if (obj === null) return undefined;
  return Object.fromEntries(Object.entries(obj));
}
