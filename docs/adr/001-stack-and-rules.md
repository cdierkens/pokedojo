# ADR 001: Initial Stack and Rules

**Status: Superseded** — Stack has evolved significantly. See `agent-patterns/architecture.md` for current stack.

Original decision (2024): Chose Turborepo + pnpm monorepo, Remix, AlloyDB + Drizzle, Zod, XState.

Since superseded: AlloyDB → Firestore, Drizzle → Effect services, Zod → Effect Schema, Remix → React Router v7, shadcn/ui → custom Tailwind components. Core principles (module isolation, scale-to-zero, schema-first) remain.
