import type { BoardNodeData, WorkspaceFile } from '../../src/shared/ipc'

// Projetos como a versão 1.1 gravava: grupo, banda, cabos de todos os tipos, desenhos e quadro
export const board: BoardNodeData = {
  title: 'Quadro', nextId: 3,
  stages: [{ id: 'fila', name: 'Fila' }, { id: 'fazer', name: 'Fazer', owner: 't-ana' }, { id: 'pronto', name: 'Pronto' }],
  tasks: [{ id: 1, title: 'Trocar o preço', stage: 'fazer', createdBy: 't-lia', lastHolder: 't-ana', log: [] }]
}

const terminal = (id: string, title: string, x: number, more = {}): WorkspaceFile['nodes'][number] => ({
  id, type: 'terminal', position: { x, y: 60 }, width: 300, height: 200, data: { title, kind: 'claude', cwd: 'C:\\loja', ...more }
})

export const canvas = (cwd = 'C:\\loja', kind = 'claude'): WorkspaceFile => ({
  version: 1, name: 'Loja', viewport: { x: 12, y: -40, zoom: 0.6 },
  nodes: [
    { id: 'g-frente', type: 'frame', position: { x: 0, y: 0 }, width: 700, height: 300, data: { title: 'Frente', color: '#7c5cff' } },
    { id: 'g-vazio', type: 'frame', position: { x: 5000, y: 0 }, width: 700, height: 300, data: { title: 'Vazio', color: '#7c5cff' } },
    terminal('t-ana', 'Ana', 20, { cwd, kind, model: 'sonnet' }),
    terminal('t-beto', 'Beto', 340, { cwd, kind, roleId: 'revisor' }),
    terminal('t-lia', 'Lia', 1200, { cwd, kind, bypass: true }),
    terminal('t-rui', 'Rui', 1600, { cwd, kind, unloaded: true }),
    terminal('t-solo', 'Solo', 3000, { cwd, kind }),
    { id: 'b-dupla', type: 'band', position: { x: 1200, y: 60 }, width: 1000, height: 560, data: { title: 'Dupla', members: ['t-lia', 't-rui'], active: 't-rui' } },
    { id: 'n-regras', type: 'note', position: { x: 0, y: 700 }, data: { title: 'Regras', text: 'usar reais\nsem centavos', color: '#ffb020' } },
    { id: 'q-quadro', type: 'board', position: { x: 400, y: 700 }, data: board },
    { id: 'p-site', type: 'portal', position: { x: 800, y: 700 }, data: { title: 'Site', url: 'http://localhost:3000/' } },
    { id: 'f-preco', type: 'file', position: { x: 0, y: 900 }, data: { title: 'preco.txt', path: `${cwd}\\preco.txt` } },
    { id: 'a-pasta', type: 'tree', position: { x: 0, y: 1200 }, data: { title: 'loja', root: cwd } },
    { id: 'i-capa', type: 'generator', position: { x: 0, y: 1500 }, data: { title: 'Capa', images: ['C:\\fotos\\1.png'], prompt: 'vitrine', negative: '', checkpoint: '', width: 512, height: 512, steps: 20, cfg: 7, seed: -1 } },
    { id: 's-texto', type: 'shape', position: { x: 0, y: 0 }, width: 100, height: 40, data: { title: 'Texto', shape: 'text', color: '#fff', text: 'Entregar sexta' } },
    { id: 's-seta', type: 'shape', position: { x: 0, y: 0 }, width: 100, height: 40, data: { title: 'Seta', shape: 'arrow', color: '#fff', points: [[0, 0], [1, 1]] } }
  ],
  edges: [
    { id: 'e-1', source: 't-ana', target: 't-lia', sourceHandle: 'r', targetHandle: 'l', data: { label: 'revisa', shape: 'trilho' } },
    { id: 'e-2', source: 't-lia', target: 't-rui', data: { kind: 'comanda' } },
    { id: 'e-3', source: 't-beto', target: 'n-regras', data: { readOnly: true } },
    { id: 'e-4', source: 'b-dupla', target: 'q-quadro' },
    { id: 'e-5', source: 'p-site', target: 't-ana' },
    { id: 'e-6', source: 't-solo', target: 'i-capa', data: { kind: 'conversa' } },
    { id: 'e-7', source: 't-solo', target: 'n-sumiu' }
  ],
  drafts: { 't-ana': 'não terminei de' },
  settings: { lastCwd: cwd, lastKind: 'claude' }
})

// O quadro andou depois da última gravação do projeto
export const progress = { 'q-quadro': { nextId: 4, tasks: [...board.tasks, { id: 3, title: 'Tarefa mais nova', stage: 'fila', log: [] }] } }
