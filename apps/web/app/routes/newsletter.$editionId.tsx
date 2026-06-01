import {
  EditionNotFoundError,
  FirestoreConnectionError,
  FirestorePermissionError,
  NewsletterQueries,
  NewsletterQueriesLive,
} from '@pokedojo/db';
import { MailerSendClient, MailerSendClientLive, MailerSendConfig, renderEditionEmail } from '@pokedojo/email';
import { Cause, Chunk, Effect, Exit, Layer } from 'effect';
import { type ActionFunctionArgs, type LoaderFunctionArgs } from 'react-router';
import { Form, Link, useActionData, useLoaderData } from 'react-router';

import { RouteErrorBoundary } from '~/components/route-error-boundary';

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/newsletter", label: "Back to newsletter" }} />;
}

const MailerSendConfigLive = Layer.succeed(MailerSendConfig, {
  apiKey: process.env.MAILERSEND_API_KEY ?? "",
  fromEmail: process.env.MAILERSEND_FROM_EMAIL ?? "newsletter@mail.pokedojo.pro",
  fromName: "PokeDojo",
});

const MailerSendLive = MailerSendClientLive.pipe(Layer.provide(MailerSendConfigLive));

export async function action({ params, request }: ActionFunctionArgs) {
  const adminSecret = process.env.ADMIN_SECRET;
  const formData = await request.formData();
  const submittedSecret = formData.get("adminSecret")?.toString();

  if (!adminSecret || submittedSecret !== adminSecret) {
    return Response.json({ error: "Unauthorized" }, { status: 403 });
  }

  const editionId = params.editionId;
  if (!editionId) {
    return Response.json({ error: "Edition ID required" }, { status: 400 });
  }

  const program = Effect.gen(function* () {
    const queries = yield* NewsletterQueries;
    const mailerSend = yield* MailerSendClient;

    // Fetch edition
    const edition = yield* queries.getEdition(editionId);

    // Guard: only send approved editions
    if (edition.status === "sent") {
      return { alreadySent: true };
    }

    // Render email
    const { html, text } = yield* renderEditionEmail(edition);

    // Get all recipients
    const recipients = yield* mailerSend.listRecipients();
    if (recipients.length === 0) {
      return { error: "No recipients found" };
    }

    // Send in batches of 50
    const batches: { email: string }[][] = [];
    for (let i = 0; i < recipients.length; i += 50) {
      batches.push(recipients.slice(i, i + 50).map((r) => ({ email: r.email })));
    }

    for (const batch of batches) {
      yield* mailerSend.sendEmail({
        html,
        subject: `⚡ PokeDojo Weekly — ${editionId}`,
        text,
        to: batch,
      });
    }

    // Update status
    yield* queries.updateEditionStatus(editionId, "sent", new Date().toISOString());

    return { recipientCount: recipients.length, sent: true };
  });

  const exit = await Effect.runPromiseExit(
    program.pipe(
      Effect.provide(NewsletterQueriesLive),
      Effect.provide(MailerSendLive),
    ),
  );

  if (Exit.isSuccess(exit)) {
    return exit.value;
  }

  const errors = Chunk.toReadonlyArray(Cause.failures(exit.cause));
  await Effect.runPromise(Effect.logError(`Newsletter send error: ${JSON.stringify(errors)}`));
  return Response.json({ error: "Failed to send newsletter" }, { status: 500 });
}

export async function loader({ params }: LoaderFunctionArgs) {
  const editionId = params.editionId;
  if (!editionId) {
    return Promise.reject(new Response('Edition ID required', { status: 400 }));
  }

  const program = Effect.gen(function* () {
    const queries = yield* NewsletterQueries;
    return yield* queries.getEdition(editionId);
  });

  const exit = await Effect.runPromiseExit(program.pipe(
    Effect.provide(NewsletterQueriesLive),
  ));

  if (Exit.isSuccess(exit)) {
    return { edition: exit.value };
  }

  const errors = Chunk.toReadonlyArray(Cause.failures(exit.cause));
  const firstError = errors[0];
  if (firstError instanceof EditionNotFoundError) {
    return Promise.reject(new Response('Edition not found', { status: 404 }));
  }
  if (firstError instanceof FirestoreConnectionError) {
    return Promise.reject(new Response('Database unavailable', { status: 503 }));
  }
  if (firstError instanceof FirestorePermissionError) {
    return Promise.reject(new Response('Database access denied', { status: 500 }));
  }
  return Promise.reject(new Response('Unexpected error loading edition', { status: 500 }));
}

export default function NewsletterDetail() {
  const { edition } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();

  return (
    <div className="max-w-4xl mx-auto py-12 px-4">
      {/* Header */}
      <div className="mb-8">
        <Link
          className="text-sm text-content-muted hover:text-brand transition-colors mb-4 inline-block"
          to="/newsletter"
        >
          ← All editions
        </Link>
        <div className="flex items-center gap-3">
          <h1 className="text-3xl font-bold text-content-primary">
            {formatDate(edition.id)}
          </h1>
          {edition.status === 'draft' && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-yellow-500/20 text-yellow-400 uppercase">
              Draft
            </span>
          )}
          {edition.status === 'sent' && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-green-500/20 text-green-400 uppercase">
              Sent
            </span>
          )}
        </div>
      </div>

      {/* Send Action */}
      {edition.status !== 'sent' && process.env.ADMIN_SECRET && (
        <div className="mb-8 p-4 rounded-lg border border-brand/30 bg-surface-100">
          <Form method="post">
            <input name="adminSecret" type="hidden" value={process.env.ADMIN_SECRET} />
            <button
              className="px-4 py-2 bg-brand text-black font-semibold rounded-md hover:bg-brand/90 transition-colors"
              type="submit"
            >
              Send to all subscribers
            </button>
          </Form>
          {actionData && 'sent' in actionData && (
            <p className="mt-2 text-green-400 text-sm">
              ✅ Newsletter sent to {actionData.recipientCount} subscribers!
            </p>
          )}
          {actionData && 'alreadySent' in actionData && (
            <p className="mt-2 text-yellow-400 text-sm">
              ⚠️ This edition has already been sent.
            </p>
          )}
          {actionData && 'error' in actionData && (
            <p className="mt-2 text-red-400 text-sm">
              ❌ {actionData.error}
            </p>
          )}
        </div>
      )}

      {/* Intro */}
      <p className="text-content-secondary text-lg mb-10 leading-relaxed">
        {edition.intro}
      </p>

      {/* Sections */}
      <div className="space-y-10">
        {edition.sections.map((section) => (
          <section key={section.category}>
            <h2 className="text-xl font-semibold text-content-primary mb-4 flex items-center gap-2">
              <span>{section.emoji}</span>
              <span className="capitalize">{section.category.replace(/-/g, ' ')}</span>
            </h2>
            <div className="space-y-4">
              {section.stories.map((story, i) => (
                <div
                  className="rounded-lg border border-border/50 bg-surface-100 p-5"
                  key={`${section.category}-${String(i)}`}
                >
                  <h3 className="font-semibold text-content-primary mb-2">
                    {story.headline}
                  </h3>
                  <p className="text-content-secondary text-sm mb-3">
                    {story.blurb}
                  </p>
                  {story.sources.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {story.sources.map((src) => (
                        <a
                          className="text-xs text-brand hover:underline"
                          href={src.url}
                          key={src.url}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          {src.label} ↗
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}
