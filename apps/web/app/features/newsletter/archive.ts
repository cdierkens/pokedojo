import type { NewsletterEditionDoc } from "@pokedojo/db";

import { isPublishedEdition } from "@pokedojo/logic";

export interface AdjacentEditions {
  readonly next: NewsletterEditionDoc | null;
  readonly previous: NewsletterEditionDoc | null;
}

export interface NewsletterArchive {
  readonly featured: NewsletterEditionDoc | null;
  readonly groups: readonly NewsletterArchiveMonth[];
}

export interface NewsletterArchiveMonth {
  readonly editions: readonly NewsletterEditionDoc[];
  readonly key: string;
  readonly label: string;
}

export function buildNewsletterArchive(
  editions: readonly NewsletterEditionDoc[],
): NewsletterArchive {
  const ordered = [...editions].sort(compareEditionDateDesc);
  const featured = ordered[0] ?? null;
  const groups: NewsletterArchiveMonth[] = [];

  for (const edition of ordered.slice(1)) {
    const key = monthKey(edition.id);
    const existing = groups.find((group) => group.key === key);
    if (existing !== undefined) {
      groups[groups.indexOf(existing)] = {
        ...existing,
        editions: [...existing.editions, edition],
      };
    } else {
      groups.push({ editions: [edition], key, label: monthLabel(key) });
    }
  }

  return { featured, groups };
}

export function findAdjacentPublishedEditions(
  editions: readonly NewsletterEditionDoc[],
  editionId: string,
): AdjacentEditions {
  const published = editions.filter(isPublishedEdition).sort(compareEditionDateDesc);
  const index = published.findIndex((edition) => edition.id === editionId);

  if (index >= 0) {
    return {
      next: published[index - 1] ?? null,
      previous: published[index + 1] ?? null,
    };
  }

  return {
    next: published.filter((edition) => edition.id > editionId).at(-1) ?? null,
    previous: published.find((edition) => edition.id < editionId) ?? null,
  };
}

export function formatEditionDate(editionId: string): string {
  const date = new Date(`${editionId}T00:00:00`);
  if (Number.isNaN(date.getTime())) return editionId;
  return date.toLocaleDateString("en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function compareEditionDateDesc(left: NewsletterEditionDoc, right: NewsletterEditionDoc): number {
  return right.id.localeCompare(left.id);
}

function monthKey(editionId: string): string {
  return editionId.slice(0, 7);
}

function monthLabel(key: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(key);
  if (match === null) return key;
  const [, year = "", month = ""] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
  if (Number.isNaN(date.getTime())) return key;
  return date.toLocaleDateString("en-US", {
    month: "long",
    timeZone: "UTC",
    year: "numeric",
  });
}
