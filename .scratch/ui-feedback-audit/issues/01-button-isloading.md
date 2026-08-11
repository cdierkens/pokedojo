# 01 — Button component with `isLoading`

**What to build:** The shared `<Button>` component from `@pokedojo/ui` gets an `isLoading` prop. When true, the button renders a `<Loader2>` spinner from lucide-react alongside its children, and is disabled. No call-site migration happens yet — this is purely the component upgrade and its Storybook stories.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

- [ ] `Button` accepts `isLoading?: boolean` prop
- [ ] When `isLoading` is true, renders `<Loader2 className="animate-spin" />` before children
- [ ] When `isLoading` is true, button is `disabled` regardless of explicit `disabled` prop
- [ ] When `isLoading` is false or absent, behavior is unchanged from current
- [ ] Storybook stories show all 7 variants in loading state
