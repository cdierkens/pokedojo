import type { Config } from "tailwindcss";

export const baseConfig: Partial<Config> = {
  darkMode: ["class"],
  theme: {
    extend: {
      colors: {
        // --- DOJO SEMANTIC ARCHITECTURE ---
        
        // Brand Identity
        brand: {
          DEFAULT: "hsl(var(--brand))",
          foreground: "hsl(var(--brand-foreground))",
          accent: "hsl(var(--brand-accent))",
        },

        // Tactical Status (Strategic Intent)
        status: {
          positive: {
            DEFAULT: "hsl(var(--status-positive))",
            foreground: "hsl(var(--status-positive-foreground))",
          },
          caution: {
            DEFAULT: "hsl(var(--status-caution))",
            foreground: "hsl(var(--status-caution-foreground))",
          },
          critical: {
            DEFAULT: "hsl(var(--status-critical))",
            foreground: "hsl(var(--status-critical-foreground))",
          },
          info: {
            DEFAULT: "hsl(var(--status-info))",
            foreground: "hsl(var(--status-info-foreground))",
          },
        },

        // Interaction & Surfaces
        surface: {
          base: "hsl(var(--background))",
          raised: "hsl(var(--surface-raised))",
          subdued: "hsl(var(--surface-subdued))",
          sunken: "hsl(var(--surface-sunken))",
        },

        // Modal/overlay scrim (dark in both themes)
        overlay: "hsl(var(--overlay))",

        content: {
          primary: "hsl(var(--foreground))",
          secondary: "hsl(var(--content-secondary))",
          subtle: "hsl(var(--content-subtle))",
          inverse: "hsl(var(--content-inverse))",
        },

        // --- SHADCN COMPATIBILITY LAYER ---
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        sans: ["Inter", "sans-serif"],
        mono: ["JetBrains Mono", "monospace"],
      },
      keyframes: {
        "nav-progress": {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(200%)" },
        },
      },
      animation: {
        "nav-progress": "nav-progress 1s ease-in-out infinite",
      },
    },
  },
};
