# Effect Schema Patterns

> **Target:** Effect 3.21.2 (`Schema` is a subpath export from `effect`)  
> **Do NOT use:** Standalone `@effect/schema` package (not installed)  
> **Replace:** Zod — `effect/Schema` is the mandatory validation library per AGENTS.md

## Imports

```ts
import * as Schema from 'effect/Schema';
// In Effect 3.21.2, Schema is accessed via effect/Schema subpath
```

## Primitive Schemas

```ts
Schema.String;
Schema.Number;
Schema.Boolean;
Schema.Literal("a", "b", "c");
Schema.Unique; // unique symbol for branded types
```

## Common Constructors

```ts
// Optional fields
Schema.optional(Schema.String);
Schema.optional(Schema.String, { default: () => "default" });

// Nullable
Schema.NullOr(Schema.String);
Schema.NullishOr(Schema.String);

// Arrays
Schema.Array(Schema.String);
Schema.NonEmptyArray(Schema.Number);

// Records
Schema.Record({ key: Schema.String, value: Schema.Number });

// Enums
Schema.Enums(MyEnum);

// Unions
Schema.Union(Schema.String, Schema.Number);

// Tuple
Schema.Tuple(Schema.String, Schema.Number);
```

## Struct (Objects)

```ts
const UserSchema = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  email: Schema.String.pipe(Schema.pattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)),
  createdAt: Schema.DateFromSelf
});

// Decode (unknown -> known)
const user = yield* Schema.decodeUnknown(UserSchema)(rawData);

// Encode (known -> unknown)
const json = yield* Schema.encodeUnknown(UserSchema)(user);

// Parse (decode + encode roundtrip)
const parsed = yield* Schema.decodeUnknownSync(UserSchema)(rawData);
```

## Transformations

```ts
// String to Number
Schema.NumberFromString;

// Date parsing
Schema.DateFromString;

// Custom transform
Schema.transform(
  Schema.String,
  Schema.Number,
  { decode: (s) => parseInt(s, 10), encode: (n) => String(n) }
);

// Rename fields
Schema.rename(UserSchema, { email: "emailAddress" });

// Pick/omit
Schema.pick(UserSchema, ["id", "name"]);
Schema.omit(UserSchema, ["createdAt"]);
```

## Validation & Filters

```ts
// Pattern matching
Schema.String.pipe(Schema.pattern(/^[a-z]+$/));

// Min/max
Schema.Number.pipe(Schema.greaterThan(0));
Schema.Number.pipe(Schema.between(1, 100));

// String length
Schema.String.pipe(Schema.minLength(1));
Schema.String.pipe(Schema.maxLength(255));

// Custom filter
Schema.Number.pipe(
  Schema.filter((n) => n % 2 === 0, {
    message: () => "Expected an even number"
  })
);
```

## Error Handling

```ts
import { ParseResult } from 'effect/ParseResult';

// Decode with Effect error handling
const result = Schema.decodeUnknown(UserSchema)(raw).pipe(
  Effect.catchTag("ParseError", (e) =>
    Effect.fail(new ValidationError(e.message))
  )
);

// Sync decode (throws on failure) — OK outside Effect pipelines (e.g., tests, scripts)
try {
  const user = Schema.decodeUnknownSync(UserSchema)(raw);
} catch (e) {
  // e is a ParseError
}

// Format parse errors for HTTP response
import { TreeFormatter } from 'effect/TreeFormatter';

const formatErrors = (error: ParseResult.ParseError): string =>
  TreeFormatter.formatErrorSync(error);
```

## Branded Types

```ts
import { Brand } from 'effect';

// Positive number brand
const PositiveBrand = Schema.Number.pipe(
  Schema.positive(),
  Schema.brand("Positive")
);

type Positive = Brand.Brand<"Positive">;

// Email brand
const EmailSchema = Schema.String.pipe(
  Schema.pattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/),
  Schema.brand("Email")
);
```

## Schema Composition

```ts
// Extend schemas
const BaseSchema = Schema.Struct({
  id: Schema.Number,
  createdAt: Schema.DateFromSelf
});

const UserSchema = BaseSchema.pipe(
  Schema.extend(Schema.Struct({
    name: Schema.String,
    email: Schema.String
  }))
);

// Intersect (merge)
Schema.intersect(SchemaA, SchemaB);
```

## What to Avoid

- **Don't** use Zod — `@effect/schema` is mandatory per AGENTS.md
- **Don't** use `Schema.decodeUnknownSync` in Effect pipelines — use `Schema.decodeUnknown` which returns an `Effect`
- **Don't** validate with `typeof` checks — use Schema filters
- **Don't** parse JSON manually — use `Schema.decodeUnknown` on raw input
- **Don't** ignore parse errors — always handle `ParseError` explicitly
