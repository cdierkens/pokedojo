import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { ScopedDb, ScopedDbLive, unsubscribeFromWaitlist } from "@pokedojo/db";
import { verifyNewsletterUnsubscribeToken } from "@pokedojo/logic";
import { Button, H1, P, Panel } from "@pokedojo/ui";
import { Effect } from "effect";
import { Form, Link, useActionData, useLoaderData, useNavigation } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { buildMeta, SITE_URL } from "~/lib/meta";

type UnsubscribeState = "confirm" | "invalid" | "unavailable" | "unsubscribed";

interface UnsubscribeView {
  readonly state: UnsubscribeState;
  readonly token: string;
}

const INVALID_VIEW: UnsubscribeView = { state: "invalid", token: "" };
const UNAVAILABLE_VIEW: UnsubscribeView = { state: "unavailable", token: "" };
const UNSUBSCRIBED_VIEW: UnsubscribeView = { state: "unsubscribed", token: "" };

export async function action({ request }: ActionFunctionArgs): Promise<UnsubscribeView> {
  const token = readToken(request);
  const email = await Effect.runPromise(verifyToken(token));
  if (email === null) {
    return INVALID_VIEW;
  }

  const program = Effect.gen(function* () {
    const scopedDb = yield* ScopedDb;
    const result = yield* unsubscribeFromWaitlist(scopedDb, email);
    return result.updated;
  }).pipe(
    Effect.provide(ScopedDbLive),
    Effect.catchAll((error) =>
      Effect.logWarning(`newsletter unsubscribe failed: ${error.message}`).pipe(Effect.as(null)),
    ),
  );
  const updated = await Effect.runPromise(program);
  if (updated === null) {
    return UNAVAILABLE_VIEW;
  }
  return UNSUBSCRIBED_VIEW;
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export async function loader({ request }: LoaderFunctionArgs): Promise<UnsubscribeView> {
  const token = readToken(request);
  const email = await Effect.runPromise(verifyToken(token));
  if (email === null) {
    return INVALID_VIEW;
  }
  return { state: "confirm", token };
}

export function meta() {
  return [
    ...buildMeta({
      description: "Unsubscribe from the Dojo Dispatch newsletter.",
      title: "Unsubscribe",
      url: `${SITE_URL}/newsletter/unsubscribe`,
    }),
    { content: "noindex", name: "robots" },
  ];
}

export default function NewsletterUnsubscribeRoute() {
  const loaded = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";
  const state = actionData?.state ?? loaded.state;

  return (
    <div className="container mx-auto max-w-2xl px-6 py-12">
      <Panel className="space-y-4">
        {state === "confirm" ? (
          <>
            <H1 className="text-2xl">Unsubscribe from the Dojo Dispatch?</H1>
            <P>
              Confirm below to stop receiving the Dojo Dispatch at the address this link was sent to.
            </P>
            <Form
              action={`/newsletter/unsubscribe?token=${encodeURIComponent(loaded.token)}`}
              method="post"
            >
              <Button isLoading={isSubmitting} type="submit">
                {isSubmitting ? "Unsubscribing…" : "Unsubscribe"}
              </Button>
            </Form>
          </>
        ) : state === "unsubscribed" ? (
          <>
            <H1 className="text-2xl">You&apos;re unsubscribed</H1>
            <P>You will no longer receive the Dojo Dispatch at that address.</P>
          </>
        ) : state === "unavailable" ? (
          <>
            <H1 className="text-2xl">We couldn&apos;t update your subscription</H1>
            <P>Please try this unsubscribe link again in a moment.</P>
          </>
        ) : (
          <>
            <H1 className="text-2xl">This unsubscribe link is invalid</H1>
            <P>
              The link may be incomplete, expired, or already used. If you still receive the Dojo
              Dispatch, use the unsubscribe link in the latest issue.
            </P>
          </>
        )}
        <Link className="inline-flex text-sm font-medium text-brand hover:underline" to="/">
          Back to home
        </Link>
      </Panel>
    </div>
  );
}

function readToken(request: Request): string {
  const token = new URL(request.url).searchParams.get("token");
  return token ?? "";
}

function verifyToken(token: string): Effect.Effect<null | string, never> {
  const secret = process.env.NEWSLETTER_UNSUBSCRIBE_SECRET;
  if (secret === undefined || secret.length === 0 || token.length === 0) {
    return Effect.succeed(null);
  }
  return verifyNewsletterUnsubscribeToken(token, secret).pipe(
    Effect.catchAll((error) =>
      Effect.logWarning(`newsletter unsubscribe token verification failed: ${error.message}`).pipe(
        Effect.as(null),
      ),
    ),
  );
}
