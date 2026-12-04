/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    './src/**/*.{js,ts,jsx,tsx}',
    './index.html',
  ],
  theme: {
    extend: {
      colors: {
        midnight: {
          50: '#111827',
          100: '#1a1e2f',
          200: '#252d42',
          300: '#303a56',
          400: '#3b456e',
          500: '#465079',
          600: '#515a85',
          700: '#5c6591',
          800: '#67709d',
          900: '#727cab',
          950: '#4a5069',
        },
        lime: {
          50: '#f7fffb',
          100: '#ecfdf5',
          200: '#d1f9eb',
          300: '#a7f3d0',
          400: '#67e8c5',
          500: '#34d399',
          600: '#10b981',
          700: '#059669',
          800: '#047857',
          900: '#065f46',
          950: '#064e3b',
        },
        lavender: {
          50: '#f8fafc',
          100: '#f1f5f9',
          200: '#e2e8f0',
          300: '#cbd5e1',
          400: '#94a3b8',
          500: '#64748b',
          600: '#475569',
          700: '#334155',
          800: '#1e293b',
          900: '#0f172a',
          950: '#080f1a',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['JetBrains Mono', 'monospace'],
      },
    },
  },
  plugins: [],
}
