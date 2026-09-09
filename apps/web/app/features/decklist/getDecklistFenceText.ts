import { isValidElement, type ReactNode } from "react";

/**
 * Detect a fenced code block tagged with the `decklist` language (markdown-to-jsx
 * renders it as a child element whose className contains `lang-decklist` and/or
 * `language-decklist`) and return the raw decklist text. Returns null for any
 * other block.
 */
export function getDecklistFenceText(children: ReactNode): null | string {
  if (!isValidElement(children)) return null;
  const props = toRecord(children.props);
  const className = props.className;
  if (
    typeof className !== "string" ||
    (!className.includes("lang-decklist") && !className.includes("language-decklist"))
  ) {
    return null;
  }
  const text = props.children;
  return typeof text === "string" ? text : null;
}

function toRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) return {};
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  return value as Record<string, unknown>;
}
