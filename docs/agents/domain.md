# Domain language and decisions

This project is a multi-context repo.

## Consumer rules

When a skill needs to understand the project's domain language, it will first look for a `CONTEXT-MAP.md` file in the root directory.

This map will point to the relevant `CONTEXT.md` file for the specific part of the codebase being worked on.

For architectural decisions, the agent will look for `docs/adr/` directories within the relevant context.

## How to contribute

To add a new context, create a `CONTEXT.md` file in the root of the new sub-project and add an entry for it in the root `CONTEXT-MAP.md`.
