import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/**/*.{ts,tsx}",
    "../../packages/ui/src/**/*.{ts,tsx}",
    "../../apps/web/app/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        dojo: {
          dark: "#0a0a0a",
          gold: "#d4af37",
        },
      },
    },
  },
  plugins: [],
};

export default config;
