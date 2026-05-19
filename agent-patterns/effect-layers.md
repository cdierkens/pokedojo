# Effect Layers & Dependency Injection

> **Target:** Effect 3.21.2  
> **Do NOT use:** Effect v4 Layer APIs

## Tag (Service Definition)

```ts
import { Effect, Context } from 'effect';

// Define a service interface
interface Database {
  findById: (id: number) => Effect.Effect<User | null, DatabaseError>;
  save: (user: User) => Effect.Effect<void, DatabaseError>;
}

// Create a Tag for the service
const Database = Context.GenericTag<Database>("@services/Database");

// Shorthand with Effect.serviceTag (Effect 3.x)
class Database extends Effect.Service<Database>()("Database", {
  succeed: {
    findById: (id: number) => Effect.succeed(null),
    save: (user: User) => Effect.void
  }
}) {}
```

## Layer Construction

```ts
import { Layer, Effect } from 'effect';

// Simple layer (no dependencies)
const DatabaseLive = Layer.succeed(Database, {
  findById: (id) => Effect.sync(() => db.query(id)),
  save: (user) => Effect.sync(() => db.insert(user))
});

// Layer with Effect-based construction
const DatabaseLive = Layer.effect(
  Database,
  Effect.gen(function* () {
    const config = yield* Config;
    const client = yield* createClient(config.dbUrl);
    return Database.of({
      findById: (id) => client.query(id),
      save: (user) => client.insert(user)
    });
  })
);

// Layer from another layer (dependency)
const UserServiceLive = Layer.effect(
  UserService,
  Effect.gen(function* () {
    const db = yield* Database;
    return UserService.of({
      getUser: (id) => db.findById(id),
      createUser: (user) => db.save(user)
    });
  })
);
```

## Layer Composition

```ts
// Combine layers
const AppLayer = Layer.provide(
  UserServiceLive,
  DatabaseLive
);

// Merge layers (parallel)
Layer.merge(DatabaseLive, CacheLive);

// Extend layers (sequential)
Layer.extend(DatabaseLive, (db) => CacheLive(db));
```

## Using Layers

```ts
// In application entry point
const main = Effect.gen(function* () {
  const userService = yield* UserService;
  const user = yield* userService.getUser(1);
  return user;
});

// Provide layers and run
main.pipe(
  Effect.provide(AppLayer),
  Effect.runPromise
);
```

## Request-Scoped Services (Remix Integration)

```ts
// Create a layer per request
function createRequestLayer(request: Request): Layer.Layer<Database, never, never> {
  return Layer.effect(
    Database,
    Effect.sync(() => {
      const client = createDbClient(request.headers.get("x-tenant-id"));
      return Database.of({
        findById: (id) => client.query(id),
        save: (user) => client.insert(user)
      });
    })
  );
}

// In Remix loader
export async function loader({ request }: LoaderFunctionArgs) {
  return Effect.gen(function* () {
    const db = yield* Database;
    const users = yield* db.findAll();
    return json({ users });
  }).pipe(
    Effect.provide(createRequestLayer(request)),
    Effect.runPromise
  );
}
```

## Testing with Layers

```ts
// Mock layer for tests
const DatabaseTest = Layer.succeed(Database, {
  findById: (id) => Effect.succeed(mockUser),
  save: (user) => Effect.void
});

// Test with mock layer
const result = await myEffect.pipe(
  Effect.provide(DatabaseTest),
  Effect.runPromise
);
```

## Config Layer

```ts
import { Config, Layer } from 'effect';

// Define config
const DbConfig = Config.all({
  host: Config.string("DB_HOST"),
  port: Config.number("DB_PORT").pipe(Config.withDefault(5432)),
  name: Config.string("DB_NAME")
});

// Config layer
const ConfigLive = Layer.effect(
  Config,
  Config.succeed({
    host: process.env.DB_HOST!,
    port: parseInt(process.env.DB_PORT || "5432"),
    name: process.env.DB_NAME!
  })
);
```

## What to Avoid

- **Don't** use global singletons — always inject via Layers
- **Don't** create services without Tags — Tags enable type-safe DI
- **Don't** provide layers inside `Effect.gen` — provide at the boundary
- **Don't** mix DI with manual dependency passing — pick one pattern
- **Don't** use v4 `Effect.Service` syntax if it differs from 3.x — check version baseline
