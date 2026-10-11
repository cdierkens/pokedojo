/**
 * @deprecated Delegates to `npm-adapter.ts` (ADR 0014). Kept as a re-export
 * shim so existing import paths (`./game-log/parse-battle-log.js`) keep
 * working through Phase 2. Deleted in Phase 4.
 */

export { parseBattleLog, type ParseBattleLogOptions, UnmatchedBattleLogLineError } from "./npm-adapter.js";
