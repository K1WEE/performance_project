/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./client/index.html', './client/src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans Thai"', '"Noto Sans Thai"', 'system-ui', 'sans-serif'],
        display: ['"Chakra Petch"', '"Noto Sans Thai"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        stage: {
          obsidian: '#04070d',
          desk: '#0b111c',
          elevated: '#121b2b',
          river: '#22d3ee',
          arsenic: '#f59e0b',
          danger: '#ef4444',
        },
      },
    },
  },
  plugins: [],
};
