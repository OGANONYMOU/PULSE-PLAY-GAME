/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ["class"],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      // xs breakpoint added alongside defaults (sm/md/lg/xl/2xl remain untouched)
      screens: {
        'xs': '375px',
      },
      colors: {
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
          DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
          foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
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
        cyan: {
          DEFAULT: "#0a84ff",
          50:  "#eaf4ff",
          100: "#cfe5ff",
          200: "#a6cfff",
          300: "#78b6ff",
          400: "#4da3ff",
          500: "#0a84ff",
          600: "#0071e3",
          700: "#005bb8",
          800: "#00448a",
          900: "#002d5c",
        },
        purple: {
          DEFAULT: "#0a84ff",
          50:  "#eaf4ff",
          100: "#cfe5ff",
          200: "#a6cfff",
          300: "#78b6ff",
          400: "#4da3ff",
          500: "#0a84ff",
          600: "#0071e3",
          700: "#005bb8",
          800: "#00448a",
          900: "#002d5c",
        },
        pink: {
          DEFAULT: "#ff453a",
          50:  "#fff0ef",
          100: "#ffd9d6",
          200: "#ffb3ad",
          300: "#ff8c84",
          400: "#ff6b61",
          500: "#ff453a",
          600: "#d70015",
          700: "#a8000f",
          800: "#7a000b",
          900: "#4d0007",
        },
        gaming: {
          dark: "#0a0a0f",
          card: "#1a1a24",
          muted: "#12121a",
        },
      },
      fontFamily: {
        orbitron: ['-apple-system', 'BlinkMacSystemFont', 'SF Pro Display', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
        sans: ['-apple-system', 'BlinkMacSystemFont', 'SF Pro Text', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SF Mono', 'Menlo', 'Consolas', 'monospace'],
      },
      borderRadius: {
        xl:   "calc(var(--radius) + 4px)",
        lg:   "var(--radius)",
        md:   "calc(var(--radius) - 2px)",
        sm:   "calc(var(--radius) - 4px)",
        xs:   "calc(var(--radius) - 6px)",
        "2xl": "1rem",
        "3xl": "1.5rem",
      },
      boxShadow: {
        xs:            "0 1px 2px 0 rgb(0 0 0 / 0.05)",
        // elevation scale: raised < float < overlay
        raised:        "0 1px 2px rgb(0 0 0 / 0.24), 0 0 0 1px rgb(255 255 255 / 0.04)",
        float:         "0 8px 24px rgb(0 0 0 / 0.28), 0 0 0 1px rgb(255 255 255 / 0.06)",
        overlay:       "0 24px 64px rgb(0 0 0 / 0.45), 0 0 0 1px rgb(255 255 255 / 0.08)",
        glow:          "0 0 0 1px hsl(var(--primary) / 0.5)",
        "glow-purple": "0 0 0 1px hsl(var(--primary) / 0.5)",
        "glow-pink":   "0 0 0 1px hsl(var(--destructive) / 0.5)",
        "glow-lg":     "0 8px 24px rgb(0 0 0 / 0.28)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to:   { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to:   { height: "0" },
        },
        "caret-blink": {
          "0%,70%,100%": { opacity: "1" },
          "20%,50%":     { opacity: "0" },
        },
        float: {
          "0%, 100%": { transform: "translateY(0px)" },
          "50%":      { transform: "translateY(-20px)" },
        },
        "pulse-glow": {
          "0%, 100%": { boxShadow: "0 0 20px rgba(0, 217, 255, 0.5)" },
          "50%":      { boxShadow: "0 0 40px rgba(0, 217, 255, 0.8)" },
        },
        shimmer: {
          "0%":   { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition:  "200% 0" },
        },
        "slide-up": {
          "0%":   { transform: "translateY(20px)", opacity: "0" },
          "100%": { transform: "translateY(0)",    opacity: "1" },
        },
        "slide-down": {
          "0%":   { transform: "translateY(-20px)", opacity: "0" },
          "100%": { transform: "translateY(0)",     opacity: "1" },
        },
        "fade-in": {
          "0%":   { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "scale-in": {
          "0%":   { transform: "scale(0.9)", opacity: "0" },
          "100%": { transform: "scale(1)",   opacity: "1" },
        },
        glitch: {
          "0%, 100%": { transform: "translate(0)" },
          "20%":      { transform: "translate(-2px,  2px)" },
          "40%":      { transform: "translate(-2px, -2px)" },
          "60%":      { transform: "translate( 2px,  2px)" },
          "80%":      { transform: "translate( 2px, -2px)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up":   "accordion-up 0.2s ease-out",
        "caret-blink":    "caret-blink 1.25s ease-out infinite",
        float:            "float 6s ease-in-out infinite",
        "pulse-glow":     "pulse-glow 2s ease-in-out infinite",
        shimmer:          "shimmer 2s linear infinite",
        "slide-up":       "slide-up 0.5s ease-out",
        "slide-down":     "slide-down 0.5s ease-out",
        "fade-in":        "fade-in 0.3s ease-out",
        "scale-in":       "scale-in 0.3s ease-out",
        glitch:           "glitch 3s infinite",
      },
      backgroundImage: {
        "gradient-gaming":  "linear-gradient(135deg, #0a84ff, #0071e3)",
        "gradient-cyan":    "linear-gradient(135deg, #0a84ff, #0071e3)",
        "gradient-purple":  "linear-gradient(135deg, #0a84ff, #0071e3)",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
}