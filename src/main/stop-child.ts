import { spawnSync, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'

export function stopChildTree(child?: ChildProcess): void {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') {
    const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe')
    const result = spawnSync(taskkill, ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 })
    if (result.status === 0) return
  }
  child.kill()
}
