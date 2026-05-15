import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const BACKEND  = process.env.BACKEND_URL || 'http://localhost:3001'
const BACKEND_WS = process.env.BACKEND_WS_URL || BACKEND.replace(/^http/, 'ws')

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': { target: BACKEND,    changeOrigin: true },
      '/ws':  { target: BACKEND_WS, ws: true }
    }
  },
  build: { outDir: 'dist' }
})
