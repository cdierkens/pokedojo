import { Schema as S } from "effect";

export const CoverageSchema = S.Struct({
  ratio: S.Number,
  recognizedLines: S.Number,
  totalLines: S.Number,
  unknownNodes: S.Number,
});
export type Coverage = S.Schema.Type<typeof CoverageSchema>;
