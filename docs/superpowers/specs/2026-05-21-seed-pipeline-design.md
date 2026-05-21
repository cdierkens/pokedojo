# Seed Pipeline Design

## Overview

Bootstrap-only Firestore seed pipeline. Seed inserts new documents, skips existing ones. Database is authoritative.

## Architecture

```
packages/db/src/seed/
├── types.ts                # SeedEntry<T> interface, prefix map
├── index.ts                # Registry: exports all seed entries
├── scenarios/
│   ├── opening-hand.ts     # Single scenario (ID auto-applied)
│   └── index.ts            # Exports all scenarios
└── scripts/
    ├── apply-ids.ts        # CLI: injects IDs into entries missing them
    ├── assert-ids.ts       # CLI: fails if any entry is missing an ID (CI-safe)
    └── generate-id.ts      # CLI: outputs single prefixed nanoid

apps/ingest/src/seed.ts     # Entry point: reads registry, inserts into Firestore
```

## Seed Entry Pattern

```typescript
interface SeedEntry<T> {
  id?: string;              // Pre-computed nanoid with prefix (auto-applied if missing)
  collection: string;       // Firestore collection name
  data: T;                  // Document data
}
```

## ID Generation

**Prefix map:**
| Collection | Prefix | Example |
|---|---|---|
| `scenarios` | `scn_` | `scn_8f3a2b1c4d5e6f7g8h9i0` |
| `gyms` | `gym_` | `gym_a1b2c3d4e5f6g7h8i9j0k` |
| `users` | `usr_` | `usr_x1y2z3a4b5c6d7e8f9g0h` |

**Format:** `{prefix}{21-char nanoid}`

**Workflow:**
1. Author seed entry without `id`
2. Run `pnpm --filter db seed:apply-ids`
3. Script scans seed files, injects IDs into entries missing them
4. Commit

**Script behavior:**
- Parses `SeedEntry` exports in `packages/db/src/seed/`
- Derives prefix from `collection` field via prefix map
- Generates nanoid, injects `id` field
- Writes back to source file
- Logs which entries received IDs

**`assert-ids` script:**
- Scans all seed entries, checks every one has an `id`
- Exits 0 if all present, exits 1 with list of affected entries if any missing
- Safe for CI/pre-commit — read-only, never modifies files
- Run as `pnpm --filter db seed:assert-ids`

## Seed Runner Behavior

```
for each entry in registry:
  if entry.id missing → ERROR, abort seed
  if doc exists → skip
  if doc missing → insert
```

**Missing ID is a hard failure.** The seed script exits with error code 1 and logs which entries are missing IDs. Developer must run `seed:apply-ids` before the seed can succeed.

**No force override.** To replace a seeded document, delete it from Firestore first.

## CI Integration

**On merge to main:**
```yaml
seed-firestore:
  runs: pnpm --filter ingest seed
  env: GOOGLE_APPLICATION_CREDENTIALS, GOOGLE_CLOUD_PROJECT
```

**On tag release (v*):**
- Same seed step runs before deploy
- Deploy depends on seed success

Both use the same seed script. Bootstrap-only behavior is identical.

## Error Handling

- Missing ID on any entry → fail immediately with list of affected entries
- Missing credentials → fail with clear message
- Network error → fail, CI blocks
- Partial seed → logs counts, succeeds (idempotent)

## Type Safety

- `SeedEntry<T>` is generic — type of `data` is enforced
- Registry exports typed entries
- Firestore doc types match seed data types
