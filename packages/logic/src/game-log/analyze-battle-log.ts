/**
 * @deprecated Delegates to `npm-adapter.ts` (ADR 0014). Kept as a re-export
 * shim so existing import paths (`./game-log/analyze-battle-log.js`) keep
 * working through Phase 2. Deleted in Phase 4.
 */

export { analyzeBattleLog, type AnalyzeBattleLogError, type AnalyzeBattleLogOptions } from "./npm-adapter.js";
