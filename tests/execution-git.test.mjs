import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { rolldown } from 'rolldown'

const mocks = {
  electron: 'export const app={getPath:()=>process.env.CP_GIT_TEST_PROFILE,isPackaged:false}; export const shell={}; export const webContents={}; export const BrowserWindow=class {}',
  'node-pty': 'export function spawn(){throw Error("PTY is not used in this test")}',
  '@xterm/headless': 'export class Terminal {}'
}
const bundle = await rolldown({
  input: fileURLToPath(new URL('./fixtures/execution-git.ts', import.meta.url)),
  resolve: { alias: { '@shared': fileURLToPath(new URL('../src/shared', import.meta.url)) } },
  external: (id) => id.startsWith('node:'),
  plugins: [{
    name: 'mock-desktop',
    resolveId(id) { if (Object.hasOwn(mocks, id)) return '\0' + id },
    load(id) { if (id.startsWith('\0')) return mocks[id.slice(1)] }
  }]
})
const temporary = await mkdtemp(join(tmpdir(), 'codingparty-git-test-'))
try {
  const file = join(temporary, 'execution-git.mjs')
  await bundle.write({ file, format: 'esm' })
  await import(pathToFileURL(file).href)
} finally {
  await bundle.close()
  await rm(temporary, { recursive: true, force: true })
}
