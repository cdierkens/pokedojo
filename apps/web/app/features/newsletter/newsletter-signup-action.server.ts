import { addToWaitlist, ScopedDb, ScopedDbLive } from "@pokedojo/db";
import { Effect, Either, Schema } from "effect";

import { requireFormData } from "~/lib/request-body";

import { type NewsletterSignupResult, NewsletterSignupSchema } from "./newsletter-signup";

export async function newsletterSignupAction({
  request,
}: {
  request: Request;
}): Promise<NewsletterSignupResult> {
  const formData = await requireFormData(request);
  const rawEmail = formData.get("email");
  const email = typeof rawEmail === "string" ? rawEmail : "";
  const decoded = await Effect.runPromise(
    Effect.either(Schema.decodeUnknown(NewsletterSignupSchema)({ email })),
  );

  if (Either.isLeft(decoded)) {
    return {
      error:
        email.trim().length === 0 ? "Enter your email address." : "Enter a valid email address.",
      status: "invalid",
    };
  }

  const program = Effect.gen(function* () {
    const scopedDb = yield* ScopedDb;
    const result = yield* addToWaitlist(scopedDb, decoded.right.email);
    return { email: result.email, status: "success" as const };
  }).pipe(
    Effect.provide(ScopedDbLive),
    Effect.catchAll((error) =>
      Effect.logWarning(`newsletter signup failed: ${error.message}`).pipe(
        Effect.as({
          error: "We couldn't subscribe you right now. Please try again in a moment.",
          status: "error" as const,
        }),
      ),
    ),
  );

  return Effect.runPromise(program);
}
