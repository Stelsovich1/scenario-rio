import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import packageInfo from './package.json' with { type: 'json' }
const pdfRoot = dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')))

export default defineConfig({
  base: process.env.APP_BASE || './',
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(packageInfo.version) },
  build: { target: 'es2022' },
  worker: { format: 'es' },
  plugins: [
    react(),
    {
      name: 'pdf-local-resources',
      apply: 'build',
      buildStart() {
        for (const dir of ['standard_fonts', 'cmaps', 'wasm', 'iccs']) {
          for (const name of readdirSync(join(pdfRoot, dir))) {
            if (!/\.(ttf|pfb|bcmap|wasm|icc)$|^LICENSE/i.test(name)) continue
            this.emitFile({
              type: 'asset',
              fileName: 'pdf/' + dir + '/' + name,
              source: readFileSync(join(pdfRoot, dir, name)),
            })
          }
        }
      },
      generateBundle: {
        order: 'post',
        handler(_, bundle) {
          this.emitFile({
            type: 'asset',
            fileName: 'offline.json',
            source: JSON.stringify([
              'index.html',
              'scroll.svg',
              'scroll-192.png',
              'scroll-512.png',
              'manifest.webmanifest',
              ...Object.keys(bundle).filter((name) =>
                /\.(js|mjs|css|woff2|wasm|bcmap|pfb|ttf|icc)$/.test(name),
              ),
            ]),
          })
        },
      },
    },
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        lang: 'ru',
        name: 'Scenario-rio',
        short_name: 'Scenario-rio',
        description: 'Текст сценария и музыкальный пульт для проведения мероприятий',
        display: 'standalone',
        start_url: './',
        scope: './',
        theme_color: '#222326',
        background_color: '#f8f8f8',
        icons: [192, 512].map((size) => ({
          src: 'scroll-' + size + '.png',
          sizes: size + 'x' + size,
          type: 'image/png',
        })),
      },
      injectManifest: {
        globPatterns: [
          'offline.json',
          '**/*.{html,js,mjs,css,woff2,webmanifest,svg,png,wasm,bcmap,pfb,ttf,icc}',
        ],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
    }),
  ],
})
