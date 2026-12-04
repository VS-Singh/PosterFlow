import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      colors: {
        // GetSetFix brand (sampled from the logo): cyan accent + deep navy.
        brand: {
          50: '#e6f9ff',
          100: '#c7f1ff',
          200: '#8fe3ff',
          400: '#33cfff',
          500: '#01c3ff',
          600: '#00a3d9',
          700: '#0082ad',
        },
        navy: {
          50: '#eef2f8',
          100: '#d9e1ee',
          200: '#b3c2da',
          300: '#8197bd',
          600: '#2f5486',
          700: '#24426d',
          800: '#1a3358',
          900: '#112444',
          950: '#0b1830',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)',
        lift: '0 4px 12px rgba(16,24,40,0.08)',
      },
    },
  },
  plugins: [],
};

export default config;
