import { createHash } from "node:crypto";

/** SHA-256 hash of a prompt template for traceability in BQ rows */
export function promptHash(promptTemplate: string): string {
  return createHash("sha256").update(promptTemplate).digest("hex");
}
