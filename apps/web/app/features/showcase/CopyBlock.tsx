import { CopyButton, Panel } from "@pokedojo/ui";

interface CopyBlockProps {
  /** Optional label on the CopyButton. */
  readonly label?: string;
  /** Text displayed and copied to the clipboard. */
  readonly value: string;
}

/** A code block with a one-click copy button — the demo kit's core unit. */
export function CopyBlock({ label, value }: CopyBlockProps) {
  return (
    <Panel className="space-y-3">
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-surface-sunken p-3 font-mono text-xs leading-relaxed text-content">
        {value}
      </pre>
      <div className="flex justify-end">
        <CopyButton label={label} value={value} />
      </div>
    </Panel>
  );
}