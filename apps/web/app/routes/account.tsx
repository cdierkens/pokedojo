import { Button, Callout, Field, Input, PageSpinner } from "@pokedojo/ui";
import { LogIn, LogOut, Mail } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { useAuth } from "~/features/auth/useAuth";
import { buildMeta, SITE_URL } from "~/lib/meta";

export default function Account() {
  const { emailLinkSent, error, linkGoogle, pending, sendEmailLink, signOutUser, status, user } =
    useAuth();
  const [email, setEmail] = useState("");

  return (
    <div className="container mx-auto px-6 py-12 max-w-2xl">
      <h1 className="text-3xl font-bold tracking-tight">Account</h1>

      {status === "loading" ? (
        <PageSpinner label="Loading account…" />
      ) : status === "anonymous" ? (
        <div className="mt-6 space-y-4">
          <Callout title="Guest workspace">
            You're browsing as a guest. Sign in to keep your decks and games on
            every device.
          </Callout>
          <Button isLoading={pending} onClick={linkGoogle} type="button" variant="brand">
            <LogIn className="mr-2 h-4 w-4" />
            Sign in with Google
          </Button>
          {emailLinkSent ? (
            <Callout variant="positive">Link sent — check your inbox.</Callout>
          ) : (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (email.trim().length > 0) sendEmailLink(email.trim());
              }}
            >
              <Field htmlFor="signin-email" label="Email me a sign-in link">
                <Input
                  id="signin-email"
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  type="email"
                  value={email}
                />
              </Field>
              <Button isLoading={pending} type="submit" variant="secondary">
                <Mail className="mr-2 h-4 w-4" />
                Send link
              </Button>
            </form>
          )}
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          <Callout title="Signed in" variant="positive">
            {user?.email ?? "You're signed in."}
          </Callout>
          <div className="flex flex-wrap items-center gap-4">
            <Button isLoading={pending} onClick={signOutUser} type="button" variant="secondary">
              <LogOut className="mr-2 h-4 w-4" />
              Sign out
            </Button>
            <Link className="text-sm text-brand hover:underline" to="/toolbelt/workshop">
              Open your Deck Workshop →
            </Link>
          </div>
        </div>
      )}

      {error !== null ? (
        <div className="mt-4">
          <Callout title="Sign-in failed" variant="critical">
            {error.message}
          </Callout>
        </div>
      ) : null}
    </div>
  );
}

export function meta() {
  return buildMeta({
    description: "Manage your PokeDojo account and keep your decks on every device.",
    title: "Account",
    url: `${SITE_URL}/account`,
  });
}
