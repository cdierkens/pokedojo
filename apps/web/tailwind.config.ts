import type { Config } from "tailwindcss";

import { baseConfig } from "@pokedojo/config/tailwind.config";
import typography from "@tailwindcss/typography";
import reactAria from "tailwindcss-react-aria-components";

const config: Config = {
  ...baseConfig,
  content: [
    "./app/**/{**,.client,.server}/**/*.{js,jsx,ts,tsx}",
    "./.storybook/**/*.{js,jsx,ts,tsx}",
    "../../packages/ui/src/**/*.{js,jsx,ts,tsx}",
  ],
  plugins: [typography, reactAria],
};

export default config;
