// Trava de segurança do CodingParty: decide se um comando que o agente quer rodar precisa da
// aprovação da pessoa. Usado pelo gancho (hook) PreToolUse do Claude Code: `spacepart guard`.
'use strict'

const path = require('node:path')

// Motivo mostrado na aprovação, no idioma do app quando o agente abriu (SPACEPART_LANG, padrão português)
const TEXT = {
  pt: {
    admin: 'quer rodar algo como administrador do Windows',
    registry: 'quer mexer no registro do Windows',
    delete: (target) => `quer apagar fora da pasta do projeto (${target})`
  },
  en: {
    admin: 'wants to run something as Windows administrator',
    registry: 'wants to change the Windows registry',
    delete: (target) => `wants to delete outside the project folder (${target})`
  }
}
const lang = () => TEXT[process.env.SPACEPART_LANG === 'en' ? 'en' : 'pt']

// Rodar como administrador do Windows (ou root)
const ADMIN = [/-verb\s+["']?runas/i, /\brunas(\.exe)?\b/i, /\bsudo\s/i, /\bgsudo\b/i]

// Mexer no registro do Windows
const REGISTRY = [
  /\breg(\.exe)?\s+(add|delete|import|copy|restore|load|unload)\b/i,
  /\b(set|new|remove|rename|clear)-itemproperty\b/i,
  /\bhk(lm|cu|cr|u|cc)(:|\\)/i,
  /\bhkey_(local_machine|current_user|classes_root|users|current_config)\b/i,
  /registry::/i,
  /\bregedit\b/i
]

// Comandos que apagam arquivos
const DELETE = /(^|[\s;&|(])(remove-item|rm|del|erase|rmdir|rd|ri)(\s|$)/i

// Caminhos absolutos ou que saem da pasta: C:\..., /c/..., ~, $env:..., %VAR%, ..\
const PATH_LIKE = /([a-z]:[\\/][^\s'";|&)]*|\/[a-z]\/[^\s'";|&)]*|~[\\/]?[^\s'";|&)]*|\$env:\w+[^\s'";|&)]*|%\w+%[^\s'";|&)]*|\.\.[\\/][^\s'";|&)]*)/gi

// Normaliza um caminho do Windows ou do Git Bash para comparar (minúsculas, barras \)
function normalize(p) {
  let out = p.replace(/^["']|["']$/g, '')
  const bash = /^\/([a-z])\/(.*)$/i.exec(out)
  if (bash) out = `${bash[1]}:\\${bash[2]}`
  return path.win32.normalize(out).toLowerCase().replace(/[\\/]+$/, '')
}

function outsideProject(target, cwd) {
  if (/^(~|\$env:|%)/i.test(target)) return true
  const base = normalize(cwd || '')
  const full = /^[a-z]:/i.test(target) || /^\/[a-z]\//i.test(target) ? normalize(target) : normalize(path.win32.join(cwd || '', target))
  return !base || !(full === base || full.startsWith(base + '\\'))
}

// Devolve o motivo para pedir aprovação, ou null se o comando pode seguir
function check(command, cwd) {
  const cmd = String(command || '')
  if (ADMIN.some((r) => r.test(cmd))) return { category: 'admin', reason: lang().admin }
  if (REGISTRY.some((r) => r.test(cmd))) return { category: 'registro', reason: lang().registry }
  if (DELETE.test(cmd)) {
    const targets = cmd.match(PATH_LIKE) || []
    const outside = targets.find((t) => outsideProject(t, cwd))
    if (outside) return { category: 'apagar', reason: lang().delete(outside) }
  }
  return null
}

module.exports = { check }
