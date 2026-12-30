import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { rolldown } from 'rolldown'

const mocks = {
  electron: 'export const app={getName:()=>"CodingParty",getPath:()=>process.env.CP_GIT_TEST_PROFILE,isPackaged:false}; export const shell={trashItem:async(path)=>{(globalThis.cpTrash??=[]).push(path);(await import("node:fs/promises")).rm(path)}}; export const webContents={}; export const BrowserWindow=class {}',
  'node-pty': 'export function spawn(...args){if(globalThis.cpMockPtySpawn)return globalThis.cpMockPtySpawn(...args);throw Error("PTY is not used in this test")}'
}

// O processo dos terminais, com o node-pty de verdade
export async function buildTerminalHost(folder) {
  const nodePty = fileURLToPath(new URL('../node_modules/node-pty/lib/index.js', import.meta.url))
  const bundle = await rolldown({
    platform: 'node',
    input: fileURLToPath(new URL('../src/core/pty-host.ts', import.meta.url)),
    external: (id) => id.startsWith('node:') || id === nodePty,
    plugins: [{ name: 'node-pty', resolveId(id) { if (id === 'node-pty') return { id: nodePty, external: true } } }]
  })
  const file = join(folder, 'pty-host.cjs')
  await bundle.write({ file, format: 'cjs' })
  await bundle.close()
  return file
}

export async function runFixture(name) {
  const temporary = await mkdtemp(join(tmpdir(), 'codingparty-test-'))
  try {
    const bundle = await rolldown({
      platform: 'node',
      input: fileURLToPath(new URL('./fixtures/' + name + '.ts', import.meta.url)),
      resolve: { alias: { '@shared': fileURLToPath(new URL('../src/shared', import.meta.url)) } },
      external: (id) => id.startsWith('node:'),
      plugins: [{
        name: 'mock-desktop',
        resolveId(id) { if (Object.hasOwn(mocks, id)) return '\0' + id },
        load(id) { if (id.startsWith('\0')) return mocks[id.slice(1)] }
      }]
    })
    try {
      const file = join(temporary, name + '.cjs')
      await bundle.write({ file, format: 'cjs' })
      await import(pathToFileURL(file).href)
    } finally {
      await bundle.close()
    }
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}
