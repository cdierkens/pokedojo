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
  const [status, setStatus] = React.useState<ImageStatus>(src ? "loading" : "error");

  React.useEffect(() => {
    setStatus(src ? "loading" : "error");
  }, [src]);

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
        src={src}
        {...props}
      />
    </span>
  );
}