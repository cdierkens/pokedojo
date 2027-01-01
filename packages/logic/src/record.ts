import { Option, Schema } from "effect";

const decodeJson = Schema.decodeUnknownOption(Schema.parseJson(Schema.Unknown));

/** Internal predicate: only non-null, non-array objects are records. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Returns a shallow copy of a non-null, non-array object, or `{}` otherwise. Arrays are never records. */
export function toRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? Object.fromEntries(Object.entries(value)) : {};
}

/** Returns a shallow copy of a non-null, non-array object, or `null` otherwise. Arrays are never records. */
export function toRecordOrNull(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? Object.fromEntries(Object.entries(value)) : null;
}

/**
 * Parses JSON strings and returns the same record semantics as `toRecordOrNull`.
 * Arrays, primitives, `null`, and malformed JSON return `null`.
 */
export function toRecordFromJson(value: unknown): Record<string, unknown> | null {
  if (typeof value === "string") {
    const parsed = decodeJson(value);
    return Option.isNone(parsed) ? null : toRecordOrNull(parsed.value);
  }
  return toRecordOrNull(value);
}
