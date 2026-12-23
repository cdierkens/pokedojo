import { Image } from "@pokedojo/ui";

export interface ArticleFigureProps {
  readonly alt: string;
  readonly caption: string;
  readonly height: number;
  readonly src: string;
  readonly width: number;
}

/**
 * Screenshot figure for article prose. Images live under `/images/articles/`
 * and always carry alt text and a caption; missing pieces render nothing
 * rather than an unstyled or inaccessible image.
 */
export function ArticleFigure({ alt, caption, height, src, width }: ArticleFigureProps) {
  if (!src.startsWith("/images/articles/") || alt.trim() === "" || caption.trim() === "") return null;

  return (
    <figure className="not-prose my-8">
      <Image
        alt={alt}
        className="w-full overflow-hidden rounded-lg border border-border bg-surface-raised shadow-md"
        height={height}
        loading="lazy"
        src={src}
        width={width}
      />
      <figcaption className="mt-2 text-sm text-content-subtle">{caption}</figcaption>
    </figure>
  );
}
