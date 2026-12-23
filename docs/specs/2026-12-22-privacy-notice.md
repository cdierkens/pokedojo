# Privacy notice

Status: approved
Date: 2026-12-22

## Goal

Add a footer-only privacy notice to PokeDojo. Keep the page quiet, with no banner or new navigation. Keep the existing Feedback link in the header and mobile menu, and point it at `https://feedback.pokedojo.pro`.

## Touchpoints

- `apps/web/app/routes/privacy.tsx`: static privacy notice route at `/privacy`.
- `apps/web/app/root.tsx`: footer Privacy link, and Feedback link URL changed to `https://feedback.pokedojo.pro`.
- `apps/web/app/root.test.tsx`: Feedback URL assertion and footer Privacy link test.
- `apps/web/app/features/privacy/privacy-route.test.tsx`: notice content and contact link test.
- `apps/web/app/lib/site-routes.test.ts`: keep `/privacy` out of the sitemap and `llms.txt` by adding it to the non-indexable static pages list.

## Behavior

- `/privacy` renders the notice with no loader, no auth requirement, and no new scripts.
- Every page footer includes a Privacy link to `/privacy`.
- The Feedback link stays in the desktop header and mobile menu and opens `https://feedback.pokedojo.pro` in a new tab with `rel="noopener noreferrer"` and the existing `feedback-click` event.
- The notice covers analytics, accounts and guest workspaces, Workshop data, newsletter email, feedback submissions, cookies, processors, retention, rights, and children.

## Verification

```sh
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
```

Check that `/privacy` is present in the build, the footer link renders on the home page, and no feedback link points at `feedback.dierkens.dev`.
