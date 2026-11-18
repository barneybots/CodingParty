// Gera resources/LICENCAS-TERCEIROS.txt: as licenças das bibliotecas que vão dentro do CodingParty
// (as do processo principal e as que o Vite junta na interface) e o que o app baixa à parte.
//   node scripts/licencas.mjs
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

// Bibliotecas da interface: ficam em devDependencies, mas vão no pacote (o Vite junta no bundle)
const RENDERER = ['react', 'react-dom', '@xyflow/react', '@xterm/xterm', '@xterm/addon-fit', '@xterm/addon-unicode11', '@xterm/addon-webgl', '@xterm/addon-search', 'zustand', 'marked', 'dompurify']

// Procura o pacote como o Node: na pasta de quem pede e subindo até a raiz
function locate(name, from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
    if (dir === root || dirname(dir) === dir) return null
  }
}

const found = new Map()
function walk(name, from) {
  const dir = locate(name, from)
  if (!dir || found.has(dir)) return
  const info = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  found.set(dir, info)
  for (const dep of Object.keys({ ...info.dependencies, ...info.optionalDependencies })) walk(dep, dir)
}
for (const name of [...Object.keys(pkg.dependencies ?? {}), ...RENDERER]) walk(name, root)

const licenseText = (dir) => {
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f))
  return file ? readFileSync(join(dir, file), 'utf8').trim() : null
}
const licenseName = (info) => (typeof info.license === 'string' ? info.license : info.license?.type) ?? 'veja o pacote'

const packages = [...found.entries()]
  .map(([dir, info]) => ({ name: info.name, version: info.version, license: licenseName(info), text: licenseText(dir) }))
  .sort((a, b) => a.name.localeCompare(b.name))

const line = '='.repeat(78)
const out = [
  `CodingParty ${pkg.version} · © ${new Date().getFullYear()} Barney'Dev · https://lowrender.xyz`,
  '',
  'O CodingParty usa os componentes abaixo, cada um com a sua licença.',
  '',
  line,
  'Baixados à parte (não vão dentro do instalador)',
  line,
  '',
  '- ComfyUI (https://github.com/Comfy-Org/ComfyUI): GPL-3.0. Baixado pelo próprio app do GitHub do',
  '  projeto, na pasta do usuário, e usado só pela API HTTP local; nenhum código dele roda no CodingParty.',
  '- Modelo MeinaMix V10, por Meina (https://huggingface.co/Meina/MeinaMix): CreativeML OpenRAIL-M.',
  '  No Civitai, a autora pede crédito e permite uso comercial das imagens geradas.',
  '- Modelo AbsoluteReality 1.8.1, por Lykon (https://huggingface.co/Lykon/AbsoluteReality): licença',
  '  própria (https://civitai.com/models/81458); permite uso comercial das imagens geradas.',
  '- Os agentes (Claude Code, OpenCode, Codex, Freebuff), o Node.js e o Git são instalados pela pessoa',
  '  com os instaladores oficiais deles e seguem as licenças e os termos de cada um.',
  '',
  line,
  'Vão dentro do instalador',
  line,
  '',
  '- Electron (MIT) e Chromium: as licenças estão em LICENSE.electron.txt e LICENSES.chromium.html,',
  '  na pasta de instalação.',
  '- 7-Zip (7za.exe, do pacote 7zip-bin): GNU LGPL 2.1 com a restrição do unRAR. Código-fonte e',
  '  licença completa em https://www.7-zip.org. Usado só para extrair o pacote do ComfyUI.',
  '- Logotipos dos agentes (Codex, OpenCode, Kilo, Qwen, Kimi, Pi, Grok, Antigravity, Z.ai): desenhos do',
  '  pacote @lobehub/icons (https://github.com/lobehub/lobe-icons), MIT, © LobeHub. As marcas são dos',
  '  seus donos e aparecem só para identificar cada agente.',
  '',
  ...packages.map((p) => `- ${p.name} ${p.version}: ${p.license}`),
  '',
  ...packages.flatMap((p) => (p.text ? ['', line, `${p.name} ${p.version} (${p.license})`, line, '', p.text] : [])),
  ''
]
writeFileSync(join(root, 'resources', 'LICENCAS-TERCEIROS.txt'), out.join('\r\n'), 'utf8')
console.log(`resources/LICENCAS-TERCEIROS.txt: ${packages.length} pacotes`)
