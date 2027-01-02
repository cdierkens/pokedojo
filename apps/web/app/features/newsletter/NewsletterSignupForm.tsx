import { Button, Callout, Field, Input } from "@pokedojo/ui";
import { useEffect, useRef } from "react";
import { Form, useActionData, useNavigation } from "react-router";

import { track } from "~/lib/analytics";

import type { NewsletterSignupResult } from "./newsletter-signup";

export function NewsletterSignupForm() {
  const actionData = useActionData<NewsletterSignupResult>();
  const navigation = useNavigation();
  const isPending = navigation.state === "submitting";
  const result = isPending ? undefined : actionData;
  const trackedResult = useRef<NewsletterSignupResult | null>(null);

  useEffect(() => {
    if (result?.status === "success" && trackedResult.current !== result) {
      trackedResult.current = result;
      track("newsletter-signup");
    }
  }, [result]);

  if (result?.status === "success") {
    return (
      <Callout title="You're subscribed" variant="positive">
        Look out for the next Dojo Dispatch issue.
      </Callout>
    );
  }

  const invalidError = result?.status === "invalid" ? result.error : undefined;
  const storageError = result?.status === "error" ? result.error : null;

  return (
    <div className="space-y-4">
      <Form className="space-y-4" method="post" noValidate>
        <Field error={invalidError} htmlFor="newsletter-email" label="Email address">
          <Input
            autoComplete="email"
            disabled={isPending}
            id="newsletter-email"
            name="email"
            placeholder="you@example.com"
            required
            type="email"
          />
        </Field>
        <Button className="w-full sm:w-auto" isLoading={isPending} type="submit">
          {isPending ? "Subscribing…" : "Subscribe"}
        </Button>
      </Form>
      {storageError !== null ? (
        <Callout title="Couldn't subscribe" variant="critical">
          {storageError}
        </Callout>
      ) : null}
    </div>
  );
}
