/**
 * @deprecated Delegates to `npm-adapter.ts` (ADR 0014). Kept as a re-export
 * shim so existing import paths (`./game-log/parse-battle-log.js`) keep
 * working through Phase 2. Deleted in Phase 4.
 */

export { parseBattleLog, type ParseBattleLogOptions } from "./npm-adapter.js";
export { UnmatchedBattleLogLineError } from "@dierkens.dev/ptcgl-battle-log-parser";
