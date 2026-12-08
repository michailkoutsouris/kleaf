import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

export default {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    // The window is never narrower than 1024px (electron minWidth), so the
    // sm/md/lg breakpoints would always apply; xl is the one that remains.
    screens: { xl: "1280px" },
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)"],
        heading: ["var(--font-heading)"],
        body: ["var(--font-body)"],
        mono: ["var(--font-mono)"],
      },
      // The weight ladder stops at semibold (590): `font-bold` is semibold too.
      fontWeight: {
        normal: "var(--font-weight-regular)",
        medium: "var(--font-weight-medium)",
        semibold: "var(--font-weight-semibold)",
        bold: "var(--font-weight-semibold)",
      },
      // A control's and a table's text size (13px).
      fontSize: {
        control: ["0.8125rem", { lineHeight: "1.25rem" }],
        // The in-between sizes of the type scale, font size only (the line
        // height stays the context's). micro: initials, count pills, key caps;
        // mini: micro-headings over a table or a command group; figure: a
        // table's mono figures; title: a card or section title.
        micro: "0.625rem",
        mini: "0.7rem",
        figure: "0.78rem",
        title: "0.9375rem",
      },
      letterSpacing: {
        body: "var(--tracking-body)",
        heading: "var(--tracking-heading)",
        display: "var(--tracking-display)",
        mono: "var(--tracking-mono)",
      },
      // `border-hairline`: a surface's edge (card, panel, table frame, menu, dialog).
      borderWidth: {
        hairline: "var(--hairline-w)",
      },
      colors: {
        overlay: "hsl(var(--overlay) / <alpha-value>)",
        border: "hsl(var(--border) / <alpha-value>)",
        "border-strong": "hsl(var(--border-strong) / <alpha-value>)",
        "control-edge": "hsl(var(--control-edge) / <alpha-value>)",
        "control-on": {
          DEFAULT: "hsl(var(--control-on) / <alpha-value>)",
          foreground: "hsl(var(--control-on-foreground) / <alpha-value>)",
        },
        input: "hsl(var(--input) / <alpha-value>)",
        ring: "hsl(var(--ring) / <alpha-value>)",
        background: "hsl(var(--background) / <alpha-value>)",
        foreground: "hsl(var(--foreground) / <alpha-value>)",
        heading: "hsl(var(--heading-foreground) / <alpha-value>)",
        subtle: "hsl(var(--subtle-foreground) / <alpha-value>)",
        // The neutral state washes carry their own alpha: no opacity modifiers on them.
        fill: {
          hover: "hsl(var(--fill-hover))",
          selected: "hsl(var(--fill-selected))",
          sunken: "hsl(var(--fill-sunken))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary) / <alpha-value>)",
          foreground: "hsl(var(--primary-foreground) / <alpha-value>)",
          hover: "hsl(var(--primary-hover) / <alpha-value>)",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary) / <alpha-value>)",
          foreground: "hsl(var(--secondary-foreground) / <alpha-value>)",
          hover: "hsl(var(--secondary-hover) / <alpha-value>)",
        },
        accent: {
          DEFAULT: "hsl(var(--accent) / <alpha-value>)",
          foreground: "hsl(var(--accent-foreground) / <alpha-value>)",
          soft: "hsl(var(--accent-soft) / <alpha-value>)",
          ink: "hsl(var(--accent-ink) / <alpha-value>)",
          text: "hsl(var(--accent-text) / <alpha-value>)",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
          foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
        },
        muted: {
          DEFAULT: "hsl(var(--secondary) / <alpha-value>)",
          foreground: "hsl(var(--muted-foreground) / <alpha-value>)",
        },
        popover: {
          DEFAULT: "hsl(var(--popover) / <alpha-value>)",
          foreground: "hsl(var(--popover-foreground) / <alpha-value>)",
        },
        card: {
          DEFAULT: "hsl(var(--card) / <alpha-value>)",
          foreground: "hsl(var(--card-foreground) / <alpha-value>)",
        },
        // `success` is also the success text colour; warning text is `warning-foreground` (deeper, readable on a tint).
        success: {
          DEFAULT: "hsl(var(--success) / <alpha-value>)",
          solid: "hsl(var(--success-solid) / <alpha-value>)",
        },
        warning: {
          DEFAULT: "hsl(var(--warning) / <alpha-value>)",
          solid: "hsl(var(--warning-solid) / <alpha-value>)",
          foreground: "hsl(var(--warning-foreground) / <alpha-value>)",
        },
      },
      // A field's edge is --field-edge and its fill --input; small controls
      // (checkbox, radio, switch) use `border-control-edge` (3:1, WCAG 1.4.11).
      borderColor: {
        input: "hsl(var(--field-edge) / <alpha-value>)",
      },
      borderRadius: {
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
      },
      boxShadow: {
        // `shadow-xs` is a surface at rest: no shadow in this theme, only its hairline.
        xs: "var(--shadow-rest)",
        sm: "var(--shadow-soft-sm)",
        action: "var(--shadow-action)",
        md: "var(--shadow-soft)",
        lg: "var(--shadow-soft-lg)",
        xl: "var(--shadow-soft-xl)",
      },
      // The stacking scale (--z-* in index.css); local order inside a component keeps z-[1]/z-10.
      zIndex: {
        shell: "var(--z-shell)",
        titlebar: "var(--z-titlebar)",
        dialog: "var(--z-dialog)",
        "dialog-nav": "var(--z-dialog-nav)",
        popup: "var(--z-popup)",
        toast: "var(--z-toast)",
        loader: "var(--z-loader)",
        tooltip: "var(--z-tooltip)",
      },
      // `transition-colors` leaves the background out: a hover wash that faded
      // out would trail behind the pointer across dense rows. A background that
      // should fade (a drop target, a step filling) names it: transition-[…,background-color].
      transitionProperty: {
        colors: "color, border-color, text-decoration-color, fill, stroke",
      },
      transitionTimingFunction: {
        kleaf: "var(--ease)",
        "kleaf-in-out": "var(--ease-in-out)",
      },
      transitionDuration: {
        instant: "var(--dur-instant)",
        fast: "var(--dur-fast)",
        med: "var(--dur-med)",
        slow: "var(--dur-slow)",
      },
    },
  },
  plugins: [animate],
} satisfies Config;
