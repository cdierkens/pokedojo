# Remix Forms & Actions

> **Target:** `@remix-run/*` 2.17.4 + `remix` 3.0.0-beta.0

## Basic Form + Action

```tsx
import { json, redirect, type ActionFunctionArgs } from "@remix-run/node";
import { Form, useActionData, useNavigation } from "@remix-run/react";

export async function action({ request }: ActionFunctionArgs) {
  const formData = await request.formData();
  const name = formData.get("name");

  if (!name || typeof name !== "string") {
    return json({ error: "Name is required" }, { status: 400 });
  }

  await createScenario({ name });
  return redirect("/scenarios");
}

export default function NewScenario() {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  return (
    <Form method="post">
      {actionData?.error && <p className="error">{actionData.error}</p>}
      <label>
        Name:
        <input name="name" type="text" />
      </label>
      <button type="submit" disabled={isSubmitting}>
        {isSubmitting ? "Creating..." : "Create"}
      </button>
    </Form>
  );
}
```

## Form Validation with @effect/schema

```tsx
import * as Schema from 'effect/Schema';
import { Effect } from 'effect';
import { json, redirect, type ActionFunctionArgs } from "@remix-run/node";

const CreateScenarioSchema = Schema.Struct({
  name: Schema.String.pipe(Schema.minLength(1)),
  description: Schema.String.pipe(Schema.maxLength(1000)),
  difficulty: Schema.Literal("beginner", "intermediate", "advanced")
});

export async function action({ request }: ActionFunctionArgs) {
  const formData = await request.formData();
  const raw = Object.fromEntries(formData.entries());

  // Decode with Effect Schema
  const result = await Schema.decodeUnknown(CreateScenarioSchema)(raw).pipe(
    Effect.runPromiseExit
  );

  if (result._tag === "Failure") {
    return json({ error: "Validation failed", details: result.cause }, { status: 400 });
  }

  const data = result.value;
  await createScenario(data);
  return redirect("/scenarios");
}
```

## Form with useFetcher (Client-Side Submission)

```tsx
import { Form, useFetcher } from "@remix-run/react";

export function ScenarioCard({ scenario }: { scenario: Scenario }) {
  const fetcher = useFetcher();

  return (
    <fetcher.Form method="post" action="/scenarios/delete">
      <input type="hidden" name="id" value={scenario.id} />
      <button type="submit">
        {fetcher.state === "submitting" ? "Deleting..." : "Delete"}
      </button>
    </fetcher.Form>
  );
}
```

## File Uploads

```tsx
import { unstable_parseMultipartFormData, type ActionFunctionArgs } from "@remix-run/node";
import { uploadHandler } from "~/upload.server";

export async function action({ request }: ActionFunctionArgs) {
  const formData = await unstable_parseMultipartFormData(
    request,
    uploadHandler
  );

  const file = formData.get("file");
  await saveFile(file);
  return redirect("/files");
}
```

## Progressive Enhancement

Forms work without JavaScript. Remix enhances them with client-side navigation:

```tsx
// This form works with or without JS
<Form method="post">
  <input name="email" type="email" />
  <button type="submit">Subscribe</button>
</Form>
```

## Action Response Patterns

### JSON Response

```tsx
return json({ success: true, data: result });
```

### Redirect

```tsx
return redirect("/scenarios");
```

### Redirect with State

```tsx
const cookie = await commitSession(session);
return redirect("/scenarios", {
  headers: { "Set-Cookie": cookie }
});
```

### Error Response

```tsx
throw json({ error: "Not found" }, { status: 404 });
// or
return json({ error: "Bad request" }, { status: 400 });
```

## Nested Forms

```tsx
// Parent route action
export async function action({ request, params }: ActionFunctionArgs) {
  const intent = request.headers.get("X-Intent");

  if (intent === "delete") {
    return deleteScenario(params.id);
  }

  return updateScenario(params.id, request);
}

// Child form specifies intent
<Form method="post">
  <input type="hidden" name="_action" value="delete" />
  <button type="submit">Delete</button>
</Form>
```

## What to Avoid

- **Don't** use `fetch()` for form submissions — use `<Form>` or `useFetcher`
- **Don't** validate on client only — always validate in action
- **Don't** return HTML from actions — return `json()` or `redirect()`
- **Don't** use `useState` for form state — use `useActionData` and `useNavigation`
- **Don't** forget to handle loading states — use `useNavigation.state`
- **Don't** use Zod for validation — use `@effect/schema` per AGENTS.md
