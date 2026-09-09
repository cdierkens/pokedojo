import { ImageIcon } from "lucide-react";
import React from "react";

import { cn } from "../lib/utils";
import { Skeleton } from "./Skeleton";

export type ImageProps = Omit<React.ImgHTMLAttributes<HTMLImageElement>, "onError" | "onLoad">;

type ImageStatus = "error" | "loaded" | "loading";

/**
 * Card image with a loading skeleton and a broken-image fallback. The wrapping
 * span owns layout dimensions (pass a fixed size via className); the img fills
 * it and stays invisible until loaded. Callers pass `alt` — use `""` for
 * decorative images where adjacent text already carries the semantics.
 */
export function Image({ alt, className, src, ...props }: ImageProps) {
  const [status, setStatus] = React.useState<ImageStatus>(() => (src ? "loading" : "error"));

  // Callback ref fires when the element mounts (and on src change via the keyed
  // re-render), so cached or already-hydrated images sync immediately instead of
  // waiting for an onLoad event that may never come.
  const imgRef = React.useCallback(
    (node: HTMLImageElement | null) => {
      if (node === null) return;
      setStatus(statusFromNode(node, Boolean(src)));
    },
    [src],
  );

  return (
    <span className={cn("relative block", className)}>
      {status === "loading" ? (
        <Skeleton aria-hidden="true" className="absolute inset-0" data-testid="image-skeleton" />
      ) : null}
      {status === "error" ? (
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center bg-surface-sunken text-content-subtle"
          data-testid="image-fallback"
        >
          <ImageIcon className="h-6 w-6" />
        </span>
      ) : null}
      <img
        alt={alt}
        className={cn("h-full w-full object-contain", status === "loaded" ? "visible" : "invisible")}
        onError={() => setStatus("error")}
        onLoad={() => setStatus("loaded")}
        ref={imgRef}
        src={src}
        {...props}
      />
    </span>
  );
}

/** Derive the load status from the DOM element's own state. */
function statusFromNode(node: HTMLImageElement, hasSrc: boolean): ImageStatus {
  if (!hasSrc) return "error";
  // `complete` is true once the image has either finished loading or failed.
  // Browsers set it before React attaches onLoad for already-cached images, and
  // on SSR the <img> may finish loading before hydration — so relying on the
  // onLoad event alone leaves the skeleton stuck forever. `naturalWidth === 0`
  // distinguishes a failed load from a successful one.
  if (!node.complete) return "loading";
  return node.naturalWidth > 0 ? "loaded" : "error";
}
