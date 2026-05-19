import React from "react";
import { cn } from "../lib/utils";
import { ArrowRight, Play, Database, ShieldAlert } from "lucide-react";

export type LogicNodeVariant = "positive" | "caution" | "critical" | "info";

interface LogicNodeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: LogicNodeVariant;
  title: string;
  conditions: string[];
  actions: string[];
  metadata?: {
    label: string;
    value: string;
  }[];
}

const variantStyles = {
  positive: {
    border: "border-status-positive/50",
    header: "bg-status-positive/10",
    text: "text-status-positive",
    icon: <Play className="h-4 w-4" />,
  },
  caution: {
    border: "border-status-caution/50",
    header: "bg-status-caution/10",
    text: "text-status-caution",
    icon: <ShieldAlert className="h-4 w-4" />,
  },
  critical: {
    border: "border-status-critical/50",
    header: "bg-status-critical/10",
    text: "text-status-critical",
    icon: <ShieldAlert className="h-4 w-4" />,
  },
  info: {
    border: "border-status-info/50",
    header: "bg-status-info/10",
    text: "text-status-info",
    icon: <Database className="h-4 w-4" />,
  },
};

export const LogicNode = ({
  variant = "info",
  title,
  conditions: rawConditions,
  actions: rawActions,
  metadata: rawMetadata,
  className,
  ...props
}: LogicNodeProps) => {
  const style = variantStyles[variant];

  const ensureArray = (val: any) => {
    if (Array.isArray(val)) return val;
    if (typeof val === "string") {
      try {
        // Try to fix common MDX/Markdown string issues
        const fixed = val.trim().replace(/^\{(.*)\}$/, "$1");
        const parsed = JSON.parse(fixed.replace(/'/g, '"'));
        if (Array.isArray(parsed)) return parsed;
      } catch (e) {
        return val.split(",").map(s => s.trim());
      }
    }
    return [];
  };

  const ensureMetadataArray = (val: any) => {
    if (Array.isArray(val)) return val;
    if (typeof val === "string") {
      try {
        const fixed = val.trim().replace(/^\{(.*)\}$/, "$1");
        const parsed = JSON.parse(fixed.replace(/'/g, '"'));
        if (Array.isArray(parsed)) return parsed;
      } catch (e) {}
    }
    return [];
  };

  const conditions = ensureArray(rawConditions);
  const actions = ensureArray(rawActions);
  const metadata = ensureMetadataArray(rawMetadata);

  if (!Array.isArray(conditions) || !Array.isArray(actions) || !Array.isArray(metadata)) {
    console.error("LogicNode: Prop is not an array after ensureArray!", { 
      conditions: typeof conditions, 
      actions: typeof actions, 
      metadata: typeof metadata 
    });
  }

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
              <div key={i} className="flex items-start gap-2 rounded bg-background/50 p-2 text-xs text-content-secondary border border-border/50">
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
              <div key={i} className={cn("flex items-start gap-2 rounded p-2 text-xs font-medium border", style.header, style.border)}>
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
            <div key={i} className="flex flex-col">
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
