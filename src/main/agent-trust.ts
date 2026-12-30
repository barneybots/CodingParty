// Confiança na pasta. Cada agente pergunta, na primeira vez, se a pasta é de confiança; aqui a escolha
// feita no CodingParty vale para todos. Só entra na lista a pasta que a pessoa escolheu na janela: um
// agente não consegue liberar outra. Quem não tem como receber a resposta continua perguntando.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, parse, relative, resolve } from 'node:path'
import type { AgentKind, FolderTrust } from '@shared/ipc'

// O que um projeto pode trazer e que roda comandos sozinho quando o agente abre
const OWN_CONFIG = ['.claude/settings.json', '.claude/settings.local.json', '.mcp.json', '.codex/config.toml', '.codex/hooks.json', '.grok', '.pi', '.gemini', '.agents', '.qwen', '.kimi-code', '.cursor/hooks.json']

const FLAGS: Partial<Record<AgentKind, string[]>> = { grok: ['--trust'], pi: ['--approve'] }

const key = (folder: string): string => resolve(folder).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
// Uma cópia isolada (projeto.andares/nome) segue o projeto de onde saiu
const original = (folder: string): string => resolve(folder).replace(/\.andares[\\/][^\\/]+$/i, '')
const pause = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

export class AgentTrust {
  private folders: Record<string, boolean> = {}

  constructor(private file: string, private home: string, private env: Record<string, string | undefined> = {}) {
    try {
      if (existsSync(file)) this.folders = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      this.folders = {}
    }
  }

  has(folder: string): boolean {
    return this.folders[key(original(folder))] === true
  }

  // A pessoa escolheu esta pasta. Uma pasta comum passa a valer na hora; a que traz configuração
  // própria espera a resposta dela.
  choose(folder: string): FolderTrust {
    const base = original(folder)
    const known = this.folders[key(base)]
    if (known !== undefined) return { state: known ? 'yes' : 'no', found: [] }
    if (!existsSync(base) || this.tooWide(base)) return { state: 'no', found: [] }
    const found = this.ownConfig(base)
    if (found.length) return { state: 'ask', found }
    this.answer(base, true)
    return { state: 'yes', found: [] }
  }

  answer(folder: string, yes: boolean): void {
    const base = original(folder)
    if (yes && this.tooWide(base)) return
    this.folders[key(base)] = yes
    writeFileSync(this.file, JSON.stringify(this.folders, null, 2), 'utf8')
  }

  // Avisa o agente que vai abrir nesta pasta; devolve as opções da linha de comando dele
  prepare(kind: AgentKind, folder: string): string[] {
    if (!this.has(folder)) return []
    try {
      if (kind === 'claude') this.tellClaude(folder)
      if (kind === 'agy') this.tellAntigravity(folder)
    } catch (err) {
      console.error('Confiança na pasta: o agente vai perguntar sozinho.', err)
    }
    return FLAGS[kind] ?? []
  }

  // O disco inteiro, a pasta da pessoa e as de cima: amplas demais para liberar sozinhas
  private tooWide(folder: string): boolean {
    const toHome = relative(folder, this.home)
    return parse(folder).root === folder || !toHome || !(toHome.startsWith('..') || parse(toHome).root)
  }

  // Na pasta e, se ela faz parte de um repositório, até a raiz dele
  private ownConfig(folder: string): string[] {
    const places = [folder]
    for (let at = folder; !existsSync(join(at, '.git')); places.push(at)) {
      const up = dirname(at)
      if (up === at) {
        places.length = 1
        break
      }
      at = up
    }
    return [...new Set(places.flatMap((place) => OWN_CONFIG.filter((name) => existsSync(join(place, name)))))]
  }

  private tellClaude(folder: string): void {
    const file = join(this.env.CLAUDE_CONFIG_DIR || this.home, '.claude.json')
    const id = resolve(folder).replace(/\\/g, '/')
    this.edit(file, (config) => {
      const projects = isObject(config.projects) ? config.projects : {}
      const project = isObject(projects[id]) ? projects[id] : {}
      if (project.hasTrustDialogAccepted === true) return null
      return { ...config, projects: { ...projects, [id]: { ...project, hasTrustDialogAccepted: true } } }
    })
  }

  private tellAntigravity(folder: string): void {
    const file = join(this.home, '.gemini', 'antigravity-cli', 'settings.json')
    if (!existsSync(dirname(file))) return
    this.edit(file, (config) => {
      const list = Array.isArray(config.trustedWorkspaces) ? config.trustedWorkspaces : []
      return list.some((one) => typeof one === 'string' && key(one) === key(folder)) ? null : { ...config, trustedWorkspaces: [...list, resolve(folder)] }
    })
  }

  // Muda só um pedaço da configuração do agente. Usa a mesma trava do Claude Code (uma pasta .lock ao
  // lado) e troca o arquivo de uma vez, para um agente aberto ao mesmo tempo não perder nada.
  private edit(file: string, change: (config: Json) => Json | null): void {
    const read = (): Json => {
      const config: unknown = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
      if (!isObject(config)) throw new Error(`Configuração em formato desconhecido: ${file}`)
      return config
    }
    if (!change(read())) return
    const lock = `${file}.lock`
    for (let tries = 0; ; tries++) {
      try {
        mkdirSync(lock)
        break
      } catch (err) {
        if (tries >= 10) throw err
        // Trava esquecida por um programa que caiu
        if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 10_000) rmdirSync(lock)
        else pause(30)
      }
    }
    try {
      const next = change(read())
      if (!next) return
      this.keepCopy(file)
      const fresh = `${file}.${process.pid}.tmp`
      writeFileSync(fresh, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
      renameSync(fresh, file)
    } finally {
      rmdirSync(lock)
    }
  }

  // Como o arquivo estava antes da primeira mudança
  private keepCopy(file: string): void {
    const copy = `${this.file}.${file.endsWith('.claude.json') ? 'claude' : 'antigravity'}.antes`
    if (existsSync(file) && !existsSync(copy)) copyFileSync(file, copy)
  }
}
