export interface DatedArticle {
  readonly publishedAt: string;
}

export function selectRecentArticles<T extends DatedArticle>(
  articles: readonly T[],
  limit = 3,
): T[] {
  return [...articles]
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, limit);
}
