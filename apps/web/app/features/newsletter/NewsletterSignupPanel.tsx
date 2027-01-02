import { H2, P, Panel } from "@pokedojo/ui";

import { NewsletterSignupForm } from "./NewsletterSignupForm";

export function NewsletterSignupPanel() {
  return (
    <Panel className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
      <div className="max-w-xl">
        <H2
          className="border-none pb-0 text-3xl font-bold tracking-tight sm:text-4xl"
          id="newsletter-heading"
        >
          Get the Dojo Dispatch
        </H2>
        <P className="mt-3">
          The Dojo Dispatch is a weekly email covering competitive Pokémon TCG stories, deck
          notes, and meta shifts.
        </P>
        <P className="mt-2 text-sm text-content-subtle">
          By subscribing, you confirm you want to receive the Dojo Dispatch newsletter at this
          email address. Every issue includes an unsubscribe link.
        </P>
      </div>
      <div className="w-full md:max-w-sm">
        <NewsletterSignupForm />
      </div>
    </Panel>
  );
}
