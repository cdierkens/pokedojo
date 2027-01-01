import type { Preview } from "@storybook/react";

import { withThemeByClassName } from "@storybook/addon-themes";
import "@pokedojo/ui/globals.css";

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
    backgrounds: {
      default: "dark",
      values: [
        { name: "light", value: "#ffffff" },
        { name: "dark", value: "#001228" },
      ],
    },
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/,
      },
    },
  },
};

export default preview;
