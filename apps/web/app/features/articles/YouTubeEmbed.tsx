import { TextLink } from "@pokedojo/ui";

export interface YouTubeEmbedProps {
  /** YouTube video id (the `v=` query value). */
  id: string;
  /** Start offset in seconds. */
  start?: number;
  /** Accessible name for the player frame. */
  title: string;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * Responsive YouTube embed for article prose, with a plain link fallback.
 * Uses the nocookie host so the embed does not set tracking cookies.
 */
export function YouTubeEmbed({ id, start, title }: YouTubeEmbedProps) {
  if (!VIDEO_ID.test(id)) return null;

  const offset = start !== undefined && start > 0 ? Math.floor(start) : null;
  const embedSrc = `https://www.youtube-nocookie.com/embed/${id}${offset === null ? "" : `?start=${offset}`}`;
  const watchHref = `https://www.youtube.com/watch?v=${id}${offset === null ? "" : `&t=${offset}s`}`;

  return (
    <figure className="not-prose my-8">
      <div className="aspect-video w-full overflow-hidden rounded-lg border border-border bg-surface-sunken shadow-md">
        <iframe
          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          className="h-full w-full"
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          src={embedSrc}
          title={title}
        />
      </div>
      <figcaption className="mt-2 text-center text-sm text-content-subtle">
        {title}.{" "}
        <TextLink href={watchHref} rel="noreferrer" target="_blank">
          Watch on YouTube
        </TextLink>
      </figcaption>
    </figure>
  );
}
