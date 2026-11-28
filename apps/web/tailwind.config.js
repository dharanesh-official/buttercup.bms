/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#FDF2F2',
          100: '#FDE8E8',
          200: '#FBD5D5',
          500: '#E53935',
          600: '#C62828',
          700: '#B71C1C'
        },
        surface: {
          DEFAULT: '#FFFFFF',
          subtle: '#F8F8F8',
          border: '#E5E7EB'
        },
        ink: {
          primary: '#222222',
          secondary: '#6B7280',
          muted: '#9CA3AF'
        }
      }
    }
  },
  plugins: []
}
