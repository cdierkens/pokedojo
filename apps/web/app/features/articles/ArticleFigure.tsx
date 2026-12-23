import { Image, type ImageSource } from "@pokedojo/ui";

const ARTICLE_IMAGE_PREFIX = "/images/articles/";
const MOBILE_MEDIA_QUERY = "(max-width: 767px)";

export interface ArticleFigureProps {
  readonly alt: string;
  readonly caption: string;
  readonly height: Dimension;
  readonly mobileHeight?: Dimension;
  readonly mobileSrc?: string;
  readonly mobileWidth?: Dimension;
  readonly src: string;
  readonly width: Dimension;
}

type Dimension = number | string;

/**
 * Screenshot figure for article prose. Images live under `/images/articles/`
 * and always carry alt text and a caption; missing pieces render nothing
 * rather than an unstyled or inaccessible image. Optional mobile props add a
 * narrow-viewport `<source>` so phones get a phone-width capture.
 */
export function ArticleFigure({
  alt,
  caption,
  height,
  mobileHeight,
  mobileSrc,
  mobileWidth,
  src,
  width,
}: ArticleFigureProps) {
  if (!isArticleImage(src) || alt.trim() === "" || caption.trim() === "") return null;

  const hasMobile = mobileSrc !== undefined || mobileWidth !== undefined || mobileHeight !== undefined;
  const parsedMobileWidth = toPositiveDimension(mobileWidth);
  const parsedMobileHeight = toPositiveDimension(mobileHeight);
  if (
    hasMobile &&
    (!isArticleImage(mobileSrc) || parsedMobileWidth === null || parsedMobileHeight === null)
  ) {
    return null;
  }

  const sources: readonly ImageSource[] | undefined =
    mobileSrc !== undefined && parsedMobileWidth !== null && parsedMobileHeight !== null
      ? [
          {
            height: parsedMobileHeight,
            media: MOBILE_MEDIA_QUERY,
            srcSet: mobileSrc,
            width: parsedMobileWidth,
          },
        ]
      : undefined;

  return (
    <figure className="not-prose my-8">
      <Image
        alt={alt}
        className="w-full overflow-hidden rounded-lg border border-border bg-surface-raised shadow-md"
        height={height}
        loading="lazy"
        sources={sources}
        src={src}
        width={width}
      />
      <figcaption className="mt-2 text-sm text-content-subtle">{caption}</figcaption>
    </figure>
  );
}

function isArticleImage(src: string | undefined): src is string {
  return src?.startsWith(ARTICLE_IMAGE_PREFIX) === true;
}

function toPositiveDimension(value: Dimension | undefined): null | number {
  if (value === undefined) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}
