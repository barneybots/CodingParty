import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { SETUP_AGENTS, SETUP_TOOLS, type SetupItemId, type SetupRunEvent } from '@shared/ipc'
import { stopChildTree } from './stop-child'
import { t } from '@shared/i18n'

// Instala ou atualiza um agente (ou o Node.js e o Git) sem abrir um terminal: o comando roda aqui, sem
// terminal e sem workspace, e a saída vai para a janela de instalação da interface. A interface só
// diz qual item e o que fazer; o comando vem do catálogo (nada digitado chega a ser executado).
// Roda no PowerShell com -ExecutionPolicy Bypass só neste processo, e o npm pelo npm.cmd: o atalho
// npm.ps1 é bloqueado pela política padrão do Windows.

let current: { child: ChildProcess; runId: string } | undefined

function commandFor(id: SetupItemId, action: 'install' | 'update'): string | undefined {
  const item = [...SETUP_AGENTS, ...SETUP_TOOLS].find((i) => i.id === id)
  if (!item) return undefined
  if (action === 'update') return item.npmPackage ? `npm.cmd install -g ${item.npmPackage}@latest` : undefined
  if (!item.command) return undefined
  // npm → npm.cmd; winget sem perguntas (os termos aceitos aqui são os de sempre do winget)
  return item.command
    .replace(/^npm /, 'npm.cmd ')
    .replace(/^winget install (.*)$/, 'winget install $1 --accept-source-agreements --accept-package-agreements')
}

export function runSetup(
  id: SetupItemId,
  action: 'install' | 'update',
  env: Record<string, string>,
  emit: (ev: SetupRunEvent) => void
): { runId: string; command: string } | { error: string } {
  if (current) return { error: t('backend.setup.busy') }
  const command = commandFor(id, action)
  if (!command) return { error: t('backend.setup.nothing') }
  return start(`${id}-${Date.now()}`, command, command, env, emit)
}

// Roda um comando do PowerShell e manda a saída para a janela de instalação. shown é o que a
// janela mostra como comando (o script das ferramentas é longo; mostra só o resumo).
function start(
  runId: string,
  command: string,
  shown: string,
  env: Record<string, string>,
  emit: (ev: SetupRunEvent) => void
): { runId: string; command: string } {
  const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], {
    env: { ...process.env, ...env, NO_COLOR: '1', npm_config_color: 'false' },
    windowsHide: true
  })
  current = { child, runId }
  const out = (data: Buffer): void => emit({ runId, text: data.toString('utf8') })
  child.stdout?.on('data', out)
  child.stderr?.on('data', out)
  child.on('error', (err) => {
    emit({ runId, text: `\n${err.message}\n` })
  })
  child.on('close', (code) => {
    if (current?.runId === runId) current = undefined
    emit({ runId, done: true, code: code ?? 1 })
  })
  return { runId, command: shown }
}

// ---------- Node.js e Git no primeiro início ----------
// O instalador do CodingParty tem uma página "Ferramentas dos agentes": marcada, grava
// FerramentasAgentes=1 no registro. No primeiro início o app lê (e apaga) a marca, confere o que já
// existe e instala só o que falta, nesta ordem: pelo winget e, sem ele ou se ele falhar, pelo
// instalador oficial (nodejs.org e o GitHub do Git para Windows). O Windows pede permissão de
// administrador para cada um.

const REG_KEY = 'HKCU\\Software\\SpacePart'
const REG_VALUE = 'FerramentasAgentes'

export function takeToolsPending(): boolean {
  const out = spawnSync('reg', ['query', REG_KEY, '/v', REG_VALUE], { windowsHide: true, encoding: 'utf8' }).stdout ?? ''
  const pending = new RegExp(`^\\s+${REG_VALUE}\\s+REG_SZ\\s+1\\s*$`, 'mi').test(out)
  if (pending) spawnSync('reg', ['delete', REG_KEY, '/v', REG_VALUE, '/f'], { windowsHide: true })
  return pending
}

export type AgentTool = 'node' | 'git'
const toolLabel = (tool: AgentTool): string => (tool === 'node' ? 'Node.js LTS' : t('backend.setup.git'))

// Texto entre aspas simples do PowerShell (a aspa simples dobra)
const ps = (text: string): string => `'${text.replace(/'/g, "''")}'`

// Cada ferramenta: tenta o winget; sem ele (ou se falhar), baixa o instalador oficial e roda
// sem perguntas, pedindo administrador ao Windows. $falhou marca o que não deu certo.
// Montado na hora, para as mensagens saírem no idioma atual.
const toolScript = (tool: AgentTool): string => tool === 'node' ? `
Write-Host ''
Write-Host '== Node.js LTS =='
$ok = $false
if (Get-Command winget -ErrorAction SilentlyContinue) {
  winget install -e --id OpenJS.NodeJS.LTS --silent --accept-source-agreements --accept-package-agreements
  $ok = ($LASTEXITCODE -eq 0)
}
if (-not $ok) {
  try {
    Write-Host ${ps(t('backend.setup.downloadingNode'))}
    $lts = (Invoke-RestMethod 'https://nodejs.org/dist/index.json') | Where-Object { $_.lts } | Select-Object -First 1
    $msi = Join-Path $env:TEMP ('node-' + $lts.version + '-x64.msi')
    Invoke-WebRequest ('https://nodejs.org/dist/' + $lts.version + '/node-' + $lts.version + '-x64.msi') -OutFile $msi -UseBasicParsing
    $p = Start-Process msiexec.exe -ArgumentList ('/i "' + $msi + '" /passive /norestart') -Verb RunAs -Wait -PassThru
    $ok = ($p.ExitCode -eq 0 -or $p.ExitCode -eq 3010)
  } catch { Write-Host $_.Exception.Message }
}
if ($ok) { Write-Host ${ps(t('backend.setup.nodeInstalled'))} } else { Write-Host ${ps(t('backend.setup.nodeFailed'))}; $falhou = $true }
` : `
Write-Host ''
Write-Host ${ps(`== ${toolLabel('git')} ==`)}
$ok = $false
if (Get-Command winget -ErrorAction SilentlyContinue) {
  winget install -e --id Git.Git --silent --accept-source-agreements --accept-package-agreements
  $ok = ($LASTEXITCODE -eq 0)
}
if (-not $ok) {
  try {
    Write-Host ${ps(t('backend.setup.downloadingGit'))}
    $rel = Invoke-RestMethod 'https://api.github.com/repos/git-for-windows/git/releases/latest' -Headers @{ 'User-Agent' = 'CodingParty' }
    $asset = $rel.assets | Where-Object { $_.name -match '^Git-.*-64-bit\\.exe$' } | Select-Object -First 1
    $exe = Join-Path $env:TEMP $asset.name
    Invoke-WebRequest $asset.browser_download_url -OutFile $exe -UseBasicParsing
    $p = Start-Process $exe -ArgumentList '/VERYSILENT', '/NORESTART', '/NOCANCEL', '/SP-' -Verb RunAs -Wait -PassThru
    $ok = ($p.ExitCode -eq 0)
  } catch { Write-Host $_.Exception.Message }
}
if ($ok) { Write-Host ${ps(t('backend.setup.gitInstalled'))} } else { Write-Host ${ps(t('backend.setup.gitFailed'))}; $falhou = $true }
`

export function runToolsSetup(
  missing: AgentTool[],
  env: Record<string, string>,
  emit: (ev: SetupRunEvent) => void
): { runId: string; command: string } | { error: string } {
  if (current) return { error: t('backend.setup.busy') }
  const script = [
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
    "[Net.ServicePointManager]::SecurityProtocol = 'Tls12'",
    "$ProgressPreference = 'SilentlyContinue'",
    '$falhou = $false',
    ...missing.map(toolScript),
    'if ($falhou) { exit 1 }'
  ].join('\n')
  return start(`ferramentas-${Date.now()}`, script, t('backend.setup.installTools', { tools: missing.map(toolLabel).join(t('backend.setup.listAnd')) }), env, emit)
}

export function cancelSetup(): void {
  stopChildTree(current?.child)
}

export const isSetupRunning = (): boolean => Boolean(current)
