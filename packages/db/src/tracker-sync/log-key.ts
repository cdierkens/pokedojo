import { normalizeBattleLog } from "@pokedojo/logic";
import { createHash } from "node:crypto";

/** Synced log key: sha256 hex of the normalised battle log. Shared by receive, paste and backfill. */
export const battleLogKey = (rawLog: string): string =>
  createHash("sha256").update(normalizeBattleLog(rawLog)).digest("hex");
