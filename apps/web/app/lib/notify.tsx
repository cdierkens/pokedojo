import { Button } from "@pokedojo/ui";
import { X } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";

interface Notification {
  id: string;
  message: string;
  type: NotificationType;
}

type NotificationType = "error" | "info" | "success";

interface NotifyContextValue {
  dismiss: (id: string) => void;
  notifications: Notification[];
  notify: (message: string, options?: { type?: NotificationType }) => void;
}

const NotifyContext = React.createContext<NotifyContextValue | null>(null);

const AUTO_DISMISS_MS = 3500;

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const nextId = useIdCounter();

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, options?: { type?: NotificationType }) => {
      const id = nextId();
      const notification: Notification = {
        id,
        message,
        type: options?.type ?? "info",
      };

      setNotifications((prev) => [...prev, notification]);

      const timer = setTimeout(() => {
        dismiss(id);
      }, AUTO_DISMISS_MS);
      timersRef.current.set(id, timer);
    },
    [nextId, dismiss],
  );

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current.values()) {
        clearTimeout(timer);
      }
    };
  }, []);

  return (
    <NotifyContext.Provider value={{ dismiss, notifications, notify }}>
      {children}
    </NotifyContext.Provider>
  );
}

export function useNotify(): NotifyContextValue["notify"] {
  const ctx = React.useContext(NotifyContext);
  if (!ctx) {
    return () => {};
  }
  return ctx.notify;
}

function useIdCounter() {
  const ref = useRef(0);
  return useCallback(() => {
    ref.current += 1;
    return String(ref.current);
  }, []);
}

const TYPE_STYLES: Record<NotificationType, string> = {
  error: "border-status-critical/30 bg-status-critical/10 text-status-critical",
  info: "border-brand/30 bg-brand/10 text-brand-foreground",
  success: "border-status-positive/30 bg-status-positive/10 text-status-positive",
};

export function NotificationArea() {
  const ctx = React.useContext(NotifyContext);
  if (!ctx) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col-reverse gap-2"
      role="region"
    >
      {ctx.notifications.map((n) => (
        <div
          className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg transition-all ${TYPE_STYLES[n.type]}`}
          key={n.id}
          role="alert"
        >
          <span className="flex-1">{n.message}</span>
          <Button
            aria-label="Dismiss notification"
            className="h-auto shrink-0 rounded p-0.5 opacity-70 hover:bg-transparent hover:opacity-100"
            onClick={() => ctx.dismiss(n.id)}
            type="button"
            variant="ghost"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
    </div>
  );
}
