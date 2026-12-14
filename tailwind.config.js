/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['"Space Grotesk"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        obsidian: '#06090F',
        canvas: '#06090F',
        panel: '#0B111B',
        road: '#0E1520',
        gridline: '#182232',
        amberSwept: '#F59E0B',
        violetShadow: '#818CF8',
        cyanSafe: '#22D3EE',
        coralAlert: '#F43F5E',
      },
      boxShadow: {
        'panel-sm': '0 1px 0 0 rgb(255 255 255 / 0.04) inset',
      },
    },
  },
  plugins: [],
};
