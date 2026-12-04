import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const git = (cmd: string) => {
  try {
    return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return ''
  }
}

// Version stamp shown in the footer: package.json version + commit + build time.
// Vercel sets VERCEL_GIT_COMMIT_SHA during its builds (it has no usable git history there).
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'))
const commit =
  process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || git('rev-parse --short HEAD') || 'unknown'

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_COMMIT__: JSON.stringify(commit),
    __APP_BUILT_AT__: JSON.stringify(new Date().toISOString()),
  },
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
