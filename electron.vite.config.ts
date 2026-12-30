import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    build: {
      // node-pty é um módulo nativo: fica fora do bundle e é carregado do node_modules
      externalizeDeps: true,
      // O segundo arquivo é o processo separado dos terminais
      rolldownOptions: { input: { index: resolve('src/main/index.ts'), 'pty-host': resolve('src/core/pty-host.ts') } }
    },
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  preload: {
    build: { externalizeDeps: true },
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react()]
  }
})
