import type { LoaderFunctionArgs } from "react-router";

import { Button, Callout, Field, Input, PageSpinner } from "@pokedojo/ui";
import { LogIn, LogOut, Mail } from "lucide-react";
import { useState } from "react";
import { Link, useLoaderData } from "react-router";

import { useAuth } from "~/features/auth/useAuth";
import { isEnabled } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";

export default function Account() {
  const { trackerSyncEnabled } = useLoaderData<typeof loader>();
  const { emailLinkSent, error, linkGoogle, pending, sendEmailLink, signOutUser, status, user } =
    useAuth();
  const [email, setEmail] = useState("");

  return (
    <div className="container mx-auto px-6 py-12 max-w-2xl">
      <h1 className="text-3xl font-bold tracking-tight">Account</h1>

      {status === "loading" ? (
        <PageSpinner label="Loading account…" />
      ) : status === "anonymous" ? (
        <div className="mt-6 max-w-md rounded-lg border border-border bg-surface-raised p-6">
          <Callout title="Guest workspace">
            You're browsing as a guest. Sign in to keep your decks and games on
            every device.
          </Callout>
          <Button
            className="mt-4 w-full"
            isLoading={pending}
            onClick={linkGoogle}
            type="button"
            variant="brand"
          >
            <LogIn className="mr-2 h-4 w-4" />
            Sign in with Google
          </Button>

          <div className="my-5 flex items-center gap-3 text-xs font-medium uppercase tracking-wide text-content-subtle">
            <div className="h-px flex-1 bg-border" />
            or sign in with email
            <div className="h-px flex-1 bg-border" />
          </div>

          {emailLinkSent ? (
            <Callout variant="positive">Link sent — check your inbox.</Callout>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (email.trim().length > 0) sendEmailLink(email.trim());
              }}
            >
              <Field htmlFor="signin-email" label="Email address">
                <Input
                  id="signin-email"
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  type="email"
                  value={email}
                />
              </Field>
              <Button className="w-full" isLoading={pending} type="submit" variant="outline">
                <Mail className="mr-2 h-4 w-4" />
                Send sign-in link
              </Button>
            </form>
          )}
        </div>
      ) : (
        <div className="mt-6 max-w-md rounded-lg border border-border bg-surface-raised p-6">
          <Callout title="Signed in" variant="positive">
            {user?.email ?? "You're signed in."}
          </Callout>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <Button isLoading={pending} onClick={signOutUser} type="button" variant="outline">
              <LogOut className="mr-2 h-4 w-4" />
              Sign out
            </Button>
            <Link className="text-sm text-brand hover:underline" to="/toolbelt/workshop">
              Open your Deck Workshop →
            </Link>
            {trackerSyncEnabled ? (
              <Link className="text-sm text-brand hover:underline" to="/account/tracker">
                Connect PTCGL Tracker →
              </Link>
            ) : null}
          </div>
        </div>
      )}

      {error !== null ? (
        <div className="mt-4 max-w-md">
          <Callout title="Sign-in failed" variant="critical">
            {error.message}
          </Callout>
        </div>
      ) : null}
    </div>
  );
}

export async function loader({ request }: LoaderFunctionArgs) {
  return { trackerSyncEnabled: await isEnabled("tracker-sync", request) };
}

export function meta() {
  return buildMeta({
    description: "Manage your PokeDojo account and keep your decks on every device.",
    title: "Account",
    url: `${SITE_URL}/account`,
  });
}
