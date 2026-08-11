import { X } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";

type NotificationType = "success" | "error" | "info";

interface Notification {
  id: string;
  message: string;
  type: NotificationType;
}

interface NotifyContextValue {
  notifications: Notification[];
  notify: (message: string, options?: { type?: NotificationType }) => void;
  dismiss: (id: string) => void;
}

const NotifyContext = React.createContext<NotifyContextValue | null>(null);

const AUTO_DISMISS_MS = 3500;

function useIdCounter() {
  const ref = useRef(0);
  return useCallback(() => {
    ref.current += 1;
    return String(ref.current);
  }, []);
}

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
    <NotifyContext.Provider value={{ notifications, notify, dismiss }}>
      {children}
    </NotifyContext.Provider>
  );
}

export function useNotify(): NotifyContextValue["notify"] {
  const ctx = React.useContext(NotifyContext);
  if (!ctx) {
    throw new Error("useNotify must be used within a <NotificationProvider>");
  }
  return ctx.notify;
}

const TYPE_STYLES: Record<NotificationType, string> = {
  success: "border-green-500/30 bg-green-500/10 text-green-200",
  error: "border-red-500/30 bg-red-500/10 text-red-300",
  info: "border-brand/30 bg-brand/10 text-brand-foreground",
};

export function NotificationArea() {
  const ctx = React.useContext(NotifyContext);
  if (!ctx) {
    throw new Error("<NotificationArea> must be used within a <NotificationProvider>");
  }

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col-reverse gap-2"
      role="region"
    >
      {ctx.notifications.map((n) => (
        <div
          key={n.id}
          className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg transition-all ${TYPE_STYLES[n.type]}`}
          role="alert"
        >
          <span className="flex-1">{n.message}</span>
          <button
            aria-label="Dismiss notification"
            className="shrink-0 rounded p-0.5 opacity-70 transition-opacity hover:opacity-100"
            onClick={() => ctx.dismiss(n.id)}
            type="button"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
