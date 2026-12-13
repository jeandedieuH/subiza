import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig, lazyPlugins } from 'vite-plus'

const siteUrl = (process.env.VITE_SITE_URL || 'https://subiza.xyz').replace(/\/+$/, '')

export default defineConfig({
  plugins: lazyPlugins(() => [
    tailwindcss(),
    // tanstackStart must run before viteReact so route tree codegen and SSG work cleanly.
    tanstackStart({
      prerender: {
        enabled: true,
        crawlLinks: false,
        autoSubfolderIndex: true,
        autoStaticPathsDiscovery: false,
        failOnError: true,
        filter: ({ path }) => !path.includes('#')
      },
      spa: {
        enabled: true,
        maskPath: '/404',
        prerender: {
          outputPath: '/404'
        }
      },
      sitemap: {
        enabled: true,
        host: siteUrl
      },
      pages: [
        { path: '/' },
        { path: '/features' },
        { path: '/pricing' },
        { path: '/self-hosted' },
        { path: '/enterprise' },
        { path: '/privacy' },
        { path: '/terms' }
      ]
    }),
    viteReact()
  ]),
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src')
    }
  }
})
