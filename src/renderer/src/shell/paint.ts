// Cores do código no editor. Um passe só, sem entender a linguagem: comentário, texto, número e
// palavra-chave já bastam para ler. Devolve HTML com tudo escapado.

const MAX = 200_000
const C_LIKE = 'abstract as async await break case catch class const continue debugger default delete do else enum export extends false finally fn for from func function get go if impl implements import in instanceof interface let match mod mut namespace new nil null of override package private protected pub public readonly return self set static struct super switch this throw throws trait true try type typeof undefined use using val var void where while with yield bool boolean char double float int long short string'
const OTHER = 'and as assert async await begin break class continue def del do done elif else elsif end esac except false fi finally for from function global if import in is lambda local module nil none not or pass raise require rescue return self then true try unless until while with yield'
const SQL = 'add all alter and as asc by case create default delete desc distinct drop else end exists foreign from group having in index inner insert into is join key left limit not null on or order outer primary references right select set table then union unique update values view when where'
const words = (list: string): Set<string> => new Set(list.split(' '))

interface Kind {
  // Começo de um comentário de linha
  line?: string
  block?: boolean
  words: Set<string>
  // Maiúsculas não importam
  loose?: boolean
}
const code: Kind = { line: '//', block: true, words: words(C_LIKE) }
const script: Kind = { line: '#', words: words(OTHER), loose: true }
const KINDS: [RegExp, Kind][] = [
  [/\.(m?[jt]sx?|c[jt]s|c|h|cc|cpp|hpp|cs|java|kt|go|rs|swift|php|dart|scala|jsonc?|luau?)$/i, code],
  [/\.(css|scss|less)$/i, { block: true, words: words('important media supports keyframes import from to var calc') }],
  [/\.(py|rb|sh|bash|zsh|ps1|psm1|ya?ml|toml|ini|conf|r|pl)$|(^|[\\/])(dockerfile|makefile|\.gitignore|\.env[^\\/]*)$/i, script],
  [/\.sql$/i, { line: '--', block: true, words: words(SQL), loose: true }],
  [/\.(html?|xml|svg|vue|svelte|astro)$/i, { words: new Set() }]
]

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const quote = (text: string): string => text.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')

export function paint(text: string, path: string): string {
  const kind = KINDS.find(([test]) => test.test(path))?.[1]
  if (!kind || text.length > MAX) return escapeHtml(text)
  const line = /\.luau?$/i.test(path) ? '--' : kind.line
  const comment = [
    ...(kind.words.size ? [] : ['<!--[\\s\\S]*?(?:-->|$)']),
    ...(kind.block ? ['/\\*[\\s\\S]*?(?:\\*/|$)'] : []),
    // Numa URL as duas barras não começam um comentário
    ...(line ? [`(?<![:\\w])${quote(line)}[^\\n]*`] : [])
  ].join('|')
  const parts = new RegExp(`(${comment || '(?!)'})|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(\\b\\d[\\w.]*\\b|#[0-9a-fA-F]{3,8}\\b)|(</?[\\w:-]+|[A-Za-z_$][\\w$]*)`, 'g')
  let html = ''
  let at = 0
  for (const match of text.matchAll(parts)) {
    const [all, note, string, number, word] = match
    const tone = note ? 'note' : string ? 'text' : number ? 'number' : word.startsWith('<') ? (kind.words.size ? '' : 'word') : kind.words.has(kind.loose ? word.toLowerCase() : word) ? 'word' : ''
    if (!tone) continue
    html += escapeHtml(text.slice(at, match.index)) + `<i data-tone="${tone}">${escapeHtml(all)}</i>`
    at = match.index + all.length
  }
  return html + escapeHtml(text.slice(at))
}
