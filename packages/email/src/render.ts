import type { NewsletterEditionDoc } from "@pokedojo/db";

import { render } from "@react-email/render";
import { Effect } from "effect";
import * as React from "react";

import { EmailRenderError } from "./errors.js";
import { NewsletterEditionEmail } from "./templates/newsletter-edition.js";

export function renderEditionEmail(
  edition: NewsletterEditionDoc,
): Effect.Effect<{ html: string; text: string }, EmailRenderError> {
  return Effect.gen(function* () {
    const html = yield* Effect.tryPromise({
      catch: (e) => new EmailRenderError({ message: `Failed to render HTML: ${String(e)}` }),
      try: () => render(React.createElement(NewsletterEditionEmail, { edition })),
    });

    const text = yield* Effect.tryPromise({
      catch: (e) => new EmailRenderError({ message: `Failed to render text: ${String(e)}` }),
      try: () => render(React.createElement(NewsletterEditionEmail, { edition }), { plainText: true }),
    });

    return { html, text };
  });
}
