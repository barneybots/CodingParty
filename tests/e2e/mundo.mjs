// Um computador de brincadeira para os testes: perfil, pasta do usuário, projetos e agentes de mentira
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './app.mjs'

const here = dirname(fileURLToPath(import.meta.url))
export const appDir = join(here, '..', '..')

export function newWorld({ prefs = {}, agents = ['claude', 'pi'] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'codingparty-teste-'))
  const at = (...parts) => join(root, ...parts)
  for (const dir of ['perfil', 'casa', 'bin', 'loja', 'horta', 'fotos']) mkdirSync(at(dir), { recursive: true })
  copyFileSync(join(here, 'agente.cjs'), at('bin', 'agente.cjs'))
  for (const name of agents) writeFileSync(at('bin', `${name}.cmd`), `@node "%~dp0agente.cjs" ${name} %*\r\n`)
  writeFileSync(at('perfil', 'settings.json'), JSON.stringify({ closeChoiceSeen: true, prefs: { onboardingDone: true, comfyAutoStart: false, language: 'pt', ...prefs } }))
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' }).toString().trim()
  // loja: repositório com um arquivo; horta: pasta comum
  git(at('loja'), 'init', '-b', 'main')
  git(at('loja'), 'config', 'user.name', 'Teste')
  git(at('loja'), 'config', 'user.email', 'teste@exemplo.test')
  git(at('loja'), 'config', 'core.autocrlf', 'false')
  writeFileSync(at('loja', 'preco.txt'), '10\n')
  writeFileSync(at('loja', 'index.html'), '<title>Loja de teste</title><h1>Loja</h1>\n')
  git(at('loja'), 'add', '-A')
  git(at('loja'), 'commit', '-m', 'inicio')
  // Abrir o app de novo com ele já aberto: a segunda cópia só chama a primeira
  const knock = () => spawnSync(process.env.CP_EXE ?? join(appDir, 'node_modules', 'electron', 'dist', 'electron.exe'), process.env.CP_EXE ? [] : process.env.CP_VISIVEL ? [appDir] : ['-r', join(here, 'escondido.cjs'), appDir], { env: { ...process.env, SPACEPART_PROFILE_DIR: at('perfil') }, timeout: 15_000, stdio: 'ignore' })
  const open = (extra = {}) => launch({
    appDir, exe: process.env.CP_EXE, profileDir: at('perfil'), stderrFile: at('erros.txt'),
    env: {
      USERPROFILE: at('casa'), Path: `${at('bin')};${process.env.Path ?? process.env.PATH}`,
      SPACEPART_UPDATE_URL: 'http://127.0.0.1:9/', ...extra
    }
  })
  // Tudo o que um agente escreveu
  const wrote = (id, what = 'txt') => {
    try {
      return readFileSync(at('bin', `${id}.${what}`), 'utf8')
    } catch {
      return ''
    }
  }
  return { root, at, git, open, knock, wrote, opened: () => {
    try {
      return readFileSync(at('bin', 'abertos.log'), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
    } catch {
      return []
    }
  } }
}
