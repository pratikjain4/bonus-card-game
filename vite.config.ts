import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 4800,
    strictPort: true,
    // Allow Cloudflare quick-tunnel URLs (the subdomain changes on every run).
    allowedHosts: ['.trycloudflare.com'],
  },
  preview: {
    port: 4800,
    strictPort: true,
    allowedHosts: ['.trycloudflare.com'],
  },
})
