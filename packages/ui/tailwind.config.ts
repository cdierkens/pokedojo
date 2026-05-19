import type { Config } from "tailwindcss";
import { baseConfig } from "@pokedojo/config/tailwind.config";

const config: Config = {
  ...baseConfig as Config,
  content: [
    "./src/**/*.{ts,tsx}",
    "../../apps/web/app/**/*.{ts,tsx}",
  ],
  plugins: [require("tailwindcss-animate")],
};

export default config;
