import { Effect } from "effect";
import { ArrowRight, Database, Play, ShieldAlert } from "lucide-react";
import React from "react";

import { cn } from "../lib/utils";

export type LogicNodeVariant = "caution" | "critical" | "info" | "positive";

interface LogicNodeProps extends React.HTMLAttributes<HTMLDivElement> {
  actions: string[];
  conditions: string[];
  metadata?: {
    label: string;
    value: string;
  }[];
  title: string;
  variant?: LogicNodeVariant;
}

const variantStyles = {
  caution: {
    border: "border-status-caution/50",
    header: "bg-status-caution/10",
    icon: <ShieldAlert className="h-4 w-4" />,
    text: "text-status-caution",
  },
  critical: {
    border: "border-status-critical/50",
    header: "bg-status-critical/10",
    icon: <ShieldAlert className="h-4 w-4" />,
    text: "text-status-critical",
  },
  info: {
    border: "border-status-info/50",
    header: "bg-status-info/10",
    icon: <Database className="h-4 w-4" />,
    text: "text-status-info",
  },
  positive: {
    border: "border-status-positive/50",
    header: "bg-status-positive/10",
    icon: <Play className="h-4 w-4" />,
    text: "text-status-positive",
  },
};

type LogicNodeMetadata = NonNullable<LogicNodeProps["metadata"]>[number];

const normalizeSerializedValue = (value: string) => value.trim().replace(/^\{(.*)\}$/, "$1").replace(/'/g, '"');

const parseSerializedValue = (value: string): unknown => {
  const result = Effect.runSync(
    Effect.either(
      Effect.try({
        catch: () => new Error("Invalid serialized LogicNode value"),
        try: () => JSON.parse(normalizeSerializedValue(value)),
      }),
    ),
  );

  return result._tag === "Right" ? result.right : null;
};

const isLogicNodeMetadata = (value: unknown): value is LogicNodeMetadata =>
  typeof value === "object" &&
  value !== null &&
  "label" in value &&
  typeof value.label === "string" &&
  "value" in value &&
  typeof value.value === "string";

const ensureStringArray = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }

  if (typeof value !== "string") {
    return [];
  }

  const parsed = parseSerializedValue(value);
  if (Array.isArray(parsed)) {
    return parsed.filter((item): item is string => typeof item === "string");
  }

  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
};

const ensureMetadataArray = (value: unknown): LogicNodeMetadata[] => {
  if (Array.isArray(value)) {
    return value.filter(isLogicNodeMetadata);
  }

  if (typeof value !== "string") {
    return [];
  }

  const parsed = parseSerializedValue(value);
  return Array.isArray(parsed) ? parsed.filter(isLogicNodeMetadata) : [];
};

export const LogicNode = ({
  actions: rawActions,
  className,
  conditions: rawConditions,
  metadata: rawMetadata,
  title,
  variant = "info",
  ...props
}: LogicNodeProps) => {
  const style = variantStyles[variant];

  const conditions = ensureStringArray(rawConditions);
  const actions = ensureStringArray(rawActions);
  const metadata = ensureMetadataArray(rawMetadata);

  return (
    <div
      className={cn(
        "flex w-full max-w-md flex-col overflow-hidden rounded-xl border bg-surface-raised transition-all hover:shadow-lg",
        style.border,
        className
      )}
      {...props}
    >
      {/* Header */}
      <div className={cn("flex items-center gap-2 px-4 py-3 border-b", style.header, style.border)}>
        <span className={style.text}>{style.icon}</span>
        <h4 className="text-sm font-bold tracking-tight text-content-primary uppercase">
          {title}
        </h4>
      </div>

      {/* Body */}
      <div className="flex flex-col gap-4 p-4">
        {/* Conditions */}
        <div className="space-y-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-content-subtle">
            If Conditions Met
          </span>
          <div className="space-y-1.5">
            {conditions.map((condition, i) => (
              <div className="flex items-start gap-2 rounded bg-background/50 p-2 text-xs text-content-secondary border border-border/50" key={i}>
                <div className="mt-1 h-1 w-1 rounded-full bg-brand shrink-0" />
                {condition}
              </div>
            ))}
          </div>
        </div>

        {/* Transition Arrow */}
        <div className="flex justify-center py-1">
          <ArrowRight className={cn("h-4 w-4", style.text)} />
        </div>

        {/* Actions */}
        <div className="space-y-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-content-subtle">
            Execute Actions
          </span>
          <div className="space-y-1.5">
            {actions.map((action, i) => (
              <div className={cn("flex items-start gap-2 rounded p-2 text-xs font-medium border", style.header, style.border)} key={i}>
                <Play className={cn("mt-0.5 h-3 w-3 shrink-0", style.text)} />
                {action}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Footer / Meta */}
      {metadata.length > 0 && (
        <div className="flex items-center justify-between border-t border-border/50 bg-surface-sunken px-4 py-2">
          {metadata.map((meta, i) => (
            <div className="flex flex-col" key={i}>
              <span className="text-[9px] uppercase tracking-tighter text-content-subtle font-bold">
                {meta.label}
              </span>
              <span className="text-[11px] font-mono font-bold text-brand">
                {meta.value}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
