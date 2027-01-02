import type { ShouldRevalidateFunctionArgs } from "react-router";

type NewsletterSignupRevalidationArgs = Pick<
  ShouldRevalidateFunctionArgs,
  "defaultShouldRevalidate" | "formMethod"
>;

export function newsletterSignupShouldRevalidate({
  defaultShouldRevalidate,
  formMethod,
}: NewsletterSignupRevalidationArgs): boolean {
  return formMethod === "POST" ? false : defaultShouldRevalidate;
}
