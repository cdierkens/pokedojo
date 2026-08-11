import { Loader2 } from "lucide-react";

interface PageSpinnerProps {
  label?: string;
}

export function PageSpinner({ label = "Loading…" }: PageSpinnerProps) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-3 py-24"
      role="status"
    >
      <Loader2 className="h-8 w-8 animate-spin text-content-subtle" />
      <p className="text-sm text-content-subtle">{label}</p>
    </div>
  );
}
