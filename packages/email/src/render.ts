import type { NewsletterEditionDoc } from "@pokedojo/db";

import { render } from "@react-email/render";
import { Effect } from "effect";
import * as React from "react";

import { EmailRenderError } from "./errors.js";
import {
  DraftReadyEmail,
  type DraftReadyEmailProps,
  draftReadySubject,
} from "./templates/draft-ready.js";
import { NewsletterEditionEmail } from "./templates/newsletter-edition.js";

export interface RenderedDraftReadyEmail {
  readonly html: string;
  readonly subject: string;
  readonly text: string;
}

export function renderDraftReadyEmail(
  props: DraftReadyEmailProps,
): Effect.Effect<RenderedDraftReadyEmail, EmailRenderError> {
  const subject = draftReadySubject(props.editionId);

  return Effect.gen(function* () {
    const html = yield* Effect.tryPromise({
      catch: (e) => new EmailRenderError({ message: `Failed to render HTML: ${String(e)}` }),
      try: () => render(React.createElement(DraftReadyEmail, props)),
    });

    const text = yield* Effect.tryPromise({
      catch: (e) => new EmailRenderError({ message: `Failed to render text: ${String(e)}` }),
      try: () =>
        render(React.createElement(DraftReadyEmail, props), {
          plainText: true,
        }),
    });

    return { html, subject, text };
  });
}

export function renderEditionEmail(
  edition: NewsletterEditionDoc,
  unsubscribeUrl: string,
): Effect.Effect<{ html: string; text: string }, EmailRenderError> {
  return Effect.gen(function* () {
    const html = yield* Effect.tryPromise({
      catch: (e) => new EmailRenderError({ message: `Failed to render HTML: ${String(e)}` }),
      try: () => render(React.createElement(NewsletterEditionEmail, { edition, unsubscribeUrl })),
    });

    const text = yield* Effect.tryPromise({
      catch: (e) => new EmailRenderError({ message: `Failed to render text: ${String(e)}` }),
      try: () =>
          render(React.createElement(NewsletterEditionEmail, { edition, unsubscribeUrl }), {
            plainText: true,
          }),
    });

    return { html, text };
  });
}
