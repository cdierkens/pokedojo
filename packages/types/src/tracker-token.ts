import { Schema as S } from "effect";

/**
 * A personal PTCGL Tracker token record at `trackerTokens/{id}`. `id` is the
 * sha256 hex of the plaintext token; the plaintext is never stored.
 */

export const TRACKER_TOKEN_SCOPE = "battle-logs:write";

export const TrackerTokenSchema = S.Struct({
  createdAt: S.Number,
  id: S.String,
  label: S.String,
  lastUsedAt: S.NullOr(S.Number),
  scope: S.Literal(TRACKER_TOKEN_SCOPE),
  uid: S.String,
});

export type TrackerToken = S.Schema.Type<typeof TrackerTokenSchema>;

export const TrackerTokenLabelSchema = S.Trim.pipe(S.minLength(1), S.maxLength(40));
