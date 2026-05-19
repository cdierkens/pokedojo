import config from "@pokedojo/config";
import type { Config } from "tailwindcss";

export default {
  ...config,
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "../../packages/ui/src/**/*.{js,jsx,ts,tsx}",
  ],
} satisfies Config;
