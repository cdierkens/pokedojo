import { Callout } from "@pokedojo/ui";
import { Link } from "react-router";

/** Workshop index nudge toward synced logs that still need a deck. */
export function InboxCallout({ className, count }: { readonly className?: string; readonly count: number }) {
  if (count <= 0) return null;
  return (
    <Callout className={className} title={`Inbox (${count})`}>
      <span>
        Logs from PTCGL Tracker waiting for a deck.{" "}
        <Link className="font-medium text-brand hover:underline" to="/toolbelt/workshop/inbox">
          Open Inbox
        </Link>
      </span>
    </Callout>
  );
}
