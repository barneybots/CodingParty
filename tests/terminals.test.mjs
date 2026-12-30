import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import { buildTerminalHost, runFixture } from './fixture-runner.mjs'

const folder = await mkdtemp(join(tmpdir(), 'codingparty-terminais-'))
after(() => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
globalThis.cpTerminalHost = await buildTerminalHost(folder)
await runFixture('terminals')
