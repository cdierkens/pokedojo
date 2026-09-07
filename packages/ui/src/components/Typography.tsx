import React from "react";

import { cn } from "../lib/utils";

interface TypographyProps extends React.HTMLAttributes<HTMLElement> {
  children?: React.ReactNode;
}

export const H1 = ({ className, ...props }: TypographyProps) => (
  <h1
    className={cn(
      "scroll-m-20 text-4xl font-extrabold tracking-tight lg:text-5xl text-content-primary",
      className
    )}
    {...props}
  />
);

export const H2 = ({ className, ...props }: TypographyProps) => (
  <h2
    className={cn(
      "scroll-m-20 border-b border-border pb-2 text-3xl font-semibold tracking-tight first:mt-0 text-content-primary",
      className
    )}
    {...props}
  />
);

export const H3 = ({ className, ...props }: TypographyProps) => (
  <h3
    className={cn(
      "scroll-m-20 text-2xl font-semibold tracking-tight text-content-primary",
      className
    )}
    {...props}
  />
);

export const H4 = ({ className, ...props }: TypographyProps) => (
  <h4
    className={cn(
      "scroll-m-20 text-xl font-semibold tracking-tight text-content-primary",
      className
    )}
    {...props}
  />
);

export const P = ({ className, ...props }: TypographyProps) => (
  <p
    className={cn("leading-7 [&:not(:first-child)]:mt-6 text-content-secondary", className)}
    {...props}
  />
);

export const InlineCode = ({ className, ...props }: TypographyProps) => (
  <code
    className={cn(
      "relative rounded bg-surface-subdued px-[0.3rem] py-[0.2rem] font-mono text-sm font-semibold text-brand",
      className
    )}
    {...props}
  />
);

export const Subtle = ({ className, ...props }: TypographyProps) => (
  <p className={cn("text-sm text-content-subtle", className)} {...props} />
);

interface TextLinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  children?: React.ReactNode;
}

export const TextLink = ({ className, ...props }: TextLinkProps) => (
  <a
    className={cn(
      "text-brand underline underline-offset-2 hover:text-brand-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 rounded-sm",
      className
    )}
    {...props}
  />
);
