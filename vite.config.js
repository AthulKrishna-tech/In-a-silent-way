import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Vite configuration — tells Vite to use the React plugin
// so JSX (the HTML-like syntax in React) works correctly.
export default defineConfig({
  plugins: [react()],
})
