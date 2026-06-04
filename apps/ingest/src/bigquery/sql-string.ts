/**
 * Escapes a string value for safe use in a BigQuery SQL string literal.
 * Handles NULL, single quotes, backslashes, and control characters
 * (newlines, tabs, carriage returns) that would break PARSE_JSON or SQL parsing.
 */
export function sqlString(value: null | string): string {
  if (value === null) return "NULL";
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return `'${escaped}'`;
}
