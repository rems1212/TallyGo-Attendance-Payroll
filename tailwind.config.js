/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#0B0D12',
        cobalt: '#1D2BFF',
        canvas: '#F4F6FA',
        alabaster: '#F8FAFC',
        success: '#0F9D58',
        danger: '#DC2626',
        warning: '#D97706',
      },
      fontFamily: {
        heading: ['"Plus Jakarta Sans"', 'sans-serif'],
        body: ['Inter', 'sans-serif'],
      },
      borderRadius: {
        card: '14px',
        control: '10px',
      },
      boxShadow: {
        card: '0 8px 24px rgba(11, 13, 18, 0.06)',
        gloss: 'inset 0 1px 0 rgba(255,255,255,0.35), 0 8px 18px rgba(29,43,255,0.18)',
      },
    },
  },
  plugins: [],
}
