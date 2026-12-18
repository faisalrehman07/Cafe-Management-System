/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './client/index.html',
    './client/src/**/*.{js,ts,jsx,tsx}'
  ],
  theme: {
    extend: {
      colors: {
        obsidian: '#0B0C10',
        charcoal: '#13151C',
        graphite: '#1C1F2A',
        copper: {
          400: '#E59560',
          500: '#D47B42',
          600: '#B55D28'
        },
        turf: {
          400: '#34D399',
          500: '#10B981',
          600: '#059669'
        },
        gold: {
          300: '#F5DF96',
          400: '#E4C36B',
          500: '#C9A449',
          600: '#A6822E',
          700: '#7D5F1D'
        },
        cream: {
          50: '#FAF6EE',
          100: '#EFE8DA',
          200: '#D1C8B8',
          300: '#9A9284'
        }
      },
      fontFamily: {
        display: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        script: ['"Great Vibes"', '"Brush Script MT"', 'cursive'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif']
      }
    }
  },
  plugins: []
};
