# 02 — Notification context

**What to build:** A minimal, custom notification system using React context. Consists of a `<NotificationProvider>` wrapping the app, a `useNotify()` hook for dispatching notifications from any component, and a `<NotificationArea>` that renders active notifications in a fixed position. No third-party library. Notifications auto-dismiss after 3.5 seconds. Supports `success`, `error`, and `info` severity levels.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

- [ ] `useNotify()` returns `notify(message: string, options?: { type?: "success" | "error" | "info" })` function
- [ ] `<NotificationArea />` renders active notifications as a fixed-position stack (bottom-right)
- [ ] Notifications auto-dismiss after 3.5 seconds
- [ ] Notifications can be manually dismissed (close button)
- [ ] `<NotificationProvider>` wraps root layout in `root.tsx`
- [ ] Notifications are accessible (role="alert", aria-live="polite")
- [ ] Visual: success = green tint, error = red tint, info = blue/brand tint
