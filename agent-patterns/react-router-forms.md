# React Router v7 Forms & Actions

> **Target:** `react-router` 7.15.1

## Basic Form + Action

```tsx
import type { ActionFunctionArgs } from "react-router";
import { Form, useActionData, useNavigation, redirect } from "react-router";

export async function action({ request }: ActionFunctionArgs) {
  const formData = await request.formData();
  const name = formData.get("name");

  if (!name || typeof name !== "string") {
    return { error: "Name is required" };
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
import type { ActionFunctionArgs } from "react-router";
import { redirect } from "react-router";

const CreateScenarioSchema = Schema.Struct({
  name: Schema.String.pipe(Schema.minLength(1)),
  description: Schema.String.pipe(Schema.maxLength(1000)),
  difficulty: Schema.Literal("beginner", "intermediate", "advanced")
});

export async function action({ request }: ActionFunctionArgs) {
  const formData = await request.formData();
  const raw = Object.fromEntries(formData.entries());

  const result = await Schema.decodeUnknown(CreateScenarioSchema)(raw).pipe(
    Effect.runPromiseExit
  );

  if (result._tag === "Failure") {
    return { error: "Validation failed" };
  }

  await createScenario(result.value);
  return redirect("/scenarios");
}
```

## Form with useFetcher (Client-Side Submission)

```tsx
import { useFetcher } from "react-router";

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

## Progressive Enhancement

Forms work without JavaScript. React Router enhances them with client-side navigation:

```tsx
// This form works with or without JS
<Form method="post">
  <input name="email" type="email" />
  <button type="submit">Subscribe</button>
</Form>
```

## Action Response Patterns

### Return data (for actionData)

```tsx
return { success: true, data: result };
```

### Redirect

```tsx
import { redirect } from "react-router";
return redirect("/scenarios");
```

### Error response (caught by ErrorBoundary)

```tsx
throw new Response("Not found", { status: 404 });
```

### Return validation errors (for actionData)

```tsx
return { errors: { name: "Required", email: "Invalid format" } };
```

## Nested Forms

```tsx
// Parent route action — discriminate by intent
export async function action({ request, params }: ActionFunctionArgs) {
  const formData = await request.formData();
  const intent = formData.get("_action");

  if (intent === "delete") {
    return deleteScenario(params.id);
  }

  return updateScenario(params.id, formData);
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
- **Don't** use `json()` — return plain objects (deprecated in v7)
- **Don't** use `useState` for form state — use `useActionData` and `useNavigation`
- **Don't** forget to handle loading states — use `useNavigation().state`
- **Don't** use Zod for validation — use `@effect/schema`
- **Don't** import from `@remix-run/*` — use `"react-router"`
