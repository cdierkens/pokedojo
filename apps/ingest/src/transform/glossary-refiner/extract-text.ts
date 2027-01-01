// ---------------------------------------------------------------------------
// Content text extractor for glossary pipeline
// Maps (content_type, metadata) → plain text for LLM extraction
// ---------------------------------------------------------------------------
import { toRecordFromJson } from "@pokedojo/logic";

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

  const meta = toRecordFromJson(item.metadata);
  if (!meta) return undefined;

  const raw = typeof meta[fieldName] === "string" ? meta[fieldName] : undefined;
  const text = raw === "__unavailable__" ? undefined : raw;
  if (!text) return undefined;

  if (item.title && item.title.trim().length > 0) {
    return `${item.title.trim()}\n\n${text}`;
  }
  return text;
}
