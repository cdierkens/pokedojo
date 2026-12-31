import type { ReleaseNoteDoc } from "@pokedojo/db";

export function formatReleaseNoteDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
    year: "numeric",
  }).format(new Date(iso));
}

export function selectVisibleReleaseNotes(
  notes: readonly ReleaseNoteDoc[],
  isPreview: boolean,
): readonly ReleaseNoteDoc[] {
  return [...notes]
    .filter((note) => isPreview || note.status === "published")
    .sort((a, b) => {
      const aDate = a.publishedAt ?? a.generatedAt;
      const bDate = b.publishedAt ?? b.generatedAt;
      return bDate.localeCompare(aDate) || b.generatedAt.localeCompare(a.generatedAt);
    });
}
