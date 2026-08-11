import { PageSpinner } from "@pokedojo/ui";
import { LogIn, LogOut, Mail } from "lucide-react";
import { useState } from "react";

import { useWorkshopAuth } from "./useWorkshopAuth";

export function WorkshopAuthBadge() {
  const { emailLinkSent, error, linkGoogle, sendEmailLink, signOutUser, status, user } =
    useWorkshopAuth();
  const [email, setEmail] = useState("");
  const [showEmailForm, setShowEmailForm] = useState(false);

  if (status === "loading") {
    return <PageSpinner label="Connecting…" />;
  }

  if (status === "signed-in") {
    return (
      <div className="flex items-center gap-3 text-sm">
        <span className="text-content-subtle">{user?.email ?? "Signed in"}</span>
        <button
          className="inline-flex items-center gap-1 rounded-lg border border-border/50 px-3 py-1.5 hover:border-brand"
          onClick={signOutUser}
          type="button"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border/30 bg-surface-raised/50 p-4 text-sm space-y-3">
      <p className="text-content-subtle">
        Guest workspace — sign in to keep your decks and games on every device.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className="inline-flex items-center gap-2 rounded-lg bg-brand px-3 py-1.5 text-white font-medium hover:bg-brand/90"
          onClick={linkGoogle}
          type="button"
        >
          <LogIn className="h-4 w-4" />
          Sign in with Google
        </button>
        <button
          className="inline-flex items-center gap-2 rounded-lg border border-border/50 px-3 py-1.5 hover:border-brand"
          onClick={() => setShowEmailForm((v) => !v)}
          type="button"
        >
          <Mail className="h-4 w-4" />
          Email me a sign-in link
        </button>
      </div>
      {showEmailForm ? (
        emailLinkSent ? (
          <p>Link sent — check your inbox.</p>
        ) : (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (email.trim().length > 0) sendEmailLink(email.trim());
            }}
          >
            <input
              aria-label="Email address"
              className="flex-1 rounded-lg border border-border/50 bg-surface-raised px-3 py-1.5 focus:border-brand focus:outline-none"
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              type="email"
              value={email}
            />
            <button
              className="rounded-lg bg-brand px-3 py-1.5 text-white font-medium hover:bg-brand/90"
              type="submit"
            >
              Send
            </button>
          </form>
        )
      ) : null}
      {error !== null ? (
        <p className="text-red-500">{error.message}</p>
      ) : null}
    </div>
  );
}
