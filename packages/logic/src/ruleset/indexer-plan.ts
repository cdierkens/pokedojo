export interface IndexerPlan {
  readonly toClassify: readonly string[];
  readonly toEmbed: readonly string[];
}

/** Pure gap computation for the incremental card-function indexer. */
export interface IndexerPlanInput {
  readonly classifiedIds: ReadonlySet<string>;
  readonly embeddedIds: ReadonlySet<string>;
  readonly legalIds: readonly string[];
}

export function computeIndexerPlan(input: IndexerPlanInput): IndexerPlan {
  const toClassify: string[] = [];
  const toEmbed: string[] = [];
  for (const id of input.legalIds) {
    if (!input.classifiedIds.has(id)) toClassify.push(id);
    if (!input.embeddedIds.has(id)) toEmbed.push(id);
  }
  return { toClassify, toEmbed };
}
