import { Schema as S } from "effect";

import { GameActionSchema } from "./action.js";
import { GameEventSchema } from "./event.js";

export const MoveSchema = S.Union(GameActionSchema, GameEventSchema);
export type Move = S.Schema.Type<typeof MoveSchema>;
