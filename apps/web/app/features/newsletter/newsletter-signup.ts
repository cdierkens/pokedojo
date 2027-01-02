import { Schema } from "effect";

export const NEWSLETTER_EMAIL_PATTERN = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/;

export const NewsletterSignupSchema = Schema.Struct({
  email: Schema.Trim.pipe(
    Schema.nonEmptyString(),
    Schema.pattern(NEWSLETTER_EMAIL_PATTERN),
  ),
});

export type NewsletterSignupInput = typeof NewsletterSignupSchema.Type;

export type NewsletterSignupResult =
  | { readonly email: string; readonly status: "success" }
  | { readonly error: string; readonly status: "error" | "invalid" };
