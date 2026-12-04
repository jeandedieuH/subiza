import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, lazyPlugins, loadEnv, type ProxyOptions } from 'vite-plus'

const DEFAULT_API_TARGET = 'http://127.0.0.1:3001'

function resolveProxyTarget(rawUrl?: string): string {
  const url = new URL(rawUrl?.trim() || DEFAULT_API_TARGET)
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1'
  return url.origin
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_')
  const target = resolveProxyTarget(env.VITE_SERVER_URL)

  const createProxyEntry = (): ProxyOptions => ({
    target,
    changeOrigin: true
  })

  return {
    plugins: lazyPlugins(() => [react(), tailwindcss()]),
    resolve: {
      alias: {
        '@': resolve(import.meta.dirname, './src')
      }
    },
    server: {
      port: 3004,
      proxy: {
        '/api': createProxyEntry(),
        '/health': createProxyEntry()
      }
    }
  }
})
