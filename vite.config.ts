import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const buildId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Stamp the service-worker cache with this build's id (#43). */
function serviceWorkerVersion() {
  return {
    name: 'debuginssh-service-worker-version',
    closeBundle() {
      const path = resolve(process.cwd(), 'dist/sw.js')
      try {
        const source = readFileSync(path, 'utf8')
        writeFileSync(path, source.replaceAll('__BUILD_ID__', buildId))
      } catch {
        /* a build without the service worker is still valid */
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), serviceWorkerVersion()],
  server: {
    port: 1420,
    strictPort: true,
  },
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
})
