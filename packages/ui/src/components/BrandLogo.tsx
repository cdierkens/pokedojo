import { PLATFORM_NAME } from "@pokedojo/types";
import { Trophy } from "lucide-react";

export function BrandLogo() {
  return (
    <div className="flex items-center gap-2 font-bold text-dojo-gold">
      <Trophy className="w-6 h-6" />
      <span>{PLATFORM_NAME}</span>
    </div>
  );
}
