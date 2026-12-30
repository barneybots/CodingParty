// O pet do CodingParty: um gatinho com cara de terminal e chapéu de festa. É desenhado em pixels, e o
// mesmo desenho serve o app, a janela de atualização e o ícone (scripts/make-icon.mjs).
//
// b: corpo · s: sombra · k: tela · f: rosto · h/H: listras do chapéu · p: pompom · c: cauda (o cursor)

export type Mood = 'happy' | 'joy' | 'open' | 'left' | 'right' | 'wide' | 'blink' | 'sad'
export type Pose = 'sit' | 'step1' | 'step2' | 'sleep'

const HEAD = [
  '.............pp.......',
  '.............pp.......',
  '...........hhhh.......',
  '...........HHHHH......',
  '...bb.....hhhhhh..bb..',
  '...bbb....HHHHHH.bbb..',
  '...bbbb..hhhhhhhbbbb..',
  '...bbbbbbbbbbbbbbbbb..',
  '..bbbbbbbbbbbbbbbbbbb.',
  '..bbkkkkkkkkkkkkkkkbb.',
  '..bkkkkkkkkkkkkkkkkkb.',
  '..bkkkkkkkkkkkkkkkkkb.',
  '..bkkkkkkkkkkkkkkkkkb.',
  '..bkkkkkkkkkkkkkkkkkb.',
  '..bkkkkkkkkkkkkkkkkkb.',
  '..bbkkkkkkkkkkkkkkkbb.',
  '..bbbbbbbbbbbbbbbbbbb.',
  '...sssssssssssssssss..'
]
const BODY: Record<Pose, string[]> = {
  sit: [
    '......bbbbbbbbbbb...cc',
    '.....bbbbbbbbbbbbb..cc',
    '.....bbbbbbbbbbbbbbbb.',
    '.....bbb.bbbbb.bbbss..'
  ],
  step1: [
    '......bbbbbbbbbbb...cc',
    '.....bbbbbbbbbbbbbbbcc',
    '.....bbbbbbbbbbbbbss..',
    '......bbb....ss.bbb...'
  ],
  step2: [
    '......bbbbbbbbbbb.....',
    '.....bbbbbbbbbbbbb..cc',
    '.....bbbbbbbbbbbbbbbcc',
    '....bbb..ss...bbb.....'
  ],
  // Deitado: a cabeça desce até o chão
  sleep: ['...bbbbbbbbbbbbbbbbcc.']
}
const EYES: Record<Mood, string[]> = {
  happy: ['.ff.', 'f..f', '....'],
  joy: ['.ff.', 'f..f', '....'],
  open: ['.ff.', '.ff.', '....'],
  left: ['ff..', 'ff..', '....'],
  right: ['..ff', '..ff', '....'],
  wide: ['ffff', 'f..f', 'ffff'],
  blink: ['....', 'ffff', '....'],
  sad: ['f..f', '.ff.', 'f..f']
}
const MOUTH: Record<Mood, string[]> = {
  happy: ['.....', 'f...f', '.fff.'], joy: ['fffff', 'f...f', '.fff.'], open: ['.....', '.fff.', '.....'], left: ['.....', '.fff.', '.....'],
  right: ['.....', '.fff.', '.....'], wide: ['.....', '.fff.', '.fff.'], blink: ['.....', '.fff.', '.....'], sad: ['.....', '.fff.', 'f...f']
}

export const PET_WIDTH = 22
export const PET_HEIGHT = 22

function stamp(grid: string[][], art: string[], x: number, y: number): void {
  art.forEach((line, dy) => [...line].forEach((cell, dx) => cell !== '.' && (grid[y + dy][x + dx] = cell)))
}

// O desenho pronto, uma linha de texto por fileira de pixels
export function petRows(mood: Mood = 'happy', pose: Pose = 'sit'): string[] {
  const grid = Array.from({ length: PET_HEIGHT }, () => Array<string>(PET_WIDTH).fill('.'))
  const top = PET_HEIGHT - BODY[pose].length - HEAD.length
  stamp(grid, HEAD, 0, top)
  stamp(grid, EYES[mood], 4, top + 10)
  stamp(grid, EYES[mood], 15, top + 10)
  stamp(grid, MOUTH[mood], 9, top + 12)
  stamp(grid, BODY[pose], 0, top + HEAD.length)
  return grid.map((line) => line.join(''))
}

// Só a cabeça, para o ícone
export const petHead = (mood: Mood = 'happy'): string[] => petRows(mood).slice(0, HEAD.length)

// Um traçado de SVG por cor
export function petPaths(rows: string[]): Record<string, string> {
  const paths: Record<string, string> = {}
  rows.forEach((line, y) => {
    for (const run of line.matchAll(/([^.])\1*/g)) paths[run[1]] = `${paths[run[1]] ?? ''}M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`
  })
  return paths
}

// A mesma cabeça num quadro de 16 pixels: o ícone pequeno da barra e da bandeja
export const PET_TINY = [
  '................',
  '..........pp....',
  '.........hh.....',
  '..bb....HHHHbb..',
  '..bbb..hhhhbbb..',
  '..bbbbbbbbbbbb..',
  '.bbbbbbbbbbbbbb.',
  '.bkkkkkkkkkkkkb.',
  '.bkkfkkkkkkfkkb.',
  '.bkfkfkkkkfkfkb.',
  '.bkkkkkkkkkkkkb.',
  '.bkkkkkffkkkkkb.',
  '.bbkkkkkkkkkkbb.',
  '.bbbbbbbbbbbbbb.',
  '..ssssssssssss..',
  '................'
]
