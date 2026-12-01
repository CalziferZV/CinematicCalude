import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          950: '#07090d',
          900: '#0b0f15',
          850: '#10151d',
          800: '#151b25',
          700: '#1e2633',
          600: '#2a3444',
          500: '#3b475a',
          400: '#5b6a80',
          300: '#8796ab',
          200: '#b5c0cf',
          100: '#dde4ee',
        },
        ember: '#f2a65a',
        tide: '#4fc3c8',
        blood: '#e5484d',
        moss: '#7fc97f',
      },
      fontFamily: {
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
} satisfies Config;
