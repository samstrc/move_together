import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Docker on Windows doesn't pass file-change events into the container,
    // so check files for changes instead. Without this, edits don't show up
    // until the web container restarts.
    watch: { usePolling: true, interval: 300 },
  },
})
