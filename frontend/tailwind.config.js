/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef4ff', 100: '#dce8ff', 200: '#bcd3ff', 300: '#8eb5ff',
          400: '#598cff', 500: '#3563f6', 600: '#2048e0', 700: '#1a3ab5',
          800: '#1b338f', 900: '#1b2e72',
        },
        ink: {
          50: '#f6f7f9', 100: '#eceef2', 200: '#d6dae2', 300: '#b3bbc9',
          400: '#8591a5', 500: '#65738b', 600: '#4f5b70', 700: '#3d4759',
          800: '#2a3140', 900: '#171c26',
        },
      },
      fontFamily: {
        sans: ['Inter', '"Segoe UI"', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        soft: '0 1px 2px rgba(16,24,40,.04), 0 8px 24px -12px rgba(16,24,40,.10)',
        card: '0 1px 3px rgba(16,24,40,.05), 0 12px 32px -16px rgba(16,24,40,.14)',
        pop: '0 20px 50px -20px rgba(16,24,40,.35)',
      },
      borderRadius: { xl: '0.875rem', '2xl': '1.125rem' },
      keyframes: {
        'fade-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        'scale-in': { from: { opacity: '0', transform: 'scale(.97)' }, to: { opacity: '1', transform: 'scale(1)' } },
        shimmer: { '0%': { backgroundPosition: '-500px 0' }, '100%': { backgroundPosition: '500px 0' } },
      },
      animation: {
        'fade-in': 'fade-in .25s ease-out both',
        'scale-in': 'scale-in .2s ease-out both',
        shimmer: 'shimmer 1.5s infinite linear',
      },
    },
  },
  plugins: [],
}
