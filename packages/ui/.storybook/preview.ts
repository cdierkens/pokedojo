import type { Preview } from "@storybook/react";

import { withThemeByClassName } from "@storybook/addon-themes";

import "../src/globals.css";

const preview: Preview = {
  decorators: [
    withThemeByClassName({
      defaultTheme: "dark",
      themes: {
        dark: "dark",
        light: "",
      },
    }),
  ],
  parameters: {
    // Set dark background as default in the Storybook UI
    backgrounds: {
      default: "dark",
      values: [
        { name: "light", value: "#ffffff" },
        { name: "dark", value: "#001228" }, // Our Rich Navy foundation
      ],
    },
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
};

export default preview;
