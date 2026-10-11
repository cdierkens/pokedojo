/**
 * @deprecated Delegates to `npm-adapter.ts` (ADR 0014). Kept as a re-export
 * shim so existing import paths (`./game-log/detect-players.js`) keep
 * working through Phase 2. Deleted in Phase 4.
 */

export { detectPlayers, type DetectedPlayers } from "./npm-adapter.js";
export { PlayerDetectionError } from "@dierkens.dev/ptcgl-battle-log-parser";
