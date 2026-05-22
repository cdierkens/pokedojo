import { PLATFORM_NAME } from "@pokedojo/types";
import { Trophy } from "lucide-react";

import { cn } from "../lib/utils";

export function BrandLogo({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2 font-bold text-brand", className)}>
      <Trophy className="w-6 h-6" />
      <span>{PLATFORM_NAME}</span>
    </div>
  );
}
